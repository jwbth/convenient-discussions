import Comment from './Comment'
import DivLabelWidget from './DivLabelWidget'
import { getAnchorGroups, loadDiffPanelContent } from './copyLinkDialogContent'
import cd from './loader/cd'
import CdError from './shared/CdError'
import { createCopyTextControl } from './utils-oojs'
import { es6ClassToOoJsClass } from './utils-oojs-class'
import { fireContentHooks, mergeJquery, wrapHtml } from './utils-window'

// eslint-disable-next-line jsdoc/require-jsdoc
export default function getOoUiCopyLinkDialogClass() {
	/**
	 * Class used to create a "Copy link" dialog on wikis whose MediaWiki is too old for the Codex one
	 * in CopyLinkDialog.vue. Created by a factory because OOUI windows are loaded only when a window
	 * opens (see {@link openOoUiWindow}).
	 *
	 * @augments OO.ui.MessageDialog
	 * @template {import('./Comment').default|import('./Section').default} T
	 */
	class OoUiCopyLinkDialog extends OO.ui.MessageDialog {
		// @ts-expect-error: https://phabricator.wikimedia.org/T358416
		static name = 'copyLinkDialog'

		static actions = [
			{
				label: cd.s('cld-close'),
				action: 'close',
			},
		]

		/** @type {DivLabelWidget} */
		message

		/** @type {OO.ui.ButtonOptionWidget | undefined} */
		anchorOption

		/** @type {OO.ui.ButtonOptionWidget | undefined} */
		diffOption

		/** @type {OO.ui.ButtonSelectWidget | undefined} */
		linkTypeSelect

		/** @type {OO.ui.PanelLayout} */
		anchorPanel

		/** @type {OO.ui.StackLayout} */
		contentStack

		/**
		 * Create a "Copy link" dialog.
		 *
		 * @param {T} object
		 * @param {import('./copyLinkDialogContent').CopyLinkDialogContent} content
		 */
		constructor(object, content) {
			super({
				classes: ['cd-dialog-copyLink'],
			})
			this.object = object
			this.content = content
			this.readyDeferred = $.Deferred()
		}

		/**
		 * Check if the dialog is for a comment.
		 *
		 * @returns {this is OoUiCopyLinkDialog<import('./Comment').default>}
		 */
		isComment() {
			return this.object.TYPE === 'comment'
		}

		/**
		 * OOUI native method that initializes window contents.
		 *
		 * @override
		 * @returns {this}
		 * @see https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.MessageDialog.html#initialize
		 * @see https://www.mediawiki.org/wiki/OOUI/Windows#Window_lifecycle
		 * @ignore
		 */
		initialize() {
			super.initialize()

			// By default, the whole message is wrapped in a <label> element. We don't want that behavior
			// and revert it.
			this.message.$element.remove()
			this.message = new DivLabelWidget({ classes: ['oo-ui-messageDialog-message'] })
			this.text.$element.append(this.message.$element)

			if (this.isComment()) {
				this.anchorOption = new OO.ui.ButtonOptionWidget({
					data: 'anchor',
					label: cd.s('cld-select-anchor'),
					selected: true,
				})
				this.diffOption = new OO.ui.ButtonOptionWidget({
					data: 'diff',
					label: cd.s('cld-select-diff'),
					disabled: true,
					title: cd.s('loading-ellipsis'),
					classes: ['cd-dialog-copyLink-diffButton'],
				})
				this.linkTypeSelect = new OO.ui.ButtonSelectWidget({
					items: [this.anchorOption, this.diffOption],
					classes: ['cd-dialog-copyLink-linkTypeSelect'],
				})
				this.linkTypeSelect.on('choose', (item) => {
					this.contentStack.setItem(
						item === this.anchorOption
							? this.anchorPanel
							: /** @type {OO.ui.PanelLayout} */ (this.diffPanel),
					)
					this.updateSize()
				})
			}

			this.anchorPanel = new OO.ui.PanelLayout({
				$content: mergeJquery(
					...getAnchorGroups(this.object, this.content).map(
						(group) =>
							new OO.ui.FieldsetLayout({
								label: group.heading,
								items: this.createFields(group.rows),
							}).$element,
					),
				),
				padded: false,
				expanded: false,
				scrollable: true,
			})
			this.contentStack = new OO.ui.StackLayout({
				items: [this.anchorPanel],
				expanded: false,
			})

			if (this.isComment()) {
				this.createDiffPanel()
			}

			return this
		}

		/**
		 * OOUI native method that returns a "setup" process which is used to set up a window for use in a
		 * particular context, based on the `data` argument.
		 *
		 * @override
		 * @param {object} [data] Dialog opening data
		 * @returns {OO.ui.Process}
		 * @see https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.Dialog.html#getSetupProcess
		 * @see https://www.mediawiki.org/wiki/OOUI/Windows#Window_lifecycle
		 * @ignore
		 */
		getSetupProcess(data) {
			return super.getSetupProcess(data).next(() => {
				this.title.setLabel(cd.s(this.isComment() ? 'cld-title-comment' : 'cld-title-section'))
				this.message.setLabel(mergeJquery(this.linkTypeSelect?.$element, this.contentStack.$element))
				this.size = this.isComment() ? 'larger' : 'large'
				this.contentStack.setItem(this.anchorPanel)
			})
		}

		/**
		 * OOUI native method that returns a "ready" process which is used to ready a window for use in a
		 * particular context, based on the `data` argument.
		 *
		 * @override
		 * @param {object} data Window opening data
		 * @returns {OO.ui.Process}
		 * @see https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.ProcessDialog.html#getReadyProcess
		 * @see https://www.mediawiki.org/wiki/OOUI/Windows#Window_lifecycle
		 * @ignore
		 */
		getReadyProcess(data) {
			return super.getReadyProcess(data).next(() => {
				this.readyDeferred.resolve()
			})
		}

		/**
		 * Callback for copying text.
		 *
		 * @param {boolean} successful
		 * @param {OO.ui.TextInputWidget} input
		 * @protected
		 */
		copyCallback = (successful, input) => {
			if (successful) {
				mw.notify(this.content.copyMessages.success)
			} else {
				mw.notify(this.content.copyMessages.fail, { type: 'error' })
			}

			// Make external tools that react to text selection quiet
			input.selectRange(0)

			this.close()
		}

		/**
		 * Create the "Diff" panel in the dialog.
		 *
		 * @protected
		 * @throws {CdError}
		 */
		async createDiffPanel() {
			if (this.isClosing() || !(this.object instanceof Comment)) {
				throw new CdError()
			}

			const diffPanelContent = await loadDiffPanelContent(this.object)
			if ('rows' in diffPanelContent) {
				this.diffPanel = new OO.ui.PanelLayout({
					$content: mergeJquery(
						...this.createFields(diffPanelContent.rows).map((field) => field.$element),
						diffPanelContent.$diffView,
					),
					padded: false,
					expanded: false,
					scrollable: true,
				})
				this.contentStack.addItems([this.diffPanel])
				this.readyDeferred.then(() => {
					fireContentHooks(diffPanelContent.$diffView)
				})
			}

			const errorText = 'errorText' in diffPanelContent ? diffPanelContent.errorText : ''
			const diffOptionTyped = /** @type {NonNullable<typeof this.diffOption>} */ (this.diffOption)
			diffOptionTyped.setDisabled(Boolean(errorText))
			diffOptionTyped.setTitle(errorText)
			if (errorText) {
				mw.notify(errorText, { type: 'warn' })
			}
		}

		/**
		 * Create copy text fields for rows of the dialog.
		 *
		 * @param {import('./copyLinkDialogContent').CopyLinkRow[]} rows
		 * @returns {OO.ui.FieldLayout[]}
		 * @protected
		 */
		createFields(rows) {
			return rows.map(
				(row) =>
					createCopyTextControl({
						value: row.value,
						disabled: !row.value,
						label: row.label,
						copyCallback: this.copyCallback,
						help: row.helpHtml ? wrapHtml(row.helpHtml) : row.help,
					}).field,
			)
		}
	}

	es6ClassToOoJsClass(OoUiCopyLinkDialog)

	return OoUiCopyLinkDialog
}
