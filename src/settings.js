import { cdxIconArrowDown } from '@wikimedia/codex-icons'

import CodexSettingsDialog from './CodexSettingsDialog.vue'
import EventEmitter from './EventEmitter'
import getSettingsDialogClass from './SettingsDialog'
import TextMasker from './TextMasker'
import cd from './loader/cd'
import { showMessageDialog } from './messageDialog'
import pageRegistry from './pageRegistry'
import { loadSettingsDialog } from './settingsDialogContent'
import {
	areObjectsEqual,
	defined,
	definedAndNotNull,
	subtractDaysFromNow,
	typedKeysOf,
	ucFirst,
} from './shared/utils-general'
import { getUserInfo, saveGlobalOption, saveLocalOption } from './utils-api'
import { formatDateImproved, formatDateNative, formatDateRelative } from './utils-date'
import { canUseCodex, showVueDialog } from './utils-vue'
import { createIcon, wrapHtml } from './utils-window'

/**
 * @typedef {object} SettingsValues
 * @property {boolean} allowEditOthersComments
 * @property {boolean} alwaysExpandAdvanced
 * @property {'name'|'count'|'date'} authorsSort
 * @property {import('./AutocompleteManager').AutocompleteType[]} autocompleteTypes
 * @property {boolean} autopreview
 * @property {boolean} collapseThreads
 * @property {boolean} collapseThreadsByMutees
 * @property {boolean} collapseThreadsByMutees-onboarded
 * @property {number} collapseThreadsLevel
 * @property {boolean} countEditsAsNewComments
 * @property {'all'|'toMe'|'none'|'unknown'} desktopNotifications
 * @property {boolean} enableThreads
 * @property {boolean} hideTimezone
 * @property {number} highlightNewInterval
 * @property {boolean} improvePerformance
 * @property {Array.<string|[string]|[string, string]>} insertButtons
 * @property {boolean} insertButtons-altered
 * @property {boolean} manyForms-onboarded
 * @property {boolean} modifyToc
 * @property {boolean} newCommentJump-onboarded
 * @property {boolean} toggleChildThreads-onboarded
 * @property {'all'|'toMe'|'none'} notifications
 * @property {boolean} notifyCollapsedThreads
 * @property {boolean} outdent
 * @property {number} outdentLevel
 * @property {'compact'|'spacious'|null} commentDisplay
 * @property {boolean} firstLastNewCommentButtons
 * @property {boolean} showContribsLink
 * @property {boolean} confirmThanks
 * @property {boolean} showToolbar
 * @property {string} signaturePrefix
 * @property {boolean} subscribeOnReply
 * @property {import('./LiveTimestamp').TimestampFormat} timestampFormat
 * @property {boolean} upload-onboarded
 * @property {boolean} useBackgroundHighlighting
 * @property {boolean} useCodeMirror
 * @property {boolean} useNativeAutocomplete
 * @property {boolean} useTemplateData
 * @property {boolean} useUiTime
 * @property {boolean} watchOnReply
 * @property {'wikilink'|'link'|null} defaultCommentLinkType Undocumented setting.
 * @property {'wikilink'|'link'|null} defaultSectionLinkType Undocumented setting.
 * @property {boolean} showLoadingOverlay Undocumented setting.
 */

/**
 * @typedef {keyof SettingsValues} SettingName
 */

/**
 * @typedef {'defaultCommentLinkType'|'defaultSectionLinkType'|'showLoadingOverlay'} UndocumentedSettingName
 */

/**
 * @typedef {Omit<SettingsValues, UndocumentedSettingName>} DocumentedSettingsValues
 */

/**
 * @template {ControlType} T
 * @typedef {{ name: OnlySettingsOfType<T>, type: T }} UiControlIdentity
 */

/**
 * @template {string} T
 * @typedef {{ data: T, label: string, help?: string | JQuery }} UiControlOption
 */

/**
 * @typedef {(
 *   (UiControlIdentity<'checkbox'> & Omit<import('./utils-oojs').CheckboxControlOptions, 'value'>) |
 *   (UiControlIdentity<'radio'> & Omit<import('./utils-oojs').RadioControlOptions, 'options'> & {
 *     options: UiControlOption<string>[],
 *   }) |
 *   (UiControlIdentity<'text'> & Omit<import('./utils-oojs').TextControlOptions, 'value'>) |
 *   (UiControlIdentity<'number'> & Omit<import('./utils-oojs').NumberControlOptions, 'value'> & {
 *     labelledBy?: OnlySettingsOfType<'checkbox'>,
 *   }) |
 *   (UiControlIdentity<'multicheckbox'> & Omit<import('./utils-oojs').MulticheckboxControlOptions, 'options'> & {
 *     options: UiControlOption<import('./AutocompleteManager').AutocompleteType>[],
 *   }) |
 *   (UiControlIdentity<'multitag'> & Omit<import('./utils-oojs').MultitagControlOptions, 'dataToUi' | 'uiToData'> & {
 *     dataToUi: (value: SettingsValues['insertButtons']) => string[],
 *     uiToData: (value: string[]) => SettingsValues['insertButtons'],
 *   }) |
 *   (UiControlIdentity<'button'> & import('./utils-oojs').ButtonControlOptions)
 * )} UiControlData
 */

/**
 * @typedef {object} UiPageData
 * @property {string} name
 * @property {string} label
 * @property {UiControlData[]} controls
 */

/**
 * @typedef {object} EventMap
 * @property {[Settings]} set
 */

/**
 * @template {string} T
 * @typedef {OnlyKeysWithValue<Settings['scheme']['controlTypes'], T>} OnlySettingsOfType
 */

/**
 * Singleton for settings-related methods and data.
 *
 * @augments EventEmitter<EventMap>
 */
class Settings extends EventEmitter {
	/**
	 * @type {SettingsValues}
	 * @private
	 */
	values = /** @type {SettingsValues} */ ({})

	/**
	 * @type {Promise<void> | undefined}
	 * @private
	 */
	initPromise

	/**
	 * @type {Promise<void> | undefined}
	 * @private
	 */
	dialogPromise

	/**
	 * @typedef {object} Scheme
	 * @property {DocumentedSettingsValues} default Default value for each property.
	 * @property {SettingName[]} local List of local setting names. Local settings are settings set
	 *   for the current wiki only.
	 * @property {Pick<SettingsValues, UndocumentedSettingName>} undocumented Undocumented settings
	 *   with their defaults. Undocumented settings are settings not shown in the settings dialog and
	 *   not saved to the server.
	 * @property {{ [name in keyof Partial<SettingsValues>]: string[] }} aliases List of aliases for
	 *   each property for seamless transition when changing a setting name.
	 * @property {SettingName[]} states List of state setting names. States are values to be
	 *   remembered, or settings to be removed if the time comes. It is, in fact, user data, despite
	 *   that we don't have much of it.
	 * @property {Partial<SettingsValues>} resetsTo For settings that are resetted not to their
	 *   default values, those non-default values are specified here (used to determine whether the
	 *   "Reset" button should be enabled).
	 * @property {{ [name: string]: ControlType }} controlTypes Types of controls for settings that
	 *   are present in the settings dialog.
	 * @property {UiPageData[]} ui List of pages of the settings dialog, each with its control
	 *   objects.
	 */

	/**
	 * Settings scheme.
	 */
	scheme = {
		/**
		 * List of local setting names. Local settings are settings set for the current wiki only.
		 *
		 * @type {SettingName[]}
		 */
		local: ['insertButtons-altered', 'insertButtons', 'signaturePrefix'],

		/**
		 * Undocumented settings with their defaults. Undocumented settings are settings not shown in
		 * the settings dialog and not saved to the server.
		 *
		 * @type {Pick<SettingsValues, UndocumentedSettingName>}
		 */
		undocumented: {
			defaultCommentLinkType: null,
			defaultSectionLinkType: null,
			showLoadingOverlay: true,
		},

		/**
		 * List of aliases for each property for seamless transition when changing a setting name.
		 *
		 * @type {{ [name in keyof Partial<SettingsValues>]: string[] }}
		 */
		aliases: {
			'insertButtons-altered': ['haveInsertButtonsBeenAltered'],
			'commentDisplay': ['reformatComments'],
			'subscribeOnReply': ['watchSectionOnReply'],
		},

		/**
		 * List of state setting names. States are values to be remembered, or settings to be removed
		 * if the time comes. It is, in fact, user data, despite that we don't have much of it.
		 *
		 * @type {SettingName[]}
		 */
		states: [
			'authorsSort',
			'insertButtons-altered',
			'collapseThreadsByMutees-onboarded',
			'manyForms-onboarded',
			'newCommentJump-onboarded',
			'toggleChildThreads-onboarded',
			'upload-onboarded',
			'useCodeMirror',
		],

		/**
		 * For settings that should be resetted to values other than their default ones, those
		 * non-default values are specified here (used to determine whether the "Reset" button should be
		 * enabled).
		 *
		 * @type {Partial<SettingsValues>}
		 */
		resetsTo: {
			commentDisplay: 'spacious',
		},

		/**
		 * Settings that are allowed to have a type different than that of the default. `null` is always
		 * allowed. (This is used to migrate settings.)
		 */
		allowNoTypeMatch: ['commentDisplay'],

		/**
		 * Types of controls for settings that are present in the settings dialog.
		 */
		controlTypes: /** @type {const} */ ({
			allowEditOthersComments: 'checkbox',
			alwaysExpandAdvanced: 'checkbox',
			autopreview: 'checkbox',
			autocompleteTypes: 'multicheckbox',
			collapseThreads: 'checkbox',
			collapseThreadsLevel: 'number',
			collapseThreadsByMutees: 'checkbox',
			countEditsAsNewComments: 'checkbox',
			desktopNotifications: 'radio',
			enableThreads: 'checkbox',
			hideTimezone: 'checkbox',
			highlightNewInterval: 'number',
			improvePerformance: 'checkbox',
			insertButtons: 'multitag',
			modifyToc: 'checkbox',
			notifications: 'radio',
			notifyCollapsedThreads: 'checkbox',
			outdent: 'checkbox',
			outdentLevel: 'number',
			commentDisplay: 'radio',
			removeData: 'button',
			firstLastNewCommentButtons: 'checkbox',
			showContribsLink: 'checkbox',
			confirmThanks: 'checkbox',
			showToolbar: 'checkbox',
			signaturePrefix: 'text',
			subscribeOnReply: 'checkbox',
			timestampFormat: 'radio',
			useBackgroundHighlighting: 'checkbox',
			useCodeMirror: 'checkbox',
			useNativeAutocomplete: 'checkbox',
			useTemplateData: 'checkbox',
			useUiTime: 'checkbox',
			watchOnReply: 'checkbox',
		}),

		/**
		 * Default value for each property.
		 *
		 * @type {DocumentedSettingsValues}
		 */
		default: /** @type {DocumentedSettingsValues} */ ({}),

		/**
		 * List of pages of the settings dialog, each with its control objects.
		 *
		 * @type {UiPageData[]}
		 */
		ui: [],
	}

	/**
	 * Set the default settings to the settings scheme object.
	 *
	 * @private
	 */
	initDefaults() {
		this.scheme.default = {
			'allowEditOthersComments': false,
			'alwaysExpandAdvanced': false,
			'authorsSort': 'name',

			// The order should coincide with the order of checkboxes in the autocompleteTypes setting -
			// otherwise the "Save" and "Reset" buttons in the settings dialog won't work properly.
			'autocompleteTypes': ['mentions', 'commentLinks', 'wikilinks', 'templates', 'tags'],

			'autopreview': true,
			'collapseThreads': true,
			'collapseThreadsLevel': 5,
			'collapseThreadsByMutees': true,
			'collapseThreadsByMutees-onboarded': false,
			'commentDisplay': cd.user.isRegistered() ? null : 'spacious',
			'countEditsAsNewComments': false,
			'desktopNotifications': 'unknown',
			'enableThreads': true,
			'hideTimezone': false,
			'highlightNewInterval': 15,
			'improvePerformance': false,
			// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
			'insertButtons': cd.config.defaultInsertButtons || [],
			'insertButtons-altered': false,
			'manyForms-onboarded': false,
			'modifyToc': true,
			'newCommentJump-onboarded': false,
			'toggleChildThreads-onboarded': false,
			'notifications': 'all',
			'notifyCollapsedThreads': false,
			'outdent': true,
			'outdentLevel': 15,
			'firstLastNewCommentButtons': false,
			'showContribsLink': false,
			'confirmThanks': true,
			'showToolbar': true,
			'signaturePrefix': cd.config.defaultSignaturePrefix,
			'subscribeOnReply': true,
			'timestampFormat': 'default',
			'upload-onboarded': false,
			'useBackgroundHighlighting': true,
			'useNativeAutocomplete': false,
			'useTemplateData': true,
			'useUiTime': true,

			// On wikis where there is no topic subscriptions, watching pages on replying is the
			// alternative to keep track of discussions.
			'watchOnReply': !cd.g.isDtInstalled,
			'useCodeMirror': cd.g.isCodeMirror6Installed && false,
		}
	}

	/**
	 * _For internal use._ Initialize the configuration of the UI for the
	 * {@link SettingsDialog settings dialog}}. This is better called each time the UI is rendered
	 * because some content is date-dependent.
	 */
	initUi() {
		// eslint-disable-next-line no-one-time-vars/no-one-time-vars
		const outdentTemplateUrl =
			(cd.config.outdentTemplates.length &&
				pageRegistry.get(`Template:${cd.config.outdentTemplates[0]}`)?.getUrl()) ||
			'https://en.wikipedia.org/wiki/Template:Outdent'

		const fortyThreeMinutesAgo = new Date(Date.now() - cd.g.msInMin * 43)
		const threeDaysAgo = new Date(subtractDaysFromNow(3.3))

		// eslint-disable-next-line no-one-time-vars/no-one-time-vars
		const exampleDefault = formatDateNative(fortyThreeMinutesAgo)
		// eslint-disable-next-line no-one-time-vars/no-one-time-vars
		const exampleImproved1 = formatDateImproved(fortyThreeMinutesAgo)
		// eslint-disable-next-line no-one-time-vars/no-one-time-vars
		const exampleImproved2 = formatDateImproved(threeDaysAgo)
		// eslint-disable-next-line no-one-time-vars/no-one-time-vars
		const exampleRelative1 = formatDateRelative(fortyThreeMinutesAgo)
		// eslint-disable-next-line no-one-time-vars/no-one-time-vars
		const exampleRelative2 = formatDateRelative(threeDaysAgo)

		this.scheme.ui = [
			{
				name: 'comment',
				label: cd.s('sd-page-comment'),
				controls: [
					{
						name: 'commentDisplay',
						type: this.scheme.controlTypes.commentDisplay,
						label: cd.s('sd-commentdisplay'),
						options: [
							{
								data: 'spacious',
								label: cd.s('sd-commentdisplay-radio-spacious'),
								help: cd.s('sd-commentdisplay-radio-spacious-help'),
							},
							{
								data: 'compact',
								label: cd.s('sd-commentdisplay-radio-compact'),
								help: cd.s('sd-commentdisplay-radio-compact-help'),
							},
						],
						requiresReboot: true,
					},
					{
						name: 'showContribsLink',
						type: this.scheme.controlTypes.showContribsLink,
						label: cd.s('sd-showcontribslink'),
						help: cd.s('sd-showcontribslink-help'),
						requiresReboot: true,
					},
					{
						name: 'allowEditOthersComments',
						type: this.scheme.controlTypes.allowEditOthersComments,
						label: cd.s('sd-alloweditotherscomments'),
						requiresReboot: true,
					},
					{
						name: 'useBackgroundHighlighting',
						type: this.scheme.controlTypes.useBackgroundHighlighting,
						label: cd.s('sd-usebackgroundhighlighting'),
					},
					{
						name: 'confirmThanks',
						type: this.scheme.controlTypes.confirmThanks,
						label: cd.s('sd-confirmthanks'),
					},
				],
			},
			{
				name: 'talkPage',
				label: cd.s('sd-page-talkpage'),
				controls: [
					{
						name: 'enableThreads',
						type: this.scheme.controlTypes.enableThreads,
						label: cd.s('sd-enablethreads'),
						requiresReboot: true,
					},
					{
						name: 'collapseThreads',
						type: this.scheme.controlTypes.collapseThreads,
						label: cd.s('sd-collapsethreadslevel'),
						classes: ['cd-setting--indented'],
						requiresReboot: true,
					},
					{
						name: 'collapseThreadsLevel',
						type: this.scheme.controlTypes.collapseThreadsLevel,
						labelledBy: 'collapseThreads',
						min: 0,
						max: 999,
						classes: ['cd-setting--indented-twice', 'cd-setting-collapseThreadsLevel'],
						requiresReboot: true,
					},
					{
						name: 'collapseThreadsByMutees',
						type: this.scheme.controlTypes.collapseThreadsByMutees,
						label: wrapHtml(
							cd.sParse(
								'sd-collapsethreadsbymutees',
								'Special:Preferences#mw-prefsection-echo-blocknotificationslist',
							),
							{ targetBlank: true },
						),
						classes: ['cd-setting--indented', 'cd-setting-collapseThreadsByMutees'],
						requiresReboot: true,
					},
					{
						name: 'modifyToc',
						type: this.scheme.controlTypes.modifyToc,
						label: cd.s('sd-modifytoc'),
						requiresReboot: true,
					},
					{
						name: 'highlightNewInterval',
						type: this.scheme.controlTypes.highlightNewInterval,
						min: 0,
						max: 9_999_999,
						buttonStep: 5,
						label: cd.s('sd-highlightnewinterval'),
						help: cd.s('sd-highlightnewinterval-help'),
						requiresReboot: true,
					},
					{
						name: 'firstLastNewCommentButtons',
						type: this.scheme.controlTypes.firstLastNewCommentButtons,
						label: cd.s('sd-firstlastnewcommentbuttons'),
						classes: ['cd-setting-firstLastNewCommentButtons'],
					},
					{
						name: 'countEditsAsNewComments',
						type: this.scheme.controlTypes.countEditsAsNewComments,
						label: cd.s('sd-counteditsasnewcomments'),
					},
					{
						name: 'improvePerformance',
						type: this.scheme.controlTypes.improvePerformance,
						label: cd.s('sd-improveperformance'),
						help: cd.s('sd-improveperformance-help'),
					},
				],
			},
			{
				name: 'commentForm',
				label: cd.s('sd-page-commentform'),
				controls: [
					{
						name: 'autopreview',
						type: this.scheme.controlTypes.autopreview,
						label: cd.s('sd-autopreview'),
					},
					{
						name: 'watchOnReply',
						type: this.scheme.controlTypes.watchOnReply,
						label: cd.s('sd-watchonreply', mw.user),
					},
					{
						name: 'subscribeOnReply',
						type: this.scheme.controlTypes.subscribeOnReply,
						label: cd.s('sd-watchsectiononreply', mw.user),
						help: cd.s('sd-watchsectiononreply-help'),
					},
					{
						name: 'showToolbar',
						type: this.scheme.controlTypes.showToolbar,
						label: cd.s('sd-showtoolbar'),
					},
					{
						name: 'alwaysExpandAdvanced',
						type: this.scheme.controlTypes.alwaysExpandAdvanced,
						label: cd.s('sd-alwaysexpandadvanced'),
					},
					{
						name: 'outdent',
						type: this.scheme.controlTypes.outdent,
						label: wrapHtml(cd.sParse('sd-outdentlevel', outdentTemplateUrl), {
							targetBlank: true,
						}),
						help: outdentTemplateUrl
							? undefined
							: wrapHtml(cd.sParse('sd-outdentlevel-help-notemplate')),
					},
					{
						name: 'outdentLevel',
						type: this.scheme.controlTypes.outdentLevel,
						labelledBy: 'outdent',
						min: 0,
						max: 999,
						classes: ['cd-setting--indented'],
					},
					{
						name: 'useNativeAutocomplete',
						type: this.scheme.controlTypes.useNativeAutocomplete,
						label: cd.s('sd-usenativeautocomplete'),
					},
					{
						name: 'autocompleteTypes',
						type: this.scheme.controlTypes.autocompleteTypes,
						label: cd.s('sd-autocompletetypes'),
						options: [
							{
								data: 'mentions',
								label: cd.s('sd-autocompletetypes-mentions'),
							},
							{
								data: 'commentLinks',
								label: cd.s('sd-autocompletetypes-commentlinks'),
							},
							{
								data: 'wikilinks',
								label: cd.s('sd-autocompletetypes-wikilinks'),
							},
							{
								data: 'templates',
								label: cd.s('sd-autocompletetypes-templates'),
							},
							{
								data: 'tags',
								label: cd.s('sd-autocompletetypes-tags'),
							},
						],
						classes: ['cd-autocompleteTypesMultiselect'],
					},
					{
						name: 'useTemplateData',
						type: this.scheme.controlTypes.useTemplateData,
						label: cd.s('sd-usetemplatedata'),
						help: cd.s('sd-usetemplatedata-help'),
					},
					{
						name: 'insertButtons',
						type: this.scheme.controlTypes.insertButtons,
						placeholder: cd.s('sd-insertbuttons-multiselect-placeholder'),
						tagLimit: 100,
						label: cd.s('sd-insertbuttons'),
						help: wrapHtml(
							cd.sParse(
								'sd-insertbuttons-help',
								'+',
								'<nowiki>{{+}}</nowiki>',
								';',
								'<nowiki><code>+</code>;<code /></nowiki>',
								String.raw`\\n`,
								'\\\\',
								String.raw`2\\+2`,
							) +
								' ' +
								cd.sParse('sd-localsetting'),
						),
						dataToUi: (value) =>
							value.map((button) => (Array.isArray(button) ? button.join(';') : button)),
						uiToData: (value) =>
							value
								.map(
									/**
									 * @param {string} v
									 * @returns {[string] | [string, string] | undefined}
									 */
									(v) => {
										const textMasker = new TextMasker(v).mask(/\\[+;\\]/g)
										let [, snippet, label] = textMasker.getText().match(/^(.*?)(?:;(.+))?$/) || []
										if (!snippet.replace(/^ +$/, '')) return

										snippet = textMasker.unmaskText(snippet)
										label &&= textMasker.unmaskText(label)

										return label ? [snippet, label] : [snippet]
									},
								)
								.filter(defined),
					},
					{
						name: 'signaturePrefix',
						type: this.scheme.controlTypes.signaturePrefix,
						maxLength: 100,
						label: cd.s('sd-signatureprefix'),
						help: wrapHtml(
							cd.sParse('sd-signatureprefix-help') + ' ' + cd.sParse('sd-localsetting'),
						),
					},
				],
			},
			{
				name: 'timestamps',
				label: cd.s('sd-page-timestamps'),
				controls: [
					{
						name: 'useUiTime',
						type: this.scheme.controlTypes.useUiTime,
						label: wrapHtml(
							cd.sParse('sd-useuitime', 'Special:Preferences#mw-prefsection-rendering-timeoffset'),
							{ targetBlank: true },
						),
						requiresReboot: true,
					},
					{
						name: 'hideTimezone',
						type: this.scheme.controlTypes.hideTimezone,
						label: cd.s('sd-hidetimezone'),
						requiresReboot: true,
					},
					{
						name: 'timestampFormat',
						type: this.scheme.controlTypes.timestampFormat,
						label: cd.s('sd-timestampformat'),
						options: [
							{
								data: 'default',
								label: cd.s('sd-timestampformat-radio-default', exampleDefault),
							},
							{
								data: 'improved',
								label: cd.s(
									'sd-timestampformat-radio-improved',
									exampleImproved1,
									exampleImproved2,
								),
							},
							{
								data: 'relative',
								label: cd.s(
									'sd-timestampformat-radio-relative',
									exampleRelative1,
									exampleRelative2,
								),
							},
						],
						help: cd.s('sd-timestampformat-help'),
						requiresReboot: true,
					},
				],
			},
			{
				name: 'notifications',
				label: cd.s('sd-page-notifications'),
				controls: [
					{
						name: 'notifications',
						type: this.scheme.controlTypes.notifications,
						label: cd.s('sd-notifications'),
						options: [
							{
								data: 'all',
								label: cd.s('sd-notifications-radio-all', mw.user),
							},
							{
								data: 'toMe',
								label: cd.s('sd-notifications-radio-tome'),
							},
							{
								data: 'none',
								label: cd.s('sd-notifications-radio-none'),
							},
						],
						help: cd.s('sd-notifications-help'),
					},
					{
						name: 'desktopNotifications',
						type: this.scheme.controlTypes.desktopNotifications,
						label: cd.s('sd-desktopnotifications'),
						options: [
							{
								data: 'all',
								label: cd.s('sd-desktopnotifications-radio-all', mw.user),
							},
							{
								data: 'toMe',
								label: cd.s('sd-desktopnotifications-radio-tome'),
							},
							{
								data: 'none',
								label: cd.s('sd-desktopnotifications-radio-none'),
							},
						],
						help: cd.s('sd-desktopnotifications-help', cd.g.serverName),
					},
					{
						name: 'notifyCollapsedThreads',
						type: this.scheme.controlTypes.notifyCollapsedThreads,
						label: cd.s('sd-notifycollapsedthreads'),
					},
				],
			},
			{
				name: 'dataRemoval',
				label: cd.s('sd-page-dataremoval'),
				controls: [
					{
						name: 'removeData',
						type: this.scheme.controlTypes.removeData,
						label: cd.s('sd-removedata-description'),
						flags: ['destructive'],
						buttonLabel: cd.s('sd-removedata'),
						help: wrapHtml(cd.sParse('sd-removedata-help'), { targetBlank: true }),
					},
				],
			},
		]
	}

	/**
	 * _For internal use._ Initialize user settings if not already requested, returning a promise.
	 *
	 * @returns {Promise<void>}
	 */
	getInitPromise() {
		this.initPromise ??= this.init()

		return this.initPromise
	}

	/**
	 * _For internal use._ Initialize user settings.
	 *
	 */
	async init() {
		// We fill the settings after the modules are loaded so that the settings set via common.js
		// have less chance not to load.
		this.initDefaults()

		const options = {
			[cd.g.settingsOptionName]: mw.user.options.get(cd.g.settingsOptionName),
			[cd.g.localSettingsOptionName]: mw.user.options.get(cd.g.localSettingsOptionName),
		}

		const remoteSettings = await this.load({
			options,
			omitLocal: true,
		})

		this.set({
			...this.scheme.default,

			// Settings in global variables like cdAllowEditOthersComments used before server-stored
			// settings were implemented and used for undocumented settings now.
			...this.getSettingPropertiesOfObject(window, 'cd'),

			...remoteSettings,
		})

		// If the user has never changed the insert buttons configuration, it should change with the
		// default configuration change.
		if (
			!this.values['insertButtons-altered'] &&
			JSON.stringify(this.values.insertButtons) !== JSON.stringify(cd.config.defaultInsertButtons)
		) {
			this.values.insertButtons = cd.config.defaultInsertButtons
		}

		// Migrate users to the new schema where 0 doesn't mean autocollapse for collapseThreadsLevel
		// and outdentLevel. Instead, you need to check a box.
		if (remoteSettings.outdent === undefined) {
			if (this.values.outdentLevel === 0) {
				this.values.outdentLevel = this.scheme.default.outdentLevel
				this.values.outdent = false
			}
			if (this.values.collapseThreadsLevel === 0) {
				this.values.collapseThreadsLevel = this.scheme.default.collapseThreadsLevel
				this.values.collapseThreads = false
			}
		}

		// Migrate users from the old commentDisplay boolean setting to the new commentDisplay string
		// union setting
		if (/** @type {any} */ (remoteSettings).commentDisplay === true) {
			this.values.commentDisplay = 'spacious'
		} else if (/** @type {any} */ (remoteSettings).commentDisplay === false) {
			this.values.commentDisplay = 'compact'
		}

		if (!areObjectsEqual(this.values, remoteSettings)) {
			this.save().catch((/** @type {unknown} */ error) => {
				cd.debug.logWarn("Couldn't save the settings to the server.", error)
			})
		}

		// Undocumented settings and settings in variables `cd...` and `cdLocal...` override all other
		// and are not saved to the server.
		this.set({
			...this.scheme.undocumented,
			...this.getSettingPropertiesOfObject(window, 'cd', this.scheme.undocumented),
			...this.getLocalOverrides(),
		})
	}

	/**
	 * Request the settings from the server, or extract the settings from the existing options
	 * strings.
	 *
	 * @param {object} [options]
	 * @param {StringsByKey} [options.options] Object containing strings with the local and global
	 *   settings.
	 * @param {boolean} [options.omitLocal] Whether to omit variables set via `cdLocal...`
	 *   variables (they shouldn't be saved to the server).
	 * @param {boolean} [options.reuse] If `options` is not set, reuse the cached user info
	 *   request.
	 * @returns {Promise.<Partial<SettingsValues>>}
	 */
	async load({ options, omitLocal = false, reuse = false } = {}) {
		if (!options?.[cd.g.settingsOptionName]) {
			;({ options } = await getUserInfo(reuse))
		}

		let globalSettings
		try {
			globalSettings = JSON.parse(options[cd.g.settingsOptionName]) || {}
		} catch {
			globalSettings = {}
		}

		let localSettings
		try {
			localSettings = JSON.parse(options[cd.g.localSettingsOptionName]) || {}
		} catch {
			localSettings = {}
		}

		return {
			...this.getSettingPropertiesOfObject(globalSettings),
			...this.getSettingPropertiesOfObject(localSettings),
			...(omitLocal ? this.getLocalOverrides() : {}),
		}
	}

	/**
	 * Get the properties of an object corresponding to the predefined list of settings with an
	 * optional prefix.
	 *
	 * @param {AnyByKey} source
	 * @param {string} [prefix]
	 * @param {Partial<SettingsValues>} [defaults]
	 * @returns {Partial<SettingsValues>}
	 * @private
	 */
	getSettingPropertiesOfObject(source, prefix, defaults = this.scheme.default) {
		return typedKeysOf(defaults).reduce((target, name) => {
			;(this.scheme.aliases[name] || [])
				.concat(name)
				.map((alias) => (prefix ? prefix + ucFirst(alias) : alias))
				.filter(
					(prop) =>
						source[prop] !== undefined &&
						(typeof source[prop] === typeof defaults[name] ||
							defaults[name] === null ||
							this.scheme.allowNoTypeMatch.includes(name)),
				)
				.forEach((prop) => {
					target[name] = source[prop]
				})

			return target
		}, /** @type {Partial<SettingsValues>} */ ({}))
	}

	/**
	 * Get settings set in common.js that are meant to override native settings.
	 *
	 * @returns {Partial<SettingsValues>}
	 * @private
	 */
	getLocalOverrides() {
		return this.getSettingPropertiesOfObject(window, 'cdLocal')
	}

	/**
	 * @overload
	 * @param {string} name
	 * @param {any} value
	 * @returns {void}
	 *
	 * @overload
	 * @param {object} values
	 * @returns {void}
	 */

	/**
	 * Change the value of a setting or a set of settings at once without saving to the server.
	 *
	 * @param {string | Partial<SettingsValues>} nameOrValues
	 * @param {string} [value]
	 */
	set(nameOrValues, value) {
		Object.assign(
			this.values,
			typeof nameOrValues === 'string' ? { [nameOrValues]: value } : nameOrValues,
		)
		this.emit('set', this)
	}

	/**
	 * @template {SettingName} Name
	 * @overload
	 * @param {Name} name The name of the setting.
	 * @returns {SettingsValues[Name]} The value of the setting.
	 *
	 * @overload
	 * @param {string} name The name of the setting.
	 * @returns {unknown} If the setting is not found. (It may be set by a wiki though, e.g.
	 *   `closerTemplate` in Ruwiki.)
	 *
	 * @overload
	 * @returns {SettingsValues} An object containing all settings.
	 */

	/**
	 * Get the value of a setting without loading from the server.
	 *
	 * @param {string} [name]
	 * @returns {SettingsValues[SettingName] | unknown | SettingsValues}
	 */
	get(name) {
		return name
			? name in this.values
				? this.values[/** @type {SettingName} */ (name)]
				: undefined
			: this.values
	}

	/**
	 * Save the settings to the server. This function will split the settings into the global and
	 * local ones and make two respective requests.
	 *
	 * @param {Partial<DocumentedSettingsValues>} [settings] Settings to save.
	 * @param {'global' | 'local'} [scope] Only save the specified preference scope when global
	 *   preferences are enabled.
	 */
	async save(settings = this.values, scope) {
		if (!cd.user.isRegistered()) return

		if (cd.config.useGlobalPreferences) {
			const globalSettings = /** @type {Partial<DocumentedSettingsValues>} */ ({})
			const localSettings = /** @type {Partial<DocumentedSettingsValues>} */ ({})
			typedKeysOf(settings).forEach((key) => {
				if (this.scheme.local.includes(key)) {
					localSettings[key] = /** @type {any} */ (settings[key])
				} else {
					globalSettings[key] = /** @type {any} */ (settings[key])
				}
			})

			// Both requests must settle before the dialog can retry a failed save.
			const results = await Promise.allSettled([
				scope !== 'global' &&
					saveLocalOption(cd.g.localSettingsOptionName, JSON.stringify(localSettings)),
				scope !== 'local' &&
					saveGlobalOption(cd.g.settingsOptionName, JSON.stringify(globalSettings)),
			])
			const failure = results.find((result) => result.status === 'rejected')
			if (failure) throw failure.reason
		} else {
			await saveLocalOption(cd.g.localSettingsOptionName, JSON.stringify(settings))
		}
	}

	/**
	 * Update a setting value, saving it to the server and changing it for the current session as
	 * well. This should be done cautiously because many settings only have effect on in-script page
	 * reboot.
	 *
	 * @param {SettingName} key The key of the settings to save.
	 * @param {any} value The value to set.
	 * @returns {Promise.<void>}
	 */
	async saveSettingOnTheFly(key, value) {
		this.set(key, value)
		const settings = await this.load()
		settings[key] = value

		const scope =
			cd.config.useGlobalPreferences && this.scheme.local.includes(key) ? 'local' : 'global'
		this.save(settings, scope)
	}

	/**
	 * Show a settings dialog.
	 *
	 * @param {string} [initialPageName]
	 * @param {string} [focusSelector]
	 * @returns {Promise.<void>}
	 */
	async showDialog(initialPageName, focusSelector) {
		if (this.dialogPromise) return this.dialogPromise

		this.dialogPromise = this.openDialog(initialPageName, focusSelector)
		try {
			await this.dialogPromise
		} finally {
			this.dialogPromise = undefined
		}
	}

	/**
	 * @param {string} [initialPageName]
	 * @param {string} [focusSelector]
	 * @returns {Promise<void>}
	 * @private
	 */
	async openDialog(initialPageName, focusSelector) {
		if (canUseCodex()) {
			try {
				await new Promise((resolve, reject) => {
					showVueDialog(CodexSettingsDialog, {
						initialPageName,
						focusSelector,
						onReady: () => resolve(undefined),
					}).then(resolve, reject)
				})

				return
			} catch (error) {
				cd.debug.logWarn(error)
			}
		}

		let loadedSettings
		try {
			loadedSettings = await loadSettingsDialog()
		} catch {
			mw.notify(cd.prependScriptName(cd.s('error-settings-load')), { type: 'error' })

			return
		}

		const dialog = new (getSettingsDialogClass())(initialPageName, focusSelector)
		const windowManager = cd.getWindowManager('settings')
		windowManager.addWindows([dialog])
		const instance = windowManager.openWindow(dialog, { loadedSettings })
		await instance.opened

		cd.tests.settingsDialog = dialog
	}

	/**
	 * Show the settings dialog, setting the button to pending state while it's loading.
	 *
	 * @param {import('./Button').default} button
	 * @param {string} [initialPageName]
	 * @param {string} [focusSelector]
	 */
	async showDialogOnButtonClick(button, initialPageName, focusSelector) {
		button.setPending(true)
		try {
			await this.showDialog(initialPageName, focusSelector)
		} finally {
			button.setPending(false)
		}
	}

	/**
	 * Show a popup informing the user about the structured comment design in CD.
	 */
	async maybeOnboardToSpaciousComments() {
		if (this.get('commentDisplay') !== null) return

		const { commentDisplay } = await this.load({ reuse: true })
		if (definedAndNotNull(commentDisplay)) return

		const action = await showMessageDialog(
			$('<div>')
				.append(
					$('<img>')
						// Set dimensions so that the dialog is rendered with the correct size
						.attr('width', 631)
						.attr('height', 73)
						.attr(
							'src',
							'//upload.wikimedia.org/wikipedia/commons/0/08/Convenient_Discussions_comment_-_old_format.png',
						)
						.addClass('cd-rcnotice-img'),
					$('<div>')
						.addClass('cd-rcnotice-img cd-rcnotice-arrow cd-icon')
						.append(createIcon(cdxIconArrowDown, 30)),
					$('<img>')
						// Set dimensions so that the dialog is rendered with the correct size
						.attr('width', 631)
						.attr('height', 130)
						.attr(
							'src',
							'//upload.wikimedia.org/wikipedia/commons/d/da/Convenient_Discussions_comment_-_new_format.png',
						)
						.addClass('cd-rcnotice-img'),
					$('<div>')
						.addClass('cd-rcnotice-text')
						.append(
							wrapHtml(cd.sParse('popup-commentDisplay-text'), {
								callbacks: {
									'cd-notification-settings': (_event, button) => {
										this.showDialogOnButtonClick(button, 'talkPage')
									},
									'cd-notification-settings-compactComments': (_event, button) => {
										this.showDialogOnButtonClick(
											button,
											'comment',
											'[data-cd-setting="commentDisplay"]',
										)
									},
								},
							}).children(),
						),
				)
				.children(),
			{
				defaultAction: {
					label: cd.s('educationpopup-dismiss'),
					action: 'accept',
				},
				size: 'large',
			},
		)

		// If the user pressed Escape (meaning they are likely just not in the mood to read), re-show
		// the popup next time. Otherwise, set the setting to spacious.
		if (action) {
			try {
				await this.saveSettingOnTheFly('commentDisplay', 'spacious')
			} catch {
				// Empty
			}
		}
	}

	/**
	 * Show a popup asking the user if they want to receive desktop notifications, or ask for a
	 * permission if it has not been granted but the user has desktop notifications enabled (for
	 * example, if they are using a browser different from where they have previously used). Save the
	 * settings after they make the choice.
	 */
	async maybeConfirmDesktopNotifications() {
		if (typeof Notification === 'undefined') return

		if (this.get('desktopNotifications') === 'unknown' && Notification.permission !== 'denied') {
			// Avoid using the setting kept in mw.user.options, as it may be outdated. Also don't reuse
			// the previous settings request, as the settings might be changed on the fly.
			const { desktopNotifications } = await this.load()
			if (['unknown', undefined].includes(desktopNotifications)) {
				const action = await showMessageDialog(cd.s('dn-confirm'), {
					size: 'medium',
					primaryAction: {
						label: cd.s('dn-confirm-yes'),
						action: 'accept',
					},
					defaultAction: {
						label: cd.s('dn-confirm-no'),
						action: 'reject',
					},
				})
				let promise
				if (action === 'accept') {
					if (Notification.permission === 'default') {
						showMessageDialog(cd.s('dn-grantpermission'))
						Notification.requestPermission((permission) => {
							if (permission === 'granted') {
								promise = this.saveSettingOnTheFly('desktopNotifications', 'all')
							} else if (permission === 'denied') {
								promise = this.saveSettingOnTheFly('desktopNotifications', 'none')
							}
						})
					} else {
						promise = this.saveSettingOnTheFly('desktopNotifications', 'all')
					}
				} else if (action === 'reject') {
					promise = this.saveSettingOnTheFly('desktopNotifications', 'none')
				}
				if (promise) {
					try {
						await promise
					} catch (error) {
						mw.notify(cd.prependScriptName(cd.s('error-settings-save')), { type: 'error' })
						cd.debug.logWarn(error)
					}
				}
			}
		}

		if (
			!['unknown', 'none'].includes(this.get('desktopNotifications')) &&
			Notification.permission === 'default'
		) {
			await showMessageDialog(cd.s('dn-grantpermission-again'), { title: cd.s('script-name') })
			Notification.requestPermission()
		}
	}

	/**
	 * Add a settings link to the Tools menu.
	 */
	addToolsLink() {
		cd.utils
			.addToolsLink('cd-settings-link', '#', 'tools-settings', 'footer-settings')
			.on('click', (event) => {
				event.preventDefault()
				this.showDialog()
			})
	}
}

const settings = new Settings()
cd.settings = settings
export default settings
