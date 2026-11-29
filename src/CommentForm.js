import AutocompleteManager from './AutocompleteManager'
import Comment from './Comment'
import CommentFormBuilder from './CommentFormBuilder'
import CommentFormInputTransformer from './CommentFormInputTransformer'
import CommentFormOperationRegistry from './CommentFormOperationRegistry'
import EventEmitter from './EventEmitter'
import MentionsAutocomplete from './MentionsAutocomplete'
import getUploadDialogClass from './UploadDialog'
import buildEdit, { loadTarget } from './buildEdit'
import commentManager from './commentManager'
import controller from './controller'
import cd from './loader/cd'
import notifications from './notifications'
import pageRegistry from './pageRegistry'
import sectionManager from './sectionManager'
import CdError from './shared/CdError'
import Parser from './shared/Parser'
import {
	defined,
	getNativePromiseState,
	removeDoubleSpaces,
	sleep,
	unique,
} from './shared/utils-general'
import {
	escapePipesOutsideLinks,
	generateTagsRegexp,
	removeWikiMarkup,
	replacePreBlocksWithSyntaxHighlight,
} from './shared/utils-wikitext'
import userRegistry from './userRegistry'
import { handleApiReject, parseCode, getDtPreview } from './utils-api'
import { keyCombination } from './utils-keyboard'
import { showConfirmDialog } from './utils-oojs'
import {
	buildEditSummary,
	cleanUpPasteDom,
	getElementFromPasteHtml,
	inputPropsAffectingCoords,
	isExistentAnchor,
	isInputFocused,
	mergeJquery,
	wrapDiffBody,
	wrapHtml,
} from './utils-window'

/**
 * @typedef {'reply'|'replyInSection'|'edit'|'addSubsection'|'addSection'} CommentFormMode
 */

/**
 * @typedef {'submit'|'viewChanges'|'preview'} CommentFormAction
 */

/**
 * @typedef {import('./Comment').default | import('./Section').default | import('./CurrentPage').default} CommentFormTarget
 */

/**
 * @typedef {import('./CommentSource').default|import('./SectionSource').default|import('./PageSource').default} Source
 */

/**
 * @typedef {object} CommentFormTargetMap
 * @property {Comment} reply
 * @property {Comment} edit
 * @property {import('./Section').default} replyInSection
 * @property {import('./Section').default} addSubsection
 * @property {import('./CurrentPage').default} addSection
 */

/**
 * @typedef {object} CommentFormTargetMethodMap
 * @property {'reply'} reply
 * @property {'edit'} edit
 * @property {'reply'} replyInSection
 * @property {'addSubsection'} addSubsection
 * @property {'addSection'} addSection
 */

/**
 * @typedef {object} EventMap
 * @property {[]} change
 * @property {[]} teardown
 * @property {[]} unregister
 */

/**
 * @typedef {object} CommentFormData
 * @property {CommentFormMode} mode
 * @property {AnyByKey | undefined} targetData
 * @property {AnyByKey|undefined} targetWithOutdentedRepliesData
 * @property {PreloadConfig} preloadConfig
 * @property {boolean|undefined} newTopicOnTop
 * @property {string|undefined} headline
 * @property {string} comment
 * @property {string} summary
 * @property {boolean|undefined} minor
 * @property {boolean|undefined} watch
 * @property {boolean|undefined} subscribe
 * @property {boolean|undefined} omitSignature
 * @property {boolean|undefined} delete
 * @property {string|undefined} originalHeadline
 * @property {string|undefined} originalComment
 * @property {boolean} summaryAltered
 * @property {boolean} omitSignatureCheckboxAltered
 * @property {Date|undefined} lastFocused
 * @property {number|undefined} actualCommentLevel
 */

/**
 * Plain snapshot of a comment form's inputs that building the comment code and the edit read.
 *
 * @template {CommentFormMode} [Mode=CommentFormMode]
 * @typedef {object} CommentFormValues
 * @property {Mode} mode
 * @property {string} comment
 * @property {string|undefined} headline `undefined` when the form has no headline input.
 * @property {boolean} omitSignature
 * @property {boolean} delete
 * @property {boolean} newTopicOnTop
 * @property {ListType|undefined} containerListType
 * @property {number|undefined} actualCommentLevel The level the user accepted when fixing broken
 *   indentation.
 * @property {CommentForm<Mode>} commentForm Only for passing to the wiki configuration's transform
 *   hooks, which on-wiki configurations may use.
 */

/**
 * @typedef {object} CommentFormInitialStateExtension
 * @property {boolean} [focus]
 * @property {boolean} [focusHeadline]
 * @property {Comment} [targetWithOutdentedReplies]
 * @property {boolean} [fixBrokenMarkup]
 * @property {boolean} [submit]
 */

/**
 * @typedef {Partial<CommentFormData> & CommentFormInitialStateExtension} CommentFormInitialState
 */

/**
 * @typedef {(
 *     import('./Comment').default['reply']
 *   | import('./Comment').default['edit']
 *   | import('./Section').default['reply']
 *   | import('./Section').default['addSubsection']
 *   | import('./CurrentPage').default['addSection']
 * )} CommentFormAddingMethod
 */

/**
 * @template {CommentFormMode} Mode
 * @typedef {CommentFormTargetMap[Mode]} TypedTarget
 */

/**
 * @template {CommentFormMode} Mode
 * @typedef {object} CommentFormConfig
 * @property {Mode} mode
 * @property {TypedTarget<Mode>} target Comment, section, or page that the form is associated in the
 *   UI.
 * @property {typeof import('./commentFormManager').default} commentFormManager
 * @property {CommentFormInitialState} [initialState = {}] Initial state of the form (data saved in
 *   the previous session, quoted text, data transferred from DT's new topic form, etc.).
 * @property {PreloadConfig} [preloadConfig = {}] Configuration to preload content into the form.
 * @property {boolean} [newTopicOnTop=false] When adding a topic, whether it should be on top.
 */

/**
 * A comment form.
 *
 * @template {CommentFormMode} [Mode=CommentFormMode]
 * @augments EventEmitter<EventMap>
 */
class CommentForm extends EventEmitter {
	/**
	 * @type {typeof import('./commentFormManager').default}
	 * @private
	 */
	commentFormManager

	/**
	 * Comment, section, or page with which the form is associated in the UI.
	 *
	 * @type {TypedTarget<Mode>}
	 */
	target

	// Making this private harms type checking.
	/**
	 * Target section.
	 *
	 * @type {CommentFormTargetSection<Mode>}
	 */
	targetSection

	/**
	 * Wiki page that has the source code of the target object (may be different from the current
	 * page if the section is transcluded from another page).
	 *
	 * @type {import('./Page').default | undefined}
	 * @private
	 */
	targetPage

	/**
	 * Parent comment. This is the comment the user replies to, if any, or the comment opening the
	 * section.
	 *
	 * @type {Comment | undefined}
	 * @private
	 */
	parentComment

	/**
	 * The main form element.
	 *
	 * @type {JQuery}
	 */
	$element

	/**
	 * Text insert buttons.
	 *
	 * @type {JQuery|undefined}
	 */
	$insertButtons

	/**
	 * Headline input placeholder text.
	 *
	 * @type {string|undefined}
	 */
	headlineInputPlaceholder

	/**
	 * Headline input.
	 *
	 * @type {import('./TextInputWidget').default|undefined}
	 */
	headlineInput

	/**
	 * Comment input.
	 *
	 * @type {import('./MultilineTextInputWidget').default}
	 */
	commentInput

	/**
	 * Edit summary input.
	 *
	 * @type {import('./TextInputWidget').default}
	 */
	summaryInput

	/**
	 * Minor change checkbox field.
	 *
	 * @type {OO.ui.FieldLayout|undefined}
	 * @memberof CommentForm
	 * @instance
	 */
	minorField

	/**
	 * Minor change checkbox.
	 *
	 * @type {import('./CheckboxInputWidget').default|undefined}
	 * @memberof CommentForm
	 * @instance
	 */
	minorCheckbox

	/**
	 * Watch page checkbox field.
	 *
	 * @type {OO.ui.FieldLayout}
	 * @memberof CommentForm
	 * @instance
	 */
	watchField

	/**
	 * Watch page checkbox.
	 *
	 * @type {import('./CheckboxInputWidget').default | undefined}
	 * @memberof CommentForm
	 * @instance
	 */
	watchCheckbox

	/**
	 * Topic subscribe checkbox field.
	 *
	 * @type {OO.ui.FieldLayout|undefined}
	 * @memberof CommentForm
	 * @instance
	 */
	subscribeField

	/**
	 * Topic subscribe checkbox.
	 *
	 * @type {import('./CheckboxInputWidget').default|undefined}
	 * @memberof CommentForm
	 * @instance
	 */
	subscribeCheckbox

	/**
	 * Omit signature checkbox field.
	 *
	 * @type {OO.ui.FieldLayout|undefined}
	 * @memberof CommentForm
	 * @instance
	 */
	omitSignatureField

	/**
	 * Omit signature checkbox.
	 *
	 * @type {import('./CheckboxInputWidget').default|undefined}
	 * @memberof CommentForm
	 * @instance
	 */
	omitSignatureCheckbox

	/**
	 * Delete checkbox field.
	 *
	 * @type {OO.ui.FieldLayout|undefined}
	 * @memberof CommentForm
	 * @instance
	 */
	deleteField

	/**
	 * Delete checkbox.
	 *
	 * @type {import('./CheckboxInputWidget').default|undefined}
	 * @memberof CommentForm
	 * @instance
	 */
	deleteCheckbox

	/**
	 * Checkboxes area.
	 *
	 * @type {OO.ui.HorizontalLayout}
	 */
	checkboxesLayout

	/**
	 * @type {string}
	 */
	submitButtonLabelStandard

	/**
	 * @type {string}
	 */
	submitButtonLabelShort

	/**
	 * Toggle advanced section button.
	 *
	 * @type {OO.ui.ButtonWidget}
	 */
	advancedButton

	/**
	 * Help button.
	 *
	 * @type {OO.ui.PopupButtonWidget}
	 */
	helpPopupButton

	/**
	 * Script settings button.
	 *
	 * @type {OO.ui.ButtonWidget | undefined}
	 */
	settingsButton

	/**
	 * Cancel button.
	 *
	 * @type {OO.ui.ButtonWidget}
	 */
	cancelButton

	/**
	 * View changes button.
	 *
	 * @type {OO.ui.ButtonWidget}
	 */
	viewChangesButton

	/**
	 * Preview button.
	 *
	 * @type {OO.ui.ButtonWidget}
	 */
	previewButton

	/**
	 * Submit button.
	 *
	 * @type {OO.ui.ButtonWidget}
	 */
	submitButton

	/**
	 * Standard total width of button labels.
	 *
	 * @type {number}
	 * @private
	 */
	buttonsTotalWidthStandard

	/**
	 * The area where service messages are displayed.
	 *
	 * @type {JQuery}
	 */
	$messageArea

	/**
	 * The area where edit summary preview is displayed.
	 *
	 * @type {JQuery}
	 */
	$summaryPreview

	/**
	 * Advanced section container.
	 *
	 * @type {JQuery}
	 */
	$advanced

	/**
	 * Start (left on LTR wikis, right on RTL wikis) form buttons container.
	 *
	 * @type {JQuery}
	 */
	$buttonsStart

	/**
	 * End (right on LTR wikis, left on RTL wikis) form buttons container.
	 *
	 * @type {JQuery}
	 */
	$buttonsEnd

	/**
	 * Form buttons container.
	 *
	 * @type {JQuery}
	 */
	$buttons

	/**
	 * The area where comment previews and changes are displayed.
	 *
	 * @type {JQuery}
	 */
	$previewArea

	/**
	 * Name of the tag of the list that this comment form is an item of.
	 *
	 * @type {ListType | undefined}
	 */
	containerListType

	/**
	 * @typedef {Promise<Source|null|void>} CheckCodeRequest
	 */

	/**
	 * Request to test if a comment or section exists in the code made by
	 * {@link CommentForm#checkCode}.
	 *
	 * @type {CheckCodeRequest|undefined}
	 * @private
	 */
	checkCodeRequest

	/**
	 * @type {string | undefined}
	 */
	originalComment

	/**
	 * @type {string | undefined}
	 */
	originalHeadline

	/**
	 * Autocomplete object for the comment input.
	 *
	 * @type {AutocompleteManager | undefined}
	 */
	autocomplete

	/**
	 * Autocomplete object for the headline input.
	 *
	 * @type {AutocompleteManager | undefined}
	 */
	headlineAutocomplete

	/**
	 * Autocomplete object for the summary input.
	 *
	 * @type {AutocompleteManager | undefined}
	 */
	summaryAutocomplete

	/**
	 * Automatically generated summary.
	 *
	 * @type {string | undefined}
	 */
	autoSummary

	/**
	 * Toggle buttons replacing sections like "Special characters", "Advanced".
	 *
	 * @type {OO.ui.ToggleButtonWidget[]}
	 */
	sectionButtons = []

	/**
	 * The API to be used for the form requests.
	 *
	 * @type {'edit' | 'discussiontoolsedit'}
	 */
	apiName = 'edit'

	/**
	 * Old captcha input widget, if the server requires solving a captcha for the edit. We keep it for
	 * compatibility with old MediaWiki versions.
	 *
	 * @type {mw.libs.confirmEdit.CaptchaInputWidget | undefined}
	 */
	captchaInput

	/**
	 * New captcha widget, if the server requires solving a captcha for the edit.
	 *
	 * @type {mw.libs.confirmEdit.CaptchaWidget | undefined}
	 */
	captchaWidget

	/**
	 * Message widget containing the active captcha.
	 *
	 * @type {OO.ui.MessageWidget | undefined}
	 */
	captchaMessage

	/**
	 * Pending eligibility check for rendering hCaptcha when the form opens.
	 *
	 * @type {Promise<void> | undefined}
	 * @private
	 */
	initialCaptchaSetupPromise

	/**
	 * Promise for the currently running `captchaWidget.renderCaptcha()` call, if any.
	 *
	 * @type {Promise<void> | undefined}
	 */
	captchaRenderPromise

	/**
	 * @template {CommentFormMode} Mode
	 * @typedef {Mode extends 'addSection' ? undefined : import('./Section').default | undefined} CommentFormTargetSection
	 */

	/**
	 * Object specifying configuration to preload data into the comment form. It is extracted from the
	 * "Add section" link/button target.
	 *
	 * @typedef {object} PreloadConfig
	 * @property {string} [editIntro] Edit intro page name.
	 * @property {string} [commentTemplate] Comment template's page name.
	 * @property {string} [headline] Subject/headline.
	 * @property {string[]} [params] Preload parameters to take place of `$1`, `$2`, etc. in the
	 *   comment template.
	 * @property {string} [summary] Edit summary.
	 * @property {string} [noHeadline] Whether to include a headline.
	 * @property {string} [omitSignature] Whether to add the user's signature.
	 * @memberof CommentForm
	 * @inner
	 */

	/**
	 * Create a comment form.
	 *
	 * @param {CommentFormConfig<Mode>} config
	 * @fires commentFormCustomModulesReady
	 */
	constructor({
		mode,
		target,
		commentFormManager,
		initialState = {},
		preloadConfig = {},
		newTopicOnTop = false,
	}) {
		super()

		// Workaround to make this.constructor in methods to be type-checked correctly
		/** @type {typeof CommentForm} */
		this.constructor = new.target

		this.commentFormManager = commentFormManager

		/**
		 * Whether the toolbar is loaded (it could be loaded at the beginning or later, if the user
		 * enables the respective setting).
		 *
		 * @type {boolean}
		 */
		this.toolbarLoaded = cd.settings.get('showToolbar')

		/**
		 * Form mode.
		 *
		 * @type {Mode}
		 */
		this.mode = mode

		this.setTargets(target)

		/**
		 * Configuration to preload data into the form.
		 *
		 * @type {PreloadConfig}
		 */
		this.preloadConfig = preloadConfig

		/**
		 * When adding a topic, whether it should be on top.
		 *
		 * @type {boolean|undefined}
		 * @private
		 */
		this.newTopicOnTop = newTopicOnTop

		/**
		 * Form index.
		 *
		 * @type {number}
		 * @private
		 */
		this.index = CommentForm.counter++

		/**
		 * Is the comment form registered ({@link CommentForm#unregister .unregister()} hasn't been run
		 * on it).
		 *
		 * @type {boolean}
		 */
		this.registered = true

		/**
		 * Has the comment form been {@link CommentForm#teardown torndown}.
		 *
		 * @type {boolean}
		 */
		this.torndown = false

		/**
		 * Was the summary altered manually.
		 *
		 * @type {boolean}
		 * @private
		 */
		this.summaryAltered = initialState.summaryAltered ?? false

		/**
		 * Was the omit signature checkbox altered manually.
		 *
		 * @type {boolean}
		 * @private
		 */
		this.omitSignatureCheckboxAltered = initialState.omitSignatureCheckboxAltered ?? false

		/**
		 * If the user replies to a comment with outdented replies (in which case the form is created
		 * like a regular section reply), this is that target comment.
		 *
		 * @type {Comment | undefined}
		 */
		this.targetWithOutdentedReplies = initialState.targetWithOutdentedReplies

		/**
		 * Operation registry.
		 *
		 * @type {CommentFormOperationRegistry}
		 * @private
		 */
		this.operations = new CommentFormOperationRegistry(this)

		/**
		 * `subst:` aliases string for regexps.
		 *
		 * @type {string}
		 * @private
		 */
		this.substAliasesString = ['subst:'].concat(cd.config.substAliases).join('|')

		/**
		 * Regexp to match substituted templates.
		 *
		 * @type {RegExp}
		 * @private
		 */
		this.substRegexp = new RegExp(`\\{\\{ *(${this.substAliasesString})`, 'i')

		/**
		 * Regexp to match templates that are not substituted.
		 *
		 * @type {RegExp}
		 * @private
		 */
		this.substTemplateRegexp = new RegExp(`\\{\\{(?! *(${this.substAliasesString}))`, 'i')

		/**
		 * Regexp to match if comment starts with a substituted template.
		 *
		 * @type {RegExp}
		 * @private
		 */
		this.substStartsWithRegexp = new RegExp(`^\\{\\{ *(${this.substAliasesString})`, 'i')

		/**
		 * List of timestamps of last keypresses.
		 *
		 * @type {number[]}
		 * @private
		 */
		this.lastKeyPresses = []

		if (this.isMode('addSection')) {
			// This is above the builder as building is time-costly and would delay the
			// requests made in this.addEditNotices().
			this.addEditNotices()
		}

		this.builder = new CommentFormBuilder(this)
		this.buildPromise = this.builder.build(initialState, this.loadCustomModules()).then(() => {
			this.addEventListeners()

			// Init autocomplete after adding event listeners, so the "autocomplete-attached" event is
			// fired after all listeners are added and the autocomplete manager is set up. This allows
			// the listeners to react to the autocomplete being attached before it is initialized.
			this.initAutocomplete()

			/**
			 * The form has been built together with custom modules, event listeners, and autocomplete.
			 *
			 * @event commentFormBuilt
			 * @param {CommentForm} commentForm
			 * @param {object} cd {@link convenientDiscussions} object.
			 */
			mw.hook('convenientDiscussions.commentFormBuilt').fire(this, cd)
		})

		cd.settings.on('set', this.onSettingsUpdate)
	}

	/**
	 * Get the initial number of rows for the comment input.
	 *
	 * @returns {number}
	 */
	getInitialRowCount() {
		// Keep this synced with CommentForm.less: @num-rows-comment and @num-rows-section
		const NUM_ROWS_COMMENT = 4
		const NUM_ROWS_SECTION = 6

		return this.headlineInput ? NUM_ROWS_SECTION : NUM_ROWS_COMMENT
	}

	/**
	 * Load the names of the custom modules to load (e.g. for the toolbar).
	 *
	 * @returns {Promise<void>}
	 */
	async loadCustomModules() {
		await mw.loader.using(
			cd.config.customCommentFormModules
				.filter(
					// .getState() to check the gadget exists
					(module) => (!module.checkFunc || module.checkFunc()) && mw.loader.getState(module.name),
				)
				.map((module) => module.name),
		)

		/**
		 * All the requested
		 * {@link module:defaultConfig.customCommentFormModules custom comment form modules} have been
		 * loaded and executed. (The toolbar may not be ready yet if it's enabled; use
		 * {@link event:commentFormToolbarReady} for that.)
		 *
		 * @event commentFormCustomModulesReady
		 * @param {CommentForm} commentForm
		 * @param {object} cd {@link convenientDiscussions} object.
		 */
		mw.hook('convenientDiscussions.commentFormCustomModulesReady').fire(this, cd)
	}

	/**
	 * Setup the form after it is added to the page for the first time (not after a page reload).
	 *
	 * @param {CommentFormInitialState} [initialState]
	 */
	setup(initialState = {}) {
		this.adjustLabels()
		this.initialCaptchaSetupPromise = this.setupInitialCaptcha()

		if (!cd.user.isRegistered() && !cd.user.isTemporary()) {
			this.showMessage(cd.sParse('error-anoneditwatning'), {
				type: 'warning',
				name: 'anonEditWarning',
			})
		}

		if (initialState.originalComment === undefined) {
			if (this.isMode('edit')) {
				this.loadComment(initialState)
			} else {
				if (this.preloadConfig.commentTemplate) {
					this.preloadTemplate()
				} else {
					this.originalComment = ''
				}

				if (this.headlineInput) {
					if (this.preloadConfig.headline) {
						this.headlineInput.setValue(this.preloadConfig.headline)
					}

					// The headline may be set from initialState.headline at this point
					this.originalHeadline = this.headlineInput.getValue()
				}
			}
			if (initialState.submit) {
				this.submit(true, false, true)
			}
		} else {
			this.originalComment = initialState.originalComment || ''
			this.originalHeadline = initialState.originalHeadline || ''
		}

		if (initialState.lastFocused) {
			/**
			 * The date when the comment form was focused last time.
			 *
			 * @type {Date|undefined}
			 * @private
			 */
			this.lastFocused = new Date(initialState.lastFocused)
		}

		if (initialState.actualCommentLevel !== undefined) {
			/**
			 * The actual indentation level of the comment when it has broken indentation. This is stored
			 * so that the fix can be reapplied when the source is loaded again for operations like
			 * submit or view changes.
			 *
			 * @type {number|undefined}
			 * @private
			 */
			this.actualCommentLevel = initialState.actualCommentLevel
		}

		if (initialState.targetWithOutdentedReplies) {
			this.showMessage(
				wrapHtml(
					cd.sParse(
						'cf-notice-outdent',
						new mw.Title(cd.config.outdentTemplates[0], 10).toString(),
					),
					{ targetBlank: true },
				),
				{
					type: 'notice',
					name: 'outdent',
				},
			)
		}

		if (!this.isMode('addSection') && !this.isMode('edit')) {
			this.checkCode()
		}

		if (!initialState.originalComment && initialState.focus !== false) {
			this.$element.cdScrollIntoView('center', true, () => {
				this.buildPromise.then(() => {
					if (!this.isMode('edit')) {
						;(this.headlineInput || this.commentInput).focus()
					}
				})
			})
		}

		this.onboardToMultipleForms()
		this.onboardToUpload()
	}

	/**
	 * Set the `target`, `targetSection`, `parentComment`, and `targetPage` properties.
	 *
	 * @param {TypedTarget<Mode>} target
	 */
	setTargets(target) {
		this.target = target
		this.targetSection = /** @type {CommentFormTargetSection<Mode>} */ (this.target.getRelevantSection())
		// For comments, we need to consult the source or DiscussionTools API first.
		this.targetPage = this.isCommentTarget()
			? undefined
			: this.targetSection?.getSourcePage() || cd.page
		this.parentComment =
			this.isMode('reply') || this.isMode('replyInSection')
				? this.target.getRelevantComment()
				: undefined
	}

	/**
	 * Get the page where the target resides.
	 *
	 * @returns {import('./Page').default}
	 */
	getTargetPage() {
		return this.targetPage === undefined
			? /** @type {Comment} */ (this.target).getSourcePage()
			: this.targetPage
	}

	/**
	 * Compose a tab index for an element from the form's index and the supplied element index.
	 *
	 * @param {number} elementIndex
	 * @returns {number}
	 */
	getTabIndex(elementIndex) {
		return Number(String(this.index) + String(elementIndex))
	}

	/**
	 * Load the edited comment to the comment form.
	 *
	 * @this {CommentForm<'edit'>}
	 * @param {CommentFormInitialState} initialState
	 * @private
	 */
	async loadComment(initialState) {
		const operation = this.operations.add('load')
		try {
			const source = /** @type {import('./CommentSource').default | undefined} */ (
				await this.loadTargetCode()
			)

			// Can't edit existing comments with DiscussionTools API.
			if (!source) {
				throw new CdError({
					type: 'parse',
					code: 'locateComment',
				})
			}

			let commentInputValue = source.toInputValue()
			if (source.detectedActualLevel) {
				try {
					// If fixBrokenMarkup is set in initialState, skip confirmation and fix automatically
					if (initialState.fixBrokenMarkup) {
						commentInputValue = this.fixBrokenMarkup(source)
						// Mark that layout was fixed for the edit summary
						this.layoutWasFixed = true
						// Show success message
						OO.ui.alert(cd.s('cf-confirm-fixindentation-success'))
					} else {
						// Ask user if they want to fix the broken indentation
						const confirmed = await showConfirmDialog(cd.s('cf-confirm-fixindentation'), {
							size: 'medium',
						})

						if (confirmed === 'accept') {
							commentInputValue = this.fixBrokenMarkup(source)
							// Mark that layout was fixed for the edit summary
							this.layoutWasFixed = true
						}
					}
				} catch {
					OO.ui.alert(cd.s('cf-confirm-fixindentation-fail'))
				}
			}

			this.commentInput.setValue(commentInputValue)
			this.originalComment = commentInputValue

			// I think a situation where the headline input is present and but not in the source or vice
			// versa is impossible, but got to recheck.
			if (this.headlineInput && source.headlineCode !== undefined) {
				this.headlineInput.setValue(source.headlineCode)
				this.originalHeadline = source.headlineCode
			} else {
				this.originalHeadline = ''
			}

			operation.close()

			await this.buildPromise

			if (initialState.submit) {
				this.submit(true, false, true)
			} else if (initialState.focusHeadline && this.headlineInput) {
				this.headlineInput.selectRange(this.originalHeadline.length)
			} else {
				this.commentInput.selectRange(this.originalComment.length)
			}
			this.preview()
		} catch (error) {
			this.handleError({
				error,
				cancel: true,
				operation,
			})
		}
	}

	/**
	 * Fix broken markup in a comment, including broken indentation and deprecated `<pre>` tags.
	 *
	 * @param {import('./CommentSource').default} source Comment source
	 * @returns {string} The fixed comment input value
	 * @private
	 */
	fixBrokenMarkup(source) {
		// Store the actual level for future operations
		this.actualCommentLevel = source.detectedActualLevel

		// Re-process the source with the detected level
		source.reprocessWithLevel(/** @type {number} */ (this.actualCommentLevel))
		let commentInputValue = source.toInputValue(source.detectedActualLevel)

		// Replace <pre>...</pre> and sequences of lines starting with a space
		// with <syntaxhighlight lang="wikitext">...</syntaxhighlight>
		commentInputValue = replacePreBlocksWithSyntaxHighlight(commentInputValue)

		return commentInputValue
	}

	/**
	 * Test if a target comment or section exists in the wikitext.
	 *
	 * @param {import('./CommentFormOperation').default} [operation]
	 * @returns {CheckCodeRequest}
	 * @private
	 */
	checkCode(operation) {
		if (!this.checkCodeRequest) {
			this.checkCodeRequest = this.loadTargetCode().catch((/** @type {unknown} */ error) => {
				this.clearMessages()
				delete this.checkCodeRequest
				this.handleError({ error, operation })
			})
		}

		return /** @type {NonNullable<typeof this.checkCodeRequest>} */ (this.checkCodeRequest)
	}

	/**
	 * Load the context code of the target comment or section, locate the target in it, and switch
	 * the form to the DiscussionTools API if the result requires it.
	 *
	 * @returns {Promise<import('./CommentSource').default | import('./SectionSource').default | undefined>}
	 * @private
	 */
	async loadTargetCode() {
		// Only comment and section targets get here, so the source is never a page source.
		const { source, needsDtApi } = await loadTarget(this.mode, this.target)
		if (needsDtApi) {
			// TODO: currently, once set to 'discussiontoolsedit', we can't set it back to 'edit'.
			// Allowing so could introduce unsynchronization of various components.
			this.setApi('discussiontoolsedit')
		}

		return /** @type {import('./CommentSource').default | import('./SectionSource').default | undefined} */ (
			source
		)
	}

	/**
	 * Make a parse request with the transclusion code of edit notices and edit intro and add the
	 * result to the message area.
	 *
	 * @private
	 */
	async addEditNotices() {
		let result
		try {
			const title = cd.page.title.replace(/\//g, '-')

			// Just making a parse request with both edit intro and edit notices is simpler than making
			// two requests for each of them.
			result = await parseCode(
				(this.preloadConfig.editIntro
					? `<div class="cd-editintro">{{${this.preloadConfig.editIntro}}}</div>\n`
					: '') +
					`<div class="cd-editnotice">{{MediaWiki:Editnotice-${cd.g.namespaceNumber}}}</div>` +
					`<div class="cd-editnotice">{{MediaWiki:Editnotice-${cd.g.namespaceNumber}-${title}}}</div>`,
				{ title: cd.page.name },
			)
		} catch {
			// TODO: Some error message? (But in most cases there are no edit notices anyway, and if the
			// user is knowingly offline they would be annoying.)
			return
		}

		const $editNotices = $(result.html.replace(/<div class="cd-editnotice"><\/div>/g, ''))
		$editNotices
			.find(`:is(.cd-editnotice, .cd-editintro) > a.new:first-child:last-child`)
			.parent()
			.remove()
		if (!$editNotices.children().length && !$editNotices.text()) return

		this.$messageArea.append($editNotices)
		this.addMessageAreaCloseButton()

		// We mirror the functionality of the ext.charinsert module to keep the undo/redo
		// functionality.
		this.$messageArea.find('.mw-charinsert-item').each((_, el) => {
			const $el = $(el)
			$el
				.on('click', () => {
					this.encapsulateSelection({
						pre: $el.data('mw-charinsert-start'),
						post: $el.data('mw-charinsert-end'),
					})
				})
				.data('mw-charinsert-done', true)
		})

		mw.hook('wikipage.content').fire(this.$messageArea)
	}

	/**
	 * Load the content of a preload template (`preload` parameter of the URL or a POST request) to
	 * the comment input.
	 *
	 * @private
	 */
	async preloadTemplate() {
		const operation = this.operations.add('load', { affectsHeadline: false })
		const preloadPage = pageRegistry.get(
			/** @type {string} */ (this.preloadConfig.commentTemplate),
			true,
		)
		if (!preloadPage) return

		try {
			const source = await preloadPage.loadCode()
			let code = source?.code
			if (!code) return

			// eslint-disable-next-line no-one-time-vars/no-one-time-vars
			const regexp = generateTagsRegexp(['onlyinclude'])
			let match
			let onlyInclude
			while ((match = regexp.exec(code))) {
				onlyInclude ??= ''
				onlyInclude += match[3] || ''
			}
			if (onlyInclude !== undefined) {
				code = onlyInclude
			}

			code = code
				.replace(generateTagsRegexp(['includeonly']), '$3')
				.replace(generateTagsRegexp(['noinclude']), '')
				.replace(/\$(\d+)/g, (m, s) =>
					this.preloadConfig.params === undefined ? m : (this.preloadConfig.params[s - 1] ?? m),
				)
			code = code.trim()

			if (code.includes(cd.g.signCode) || this.preloadConfig.omitSignature) {
				const omitSignatureCheckboxTyped = /** @type {import('./CheckboxInputWidget').default} */ (
					this.omitSignatureCheckbox
				)
				omitSignatureCheckboxTyped.setSelected(true)
				this.omitSignatureCheckboxAltered = true
			}

			this.commentInput.setValue(code)
			this.originalComment = code

			operation.close()

			await this.buildPromise

			// Dummy comment to prevent Prettier from killing the empty line
			;(this.headlineInput || this.commentInput).focus()
			this.preview()
		} catch (error) {
			this.handleError({
				error,
				cancel: true,
				operation,
			})
		}
	}

	/**
	 * Get a dummy "floatable container" to attach a popup to so that the popup is at the caret
	 * position.
	 *
	 * @returns {JQuery}
	 * @private
	 */
	getCommentInputDummyFloatableContainer() {
		const computedStyle = window.getComputedStyle(this.commentInput.getEditableElement()[0])
		const $span = $('<span>')
		// eslint-disable-next-line no-one-time-vars/no-one-time-vars
		const $div = $('<div>')
			.text(this.commentInput.getValue().slice(0, Math.max(0, this.commentInput.getRange().to)))
			.css({
				whiteSpace: 'pre-wrap',
				wordWrap: 'break-word',

				// Position off-screen
				position: 'absolute',
				visibility: 'hidden',

				width: `${Number.parseFloat(computedStyle.width)}px`,

				// Transfer the element's properties to the div.
				...inputPropsAffectingCoords.reduce((props, propName) => {
					props[propName] = computedStyle[propName]

					return props
				}, /** @type {{ [key: string | symbol]: any }} */ ({})),
			})
			.append($span)
			.appendTo(document.body)
		$span
			.css({
				top: $span[0].offsetTop,
				left: $span[0].offsetLeft,
				width: 0,
				height: Number.parseFloat($span.css('line-height')) - 3,
			})
			.addClass('cd-dummyFloatableContainer')
		$div.remove()

		return $span
	}

	/**
	 * Tear down all popups that could be attached to the caret position or input.
	 *
	 * @private
	 */
	teardownInputPopups() {
		this.richFormattingPopup?.toggle(false).$element.remove()
		this.$commentInputPopupFloatableContainer?.remove()

		// Don't toggle off, just remove, so that it is not considered closed and may reappear
		this.manyFormsPopup?.$element.remove()
		this.uploadPopup?.$element.remove()
	}

	/**
	 * When the user inserted text that was copied with rich formatting, suggest to convert it to
	 * wikitext.
	 *
	 * @param {import('./utils-window').CleanUpPasteDomReturn} paste
	 * @param {string} insertedText
	 * @private
	 */
	async suggestConvertToWikitext(paste, insertedText) {
		await sleep()

		const button = new OO.ui.ButtonWidget({
			label: cd.s('cf-popup-richformatting-convert'),
			flags: ['progressive'],

			// Same as the comment input, so that the button is focused when the user presses Tab.
			tabIndex: this.getTabIndex(13),
		})
		const position = this.commentInput.getRange().to
		button.on('click', async () => {
			// The input is made disabled, so the content can't be changed by the user during the
			// loading stage.
			const text = await this.commentInput.convertPasteToWikitext(paste)

			this.commentInput.selectRange(position - insertedText.length, position).insertContent(text)
			this.teardownInputPopups()
		})
		this.teardownInputPopups()

		const $textareaWrapper = this.toolbarLoaded
			? this.$element.find('.wikiEditor-ui-text')
			: this.commentInput.$element
		this.$commentInputPopupFloatableContainer = this.getCommentInputDummyFloatableContainer()
		$textareaWrapper.append(this.$commentInputPopupFloatableContainer)

		/**
		 * Popup that appears when pasting text that has rich formatting available.
		 *
		 * @type {OO.ui.PopupWidget|undefined}
		 */
		this.richFormattingPopup = new OO.ui.PopupWidget({
			icon: 'wikiText',
			label: wrapHtml(cd.sParse('cf-popup-richformatting')),
			$content: button.$element,
			head: true,
			autoClose: true,
			$autoCloseIgnore: this.commentInput.$input,
			$floatableContainer: this.$commentInputPopupFloatableContainer,
			$container: $textareaWrapper,
			containerPadding: -10,
			padded: true,
			classes: ['cd-popup-richFormatting'],
		})
		$textareaWrapper.append(this.richFormattingPopup.$element)
		this.richFormattingPopup.toggle(true)
	}

	/**
	 * Upload an image and insert its markup to the comment form.
	 *
	 * @param {File} [file] File to upload.
	 * @param {boolean} [openInsertFileDialogAfterwards] Whether to open the WikiEditor's
	 *   "Insert file" dialog after the "Upload file" dialog is closed with success.
	 */
	async uploadImage(file, openInsertFileDialogAfterwards = false) {
		if (this.uploadDialog || this.commentInput.isPending()) return

		this.pushPending()

		try {
			await mw.loader.using([
				'mediawiki.Upload.Dialog',
				'mediawiki.ForeignStructuredUpload.BookletLayout',
				'mediawiki.widgets',
			])
		} catch {
			mw.notify(cd.s('cf-error-uploadimage'), { type: 'error' })
			this.popPending()

			return
		}

		this.uploadDialog = new (getUploadDialogClass())()
		const windowManager = cd.getWindowManager()
		windowManager.addWindows([this.uploadDialog])
		const win = windowManager.openWindow(this.uploadDialog, {
			file,
			commentForm: this,
		})
		win.closed.then(() => {
			delete this.uploadDialog
		})

		/**
		 * @typedef {object} ImageInfo
		 * @property {string} canonicaltitle
		 * @property {string} url
		 */

		this.uploadDialog.uploadBooklet.on('fileSaved', (/** @type {ImageInfo} */ imageInfo) => {
			const uploadDialogTyped =
				/** @type {InstanceType<ReturnType<typeof import('./UploadDialog').default>>} */ (
					this.uploadDialog
				)
			uploadDialogTyped.close()
			win.closed.then(() => {
				if (openInsertFileDialogAfterwards) {
					$.wikiEditor.modules.dialogs.api.openDialog(this, 'insert-file')
					$('#wikieditor-toolbar-file-target').val(imageInfo.canonicaltitle)

					// If some text was selected, insert a link. Otherwise, insert an image.
				} else if (this.commentInput.getRange().from === this.commentInput.getRange().to) {
					// Localise the "File:" prefix
					const filename = new mw.Title(imageInfo.canonicaltitle).getPrefixedText()

					// Sometimes the file is not yet available on Commons. The preview gives a red link in
					// that case. Use a hack to run the preview now so that the next preview runs a second
					// later.
					this.preview(true)

					this.encapsulateSelection({
						pre: `[[${filename}|frameless|none]]`,
					})
				} else {
					this.encapsulateSelection({
						pre: `[${imageInfo.url} `,
						post: `]`,
					})
				}
			})
		})
	}

	/**
	 * Handle `paste` and `drop` events for the comment input (includes image and rich text handling).
	 *
	 * @param {ClipboardEvent | DragEvent | JQuery.TriggeredEvent} event
	 */
	handlePasteDrop = (event) => {
		// Handle both native events and jQuery events
		const originalEvent = /** @type {ClipboardEvent | DragEvent} */ (
			'originalEvent' in event ? event.originalEvent : event
		)
		const data =
			'clipboardData' in originalEvent ? originalEvent.clipboardData : originalEvent.dataTransfer
		if (!data) return

		const image = CommentForm.findImage(data)
		if (image) {
			event.preventDefault()
			this.uploadImage(image.getAsFile() || undefined)

			return
		}

		// Check if we should try to convert URLs to wikilinks
		const willConvertUrl = this.commentInput.handleUrlConversion(
			originalEvent,
			controller.getIsShiftPressed(),
		)

		// Handle rich text conversion only if URL conversion won't happen
		if (!willConvertUrl) {
			this.maybeSuggestConvertToWikitext(
				data.getData('text/html'),
				CommentForm.getTransferredText(data),
			)
		}
	}

	/**
	 * Insert data dropped outside the comment input, such as on a reply button, the way a drop on the
	 * input would.
	 *
	 * @param {DataTransfer} data Read synchronously, as the browser empties it once the `drop` event
	 *   is over.
	 */
	async insertTransferredData(data) {
		const file = CommentForm.findImage(data)?.getAsFile() || undefined
		const html = data.getData('text/html')
		const text = CommentForm.getTransferredText(data)

		// The toolbar, which the rich formatting popup attaches to, is built asynchronously.
		await this.buildPromise

		if (file) {
			this.uploadImage(file)

			return
		}

		this.commentInput.insertContent(text)
		this.maybeSuggestConvertToWikitext(html, text)
	}

	/**
	 * If the transferred data has rich formatting that can be converted to wikitext, suggest to do
	 * so.
	 *
	 * @param {string} html Empty if there is no rich formatting.
	 * @param {string} insertedText
	 * @private
	 */
	maybeSuggestConvertToWikitext(html, insertedText) {
		if (!html) return

		const paste = cleanUpPasteDom(
			getElementFromPasteHtml(html),
			this.commentInput.$element[0],
		)
		if (!paste.isConvertible) return

		this.suggestConvertToWikitext(paste, insertedText)
	}

	/**
	 * Add event listeners to form elements.
	 *
	 * @private
	 */
	addEventListeners() {
		const emitChange = () => {
			this.emit('change')
		}
		const preview = () => {
			this.preview()
		}

		// Hotkeys

		// Use capture to get ahead of CodeMirror's keydown handler. Note that there may be a duplicate
		// event dispatched by the textarea in CodeMirror#domEventHandlersExtension.
		this.$element[0].addEventListener(
			'keydown',
			(event) => {
				// We have some ugly inquisitive code here because we need to coordinate 3 components that
				// all may take precedence depending on the case: CodeMirror, Tribute (autocomplete),
				// CommentForm. E.g., Esc is handled by all three (Esc to close different panels and menus);
				// Ctrl+Enter was handled by all three, but I removed it from Tribute. Tribute uses capture;
				// CodeMirror doesn't; we use capture for part of the keys. We control CommentForm and
				// Tribute and don't control CodeMirror. We process keys on the comment form element;
				// Tribute and CodeMirror process keys on the inputs. So it's tricky.

				if (this.commentInput.isAutocompleteMenuActive()) return

				// Ctrl+Enter
				if (keyCombination(event, 13, ['cmd'])) {
					this.submit()
					event.preventDefault()
				}

				// Esc
				if (
					keyCombination(event, 27) &&
					// When there is a search panel, CodeMirror closes it on Esc even when the caret is in the
					// main text box. With the preferences panel, it is so only when the panel itself is
					// focused.
					(!this.commentInput.codeMirror?.isActive ||
						!this.$element.find('.cm-panels :focus, .cm-mw-panel--search-panel').length)
				) {
					this.cancel()
					event.preventDefault()
				}
			},
			{ capture: true },
		)

		this.$element[0].addEventListener('keydown', (event) => {
			if (
				this.commentInput.codeMirror?.isActive &&
				/** @type {Element} */ (event.target).tagName === 'TEXTAREA'
			)
				return

			// WikiEditor started supporting these in October 2024
			// https://phabricator.wikimedia.org/T62928
			if (!this.toolbarLoaded) {
				// Ctrl+B
				if (keyCombination(event, 66, ['cmd'])) {
					this.encapsulateSelection({
						pre: `'''`,
						peri: mw.msg('wikieditor-toolbar-tool-bold-example'),
						post: `'''`,
					})
					event.preventDefault()
				}

				// Ctrl+I
				if (keyCombination(event, 73, ['cmd'])) {
					this.encapsulateSelection({
						pre: `''`,
						peri: mw.msg('wikieditor-toolbar-tool-italic-example'),
						post: `''`,
					})
					event.preventDefault()
				}

				// Ctrl+U
				if (keyCombination(event, 85, ['cmd'])) {
					this.encapsulateSelection(CommentForm.getEncapsulateOptions('underline'))
					event.preventDefault()
				}

				// Ctrk+Shift+6
				if (keyCombination(event, 54, ['cmd', 'shift'])) {
					this.encapsulateSelection(CommentForm.getEncapsulateOptions('code'))
					event.preventDefault()
				}

				// Ctrk+Shift+5
				if (keyCombination(event, 53, ['cmd', 'shift'])) {
					this.encapsulateSelection(CommentForm.getEncapsulateOptions('strikethrough'))
					event.preventDefault()
				}
			}

			// Ctrk+Shift+8
			if (keyCombination(event, 56, ['cmd', 'shift'])) {
				this.commentInput.$element.find('.tool[rel="ulist"] a').get(0)?.click()
				event.preventDefault()
			}
		})

		// "focusin" is "focus" that bubbles, i.e. propagates up the node tree.
		this.$element.on('focusin', () => {
			this.lastFocused = new Date()
			controller.updatePageTitle()
		})

		this.addEventListenersToTextInputs(emitChange, preview)
		this.addEventListenersToCheckboxes(emitChange, preview)
		this.addEventListenersToButtons()
	}

	/**
	 * Handle the settings update event.
	 */
	onSettingsUpdate = async () => {
		if (cd.settings.get('showToolbar')) {
			if (this.toolbarLoaded) {
				this.showToolbar()
			} else {
				// We need to switch from ext.CodeMirror to to ext.CodeMirror.WikiEditor
				this.commentInput.codeMirror?.destroy()

				await this.builder.buildToolbar(this.loadCustomModules())

				this.toolbarLoaded = true
				this.terminateAutocomplete()
				this.initAutocomplete()
			}
		} else if (!cd.settings.get('showToolbar') && this.toolbarLoaded) {
			this.hideToolbar()
		}

		this.terminateAutocomplete()
		this.initAutocomplete()

		this.commentInput.codeMirror?.updateAutocompletePreference(
			cd.settings.get('useNativeAutocomplete'),
		)

		this.$insertButtons?.empty()
		this.builder.buildInsertButtons()

		this.previewButton.toggle(!cd.settings.get('autopreview'))
		this.viewChangesButton.toggle(true)
	}

	/**
	 * Show the toolbar if it was previously hidden.
	 *
	 * @private
	 */
	showToolbar() {
		this.commentInput.$element.find('.wikiEditor-ui-top').show()
	}

	/**
	 * Removing the toolbar altogether is likely tedious and buggy. Just hide.
	 *
	 * @private
	 */
	hideToolbar() {
		this.commentInput.$element.find('.wikiEditor-ui-top').hide()
	}

	/**
	 * Add event listeners to the text inputs.
	 *
	 * @param {() => void} emitChange
	 * @param {() => void} preview
	 * @private
	 */
	addEventListenersToTextInputs(emitChange, preview) {
		const textReactions = /** @type {import('../config/default').Reaction[]} */ ([
			{
				regexp: new RegExp(cd.g.signCode + String.raw`\s*$`),
				message: cd.sParse('cf-reaction-signature', cd.g.signCode),
				name: 'signatureNotNeeded',
				type: 'notice',
				checkFunc: () => !this.omitSignatureCheckbox?.isSelected(),
			},
			{
				regexp: /<pre[ >]/,
				message: cd.sParse(
					'cf-reaction-pre',
					['<code><nowiki><pre></', 'nowiki></code>'].join(''),
					['<code><nowiki><syntaxhighlight lang="wikitext"></', 'nowiki></code>'].join(''),
				),
				name: 'dontUsePre',
				type: 'warning',
			},
			{
				regexp: this.substTemplateRegexp,
				message: cd.sParse('cf-reaction-templateinheadline'),
				type: 'warning',
				name: 'templateInHeadline',
				target: 'headline',
				checkFunc: () => !this.preloadConfig.headline,
			},
			...cd.config.textReactions,
		])

		if (this.headlineInput) {
			this.headlineInput
				.on('change', (headline) => {
					this.updateAutoSummary(true, true)

					textReactions
						.filter(({ target }) => target === 'headline' || target === 'all')
						.forEach((reaction) => {
							this.reactToText(headline, reaction)
						})
				})
				.on('change', preview)
				.on('change', emitChange)

			this.headlineInput.on('enter', this.submit)
			this.headlineInput.addEventListeners()
		}

		this.commentInput
			.on('change', (text) => {
				if (this.richFormattingPopup) {
					this.teardownInputPopups()
				}

				this.updateAutoSummary(true, true)

				textReactions
					.filter(({ target }) => !target || target === 'comment' || target === 'all')
					.forEach((reaction) => {
						this.reactToText(text, reaction)
					})
			})
			.on('change', preview)
			.on('change', emitChange)

		this.addEventListenersToCommentInput()

		this.summaryInput
			.on('manualChange', () => {
				this.summaryAltered = true
				this.summaryAutopreviewBlocked = false
			})
			.on('change', () => {
				if (!this.summaryAutopreviewBlocked) {
					preview()
				}
			})
			.on('change', emitChange)

		this.summaryInput.on('enter', this.submit)
		this.summaryInput.addEventListeners()
	}

	/**
	 * Add event listeners to the comment input, be it a textarea or CodeMirror's contenteditable.
	 *
	 * @private
	 */
	addEventListenersToCommentInput() {
		/**
		 * @typedef {object} TributeReplacedEvent
		 * @property {object} instance
		 * @property {string} instance.trigger
		 */

		this.commentInput
			.getEditableElement()
			.on('dragover.cd', (event) => {
				const data = /** @type {DragEvent} */ (event.originalEvent).dataTransfer
				if (!data || !CommentForm.findImage(data)) {
					return
				}

				this.commentInput.$element.addClass('cd-input-acceptFile')
				event.preventDefault()
			})
			.on('dragleave.cd drop.cd blur.cd', () => {
				this.commentInput.$element.removeClass('cd-input-acceptFile')
			})
			.on('tribute-replaced.cd', (event) => {
				if (
					/** @type {CustomEvent<TributeReplacedEvent>} */ (event.originalEvent).detail.instance
						.trigger === cd.config.mentionCharacter
				) {
					if (this.isMode('edit')) {
						this.showMessage(
							wrapHtml(cd.sParse('cf-reaction-mention-edit'), { targetBlank: true }),
							{
								type: 'notice',
								name: 'mentionEdit',
							},
						)
					}
					if (
						this.omitSignatureCheckbox?.isSelected() &&
						!this.commentInput.getValue().includes(cd.g.signCode)
					) {
						this.showMessage(
							wrapHtml(cd.sParse('cf-reaction-mention-nosignature'), {
								targetBlank: true,
							}),
							{
								type: 'notice',
								name: 'mentionNoSignature',
							},
						)
					}
				}
			})

		this.commentInput.addEventListeners(false)

		// Use native addEventListener with capture phase to intercept paste/drop before CodeMirror
		const editableElement = this.commentInput.getEditableElement()[0]
		editableElement.addEventListener('paste', this.handlePasteDrop, true)
		editableElement.addEventListener('drop', this.handlePasteDrop, true)
	}

	/**
	 * Remove event listeners from the comment input, be it a textarea or CodeMirror's
	 * contenteditable.
	 *
	 * @private
	 */
	removeEventListenersFromCommentInput() {
		const elements = [this.commentInput.$input[0]]
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
		if (this.commentInput.codeMirror?.view?.contentDOM) {
			elements.push(this.commentInput.codeMirror.view.contentDOM)
		}

		elements.forEach((editableElement) => {
			editableElement.removeEventListener('paste', this.handlePasteDrop, true)
			editableElement.removeEventListener('drop', this.handlePasteDrop, true)
			$(editableElement).off('.cd')
		})
	}

	/**
	 * Add event listeners to the checkboxes.
	 *
	 * @param {() => void} emitChange
	 * @param {() => void} preview
	 * @private
	 */
	addEventListenersToCheckboxes(emitChange, preview) {
		this.minorCheckbox?.on('change', emitChange)
		this.watchCheckbox?.on('change', emitChange)
		this.subscribeCheckbox?.on('change', emitChange)
		this.omitSignatureCheckbox
			?.on('change', preview)
			.on('manualChange', () => {
				this.omitSignatureCheckboxAltered = true
			})
			.on('change', emitChange)
		this.deleteCheckbox
			?.on('change', (/** @type {boolean} */ selected) => {
				this.updateAutoSummary(true, true)
				this.updateFormOnDeleteCheckboxChange(selected)
			})
			.on('change', preview)
			.on('change', emitChange)
	}

	/**
	 * Add event listeners to the buttons.
	 *
	 * @private
	 */
	addEventListenersToButtons() {
		this.advancedButton.on('click', () => {
			this.toggleAdvanced()
		})
		this.settingsButton?.on('click', () => {
			cd.settings.showDialog()
		})
		this.cancelButton.on('click', () => {
			this.cancel()
		})
		this.viewChangesButton.on('click', () => {
			this.viewChanges()
		})
		this.previewButton.on('click', () => {
			this.preview(false)
		})
		this.submitButton.on('click', () => {
			this.submit()
		})
	}

	/**
	 * Initialize autocomplete using {@link https://github.com/zurb/tribute Tribute}.
	 */
	initAutocomplete() {
		/** @type {Comment[]} */
		let commentsInSection = []
		if (this.targetSection) {
			commentsInSection = this.targetSection.getBase().comments
		} else if (!this.isMode('addSection')) {
			// Comments in the lead section
			commentsInSection = commentManager.query((comment) => !comment.section)
		}
		if (this.isMode('edit')) {
			commentsInSection = commentsInSection.filter((comment) => comment !== this.target)
		}

		const sections = sectionManager.getAll()

		let pageOwner
		if (cd.g.namespaceNumber === 3) {
			const userName = (cd.page.title.match(/^([^/]+)/) || [])[0]
			if (userName) {
				pageOwner = userRegistry.get(userName)
			}
		}
		let defaultUserNames = commentsInSection
			.map((comment) => comment.author)
			.concat(
				// User links in the section
				commentsInSection.flatMap((comment) =>
					comment.$elements
						.find('a')
						.filter(
							(_, /** @type {HTMLAnchorElement} */ el) =>
								cd.g.userLinkRegexp.test(el.title) &&
								!el.closest(
									cd.settings.get('commentDisplay') === 'compact'
										? '.cd-signature'
										: '.cd-comment-author',
								),
						)
						.get()
						.map((/** @type {HTMLAnchorElement} */ el) => Parser.processLink(el)?.userName)
						.filter(defined)
						.map((/** @type {string} */ userName) => userRegistry.get(userName)),
				),
			)
			.concat(pageOwner || [])
			.filter(defined)
			.sort(
				(u1, u2) =>
					Number(u2.isRegistered()) - Number(u1.isRegistered()) || (u2.name > u1.name ? -1 : 1),
			)
			.filter((u) => u !== cd.user)
			.map((u) => u.name)

		// Move the addressee to the beginning of the user list
		for (let с = this.parentComment; с; с = с.getParent()) {
			if (с.author !== cd.user) {
				if (!с.author.isRegistered()) break
				defaultUserNames.unshift(с.author.getName())
				break
			}
		}

		defaultUserNames = defaultUserNames.filter(unique)

		this.autocomplete = new AutocompleteManager({
			types: cd.settings.get('autocompleteTypes'),
			inputs: [this.commentInput],
			typeConfigs: {
				mentions: { defaultEntries: defaultUserNames },
				commentLinks: { data: { comments: commentsInSection, sections } },
			},
		})
		this.autocomplete.init()

		if (this.headlineInput) {
			this.headlineAutocomplete = new AutocompleteManager({
				types: ['mentions', 'wikilinks', 'tags'],
				inputs: [this.headlineInput],
				typeConfigs: {
					mentions: { defaultEntries: defaultUserNames },
				},
			})
			this.headlineAutocomplete.init()
		}

		this.summaryAutocomplete = new AutocompleteManager({
			types: ['mentions', 'wikilinks'],
			inputs: [this.summaryInput],
			typeConfigs: {
				mentions: { defaultEntries: defaultUserNames },
			},
		})
		this.summaryAutocomplete.init()
	}

	/**
	 * Terminate autocomplete on the form.
	 *
	 * @private
	 */
	terminateAutocomplete() {
		this.autocomplete?.terminate()
		this.headlineAutocomplete?.terminate()
		this.summaryAutocomplete?.terminate()
	}

	/**
	 * Show or hide the advanced section.
	 *
	 * @private
	 */
	toggleAdvanced() {
		if (this.$advanced.is(':hidden')) {
			this.$advanced.show()
			const value = this.summaryInput.getValue()
			const match = value.match(/^.+?\*\/ */)
			this.summaryInput.focus().selectRange(match ? match[0].length : 0, value.length)
		} else {
			this.$advanced.hide()
			this.commentInput.focus()
		}
	}

	/**
	 * Adjust the button labels according to the form width: if the form is to narrow, the labels will
	 * shrink.
	 */
	adjustLabels = () => {
		const formWidth = /** @type {number} */ (this.$element.width())
		const additive = 7

		if (this.$element.hasClass('cd-commentForm-short')) {
			if (formWidth >= this.buttonsTotalWidthStandard + additive) {
				this.$element.removeClass('cd-commentForm-short')
				this.submitButton.setLabel(this.submitButtonLabelStandard)
				this.previewButton.setLabel(cd.s('cf-preview'))
				this.viewChangesButton.setLabel(cd.s('cf-viewchanges'))
				this.cancelButton.setLabel(cd.s('cf-cancel'))
			}
		} else {
			this.buttonsTotalWidthStandard = /** @type {const} */ ([
				'submitButton',
				'previewButton',
				'viewChangesButton',
				'cancelButton',
				'advancedButton',
				'helpPopupButton',
				'settingsButton',
			])
				.map((name) => /** @type {JQuery<HTMLElement> | undefined} */ (this[name]?.$element))
				.filter(defined)
				.filter(($el) => $el.is(':visible'))
				.reduce((width, $el) => width + ($el.outerWidth(true) || 0), 0)
			if (formWidth < this.buttonsTotalWidthStandard + additive) {
				this.$element.addClass('cd-commentForm-short')
				this.submitButton.setLabel(this.submitButtonLabelShort)
				this.previewButton.setLabel(cd.s('cf-preview-short'))
				this.viewChangesButton.setLabel(cd.s('cf-viewchanges-short'))
				this.cancelButton.setLabel(cd.s('cf-cancel-short'))
			}
		}
	}

	/**
	 * Push the pending status of the form inputs.
	 *
	 * @param {boolean} setDisabled Whether to set the buttons and inputs disabled.
	 * @param {boolean} affectsHeadline Should the `pushPending` method be applied to the headline
	 *   input.
	 * @see https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.mixin.PendingElement.html#pushPending
	 */
	pushPending(setDisabled = false, affectsHeadline = true) {
		this.commentInput.pushPending()
		this.summaryInput.pushPending()
		if (affectsHeadline) {
			this.headlineInput?.pushPending()
		}

		if (setDisabled) {
			this.commentInput.setDisabled(true)
			this.summaryInput.setDisabled(true)
			if (affectsHeadline) {
				this.headlineInput?.setDisabled(true)
			}

			this.submitButton.setDisabled(true)
			this.previewButton.setDisabled(true)
			this.viewChangesButton.setDisabled(true)
			this.cancelButton.setDisabled(true)

			this.minorCheckbox?.setDisabled(true)
			this.watchCheckbox?.setDisabled(true)
			this.subscribeCheckbox?.setDisabled(true)
			this.omitSignatureCheckbox?.setDisabled(true)
			this.deleteCheckbox?.setDisabled(true)
		}

		if (this.commentInput.isPending()) {
			this.$element.addClass('cd-commentForm-pending')
		}
	}

	/**
	 * Pop the pending status of the form inputs.
	 *
	 * @param {boolean} [setEnabled] Whether to set buttons and inputs enabled.
	 * @param {boolean} [affectsHeadline] Should the `popPending` method be applied to the
	 *   headline input.
	 * @see https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.mixin.PendingElement.html#popPending
	 */
	popPending(setEnabled = false, affectsHeadline = true) {
		this.commentInput.popPending()
		this.summaryInput.popPending()
		if (affectsHeadline) {
			this.headlineInput?.popPending()
		}

		if (setEnabled) {
			this.commentInput.setDisabled(false)
			this.summaryInput.setDisabled(false)
			if (affectsHeadline) {
				this.headlineInput?.setDisabled(false)
			}

			this.submitButton.setDisabled(false)
			this.previewButton.setDisabled(false)
			this.viewChangesButton.setDisabled(this.apiName === 'discussiontoolsedit')
			this.cancelButton.setDisabled(false)

			this.minorCheckbox?.setDisabled(false)
			this.watchCheckbox?.setDisabled(false)
			this.subscribeCheckbox?.setDisabled(false)
			this.omitSignatureCheckbox?.setDisabled(false)
			this.deleteCheckbox?.setDisabled(false)

			// Restore disabled states caused by the delete checkbox being checked
			if (this.deleteCheckbox?.isSelected()) {
				this.updateFormOnDeleteCheckboxChange(true)
			}
		}

		if (!this.commentInput.isPending()) {
			this.$element.removeClass('cd-commentForm-pending')
		}
	}

	/**
	 * Show a service message above the form.
	 *
	 * @param {string|JQuery} htmlOrJquery
	 * @param {object} [options]
	 * @param {'notice'|'error'|'warning'|'success'} [options.type] See the
	 *   {@link https://doc.wikimedia.org/oojs-ui/master/demos/?page=widgets&theme=wikimediaui&direction=ltr&platform=desktop#MessageWidget-type-notice-inline-true OOUI Demos}.
	 * @param {string} [options.name] Name added to the class name of the message element.
	 * @param {boolean} [options.framed] Whether the message should be framed in an OOUI widget, or
	 *   its HTML contains the whole message code.
	 */
	showMessage(htmlOrJquery, { type = 'notice', name, framed = true } = {}) {
		// Don't show two messages with the same name (we assume they should have the same text).
		if (this.torndown || (name && this.$messageArea.children(`.cd-message-${name}`).length)) {
			return
		}

		this.$messageArea.append(
			framed
				? new OO.ui.MessageWidget({
						type,
						inline: true,
						label: typeof htmlOrJquery === 'string' ? wrapHtml(htmlOrJquery) : htmlOrJquery,
						classes: ['cd-message', name ? `cd-message-${name}` : undefined].filter(defined),
					}).$element
				: htmlOrJquery,
		)
		this.addMessageAreaCloseButton()
		this.$messageArea.cdScrollIntoView('top')
	}

	/**
	 * Add a message-area close button. Dismissing hCaptcha during a submit can strand its pending
	 * challenge when the iframe is detached.
	 *
	 * @private
	 */
	addMessageAreaCloseButton() {
		this.$messageArea.cdAddCloseButton(() => !this.captchaWidget || !this.isBeingSubmitted())
	}

	/**
	 * Hide the service message above the form with the provided class.
	 *
	 * @param {string} name
	 */
	hideMessage(name) {
		const $info = this.$messageArea.children(`.cd-message-${name}`)
		if ($info.length) {
			$info.remove()
		}
		if (this.$messageArea.children().length === 1) {
			this.$messageArea.cdRemoveCloseButton()
		}
	}

	/**
	 * Abort the operation the form is undergoing and show an error message.
	 *
	 * @param {object} options
	 * @param {JQuery} [options.$message] Message visible to the user.
	 * @param {'error'|'notice'|'warning'} [options.messageType] Message type if not `'error'`.
	 * @param {boolean} [options.framed] Whether to show the OOUI message framing for the error
	 *   message.
	 * @param {Error | undefined} [options.errorToLog] Error to log in the browser console.
	 * @param {boolean} [options.cancel] Cancel the form and show the message as a notification.
	 * @param {import('./CommentFormOperation').default} [options.operation] Operation the form is
	 *   undergoing.
	 * @private
	 */
	abort({ $message, messageType = 'error', framed = true, errorToLog, cancel = false, operation }) {
		operation?.close()

		if (this.torndown || !$message) return

		if (errorToLog) {
			cd.debug.logWarn(errorToLog)
		}

		if (cancel) {
			notifications.add($message, {
				type: 'error',
				autoHideSeconds: 'long',
			})
			this.cancel(false)
		} else {
			if (!this.registered) return

			if (!(operation?.getType() === 'preview' && operation.getOptionValue('isAuto'))) {
				this.showMessage($message, {
					type: messageType,
					framed,
				})
			}
			this.$messageArea.cdScrollIntoView('top')
		}
	}

	/**
	 * Clear the messages above the comment form, preserving any active captcha message so that
	 * widgets such as hCaptcha keep their live iframe in the DOM during submission.
	 */
	clearMessages() {
		if (this.captchaMessage?.$element[0].isConnected) {
			this.$messageArea.children().not('.cd-closeButton').not(this.captchaMessage.$element).remove()
		} else {
			if (this.captchaMessage) this.clearCaptcha()
			this.$messageArea.empty()
		}
	}

	/**
	 * @typedef {object} HandleErrorOptions
	 * @property {unknown} error
	 * @property {string} [message] Text of the error. (Either `code`, `apiResponse`, `message`, or
	 *   `$message` should be specified.)
	 * @property {JQuery} [$message] JQuery element with the error (supposed not need the OOUI message
	 *   framing).
	 * @property {'error' | 'notice' | 'warning'} [messageType='error'] Message type if not `'error'`.
	 * @property {boolean} [cancel=false] Cancel the form and show the message as a notification.
	 * @property {import('./CommentFormOperation').default} [operation] Operation the form is
	 *   undergoing.
	 */

	/**
	 * Abort an operation the form is undergoing and show an appropriate error message. This method is
	 * a wrapper around `CommentForm#abort`.
	 *
	 * @param {HandleErrorOptions} options
	 */
	handleError({ error, message, $message, messageType = 'error', cancel = false, operation }) {
		const cdError =
			error instanceof CdError
				? // Without the type casting, in VS Code `error` becomes CdError<any> instead of
					// CdError<ErrorType>
					/** @type {CdError} */ (error)
				: CdError.generateCdErrorFromJsErrorOrMessage(error || message)

		message = cdError.getMessage() || ''
		/** @type {CdError | undefined} */
		let errorToLog
		const type = cdError.getType()
		switch (type) {
			case 'parse': {
				const editUrl = cd.g.server + cd.page.getUrl({ action: 'edit' })
				switch (cdError.getCode()) {
					case 'locateComment':
						message = cd.sParse('error-locatecomment', editUrl, cd.page.name)
						break
					case 'cantReply':
						message = cd.sParse('error-cantreply', editUrl, cd.page.name)
						break
					case 'locateSection':
						message = cd.sParse('error-locatesection', editUrl, cd.page.name)
						break
					case 'numberedList':
						message = cd.sParse('cf-error-numberedlist')
						break
					case 'numberedList-table':
						message =
							cd.sParse('cf-error-numberedlist') + ' ' + cd.sParse('cf-error-numberedlist-table')
						break
					case 'closed':
						message = cd.sParse('cf-error-closed')
						break
					case 'findPlace':
						message = cd.sParse('cf-error-findplace', editUrl)
						break
					case 'delete-repliesToComment':
						message = cd.sParse('cf-error-delete-repliestocomment')
						break
					case 'delete-repliesInSection':
						message = cd.sParse('cf-error-delete-repliesinsection')
						break
					case 'commentLinks-commentNotFound':
						message = cd.sParse(
							'cf-error-commentlinks-commentnotfound',
							/** @type {{ id: string }} */ (cdError.getDetails()).id,
						)
						break
				}
				break
			}

			case 'api': {
				// Error messages from the API should override our generic messages, except for `missing` and `missingtitle` (the last comes from CommentForm#editPage).
				switch (cdError.getCode()) {
					case 'missing':
						message = cd.sParse('cf-error-pagedoesntexist')
						break

					case 'missingtitle':
						message ??= cdError.getHtml()
						break

					default:
						message = cdError.getHtml()
				}

				errorToLog ??= cdError
				break
			}

			case 'response': {
				switch (cdError.getCode()) {
					case 'missingtitle':
						message = cd.sParse('cf-error-pagedoesntexist')
						break
				}

				errorToLog ??= cdError
				break
			}

			case 'network':
			case 'javascript': {
				message = typeof message === 'string' ? message + ' ' + cd.sParse(`error-${type}`) : message
				errorToLog ??= cdError
				break
			}
		}

		const framed = !$message
		if (message) {
			// If the message in the jQuery format was pre-provided, then by convention it's one that is not
			// supposed to be framed.
			$message ??=
				typeof message === 'string'
					? wrapHtml(message, {
							callbacks: {
								'cd-message-reloadPage': () => {
									if (this.confirmClose()) {
										this.reloadPage()
									}
								},
							},
						})
					: message
			$message.find('.mw-parser-output').css('display', 'inline')
		}

		this.abort({
			$message,
			messageType,
			framed,
			errorToLog,
			cancel,
			operation,
		})
	}

	/**
	 * Convert the comment form input to wikitext.
	 *
	 * @param {CommentFormAction} action
	 * @returns {string}
	 * @throws {CdError}
	 */
	inputToCode(action) {
		const { code, isIndented } = CommentFormInputTransformer.inputToCode(
			this.getValues(),
			this.target,
			action,
		)

		/**
		 * Will the comment be indented (is a reply or an edited reply).
		 *
		 * This is mostly to tell if unconverted newlines will cause problems in the comment layout and
		 * prevent it. This value can change for a comment, e.g. when we fix the layout for it.
		 *
		 * @type {boolean|undefined}
		 */
		this.willCommentBeIndented = isIndented

		return code
	}

	/**
	 * Snapshot the form's inputs.
	 *
	 * @returns {CommentFormValues<Mode>}
	 */
	getValues() {
		return {
			mode: this.mode,
			comment: this.commentInput.getValue(),
			headline: this.headlineInput?.getValue(),
			omitSignature: Boolean(this.omitSignatureCheckbox?.isSelected()),
			delete: Boolean(this.deleteCheckbox?.isSelected()),
			newTopicOnTop: Boolean(this.newTopicOnTop),
			containerListType: this.containerListType,
			actualCommentLevel: this.actualCommentLevel,
			commentForm: this,
		}
	}

	/**
	 * Build the form's edit from a snapshot of its values and handle errors. Switch the form to the
	 * DiscussionTools API if the edit goes through it.
	 *
	 * @param {'submit'|'viewChanges'} action
	 * @param {import('./CommentFormOperation').default} operation Operation the form is undergoing.
	 * @returns {Promise<import('./buildEdit').Edit | undefined>}
	 * @private
	 */
	async buildEditHandlingErrors(action, operation) {
		let edit
		try {
			edit = await buildEdit(this.getValues(), this.target, action)
		} catch (error) {
			this.handleError({ error, operation })

			return
		}

		if (edit.api === 'discussiontoolsedit') {
			this.setApi('discussiontoolsedit')
		} else {
			this.willCommentBeIndented = edit.isIndented
		}

		return edit
	}

	/**
	 * Check if the form is being submitted right now.
	 *
	 * @returns {boolean}
	 */
	isBeingSubmitted() {
		return Boolean(this.operations.filterByType('submit').length)
	}

	/**
	 * Check if the content of the form is being loaded right now.
	 *
	 * @returns {boolean}
	 */
	isContentBeingLoaded() {
		return Boolean(this.operations.filterByType('load').length)
	}

	/**
	 * Update the preview area with the content of the preview.
	 *
	 * @param {string} html
	 * @private
	 */
	updatePreview(html) {
		this.$previewArea
			.html(html)
			.prepend(
				$('<div>').addClass('cd-commentForm-previewArea-label').text(cd.s('cf-block-preview')),
			)
			.cdAddCloseButton()
			.toggleClass('cd-commentForm-previewArea-indentedComment', this.willCommentBeIndented)

		/**
		 * A comment preview has been rendered.
		 *
		 * @event previewReady
		 * @param {JQuery} $previewArea {@link CommentForm#$previewArea} object.
		 * @param {object} cd {@link convenientDiscussions} object.
		 */
		mw.hook('convenientDiscussions.previewReady').fire(this.$previewArea, cd)

		mw.hook('wikipage.content').fire(this.$previewArea)
	}

	/**
	 * Check whether the comment has a sign code but does not end with it.
	 *
	 * @param {string} commentInputValue
	 * @returns {boolean}
	 * @private
	 */
	hasSignCodeNotAtEnd(commentInputValue) {
		return new RegExp(cd.g.signCode + String.raw`\s*\S[^]*$`).test(commentInputValue)
	}

	/**
	 * Preview the comment.
	 *
	 * @param {boolean} [isAuto] Preview is initiated automatically (if the user has the
	 *   `autopreview` setting set to `true`).
	 * @param {import('./CommentFormOperation').default} [operation] Operation object when the
	 *   function is called from within itself, being delayed.
	 * @fires previewReady
	 */
	// eslint-disable-next-line @typescript-eslint/no-useless-default-assignment
	async preview(isAuto = true, operation = undefined) {
		if (
			this.isContentBeingLoaded() ||
			(!cd.settings.get('autopreview') && (isAuto || this.isBeingSubmitted()))
		) {
			operation?.close()

			return
		}

		operation ??= this.operations.add('preview', { isAuto })

		if (isAuto) {
			// Throttle preview requests. TODO: move to OO.ui.throttle?
			const lastPreviewTimestamp = this.lastPreviewTimestamp
			if (lastPreviewTimestamp) {
				const isTooEarly = Date.now() - lastPreviewTimestamp < 1000
				if (isTooEarly || this.operations.filterByType('preview').some((op) => op !== operation)) {
					if (this.previewTimeout) {
						operation.close()
					} else {
						operation.suspend()
						this.previewTimeout = setTimeout(
							() => {
								this.previewTimeout = undefined
								this.preview(true, operation)
							},
							isTooEarly ? 1000 - (Date.now() - lastPreviewTimestamp) : 100,
						)
					}

					return
				}
			}

			operation.resume()
			this.lastPreviewTimestamp = Date.now()
		}

		if (operation.closeIfConflicted()) return

		/*
		 * This condition can be met:
		 * - when restoring the form from a session backup;
		 * - when the target comment has not been loaded yet, possibly because of an error when tried to
		 *   (if the mode is 'edit' and the comment has not been loaded, this method would halt after
		 *   looking for an unclosed 'load' operation above).
		 */
		if (
			!this.isMode('addSection') &&
			!this.target.source &&
			this.apiName !== 'discussiontoolsedit'
		) {
			await this.checkCode(operation)
			if (operation.isClosed()) return
		}

		const commentInputValue = this.commentInput.getValue()

		let html
		let parsedSummary
		try {
			// Use DiscussionTools API for hard-to-locate and transcluded comments in reply mode
			if (this.apiName === 'discussiontoolsedit') {
				const text = this.commentInput.getValue()
				html = text
					? await getDtPreview(text, {
							page: /** @type {Comment} */ (this.target).getSourcePage().name,
						})
					: ''
				this.willCommentBeIndented = true
			} else {
				;({ html, parsedSummary } = await parseCode(this.inputToCode('preview'), {
					title: this.getTargetPage().name,
					summary: buildEditSummary({ text: this.summaryInput.getValue() }),
				}))
			}
		} catch (error) {
			this.handleError({
				error,
				message: error instanceof CdError ? cd.sParse('cf-error-preview') : undefined,
				operation,
			})

			return
		}

		if (operation.closeIfConflicted()) return

		if (
			(isAuto &&
				// In case of an empty comment input, we in fact make this request for the sake of parsing
				// the summary if there is a need. Alternatively, the user could click the "Preview"
				// button.
				!commentInputValue.trim() &&
				!this.headlineInput?.getValue().trim()) ||
			this.deleteCheckbox?.isSelected()
		) {
			this.$previewArea.empty()
		} else {
			this.updatePreview(html)
		}

		// Workaround to omit the signature when templates containing a signature, like
		// https://en.wikipedia.org/wiki/Template:Requested_move, are substituted.
		if (this.omitSignatureCheckbox && !this.omitSignatureCheckboxAltered) {
			if (this.substRegexp.test(commentInputValue) || this.hasSignCodeNotAtEnd(commentInputValue)) {
				const signatureText = this.$previewArea.find('.cd-commentForm-signature').text()
				const previewText = this.$previewArea.text()
				if (
					signatureText &&
					previewText.indexOf(signatureText) !== previewText.lastIndexOf(signatureText)
				) {
					this.omitSignatureCheckbox.setSelected(true)
				}
			} else {
				this.omitSignatureCheckbox.setSelected(false)
			}
		}

		this.$summaryPreview.empty()
		if (parsedSummary) {
			this.$summaryPreview.append(
				document.createTextNode(cd.sParse('cf-summary-preview')),
				document.createTextNode(cd.mws('colon-separator')),
				$('<span>').addClass('comment').html(parsedSummary),
			)
		}

		if (cd.settings.get('autopreview') && this.previewButton.$element.is(':visible')) {
			this.previewButton.toggle(false)
			this.viewChangesButton.toggle(true)
		}

		operation.close()

		if (!isAuto) {
			this.$previewArea.cdScrollIntoView('bottom')
			this.commentInput.focus()
		}
	}

	/**
	 * View changes in the page code after submitting the form.
	 */
	async viewChanges() {
		if (this.isBeingSubmitted() || this.apiName === 'discussiontoolsedit') return

		const operation = this.operations.add('viewChanges')

		const edit = await this.buildEditHandlingErrors('viewChanges', operation)
		if (!edit) return

		if (edit.api === 'discussiontoolsedit') {
			operation.close()

			return
		}

		mw.loader.load('mediawiki.diff.styles')

		let response
		try {
			const options = /** @type {import('types-mediawiki/api_params').ApiComparePagesParams} */ ({
				'action': 'compare',
				'totitle': this.getTargetPage().name,
				'toslots': 'main',
				'totext-main': edit.params.text,
				'topst': true,
				'prop': 'diff',
				...cd.g.apiErrorFormatHtml,
			})

			if ('code' in edit.diffBase) {
				options.fromslots = 'main'
				options['fromtext-main'] = edit.diffBase.code
			} else {
				options.fromrev = edit.diffBase.revisionId
			}

			response = /** @type {import('./utils-api').APIResponseCompare} */ (
				await cd
					.getApi()
					.post(/** @type {import('types-mediawiki/api_params').UnknownApiParams} */ (options), {
						// Beneficial when sending long unicode texts, which is what we do here.
						contentType: 'multipart/form-data',
					})
					.catch(handleApiReject)
			)
		} catch (error) {
			this.handleError({
				error,
				message: error instanceof CdError ? cd.sParse('cf-error-viewchanges') : undefined,
				operation,
			})

			return
		}

		if (operation.closeIfConflicted()) return

		const html = response.compare.body
		if (html) {
			this.$previewArea
				.html(wrapDiffBody(html))
				.prepend(
					$('<div>')
						.addClass('cd-commentForm-previewArea-label')
						.text(cd.s('cf-block-viewchanges')),
				)
				.cdAddCloseButton()
		} else {
			this.$previewArea.empty()
			this.showMessage(cd.sParse('cf-notice-nochanges'))
		}

		if (cd.settings.get('autopreview')) {
			this.viewChangesButton.toggle(false)
			this.previewButton.toggle(true)
		}

		operation.close()

		this.$previewArea.cdScrollIntoView('bottom')
		this.commentInput.focus()
	}

	/**
	 * Remove references to the form and reload the page.
	 *
	 * @param {import('./BootProcess').PassedData} [bootData] Data to pass to the boot process.
	 * @param {import('./CommentFormOperation').default} [operation] Submit operation.
	 */
	async reloadPage(bootData, operation) {
		// Careful with this: there should be no `await`s between this place and
		// controller.rebootPage(). Otherwise, there will be a time gap where the form is unregistered
		// but the page is still not considered booting. This e.g. may confuse another form if it's
		// submitted in that time gap - it won't understand another form is being submitted right now,
		// and no error will be shown.
		this.unregister()

		if (!cd.page.exists()) {
			const url = new URL(location.href)
			url.searchParams.delete('cdaddtopic')
			url.searchParams.delete('section')
			url.searchParams.delete('action')
			if (bootData?.commentIds?.[0]) {
				url.hash = bootData.commentIds[0]
			}
			location.href = url.toString()
			if (location.pathname + location.search === url.pathname + url.search) {
				location.reload()
			}

			return
		}

		try {
			await controller.rebootPage(bootData)
		} catch (error) {
			this.handleError({
				error,
				message: error instanceof CdError ? cd.sParse('error-reloadpage-saved') : undefined,
				cancel: true,
				operation,
			})

			return
		}

		this.teardown()
	}

	/**
	 * Check the form content for several conditions before submitting the form. Ask the user to
	 * confirm submitting if one of the conditions is met.
	 *
	 * @param {object} options
	 * @param {boolean} options.doDelete
	 * @returns {boolean}
	 * @private
	 */
	runChecks({ doDelete }) {
		const checks = [
			{
				condition:
					!doDelete &&
					this.headlineInput?.getValue() === '' &&
					!this.substStartsWithRegexp.test(this.commentInput.getValue()) &&
					!this.hasSignCodeNotAtEnd(this.commentInput.getValue()),
				confirmation: () => {
					const ending =
						this.headlineInputPlaceholder === cd.s('cf-headline-topic') ? 'topic' : 'subsection'

					return confirm(
						cd.s(`cf-confirm-noheadline-${ending}`) + ' ' + cd.s('cf-confirm-noheadline-question'),
					)
				},
			},
			{
				condition:
					!doDelete &&
					!this.commentInput.getValue().trim() &&
					!cd.config.dontConfirmEmptyCommentPages.some((regexp) => cd.page.name.match(regexp)),
				confirmation: () => confirm(cd.s('cf-confirm-empty')),
			},
			{
				condition:
					!doDelete && this.commentInput.getValue().trim().length > cd.config.longCommentThreshold,
				confirmation: () =>
					confirm(cd.s('cf-confirm-long', String(cd.config.longCommentThreshold))),
			},
			{
				condition:
					!doDelete &&
					/^==[^=]/m.test(this.commentInput.getValue()) &&
					!this.isMode('edit') &&
					!this.preloadConfig.commentTemplate,
				confirmation: () => confirm(cd.s('cf-confirm-secondlevelheading')),
			},
			{
				condition: doDelete,
				confirmation: () => confirm(cd.s('cf-confirm-delete')),
			},
		]

		for (const check of checks) {
			if (check.condition && !check.confirmation()) {
				this.commentInput.focus()

				return false
			}
		}

		return true
	}

	/**
	 * Submit a reply using the DiscussionTools API when the target comment cannot be found using
	 * standard means.
	 *
	 * @param {import('./buildEdit').DtApiEdit['params']} params The edit's content parameters.
	 * @param {import('./CommentFormOperation').default} operation Operation the form is undergoing.
	 * @returns {Promise<boolean>}
	 * @private
	 */
	async submitViaDt(params, operation) {
		try {
			const response =
				/** @type {{ discussiontoolsedit: { result: string, edit?: { captcha?: any } } }} */ (
					await cd
						.getApi()
						.postWithEditToken(
							cd.getApi().assertCurrentUser({
								action: 'discussiontoolsedit',
								...params,
								autosubscribe: this.subscribeCheckbox?.isSelected() ? 'yes' : 'no',
								summary: buildEditSummary({ text: this.summaryInput.getValue() }),
								...(await this.getCaptchaSubmitParams()),
								useskin: cd.g.skin,
								tags: (cd.user.isRegistered() && cd.config.tagName) || undefined,
								dttags: ['discussiontools-reply'],
								...cd.g.apiErrorFormatHtml,
							}),
						)
						.catch(handleApiReject)
				)

			if (response.discussiontoolsedit.result !== 'success') {
				if (response.discussiontoolsedit.edit?.captcha) {
					throw new CdError({
						type: 'api',
						code: 'captcha',
						apiResponse: response,
					})
				}

				throw new CdError({
					type: 'response',
					message: cd.sParse('cf-error-couldntedit-dt'),
					details: { error: response.discussiontoolsedit },
				})
			}

			return true
		} catch (error) {
			if (
				error instanceof CdError &&
				error.isServerDefinedApiError() &&
				error.getCode() === 'captcha'
			) {
				await this.handleSubmitCaptchaError(
					/** @type {{ discussiontoolsedit: { edit: { captcha: mw.libs.confirmEdit.CaptchaData } } }} */ (
						error.getApiResponse()
					).discussiontoolsedit.edit.captcha,
					error,
					operation,
				)

				return false
			}

			await this.resetCaptchaOnSubmitError(error)

			if (error instanceof CdError) {
				if (error.isServerDefinedApiError()) {
					switch (error.getCode()) {
						case 'missingtitle': {
							error.setMessage(cd.sParse('error-pagedeleted'))
							break
						}

						default: {
							const message = error.getHtml()
							if (message.includes('<table') || message.includes('<div')) {
								error.set$message($(message))
							} else {
								error.setMessage(message)
							}
						}
					}
				}

				/** @type {string | undefined} */
				const message = error.getMessage()

				this.handleError({
					error,
					message:
						error.getType() === 'network'
							? cd.sParse('cf-error-couldntedit') +
								cd.mws('word-separator') +
								cd.sParse('error-network')
							: message,
					operation,
				})
			} else {
				this.handleError({ error, operation })
			}
		}

		return false
	}

	/**
	 * Get captcha parameters to include in an edit API request, executing hCaptcha if needed.
	 *
	 * @returns {Promise<Partial<mw.libs.confirmEdit.CaptchaSubmissionData>>}
	 * @private
	 */
	async getCaptchaSubmitParams() {
		await this.initialCaptchaSetupPromise

		if (!this.captchaMessage?.$element[0].isConnected) {
			if (this.captchaMessage) this.clearCaptcha()

			return {}
		}

		if (this.captchaInput) {
			return {
				captchaid: this.captchaInput.getCaptchaId(),
				captchaword: this.captchaInput.getCaptchaWord(),
			}
		}

		if (this.captchaWidget) {
			try {
				await this.captchaRenderPromise

				return await this.captchaWidget.getCaptchaDataForSubmission()
			} catch (error) {
				// Re-render hCaptcha after a failed execution (e.g. closed/expired challenge), as
				// reusing the same widget via reset() + execute() can hang (T425929).
				if (this.captchaWidget.captchaRendered && this.captchaWidget.config.type === 'hcaptcha') {
					this.renderCaptchaWidget()
				} else {
					this.clearCaptcha()
				}

				throw new CdError({
					type: 'ui',
					message: error instanceof Error ? error.message : String(error),
					details: { isCaptchaExecutionError: true },
				})
			}
		}

		return {}
	}

	/**
	 * Update the active `CaptchaWidget` after a failed request, handling pre-1.47 ConfirmEdit
	 * compatibility.
	 *
	 * @param {mw.libs.confirmEdit.CaptchaData} [captchaData]
	 * @returns {Promise<boolean>} Whether ConfirmEdit recommends automatically resubmitting.
	 * @private
	 */
	updateCaptchaWidgetForFailure(captchaData) {
		if (!this.captchaWidget) return Promise.resolve(false)

		if (this.captchaWidget.updateForFailure) {
			return this.captchaWidget.updateForFailure(captchaData)
		}

		return captchaData
			? this.captchaWidget.updateForCaptchaFailure(captchaData).then(() => false)
			: Promise.resolve(false)
	}

	/**
	 * Remove the captcha message and discard its widget state.
	 *
	 * @private
	 */
	clearCaptcha() {
		this.hideMessage('captcha')
		delete this.captchaInput
		delete this.captchaWidget
		delete this.captchaMessage
		delete this.captchaRenderPromise
	}

	/**
	 * Attach Enter-to-submit handling and focus to the captcha widget's text input field, if any.
	 *
	 * @private
	 */
	setupCaptchaInputField() {
		const captchaInputField = this.captchaWidget?.getInputField()
		if (captchaInputField) {
			// Save when pressing 'Enter' in captcha field as it is single line.
			const $captchaInputElement = $(captchaInputField).find('input')
			$captchaInputElement.off('keydown.cdCaptcha').on('keydown.cdCaptcha', (e) => {
				if (e.which === OO.ui.Keys.ENTER) {
					this.submit()
				}
			})

			$captchaInputElement.trigger('focus')
		}
	}

	/**
	 * Render `this.captchaWidget` into its mounted container and track its render promise.
	 *
	 * @param {mw.libs.confirmEdit.CaptchaData} [captchaData] Data for a newly created widget.
	 * @private
	 */
	renderCaptchaWidget(captchaData) {
		if (!this.captchaWidget) return

		const widget = this.captchaWidget
		const renderPromise = (async () => {
			if (captchaData) await this.updateCaptchaWidgetForFailure(captchaData)
			if (this.captchaWidget !== widget || !this.captchaMessage?.$element[0].isConnected) return

			await widget.renderCaptcha()
			if (this.captchaWidget !== widget || this.torndown) return

			this.captchaMessage.$element.show()
			this.setupCaptchaInputField()
		})()
		this.captchaRenderPromise = renderPromise

		renderPromise.catch((/** @type {unknown} */ error) => {
			if (this.captchaWidget !== widget || this.torndown || this.isBeingSubmitted()) return

			this.clearCaptcha()
			this.handleError({
				error: new CdError({
					type: 'ui',
					message: error instanceof Error ? error.message : String(error),
				}),
			})
		})
	}

	/**
	 * Handle a `captcha` API error during form submission.
	 *
	 * @param {mw.libs.confirmEdit.CaptchaData} captchaData Captcha data from the API response.
	 * @param {CdError} error Error object representing the captcha response.
	 * @param {import('./CommentFormOperation').default} operation Operation the form is undergoing.
	 * @private
	 */
	async handleSubmitCaptchaError(captchaData, error, operation) {
		if (!('confirmEdit' in mw.libs)) {
			this.handleError({ error, operation })

			return
		}

		if (this.captchaWidget && this.captchaMessage?.$element[0].isConnected) {
			let shouldResubmit
			try {
				shouldResubmit = await this.updateCaptchaWidgetForFailure(captchaData)
			} catch (updateError) {
				this.clearCaptcha()
				this.handleError({
					error: new CdError({
						type: 'ui',
						message: updateError instanceof Error ? updateError.message : String(updateError),
					}),
					operation,
				})

				return
			}

			operation.close()
			if (this.torndown || !this.registered) return

			this.$messageArea.cdScrollIntoView('top')
			this.setupCaptchaInputField()
			if (shouldResubmit) {
				this.submit(false)
			}

			return
		}

		const $message = this.setupCaptcha(captchaData)
		this.handleError({ error, $message, operation })
		if (this.captchaWidget) {
			this.renderCaptchaWidget(captchaData)
		} else {
			this.captchaInput?.focus()
		}
	}

	/**
	 * Reset captcha state after a non-captcha error during form submission.
	 *
	 * @param {unknown} error
	 * @private
	 */
	async resetCaptchaOnSubmitError(error) {
		if (!this.captchaMessage) return

		if (this.captchaInput || !this.captchaMessage.$element[0].isConnected) {
			this.clearCaptcha()

			return
		}

		if (!(error instanceof CdError && error.getDetails().isCaptchaExecutionError)) {
			try {
				await this.updateCaptchaWidgetForFailure()
			} catch {
				this.clearCaptcha()
			}
		}
	}

	/**
	 * Render hCaptcha before submission if ConfirmEdit requires it for this user.
	 *
	 * @private
	 */
	async setupInitialCaptcha() {
		if (!('confirmEdit' in mw.libs) || !('CaptchaWidget' in mw.libs.confirmEdit)) return

		const type = mw.libs.confirmEdit.CaptchaWidget.static.captchaNeededForEdit()
		if (type !== 'hcaptcha') return

		let rights = cd.user.getRights()
		if (!rights) {
			try {
				rights = await mw.user.getRights()
			} catch {
				return
			}
		}
		if (rights.includes('autoconfirmed') || this.torndown || !this.$messageArea[0].isConnected) return

		this.$messageArea.append(this.setupCaptcha(undefined, type).hide())
		this.renderCaptchaWidget()
	}

	/**
	 * Set up captcha widget and return a message widget.
	 *
	 * @param {mw.libs.confirmEdit.CaptchaData} [captchaData] Captcha data from the API response.
	 * @param {string} [type] Captcha type when rendering before submission.
	 * @returns {JQuery} Message widget element.
	 * @private
	 */
	setupCaptcha(captchaData, type) {
		if (this.captchaMessage) this.clearCaptcha()

		let $label
		if ('CaptchaWidget' in mw.libs.confirmEdit) {
			$label = $('<div>')
			this.captchaWidget = new mw.libs.confirmEdit.CaptchaWidget({
				container: $label[0],
				interfaceName: 'convenientDiscussions',
				type,
			})
		} else {
			this.captchaInput = new mw.libs.confirmEdit.CaptchaInputWidget(captchaData)
			this.captchaInput.on('enter', () => {
				this.submit()
			})
			$label = this.captchaInput.$element
		}

		this.captchaMessage = new OO.ui.MessageWidget({
			type: 'notice',
			label: $label,
			classes: ['cd-message', 'cd-message-captcha'],
		})

		return this.captchaMessage.$element
	}

	/**
	 * Send a post request to edit the page and handle errors.
	 *
	 * @param {import('./buildEdit').EditApiParams} params The edit's content parameters.
	 * @param {import('./CommentFormOperation').default} operation Operation the form is undergoing.
	 * @param {boolean} [suppressTag]
	 * @returns {Promise<string | undefined>}
	 * @private
	 */
	async editPage(params, operation, suppressTag = false) {
		let result
		try {
			const options = /** @type {import('types-mediawiki/api_params').ApiEditPageParams} */ ({
				...params,
				summary: buildEditSummary({ text: this.summaryInput.getValue() }),
				minor: this.minorCheckbox?.isSelected(),
				watchlist: this.watchCheckbox?.isSelected() ? 'watch' : 'unwatch',
				...(await this.getCaptchaSubmitParams()),
			})
			if (suppressTag) {
				options.tags = undefined
			}
			result = await this.getTargetPage().edit(options)
		} catch (error) {
			if (error instanceof CdError && error.getCode() === 'captcha') {
				await this.handleSubmitCaptchaError(
					/** @type {{ edit: { captcha: mw.libs.confirmEdit.CaptchaData } }} */ (
						error.getApiResponse()
					).edit.captcha,
					error,
					operation,
				)

				return
			}

			await this.resetCaptchaOnSubmitError(error)

			if (error instanceof CdError) {
				/** @type {'notice' | undefined} */
				let messageType
				const errorCode = error.getCode()
				/** @type {string | undefined} */
				const message = error.getMessage()
				if (errorCode === 'editconflict') {
					error.setMessage(
						// eslint-disable-next-line @typescript-eslint/restrict-plus-operands
						/** @type {string} */ (message) +
							cd.mws('word-separator') +
							cd.sParse('cf-notice-editconflict-retrying'),
					)
					messageType = 'notice'
				}

				this.handleError({
					error,
					message:
						error.getType() === 'network'
							? cd.sParse('cf-error-couldntedit') +
								cd.mws('word-separator') +
								cd.sParse('error-network')
							: message,
					messageType,
					operation,
				})

				if (errorCode === 'editconflict') {
					this.submit(false)
				}
				if (errorCode === 'tags-apply-blocked') {
					this.submit(false, true)
				}
			} else {
				this.handleError({ error, operation })
			}

			return
		}

		return result
	}

	/**
	 * Subscribe and unsubscribe from topics.
	 *
	 * @param {Date} editDate
	 * @param {string|undefined} commentCode
	 * @private
	 */
	updateSubscriptionStatus(editDate, commentCode) {
		if (!this.subscribeCheckbox) return

		if (this.subscribeCheckbox.isSelected()) {
			// Add the created section to the subscription list or change the headline for legacy
			// subscriptions.
			// FIXME: fix behavior for sections added with no headline (that are, in fact, comments
			// added to the preceding section)
			if (this.isMode('addSection')) {
				let rawHeadline = this.headlineInput?.getValue().trim()
				if (!rawHeadline && !this.isSectionOpeningCommentEdited()) {
					;[, rawHeadline] = /** @type {string} */ (commentCode).match(/^==(.*?)==[ \t]*$/m) || []
				}

				controller
					.getSubscriptionsInstance()
					.subscribe(
						sectionManager.generateDtSubscriptionId(cd.user.getName(), editDate),
						rawHeadline && removeWikiMarkup(rawHeadline),
						true,
					)
			} else {
				const section = this.targetSection?.getSectionSubscribedTo()
				if (section && !section.subscriptionState) {
					section.ensureSubscribeIdPresent(editDate)
					section.subscribe('silent')
				}
			}
		} else {
			const section = this.targetSection?.getSectionSubscribedTo()
			if (section?.subscriptionState) {
				section.ensureSubscribeIdPresent(editDate)
				section.unsubscribe('silent')
			}
		}
	}

	/**
	 * Generate a comment ID to jump to after the page is reloaded, taking possible collisions into
	 * account.
	 *
	 * @param {Date} date
	 * @returns {string}
	 * @private
	 */
	generateIdOfSubmittedComment(date) {
		// Timestamps on the page (and therefore anchors) have no seconds.
		// FIXME: don't modify the parameter
		date.setSeconds(0)

		const commentAboveCommentToBeAddedIndex =
			this.target.getCommentAboveCommentToBeAdded(this)?.index

		return /** @type {string} */ (
			Comment.generateId(
				date,
				cd.user.getName(),
				commentAboveCommentToBeAddedIndex
					? commentManager
							.getAll()
							.slice(0, commentAboveCommentToBeAddedIndex + 1)
							.filter(
								(comment) =>
									comment.author === cd.user && comment.date?.getTime() === date.getTime(),
							)
							.map((comment) => /** @type {string} */ (comment.id))
					: undefined,
			)
		)
	}

	/**
	 * Submit the form.
	 *
	 * @param {boolean} [clearMessages]
	 * @param {boolean} [suppressTag]
	 * @param {boolean} [isAutoSubmit]
	 */
	submit = async (clearMessages = true, suppressTag = false, isAutoSubmit = false) => {
		const doDelete = Boolean(this.deleteCheckbox?.isSelected())
		if (this.isBeingSubmitted() || this.isContentBeingLoaded()) {
			return
		}
		if (cd.loader.isPageOverlayOn()) {
			this.clearMessages()
			this.handleError({
				error: new CdError({
					type: 'ui',
					message: cd.sParse('cf-error-pagereloaded'),
				}),
			})

			return
		}

		if (!this.runChecks({ doDelete })) {
			if (isAutoSubmit) {
				this.cancel(false)
			}

			return
		}

		if (this.commentFormManager.getAll().some((commentForm) => commentForm.isBeingSubmitted())) {
			this.clearMessages()
			this.handleError({
				error: new CdError({
					type: 'ui',
					message: cd.sParse('cf-error-othersubmitted'),
				}),
			})

			return
		}

		const operation = this.operations.add('submit', undefined, clearMessages)

		// The edit goes through the edit API whenever the target is located, even when apiName is
		// 'discussiontoolsedit'.
		const edit = await this.buildEditHandlingErrors('submit', operation)
		if (!edit) return

		let editDate
		if (edit.api === 'discussiontoolsedit') {
			if (!(await this.submitViaDt(edit.params, operation))) return

			// FIXME: replace with the actual timestamp of the new comment. Can we obtain it? Or should we
			// just look at the newest own comment after the reload?
			editDate = new Date()
		} else {
			const editTimestamp = await this.editPage(edit.params, operation, suppressTag)

			// The operation is closed inside CommentForm#editPage().
			if (!editTimestamp) return

			editDate = new Date(editTimestamp)
			this.updateSubscriptionStatus(editDate, edit.commentCode)
		}

		// Here we use a trick where we pass, in bootData, the name of the section that was set to be
		// be watched/unwatched using a checkbox in a form just sent. The server doesn't manage to
		// update the value quickly enough, so it returns the old value, but we must display the new
		// one.
		const bootData = /** @type {import('./BootProcess').PassedData} */ ({
			submittedCommentForm: this,
			commentIds: doDelete
				? undefined
				: [this.isMode('edit') ? this.target.id : this.generateIdOfSubmittedComment(editDate)],
		})

		if (this.watchCheckbox) {
			cd.page.setWatchedState(this.watchCheckbox.isSelected())
		}

		// When the edit takes place on another page that is transcluded in the current one, we must
		// purge the current page, otherwise we may get an old version without the submitted comment.
		if (this.getTargetPage() !== cd.page) {
			await cd.page.purge()
		}

		// TODO: in `discussiontoolsedit` response, there is the new content (unless `nocontent` is
		// true), so we don't need to make a parse request in controller.rebootPage(). Reuse it.
		this.reloadPage(bootData, operation)
	}

	/**
	 * Ask for a confirmation to close the form if necessary.
	 *
	 * @returns {boolean}
	 */
	confirmClose() {
		return !this.isAltered() || confirm(cd.s('cf-confirm-close'))
	}

	/**
	 * Close the form, asking for confirmation if necessary, and scroll to the target comment if
	 * available.
	 *
	 * @param {boolean} [confirmClose] Whether to confirm form close.
	 */
	cancel(confirmClose = true) {
		// Why check for this.torndown: CodeMirror may emit an event of an Esc button press late
		if (cd.loader.isPageOverlayOn() || this.isBeingSubmitted() || this.torndown) return

		if (confirmClose && !this.confirmClose()) {
			this.commentInput.focus()

			return
		}

		this.teardown()
	}

	/**
	 * Remove the comment form elements and restore the page elements that were hidden. Remove
	 * properties of other objects related to the form. Close all form operations and remove all
	 * references to the form.
	 */
	teardown() {
		if (this.torndown) return

		this.unregister()
		this.commentInput.codeMirror?.destroy()
		this.operations.closeAll()

		if (this.$element[0].isConnected) {
			this.target.cleanUpCommentFormTraces(this.mode, this)
			this.$element.remove()
		}
		this.emit('teardown')
		this.torndown = true
	}

	/**
	 * Remove all outside references to the form and unload it from the session data thus making it
	 * not appear after a page reload. A form may be unregistered without being torn down (but not
	 * vice versa) - when it is submitted.
	 *
	 * @private
	 */
	unregister() {
		if (!this.registered) return

		CommentForm.unregisterOnTarget(this.target, this.mode)

		// Popups can be placed outside the form element, so they need to be torn down whenever the form
		// is unregistered (even if the form itself is not torn down).
		this.teardownInputPopups()

		this.terminateAutocomplete()

		cd.settings.off('set', this.onSettingsUpdate)

		this.registered = false
		this.emit('unregister')
	}

	/**
	 * Detach the comment form from the page when reloading the page and reset some properties.
	 */
	detach() {
		this.$element.detach()
		this.terminateAutocomplete()
		delete this.checkCodeRequest
	}

	/**
	 * Check if the form was altered. This means the values of the text fields (but not the state of
	 * checkboxes) are different from initial.
	 *
	 * @returns {boolean}
	 */
	isAltered() {
		// In case of the comment being edited some properties would be undefined if its code was not
		// located in the source.
		return Boolean(
			(this.originalComment !== undefined &&
				this.originalComment !== this.commentInput.getValue()) ||
			this.autoSummary !== this.summaryInput.getValue() ||
			(this.headlineInput &&
				this.originalHeadline !== undefined &&
				this.originalHeadline !== this.headlineInput.getValue()),
		)
	}

	/**
	 * Show or hide messages as a result of comparing the text to the data in a reaction object.
	 *
	 * @param {string} text Text to check for reactions to.
	 * @param {import('../config/default').Reaction} reaction Reaction object.
	 * @private
	 */
	reactToText(text, { regexp, checkFunc, message, type, name }) {
		if (regexp.test(text) && (typeof checkFunc !== 'function' || checkFunc(this))) {
			if (message) {
				this.showMessage(message, { type, name })
			}
		} else if (name) {
			this.hideMessage(name)
		}
	}

	/**
	 * _For internal use._ Update the automatic text for the edit summary.
	 *
	 * @param {boolean} [set] Whether to actually set the input value, or just save the auto
	 *   summary to a property (e.g. to later tell if it was altered).
	 * @param {boolean} [blockAutopreview] Whether to prevent making autopreview request in
	 *   order not to make two identical requests (for example, if the update is initiated by a change
	 *   in the comment – that change would initiate its own request).
	 */
	updateAutoSummary = (set = true, blockAutopreview = false) => {
		if (this.summaryAltered) return

		this.summaryAutopreviewBlocked = blockAutopreview

		let optionalText
		if (this.isMode('reply') || this.isMode('replyInSection')) {
			const commentText = this.commentInput
				.getValue()
				.trim()
				.replace(/\s+/g, ' ')

				// Pipe trick
				.replace(cd.g.pipeTrickRegexp, '$1$2$3')

				// Remove user links to prevent sending a double notification.
				.replace(/\[\[:?(?:([^|[\]<>\n]+)\|)?(.+?)\]\]/g, (s, wikilink, text) =>
					cd.g.userLinkRegexp.test(wikilink) ? text : s,
				)
			if (commentText && commentText.length <= cd.config.commentToSummaryLengthLimit) {
				optionalText = `: ${commentText} (-)`
			}
		} else if (this.isMode('addSubsection') && this.headlineInput) {
			const subsection = removeWikiMarkup(this.headlineInput.getValue())
			if (subsection) {
				optionalText = `: /* ${subsection} */`
			}
		}

		this.autoSummary = buildEditSummary({
			text: this.generateStaticSummaryText(this.targetWithOutdentedReplies),
			section:
				this.headlineInput && !this.isMode('addSubsection')
					? removeWikiMarkup(this.headlineInput.getValue())
					: this.target.getRelevantSection()?.headline,
			optionalText,
			addPostfix: false,
		})
		if (set) {
			this.summaryInput.setValue(this.autoSummary)
		}
	}

	/**
	 * _For internal use._ Generate the _static_ part of the automatic text for the edit summary,
	 * excluding the section headline.
	 *
	 * @param {Comment} [substituteTarget]
	 * @returns {string}
	 * @private
	 */
	generateStaticSummaryText(substituteTarget) {
		// FIXME: distribute this code across the classes of targets? Not sure this belongs here.
		if (this.isMode('reply') || substituteTarget) {
			const target = substituteTarget || /** @type {Comment} */ (this.target)
			if (target.isOpeningSection()) {
				return cd.s('es-reply')
			}

			target.maybeRequestAuthorGender(this.updateAutoSummary)

			return target.hasFlag('own')
				? cd.s('es-addition')
				: removeDoubleSpaces(cd.s('es-reply-to', target.author.getName(), target.author))
		} else if (this.isMode('edit')) {
			// Check if this is a layout fix edit
			if (this.layoutWasFixed) {
				this.target.maybeRequestAuthorGender(this.updateAutoSummary)
				const authorName = this.target.author.getName()

				return removeDoubleSpaces(
					cd.s(
						'es-fix-layout',
						this.target.author.isRegistered()
							? `[[${this.target.author.getNamespaceAlias()}:${authorName}|${authorName}]]`
							: authorName,
						this.target.author,
					),
				)
			}

			// The codes for generating "edit" and "delete" descriptions are equivalent, so we provide
			// an umbrella function.
			const editOrDeleteText = (/** @type {'edit'|'delete'} */ action) => {
				let subject
				/** @type {Comment} */
				let realTarget = this.target
				if (this.target.hasFlag('own')) {
					const targetParent = this.target.getParent()
					if (targetParent) {
						if (targetParent.level === 0) {
							subject = 'reply'
						} else {
							targetParent.maybeRequestAuthorGender(this.updateAutoSummary)
							subject = targetParent.hasFlag('own') ? 'addition' : 'reply-to'
							realTarget = targetParent
						}
					} else if (this.isTargetOpeningSection()) {
						subject = this.targetSection.getParent() ? 'subsection' : 'topic'
					} else {
						subject = 'comment'
					}
				} else if (this.isTargetOpeningSection()) {
					this.target.maybeRequestAuthorGender(this.updateAutoSummary)
					subject = this.targetSection.getParent() ? 'subsection-by' : 'topic-by'
				} else {
					this.target.maybeRequestAuthorGender(this.updateAutoSummary)
					subject = 'comment-by'
				}
				const authorName = realTarget.author.getName()

				return removeDoubleSpaces(
					cd.s(
						`es-${action}-${subject}`,
						subject.endsWith('-by') && realTarget.author.isRegistered()
							? `[[${realTarget.author.getNamespaceAlias()}:${authorName}|${authorName}]]`
							: authorName,
						realTarget.author,
					),
				)
			}

			return editOrDeleteText(this.deleteCheckbox?.isSelected() ? 'delete' : 'edit')
		} else if (this.isMode('replyInSection')) {
			return cd.s('es-reply')
		} else if (this.isMode('addSection')) {
			return this.preloadConfig.summary || cd.s('es-new-topic')
		}

		// if (this.isMode('addSubsection'))
		return cd.s('es-new-subsection')
	}

	/**
	 * Handle the delete checkbox change, setting form elements as disabled or enabled.
	 *
	 * @param {boolean} selected
	 */
	updateFormOnDeleteCheckboxChange(selected) {
		if (selected) {
			this.initialMinorCheckboxSelected = this.minorCheckbox?.isSelected()
			this.minorCheckbox?.setSelected(false)

			this.commentInput.setDisabled(true)
			this.headlineInput?.setDisabled(true)
			this.minorCheckbox?.setDisabled(true)
			this.omitSignatureCheckbox?.setDisabled(true)

			this.submitButtonLabelStandard = cd.s('cf-delete-button')
			this.submitButtonLabelShort = cd.s('cf-delete-button-short')
			this.submitButton
				.clearFlags()
				.setFlags(['destructive', 'primary'])
				.setLabel(
					this.$element.hasClass('cd-commentForm-short')
						? this.submitButtonLabelStandard
						: this.submitButtonLabelShort,
				)
		} else {
			this.minorCheckbox?.setSelected(/** @type {boolean} */ (this.initialMinorCheckboxSelected))

			this.commentInput.setDisabled(false)
			this.headlineInput?.setDisabled(false)
			this.minorCheckbox?.setDisabled(false)
			this.omitSignatureCheckbox?.setDisabled(false)

			this.submitButtonLabelStandard = cd.s('cf-save')
			this.submitButtonLabelShort = cd.s('cf-save-short')
			this.submitButton
				.clearFlags()
				.setFlags(['progressive', 'primary'])
				.setLabel(
					this.$element.hasClass('cd-commentForm-short')
						? this.submitButtonLabelStandard
						: this.submitButtonLabelShort,
				)
		}
	}

	/**
	 * Insert the contents of `cd.config.mentionCharacter` (usually `@`) into the comment input,
	 * activating the mention autocomplete menu. If user autocomplete is disabled, insert a link with
	 * the user namespace prefix.
	 *
	 * @param {boolean} mentionAddressee Don't show the autocomplete menu, just insert a mention of
	 *   the addressee to the beginning of the comment input.
	 */
	mention(mentionAddressee) {
		if (mentionAddressee && this.parentComment) {
			const range = this.commentInput.getRange()
			const text = this.getMentionText(this.parentComment.author.getName(), true)
			this.commentInput
				.selectRange(0)
				.insertContent(text)

				// Restore the selection
				.selectRange(range.from + text.length, range.to + text.length)

			return
		}

		const selections = this.commentInput.getSelectionRanges().map((range) => ({
			range,
			selection: this.commentInput.getSelection(range),
		}))

		if (
			selections.length &&
			selections.every(({ selection }) => this.isValidMentionSelection(selection))
		) {
			// TODO: wouldn't it be better to reuse this.encapsulateSelection() here? It has "native"
			// support of handling spaces at the ends, and the task seems similar.
			this.commentInput.replaceSelections(
				selections.map(({ range, selection }) => ({
					from: Math.min(range.from, range.to),
					to: Math.max(range.from, range.to),
					insert: selection.replace(
						/^(\s*)(.*?)(\s*)$/s,
						/** @type {ReplaceCallback} */ (_s, leading, core, trailing) =>
							leading + this.getMentionText(core) + trailing,
					),
				})),
			)

			return
		}

		let content = ''
		if (cd.settings.get('autocompleteTypes').includes('mentions')) {
			content = cd.config.mentionCharacter
		} else {
			// TODO
		}

		this.insertContentAfter(content)
	}

	/**
	 * Check if text selected in the comment input can be converted into a user mention.
	 *
	 * @param {string} selection
	 * @returns {boolean}
	 * @private
	 */
	isValidMentionSelection(selection) {
		const trimmed = selection.trim()

		return Boolean(
			trimmed &&
			// Valid username
			mw.Title.newFromText(trimmed) &&
			!trimmed.includes('/') &&
			trimmed.length <= 85,
		)
	}

	/**
	 * Get mention wikitext for a user name.
	 *
	 * @param {string} userName
	 * @param {boolean} [addColon] Add a colon after the mention.
	 * @returns {string}
	 * @private
	 */
	getMentionText(userName, addColon = false) {
		const insertion = MentionsAutocomplete.prototype.getInsertionFromEntry(userName, {
			alt: addColon,
		})

		return insertion.start + insertion.content + insertion.end
	}

	/**
	 * Quote the selected text.
	 *
	 * @param {boolean} allowEmptySelection Insert markup (with a placeholder text) even if the
	 *   selection is empty.
	 * @param {Comment} [comment] Quoted comment.
	 * @param {boolean} [mentionSource] Whether to mention the source of the quote (author, timestamp,
	 *   link), if available. This makes sense when quoting a comment other than the one you reply to.
	 */
	async quote(allowEmptySelection, comment, mentionSource) {
		if (this.commentInput.isPending()) return

		const { selection, isCommentInputSelection } = await this.getQuoteSelection(comment)

		// With just "Q" pressed, empty selection doesn't count.
		if (selection || allowEmptySelection) {
			this.insertQuote(selection, isCommentInputSelection, comment, mentionSource)
		}
	}

	/**
	 * Quote data dropped on a Quote button, converting its rich formatting to wikitext as
	 * {@link CommentForm#quote quoting} a selection on the page does.
	 *
	 * @param {DataTransfer} data Read synchronously, as the browser empties it once the `drop` event
	 *   is over.
	 * @param {Comment} comment Quoted comment.
	 */
	async quoteTransferredData(data, comment) {
		const html = data.getData('text/html')
		const text = CommentForm.getTransferredText(data)

		await this.buildPromise
		if (this.commentInput.isPending()) return

		const selection = (
			html
				? await this.commentInput.convertPasteToWikitext(
						cleanUpPasteDom(getElementFromPasteHtml(html), this.commentInput.$element[0]),
					)
				: text
		).trim()
		if (!selection) return

		this.insertQuote(selection, false, comment)
	}

	/**
	 * Insert quote markup around the text.
	 *
	 * @param {string} selection Quoted text.
	 * @param {boolean} isCommentInputSelection Whether the text is selected in the comment input
	 *   and stays there, getting wrapped in the markup.
	 * @param {Comment} [comment] Quoted comment.
	 * @param {boolean} [mentionSource] See {@link CommentForm#quote}.
	 * @private
	 */
	insertQuote(selection, isCommentInputSelection, comment, mentionSource) {
		// Reset the selection if the input is not focused to prevent losing text.
		if (!isCommentInputSelection) {
			const range = this.commentInput.getRange()
			if (range.from !== range.to) {
				this.commentInput.selectRange(range.to)
			}
		}

		const [pre, post] =
			typeof cd.config.quoteFormatting === 'function'
				? cd.config.quoteFormatting(
						comment && (mentionSource ?? comment !== this.parentComment)
							? {
									mentionSource: true,
									author: comment.author.getName(),
									timestamp: comment.timestamp,
									dtId: comment.dtId,
								}
							: {
									mentionSource: Boolean(
										selection.match(new RegExp(`<${cd.g.pniePattern}\\b|(^|\n)[:*#;]`, 'i')),
									),
								},
					)
				: cd.config.quoteFormatting

		const selectionTransform = pre.includes('{{')
			? (/** @type {string} */ selectedText) => escapePipesOutsideLinks(selectedText.trim())
			: (/** @type {string} */ selectedText) => selectedText.trim()

		this.encapsulateSelection({
			pre,
			peri: cd.s('cf-quote-placeholder'),
			post,
			selection: isCommentInputSelection ? undefined : selectionTransform(selection),
			selectionTransform: isCommentInputSelection ? selectionTransform : undefined,
			ownline: true,
		})
	}

	/**
	 * Get text selected for quoting, either in the comment input or elsewhere on the page.
	 *
	 * @param {Comment} [comment] Quoted comment.
	 * @returns {Promise<{selection: string, isCommentInputSelection: boolean}>}
	 * @private
	 */
	async getQuoteSelection(comment) {
		let selection
		const isCommentInputSelection = this.commentInput.isFocused()

		if (isCommentInputSelection) {
			// This is AI-generated, and I don't think this does anything. Do we ever need multiple
			// selections joined by a newline?
			selection = this.commentInput.getSelections()
		} else if (isInputFocused()) {
			const activeElement = /** @type {HTMLElement} */ (document.activeElement)
			if (
				activeElement instanceof HTMLInputElement ||
				activeElement instanceof HTMLTextAreaElement
			) {
				const selectionStart = activeElement.selectionStart
				if (selectionStart !== null) {
					selection = activeElement.value.substring(
						selectionStart,
						/** @type {number} */ (activeElement.selectionEnd),
					)
				}
			} else {
				// `contenteditable` element or any other selection on the page
				selection = window.getSelection().toString()
			}
		}

		comment?.fixSelection()
		if (!isInputFocused() || selection === undefined) {
			selection = await this.commentInput.getWikitextFromSelection()
		}

		return {
			selection: selection.trim(),
			isCommentInputSelection,
		}
	}

	/**
	 * Insert markup for a comment or section link.
	 */
	insertCommentLink() {
		const selection = this.commentInput.getSelection()
		if (selection && (commentManager.getByAnyId(selection) || isExistentAnchor(selection, true))) {
			// Valid ID

			this.commentInput.insertContent(`[[#${selection}]]`)

			return
		}

		this.insertContentAfter('[[#')
	}

	/**
	 * Insert some content after the caret, making sure it's separated with a space and the selected
	 * text is not removed.
	 *
	 * @param {string} content
	 * @private
	 */
	insertContentAfter(content) {
		const value = this.commentInput.getValue()

		this.commentInput.replaceSelections(
			this.commentInput.getSelectionRanges().map(({ from, to }) => {
				const rangeEnd = Math.max(from, to)

				return {
					from: rangeEnd,
					to: rangeEnd,
					insert:
						rangeEnd && !/\s/.test(value.slice(rangeEnd - 1, rangeEnd)) ? ` ${content}` : content,
				}
			}),
		)

		// Trigger the autocomplete menu
		this.commentInput.getEditableElement()[0].dispatchEvent(
			new Event('input', {
				bubbles: true,
				cancelable: true,
			}),
		)
	}

	/**
	 * Wrap the selected text in the comment input with other text, optionally falling back to the
	 * provided value if no text is selected.
	 *
	 * @param {object} options
	 * @param {string} [options.pre] Text to insert before the caret/selection.
	 * @param {string} [options.peri] Fallback value used instead of a selection and selected
	 *   afterwards.
	 * @param {string} [options.post] Text to insert after the caret/selection.
	 * @param {boolean} [options.replace] If there is a selection, replace it with `pre`, `peri`,
	 *   `post` instead of leaving it alone.
	 * @param {string} [options.selection] Selected text. Use if the selection is outside of the
	 *   input.
	 * @param {(selection: string) => string} [options.selectionTransform] Function to modify each
	 *   selection before wrapping.
	 * @param {boolean} [options.ownline] Put the inserted text on a line of its own.
	 */
	encapsulateSelection(options) {
		const value = this.commentInput.getValue()
		this.commentInput.replaceSelections(
			(options.selection === undefined
				? this.commentInput.getSelectionRanges()
				: [this.commentInput.getRange()]
			).map((range) => this.prepareEncapsulationReplacement(range, value, options)),
		)
	}

	/**
	 * Prepare a replacement object for a selection range when encapsulating it.
	 *
	 * @param {import('./TextInputWidgetMixin').SelectionRange} range Selection range.
	 * @param {string} value Current input value.
	 * @param {object} options Options.
	 * @param {string} [options.pre] Text to insert before the caret/selection.
	 * @param {string} [options.peri] Fallback value used instead of a selection and selected
	 *   afterwards.
	 * @param {string} [options.post] Text to insert after the caret/selection.
	 * @param {boolean} [options.replace] If there is a selection, replace it with `pre`, `peri`,
	 *   `post` instead of leaving it alone.
	 * @param {string} [options.selection] Selected text. Use if the selection is outside of the
	 *   input.
	 * @param {(selection: string) => string} [options.selectionTransform] Function to modify each
	 *   selection before wrapping.
	 * @param {boolean} [options.ownline] Put the inserted text on a line of its own.
	 * @returns {import('./TextInputWidgetMixin').TextReplacement}
	 * @private
	 */
	prepareEncapsulationReplacement(
		range,
		value,
		{
			pre = '',
			peri = '',
			post = '',
			selection: selectionParam,
			selectionTransform,
			replace = false,
			ownline = false,
		},
	) {
		const selectionStartIndex = Math.min(range.from, range.to)
		const selectionEndIndex = Math.max(range.from, range.to)

		let selection = selectionParam
		if (selection === undefined && !replace) {
			selection = value.substring(selectionStartIndex, selectionEndIndex)
		}
		selection ??= ''
		selection = selectionTransform?.(selection) ?? selection

		const middleText = selection || peri
		const leadingNewline =
			ownline &&
			!/(^|\n)$/.test(value.slice(0, selectionStartIndex)) &&
			!middleText.startsWith('\n')
				? '\n'
				: ''
		const trailingNewline =
			ownline && !value.slice(selectionEndIndex).startsWith('\n') && !post.endsWith('\n')
				? '\n'
				: ''

		// Wrap the text, moving the leading and trailing spaces to the sides of the resulting text.
		const [leadingSpace] = /** @type {RegExpMatchArray} */ (selection.match(/^ */))
		const [trailingSpace] = /** @type {RegExpMatchArray} */ (selection.match(/ *$/))

		return {
			from: selectionStartIndex,
			to: selectionEndIndex,
			insert:
				leadingNewline +
				leadingSpace +
				pre +
				middleText.slice(leadingSpace.length, middleText.length - trailingSpace.length) +
				post +
				trailingSpace +
				trailingNewline,
			selection: selection
				? undefined
				: {
						from: leadingNewline.length + leadingSpace.length + pre.length,
						to: leadingNewline.length + leadingSpace.length + pre.length + middleText.length,
					},
		}
	}

	/**
	 * Get the form mode.
	 *
	 * @returns {Mode}
	 */
	getMode() {
		return this.mode
	}

	/**
	 * Get the configuration to preload data into the form.
	 *
	 * @returns {PreloadConfig}
	 */
	getPreloadConfig() {
		return this.preloadConfig
	}

	/**
	 * Get whether the form will add a topic on top.
	 *
	 * @returns {boolean|undefined}
	 */
	isNewTopicOnTop() {
		return this.newTopicOnTop
	}

	/**
	 * Get the headline at the time of the form creation.
	 *
	 * @returns {string | undefined}
	 */
	getOriginalHeadline() {
		return this.originalHeadline
	}

	/**
	 * Get the comment text at the time of the form creation.
	 *
	 * @returns {string | undefined}
	 */
	getOriginalComment() {
		return this.originalComment
	}

	/**
	 * Check whether the summary was altered by the user.
	 *
	 * @returns {boolean}
	 */
	isSummaryAltered() {
		return this.summaryAltered
	}

	/**
	 * Check whether the omit signature checkbox was altered by the user.
	 *
	 * @returns {boolean}
	 */
	isOmitSignatureCheckboxAltered() {
		return this.omitSignatureCheckboxAltered
	}

	/**
	 * Get the date when the form was focused last time.
	 *
	 * @returns {Date|undefined}
	 */
	getLastFocused() {
		return this.lastFocused
	}

	/**
	 * Get the {@link CommentForm#target target} object of the form.
	 *
	 * @returns {TypedTarget<Mode>}
	 */
	getTarget() {
		return this.target
	}

	/**
	 * Check whether the form's {@link CommentForm#target target} is a comment.
	 *
	 * @returns {this is CommentForm<'reply' | 'edit'>}
	 */
	isCommentTarget() {
		return ['reply', 'edit'].includes(this.mode)
	}

	/**
	 * Check whether the form's {@link CommentForm#target target} is a section.
	 *
	 * @returns {this is CommentForm<'replyInSection' | 'addSubsection'>}
	 */
	isSectionTarget() {
		return ['replyInSection', 'addSubsection'].includes(this.mode)
	}

	/**
	 * Check whether the form's {@link CommentForm#target target} is a page.
	 *
	 * @returns {this is CommentForm<'addSection'>}
	 */
	isPageTarget() {
		return ['addSection'].includes(this.mode)
	}

	/**
	 * Get the target comment if it has outdented replies and the reply is therefore to the section.
	 *
	 * @returns {Comment | undefined}
	 */
	getTargetWithOutdentedReplies() {
		return this.targetWithOutdentedReplies
	}

	/**
	 * Get the {@link CommentForm#parentComment parent comment} object of the form. This is the
	 * comment the user replies to, if any. If the user replies to a section, this is the comment
	 * opening the section.
	 *
	 * @returns {Comment | undefined}
	 */
	getParentComment() {
		return this.parentComment
	}

	/**
	 * Get the name of the tag of the list that this form is an item of.
	 *
	 * @returns {ListType | undefined}
	 */
	getContainerListType() {
		return this.containerListType
	}

	/**
	 * Restore the form from data.
	 *
	 * @returns {RescueData|undefined}
	 */
	restore() {
		const newSelf = this.target.findNewSelf()
		if (newSelf?.isActionable() && (newSelf.TYPE !== 'comment' || !newSelf.hasFlag('deleted'))) {
			try {
				const addingMethod = /** @type {CommentFormAddingMethod} */ (
					newSelf[/** @type {keyof typeof newSelf} */ (newSelf.getCommentFormMethodName(this.mode))]
				).bind(newSelf)
				addingMethod(undefined, this)
			} catch (error) {
				cd.debug.logWarn(error)

				return this.rescue()
			}
		} else {
			return this.rescue()
		}
	}

	/**
	 * @typedef {object} RescueData
	 * @property {string} [headline]
	 * @property {string} comment
	 * @property {string} summary
	 */

	/**
	 * Return the key contents of the form, to be printed to the user in a popup so that they may have
	 * a chance to copy it and not lose.
	 *
	 * @returns {RescueData}
	 */
	rescue() {
		this.teardown()

		return {
			headline: this.headlineInput?.getValue(),
			comment: this.commentInput.getValue(),
			summary: this.summaryInput.getValue(),
		}
	}

	/**
	 * Scroll to the comment form and focus the comment input.
	 * {@link Comment#expandAllThreadsDownTo Expand all threads} that this form is inside.
	 */
	goTo() {
		this.target.getCommentFormTargetComment()?.expandAllThreadsDownTo()
		this.$element.cdScrollIntoView('center')
		this.commentInput.focus()
	}

	/**
	 * Show an onboarding popup that informs the user they can open multiple comment forms at once.
	 *
	 * @private
	 */
	onboardToMultipleForms() {
		if (
			cd.settings.get('manyForms-onboarded') ||
			!cd.user.isRegistered() ||
			// This form will be the second
			this.commentFormManager.getCount() !== 1 ||
			// Left column hidden in Timeless
			(cd.g.skin === 'timeless' && window.innerWidth < 1100) ||
			(cd.g.skin === 'vector-2022' && window.innerWidth < 1000)
		) {
			return
		}

		const button = new OO.ui.ButtonWidget({
			label: cd.s('educationpopup-dismiss'),
			flags: ['progressive', 'primary'],
		})
		button.on('click', () => {
			const manyFormsPopupTyped = /** @type {OO.ui.PopupWidget} */ (this.manyFormsPopup)
			manyFormsPopupTyped.toggle(false)
		})
		this.manyFormsPopup = new OO.ui.PopupWidget({
			icon: 'lightbulb',
			label: cd.s('popup-manyForms-title'),
			$content: mergeJquery(
				$('<p>').text(cd.s('popup-manyForms-text')),
				$('<p>').append(button.$element),
			),
			head: true,
			$floatableContainer: this.commentInput.$element,

			// Not $root - add section form is outside it. Not $content either - it's the same as $root on
			// 404 pages.
			$container: controller.$root.parent(),

			position: $('#vector-main-menu-pinned-container, #vector-toc-pinned-container').is(':visible')
				? 'before'
				: 'below',
			padded: true,
			classes: ['cd-popup-onboarding'],
		})
		$(document.body).append(this.manyFormsPopup.$element)
		this.manyFormsPopup.toggle(true)
		this.manyFormsPopup.on('closing', () => {
			cd.settings.saveSettingOnTheFly('manyForms-onboarded', true)
		})
	}

	/**
	 * Show an onboarding popup that informs the user they can upload images.
	 *
	 * @private
	 */
	onboardToUpload() {
		if (
			cd.settings.get('upload-onboarded') ||
			!cd.user.isRegistered() ||
			// Left column hidden in Timeless
			(cd.g.skin === 'timeless' && window.innerWidth < 1100) ||
			(cd.g.skin === 'vector-2022' && window.innerWidth < 1000)
		) {
			return
		}

		const button = new OO.ui.ButtonWidget({
			label: cd.s('educationpopup-dismiss'),
			flags: ['progressive', 'primary'],
		})
		button.on('click', () => {
			const uploadPopupTyped = /** @type {OO.ui.PopupWidget} */ (this.uploadPopup)
			uploadPopupTyped.toggle(false)
		})
		this.uploadPopup = new OO.ui.PopupWidget({
			icon: 'lightbulb',
			label: cd.s('popup-upload-title'),
			$content: mergeJquery(
				$('<p>').text(cd.s('popup-upload-text')),
				$('<p>').append(button.$element),
			),
			head: true,
			$floatableContainer: this.commentInput.$element,

			// Not $root - add section form is outside it. Not $content either - it's the same as $root on
			// 404 pages.
			$container: controller.$root.parent(),

			position: $('#vector-main-menu-pinned-container, #vector-toc-pinned-container').is(':visible')
				? 'before'
				: 'below',
			padded: true,
			classes: ['cd-popup-onboarding'],
		})
		$(document.body).append(this.uploadPopup.$element)
		this.uploadPopup.toggle(true)
		this.uploadPopup.on('closing', () => {
			cd.settings.saveSettingOnTheFly('upload-onboarded', true)
		})
	}

	/**
	 * Get the outermost element of the form (`$element` or its outer wrapper if present).
	 *
	 * @returns {HTMLElement}
	 */
	getOutermostElement() {
		const el = this.$element[0]

		return el.parentElement?.classList.contains('cd-commentForm-outerWrapper')
			? /** @type {HTMLElement} */ (el.parentNode)
			: el
	}

	/**
	 * Highlight or unhighlight the quote button.
	 *
	 * @param {boolean} highlight
	 */
	highlightQuoteButton(highlight) {
		if (!this.toolbarLoaded) return

		this.$element
			.find('.tool[rel="quote"]')
			.closest('.cd-tool-button-wrapper')
			.toggleClass('cd-highlight', highlight)
	}

	/**
	 * Check if the form is in the specified mode. (Used for type guards.)
	 *
	 * @template {CommentFormMode} M
	 * @param {M} mode
	 * @returns {this is CommentForm<M>}
	 */
	isMode(mode) {
		return this.mode === /** @type {CommentFormMode} */ (mode)
	}

	/**
	 * Check whether the target is a comment opening a section and it is is edited.
	 *
	 * @returns {this is CommentForm<'edit'>}
	 */
	isSectionOpeningCommentEdited() {
		return this.isMode('edit') && this.isTargetOpeningSection()
	}

	/**
	 * Get the data from the form to save it in the storage.
	 *
	 * @returns {CommentFormData}
	 */
	getData() {
		return {
			mode: this.getMode(),
			targetData: this.getTarget().getIdentifyingData(),
			targetWithOutdentedRepliesData: this.getTargetWithOutdentedReplies()?.getIdentifyingData(),
			preloadConfig: this.getPreloadConfig(),
			newTopicOnTop: this.isNewTopicOnTop(),
			headline: this.headlineInput?.getValue(),
			comment: this.commentInput.getValue(),
			summary: this.summaryInput.getValue(),
			minor: this.minorCheckbox?.isSelected(),
			watch: this.watchCheckbox?.isSelected(),
			subscribe: this.subscribeCheckbox?.isSelected(),
			omitSignature: this.omitSignatureCheckbox?.isSelected(),
			delete: this.deleteCheckbox?.isSelected(),
			originalHeadline: this.getOriginalHeadline(),
			originalComment: this.getOriginalComment(),
			summaryAltered: this.isSummaryAltered(),
			omitSignatureCheckboxAltered: this.isOmitSignatureCheckboxAltered(),
			lastFocused: this.getLastFocused(),
			actualCommentLevel: this.actualCommentLevel,
		}
	}

	/**
	 * Check whether the target is a comment opening a section.
	 *
	 * @returns {this is { targetSection: import('./Section').default }}
	 * @private
	 */
	isTargetOpeningSection() {
		return this.isCommentTarget() && this.target.isOpeningSection()
	}

	/**
	 * Update the event listeners for the comment input.
	 */
	async updateEventListeners() {
		// Haven't build the UI yet!
		if ((await getNativePromiseState(this.buildPromise)) !== 'resolved') return

		this.removeEventListenersFromCommentInput()

		// Autocomplete is initialized (this.initAutocomplete()) indirectly by the settings' `set`
		// event. Perhaps we should initialize it directly here as well?
		this.addEventListenersToCommentInput()
	}

	/**
	 * Set the API to be used for the form requests.
	 *
	 * @param {'edit' | 'discussiontoolsedit'} apiName
	 */
	setApi(apiName) {
		this.apiName = apiName

		// The "view changes" functionality can't be used for comments to be added with DT.
		this.viewChangesButton.setDisabled(apiName === 'discussiontoolsedit')
	}

	static counter = 0

	static allowedFileTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/svg+xml']

	/**
	 * Find an image of an {@link CommentForm.allowedFileTypes allowed type} among transferred data.
	 *
	 * @param {DataTransfer} data
	 * @returns {DataTransferItem | undefined}
	 * @private
	 */
	static findImage(data) {
		return [...data.items].find((item) => this.allowedFileTypes.includes(item.type))
	}

	/**
	 * Get the plain text of transferred data.
	 *
	 * @param {DataTransfer} data
	 * @returns {string}
	 * @private
	 */
	static getTransferredText(data) {
		return data.getData('text/plain').replace(/\r/g, '')
	}

	/**
	 * Check whether dragged data can be {@link CommentForm#insertTransferredData inserted} into a
	 * comment form.
	 *
	 * @param {DataTransfer} data
	 * @returns {boolean}
	 */
	static canInsertTransferredData = (data) =>
		Boolean(CommentForm.findImage(data)) || data.types.includes('text/plain')

	/**
	 * Check whether dragged data can be {@link CommentForm#quoteTransferredData quoted}.
	 *
	 * @param {DataTransfer} data
	 * @returns {boolean}
	 */
	static canQuoteTransferredData = (data) => data.types.includes('text/plain')

	/**
	 * Get the options for encapsulating the selection for a specific tool.
	 *
	 * @param {string} toolName
	 * @returns {Parameters<typeof CommentForm.prototype.encapsulateSelection>[0]}
	 */
	static getEncapsulateOptions(toolName) {
		return /** @type {Parameters<typeof CommentForm.prototype.encapsulateSelection>[0]} */ (
			{
				code: {
					pre: '<code>',
					peri: cd.s('cf-code-placeholder'),
					post: '</code>',
				},
				underline: {
					pre: '<u>',
					peri: cd.s('cf-underline-placeholder'),
					post: '</u>',
				},
				strikethrough: {
					pre: '<s>',
					peri: cd.s('cf-strikethrough-placeholder'),
					post: '</s>',
				},
			}[toolName]
		)
	}

	/**
	 * Get the default preload configuration for the `addSection` mode.
	 *
	 * @returns {object}
	 */
	static getDefaultPreloadConfig() {
		return {
			editIntro: undefined,
			commentTemplate: undefined,
			headline: undefined,
			params: [],
			summary: undefined,
			noHeadline: false,
			omitSignature: false,
		}
	}

	/**
	 * Get the name of the target's property that can contain a comment form with the specified mode.
	 *
	 * @template {CommentFormTarget} T
	 * @param {T} target
	 * @param {CommentFormMode} mode
	 * @returns {keyof T}
	 */
	static getPropertyNameOnTarget(target, mode) {
		return /** @type {keyof T} */ (target.getCommentFormMethodName(mode) + 'Form')
	}

	/**
	 * Remove references to a comment form on its target object (after it was unregistered).
	 *
	 * @param {CommentFormTarget} target
	 * @param {CommentFormMode} mode
	 */
	static unregisterOnTarget(target, mode) {
		delete target[/** @type {keyof typeof target} */ (this.getPropertyNameOnTarget(target, mode))]
	}
}

export default CommentForm
