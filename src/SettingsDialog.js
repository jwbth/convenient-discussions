import { cdxIconArrowNext } from '@wikimedia/codex-icons'

import getProcessDialogClass from './ProcessDialog'
import commentFormManager from './commentFormManager'
import controller from './controller'
import cd from './loader/cd'
import {
	getInsertButtonTags,
	getSettingsDialogAbilities,
	getSettingsDialogPage,
	getSettingsDialogResetValues,
	getSettingsDialogValues,
	getSettingsJumpLabel,
	hasSettingsOptions,
	rebootAfterSettingsSave,
	removeSettingsDialogData,
	requestSettingsDesktopNotifications,
	saveSettingsDialog,
	updateSettingsInsertButtons,
} from './settingsDialogContent'
import { highlightText, removeHighlights } from './textHighlighting'
import {
	createButtonControl,
	createCheckboxControl,
	createMulticheckboxControl,
	createMultitagControl,
	createNumberControl,
	createRadioControl,
	createTextControl,
} from './utils-oojs'
import { es6ClassToOoJsClass } from './utils-oojs-class'
import { createIcon } from './utils-window'

// eslint-disable-next-line jsdoc/require-jsdoc
export default function getSettingsDialogClass() {
	/**
	 * Class used to create a settings dialog.
	 *
	 * @augments ProcessDialog
	 */
	class SettingsDialog extends getProcessDialogClass() {
		// @ts-expect-error: https://phabricator.wikimedia.org/T358416
		static name = 'settingsDialog'

		static title = cd.s('sd-title')

		static actions = [
			{
				action: 'close',
				modes: ['settings', 'reboot', 'dataRemoved'],
				flags: ['safe', 'close'],
				disabled: true,
			},
			{
				action: 'save',
				modes: ['settings'],
				label: cd.s('sd-save'),
				flags: ['primary', 'progressive'],
				disabled: true,
			},
			{
				action: 'reset',
				modes: ['settings'],
				label: cd.s('sd-reset'),
				flags: ['destructive'],
				disabled: true,
			},
			{
				action: 'reboot',
				modes: ['reboot'],
				label: cd.s('sd-reload'),
				flags: ['primary', 'progressive'],
			},
		]

		static size = 'large'

		/** @type {OO.ui.StackLayout} */
		stack

		/** @type {OO.ui.PanelLayout} */
		loadingPanel

		/** @type {OO.ui.PanelLayout} */
		settingsPanel

		/** @type {OO.ui.PanelLayout} */
		rebootPanel

		/** @type {OO.ui.PanelLayout} */
		dataDeletedPanel

		/** @type {OO.ui.BookletLayout} */
		bookletLayout

		/** @type {OO.ui.SearchInputWidget} */
		searchInput

		/** @type {OO.ui.PanelLayout} */
		searchResultsPanel

		/** @type {string|undefined} */
		pageBeforeSearch

		/** @type {Element[]} */
		searchHighlightElements = []

		controls =
			/** @type {Expand<ControlTypesByName<(typeof import('./settings').default)['scheme']['controlTypes']>>} */ ({})

		/** @type {Partial<import('./settings').SettingsValues>} */
		loadedSettings

		/** @type {import('./settings').SettingsValues['insertButtons']} */
		insertButtons = []

		unsaved = false

		/**
		 * Create a settings dialog.
		 *
		 * @param {import('./settings').UiControlData['name']} [settingName]
		 */
		constructor(settingName) {
			super({ classes: ['cd-dialog-settings'] })
			this.settingName = settingName
		}

		/**
		 * OOUI native method to get the height of the window body.
		 *
		 * @override
		 * @returns {number}
		 * @see https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.ProcessDialog.html#getBodyHeight
		 * @ignore
		 */
		getBodyHeight() {
			return 600
		}

		/**
		 * OOUI native method that initializes window contents.
		 *
		 * @override
		 * @see https://doc.wikimedia .org/oojs-ui/master/js/OO.ui.ProcessDialog.html#initialize
		 * @see https://www.mediawiki.org/wiki/OOUI/Windows#Window_lifecycle
		 * @ignore
		 */
		initialize() {
			super.initialize()

			this.pushPending()

			this.loadingPanel = new OO.ui.PanelLayout({
				padded: true,
				expanded: false,
			})
			this.loadingPanel.$element.append($('<div>').text(cd.s('loading-ellipsis')))

			this.settingsPanel = new OO.ui.PanelLayout({
				padded: false,
				expanded: true,
			})
			this.searchInput = new OO.ui.SearchInputWidget({
				placeholder: cd.s('sd-search-placeholder'),
				classes: ['cd-settings-search'],
			})
			this.searchInput.$input.attr('aria-label', cd.s('sd-search-placeholder'))
			this.searchInput.$input.on('keydown', (event) => {
				if (event.key === 'Escape') {
					if (this.searchInput.getValue()) {
						this.searchInput.setValue('')
					} else {
						this.executeAction('close')
					}
					event.preventDefault()
					event.stopPropagation()
				}
			})
			this.searchInput.on('change', this.updateSearchResults)

			this.rebootPanel = new OO.ui.PanelLayout({
				padded: true,
				expanded: false,
			})
			this.rebootPanel.$element.append(
				$('<p>').text(cd.s('sd-saved', commentFormManager.maybeGetFormDataWontBeLostString())),
			)

			this.dataDeletedPanel = new OO.ui.PanelLayout({
				padded: true,
				expanded: false,
			})
			this.dataDeletedPanel.$element.append($('<p>').text(cd.s('sd-dataremoved')))

			this.stack = new OO.ui.StackLayout({
				items: [this.loadingPanel, this.settingsPanel, this.rebootPanel, this.dataDeletedPanel],
			})

			this.$body.append(this.stack.$element)

			return this
		}

		/**
		 * OOUI native method that returns a "setup" process which is used to set up a window for use in a
		 * particular context, based on the `data` argument.
		 *
		 * @override
		 * @param {object} data Dialog opening data
		 * @param {Partial<import('./settings').SettingsValues>} data.loadedSettings Loaded settings
		 * @returns {OO.ui.Process}
		 * @see https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.ProcessDialog.html#getSetupProcess
		 * @see https://www.mediawiki.org/wiki/OOUI/Windows#Window_lifecycle
		 * @ignore
		 */
		getSetupProcess({ loadedSettings }) {
			return super.getSetupProcess().next(() => {
				this.stack.setItem(this.loadingPanel)
				this.actions.setMode('settings')
				this.loadedSettings = loadedSettings
			})
		}

		/**
		 * OOUI native method that returns a "ready" process which is used to ready a window for use in a
		 * particular context, based on the `data` argument.
		 *
		 * @override
		 * @returns {OO.ui.Process}
		 * @see https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.ProcessDialog.html#getReadyProcess
		 * @see https://www.mediawiki.org/wiki/OOUI/Windows#Window_lifecycle
		 * @ignore
		 */
		getReadyProcess() {
			return super.getReadyProcess().next(() => {
				this.renderControls(getSettingsDialogValues(this.loadedSettings))

				this.stack.setItem(this.settingsPanel)
				document.addEventListener('click', this.clearSettingHighlight, true)
				this.goToSetting(this.settingName)
				this.actions.setAbilities({ close: true })

				this.popPending()
				if (!this.settingName) {
					this.searchInput.focus()
				}

				controller.addPreventUnloadCondition('dialog', () => this.isUnsaved())
			})
		}

		/**
		 * @override
		 * @ignore
		 */
		getTeardownProcess() {
			return super.getTeardownProcess().next(() => {
				document.removeEventListener('click', this.clearSettingHighlight, true)
			})
		}

		/**
		 * Clear the linked setting highlight before a click can highlight another setting.
		 *
		 * @protected
		 */
		clearSettingHighlight = () => {
			this.$body.find('.cd-setting-highlight').removeClass('cd-setting-highlight')
		}

		/**
		 * Show a settings page and focus and highlight the linked setting, if any.
		 *
		 * @param {import('./settings').UiControlData['name']} [name]
		 * @protected
		 */
		goToSetting(name) {
			const { name: pageName } = getSettingsDialogPage(name)
			if (this.searchInput.getValue()) {
				this.pageBeforeSearch = pageName
				this.searchInput.setValue('')
			}
			this.bookletLayout.setPage(pageName)
			this.clearSettingHighlight()
			if (!name || !Object.hasOwn(this.controls, name)) return

			const $field = this.controls[name].field.$element
			$field.addClass('cd-setting-highlight')
			const $focusable = OO.ui.findFocusable($field.find('.oo-ui-fieldLayout-field'))
			if ($focusable.length) {
				$focusable.trigger('focus')
			} else {
				$field.attr('tabindex', '-1').trigger('focus')
			}
			$field[0].scrollIntoView({ block: 'nearest' })
		}

		/**
		 * OOUI native method that returns a process for taking action.
		 *
		 * @override
		 * @param {string} action Symbolic name of the action.
		 * @returns {OO.ui.Process}
		 * @see https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.ProcessDialog.html#getActionProcess
		 * @ignore
		 */
		getActionProcess(action) {
			switch (action) {
				case 'save': {
					return new OO.ui.Process(async () => {
						this.pushPending()

						try {
							const requiresReboot = await saveSettingsDialog(
								this.getControlValues(),
								this.loadedSettings,
							)

							controller.removePreventUnloadCondition('dialog')

							if (requiresReboot) {
								this.stack.setItem(this.rebootPanel)
								this.actions.setMode('reboot')
							} else {
								this.close()
							}
						} catch (error) {
							this.handleError(error, 'error-settings-save', true)

							return
						}

						this.popPending()
					})
				}
				case 'reboot': {
					return new OO.ui.Process(async () => {
						this.close()
						await rebootAfterSettingsSave()
					})
				}
				case '':
				case 'close':
					return new OO.ui.Process(() => this.confirmClose())
				case 'reset': {
					return new OO.ui.Process(() => {
						if (confirm(cd.s('sd-reset-confirm'))) {
							const pageName = this.bookletLayout.getCurrentPageName()
							this.renderControls(getSettingsDialogResetValues())
							this.bookletLayout.setPage(/** @type {string} */ (pageName))
							this.updateSearchResults()
						}
					})
				}
				// No default
			}

			return super.getActionProcess(action)
		}

		/**
		 * Create widget fields with states of controls set according to setting values.
		 *
		 * @param {import('./settingsDialogContent').SettingsDialogValues} settingValues Values of settings
		 *   according to which to set the states of controls.
		 * @returns {OO.ui.PageLayout[]}
		 * @protected
		 */
		createPages(settingValues) {
			// eslint-disable-next-line no-one-time-vars/no-one-time-vars
			const pages = cd.settings.scheme.ui.map((pageData) => {
				const $fields = pageData.controls.map((data) => {
					const name = data.name

					switch (data.type) {
						case 'checkbox':
							this.controls[data.name] = createCheckboxControl({
								...data,
								value: '',
								selected: settingValues[data.name],
							})
							this.controls[data.name].input.on('change', this.updateAbilities)
							break
						case 'radio':
							this.controls[data.name] = createRadioControl({
								...data,
								selected: settingValues[data.name] ?? undefined,
							})
							this.controls[data.name].input.on('select', this.updateAbilities)
							break
						case 'text':
							this.controls[data.name] = createTextControl({
								...data,
								value: settingValues[data.name],
							})
							this.controls[data.name].input.on('change', this.updateAbilities)
							break
						case 'number':
							this.controls[data.name] = createNumberControl({
								...data,
								value: String(settingValues[data.name]),
							})
							this.controls[data.name].input.on('change', this.updateAbilities)
							break
						case 'multicheckbox':
							this.controls[data.name] = createMulticheckboxControl({
								...data,
								selected: settingValues[data.name],
							})
							this.controls[data.name].input.on('select', this.updateAbilities)
							break
						case 'multitag':
							this.controls[data.name] = createMultitagControl({
								...data,
								selected: getInsertButtonTags(this.insertButtons),
							})
							this.controls[data.name].input.on('change', () => {
								const tags = this.controls[data.name].input.getValue().map(String)
								this.insertButtons = updateSettingsInsertButtons(this.insertButtons, tags)
								this.updateAbilities()
							})
							break
						case 'button':
							this.controls[data.name] = createButtonControl(data)
							break
					}

					return this.controls[name].field.$element
				})

				// eslint-disable-next-line jsdoc/require-jsdoc
				return new (es6ClassToOoJsClass(
					/**
					 *
					 */
					class extends OO.ui.PageLayout {
						// eslint-disable-next-line jsdoc/require-jsdoc
						constructor() {
							super(pageData.name)
							this.$element.append($fields)
						}

						/**
						 * @override
						 */
						setupOutlineItem() {
							const outlineItem = /** @type {OO.ui.OutlineOptionWidget} */ (this.outlineItem)
							outlineItem.setLabel(pageData.label)
						}
					},
				))()
			})

			this.controls.removeData.input.connect(this, { click: this.removeData })
			this.controls.desktopNotifications.input.connect(this, {
				choose: this.onDesktopNotificationsSelectChange,
			})

			return pages
		}

		/**
		 * Render control widgets.
		 *
		 * @param {import('./settingsDialogContent').SettingsDialogValues} settingValues Values of settings
		 *   according to which to set the states of controls.
		 * @protected
		 */
		renderControls(settingValues) {
			this.insertButtons = settingValues.insertButtons ?? []
			this.bookletLayout = new OO.ui.BookletLayout({
				outlined: true,
			})
			this.bookletLayout.addPages(this.createPages(settingValues), 0)

			this.bookletLayout.getOutline()?.$element.before(this.searchInput.$element)
			this.bookletLayout.getOutline()?.on('choose', (item) => {
				if (this.searchInput.getValue().trim()) {
					this.pageBeforeSearch = /** @type {string} */ (item.getData())
					this.searchInput.setValue('')
				}
			})

			this.searchResultsPanel = new OO.ui.PanelLayout({
				expanded: true,
				padded: true,
				scrollable: true,
				classes: ['cd-settings-searchResults'],
			})
			this.searchResultsPanel.toggle(false)
			this.bookletLayout.$content.append(this.searchResultsPanel.$element)
			this.settingsPanel.$element.empty().append(this.bookletLayout.$element)

			this.updateAbilities()
		}

		/**
		 * Show matching settings using their live controls.
		 *
		 * @protected
		 */
		updateSearchResults = () => {
			const query = this.searchInput.getValue().trim()
			this.searchHighlightElements.forEach(removeHighlights)
			this.searchHighlightElements = []
			this.searchResultsPanel.$element.find('.cd-settings-search-jump').remove()
			if (query && !this.pageBeforeSearch) {
				this.pageBeforeSearch =
					this.bookletLayout.getCurrentPageName() || cd.settings.scheme.ui[0].name
			}

			cd.settings.scheme.ui.forEach((pageData) => {
				this.bookletLayout
					.getPage(pageData.name)
					?.$element.append(pageData.controls.map(({ name }) => this.controls[name].field.$element))
			})
			this.searchResultsPanel.$element.empty()
			this.bookletLayout.$content.children().not(this.searchResultsPanel.$element).toggle(!query)
			this.searchResultsPanel.toggle(Boolean(query))

			if (!query) {
				if (this.pageBeforeSearch) {
					this.bookletLayout.getOutline()?.selectItemByData(this.pageBeforeSearch)
					this.pageBeforeSearch = undefined
				}

				return
			}

			this.bookletLayout.getOutline()?.selectItem()
			cd.settings.scheme.ui.forEach((pageData) => {
				const $heading = $('<h3>').text(pageData.label)
				const pageMatches = highlightText($heading[0], query)
				if (pageMatches) {
					this.searchHighlightElements.push($heading[0])
				}
				const $fields = pageData.controls
					.filter((data) => {
						const control = this.controls[data.name]
						let $text = control.field.$label.add(control.field.$help)
						if (hasSettingsOptions(data)) {
							const input = /** @type {OO.ui.RadioSelectWidget | OO.ui.CheckboxMultiselectWidget} */ (
								control.input
							)
							input.getItems().forEach((item) => {
								$text = $text.add(/** @type {OO.ui.OptionWidget} */ (item).$label)
							})
						} else if (control.type === 'button') {
							$text = $text.add(control.input.$label)
						}

						const matches = $text.toArray().filter((element) => highlightText(element, query))
						this.searchHighlightElements.push(...matches)

						return pageMatches || Boolean(matches.length)
					})
					.map(({ name }) => {
						const { field, input } = this.controls[name]
						const settingLabel = field.$label.text()
						const label = getSettingsJumpLabel(settingLabel)
						const button = new OO.ui.ButtonWidget({
							classes: ['cd-settings-search-jump', 'cd-icon'],
							framed: false,
							label,
							invisibleLabel: true,
							title: label,
						})
						button.$button.append(createIcon(cdxIconArrowNext, 16).attr('aria-hidden', 'true'))
						button.on('click', () => this.goToSetting(name))
						const $anchor = settingLabel ? field.$label : input.$element
						$anchor.parent().prepend(button.$element)

						return field.$element
					})
				if ($fields.length) {
					this.searchResultsPanel.$element.append($heading, $fields)
				}
			})
			if (!this.searchResultsPanel.$element.children().length) {
				this.searchResultsPanel.$element.append($('<p>').text(cd.s('sd-search-noresults')))
			}
		}

		/**
		 * @returns {import('./settingsDialogContent').SettingsDialogValues}
		 * @protected
		 */
		getControlValues() {
			return Object.fromEntries(
				Object.entries(this.controls).flatMap(([name, control]) => {
					switch (control.type) {
						case 'checkbox':
							return [[name, control.input.isSelected()]]
						case 'radio':
							return [[name, control.input.findSelectedItem()?.getData()]]
						case 'multicheckbox':
							return [[name, control.input.findSelectedItemsData()]]
						case 'text':
						case 'number':
							return [[name, control.input.getValue()]]
						case 'multitag':
							return [[name, this.insertButtons]]
						default:
							return []
					}
				}),
			)
		}

		/**
		 * @override
		 * @returns {boolean}
		 */
		isUnsaved() {
			return this.stack.getCurrentItem() === this.settingsPanel && this.unsaved
		}

		/**
		 * Update the control states.
		 *
		 * @protected
		 */
		updateAbilities = () => {
			const { save, reset, unsaved, disabled } = getSettingsDialogAbilities(
				this.getControlValues(),
				this.loadedSettings,
			)
			this.unsaved = unsaved
			cd.settings.scheme.ui.forEach(({ controls }) => {
				controls.forEach(({ name }) => this.controls[name].input.setDisabled(disabled.has(name)))
			})
			this.actions.setAbilities({ save, reset })
		}

		/**
		 * Handler of the event of change of the desktop notifications radio select.
		 *
		 * @param {OO.ui.OptionWidget} option
		 * @protected
		 */
		onDesktopNotificationsSelectChange = (option) => {
			const value = /** @type {import('./settings').SettingsValues['desktopNotifications']} */ (
				option.getData()
			)
			requestSettingsDesktopNotifications(value, () => {
				this.controls.desktopNotifications.input.selectItemByData('none')
			})
		}

		/**
		 * Remove script data as requested by the user after confirmation.
		 *
		 * @protected
		 */
		removeData = async () => {
			if (confirm(cd.s('sd-removedata-confirm'))) {
				this.pushPending()

				try {
					await removeSettingsDialogData()
				} catch (error) {
					this.handleError(error, 'sd-error-removedata', false)

					return
				}

				this.stack.setItem(this.dataDeletedPanel)
				this.actions.setMode('dataRemoved')

				this.popPending()
			}
		}
	}

	es6ClassToOoJsClass(SettingsDialog)

	return SettingsDialog
}
