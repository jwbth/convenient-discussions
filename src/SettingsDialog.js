import { cdxIconArrowNext } from '@wikimedia/codex-icons'

import LocalStorageItem from './LocalStorageItem'
import ProcessDialog from './ProcessDialog'
import commentFormManager from './commentFormManager'
import controller from './controller'
import cd from './loader/cd'
import { showMessageDialog } from './messageDialog'
import { areObjectsEqual } from './shared/utils-general'
import { highlightText, removeHighlights } from './textHighlighting'
import { saveGlobalOption, saveLocalOption } from './utils-api'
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
	class SettingsDialog extends ProcessDialog {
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

		/**
		 * @override
		 */
		static cdKey = 'sd'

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

		/** @type {Partial<import('./settings').SettingsValues>} */
		collectedSettings

		/**
		 * Create a settings dialog.
		 *
		 * @param {string} [initialPageName]
		 * @param {string} [focusSelector]
		 */
		constructor(initialPageName, focusSelector) {
			super({ classes: ['cd-dialog-settings'] })
			this.initialPageName = initialPageName
			this.focusSelector = focusSelector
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
				// this.settings can be empty after removing the data using the relevant functionality in the
				// UI.
				if (!Object.keys(this.loadedSettings).length) {
					this.loadedSettings = cd.settings.get()
				}

				this.renderControls(this.loadedSettings)

				this.stack.setItem(this.settingsPanel)
				document.addEventListener('click', this.clearSettingHighlight, true)
				this.goToSetting(this.initialPageName || undefined, this.focusSelector)
				this.actions.setAbilities({ close: true })

				this.popPending()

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
		 * @param {string} [pageName]
		 * @param {string} [focusSelector]
		 * @protected
		 */
		goToSetting(pageName = cd.settings.scheme.ui[0].name, focusSelector) {
			if (this.searchInput.getValue()) {
				this.pageBeforeSearch = pageName
				this.searchInput.setValue('')
			}
			this.bookletLayout.setPage(pageName)
			this.clearSettingHighlight()
			if (!focusSelector) return

			const $target = this.bookletLayout.getPage(pageName)?.$element.find(focusSelector).first()
			if (!$target?.length) return

			const $field = $target.closest('.oo-ui-fieldLayout')
			if (!$field.length) {
				$target.trigger('focus')

				return
			}
			$field.addClass('cd-setting-highlight')
			const $focusable = !$target.is($field) && OO.ui.isFocusableElement($target)
				? $target
				: OO.ui.findFocusable($field.find('.oo-ui-fieldLayout-field'))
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
							const collectedSettings = this.collectSettings()
							const requiresReboot = this.areRebootSettingsChanged(collectedSettings)
							await cd.settings.save(collectedSettings)
							cd.settings.set(collectedSettings)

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
						if (!(await controller.rebootPage())) {
							location.reload()
						}
					})
				}
				case 'close': {
					return new OO.ui.Process(() => {
						this.confirmClose()
					})
				}
				case 'reset': {
					return new OO.ui.Process(() => {
						if (confirm(cd.s('sd-reset-confirm'))) {
							const pageName = this.bookletLayout.getCurrentPageName()
							this.renderControls(cd.settings.scheme.default)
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
		 * @param {Partial<import('./settings').SettingsValues>} settingValues Values of settings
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
						case 'checkbox': {
							const nameTyped = /** @type {import('./settings').OnlySettingsOfType<'checkbox'>} */ (
								name
							)
							this.controls[nameTyped] = createCheckboxControl({
								.../** @type {import('./utils-oojs').CheckboxControlOptions} */ (data),
								selected: /** @type {boolean} */ (settingValues[nameTyped]),
							})
							this.controls[nameTyped].input.on('change', this.updateAbilities)
							break
						}

						case 'radio': {
							const nameTyped = /** @type {import('./settings').OnlySettingsOfType<'radio'>} */ (
								name
							)
							this.controls[nameTyped] = createRadioControl({
								.../** @type {import('./utils-oojs').RadioControlOptions} */ (data),
								selected: /** @type {string} */ (settingValues[nameTyped]),
							})
							this.controls[nameTyped].input.on('select', this.updateAbilities)
							break
						}

						case 'text': {
							const nameTyped = /** @type {import('./settings').OnlySettingsOfType<'text'>} */ (
								name
							)
							this.controls[nameTyped] = createTextControl({
								.../** @type {import('./utils-oojs').TextControlOptions} */ (data),
								value: /** @type {string} */ (settingValues[nameTyped]),
							})
							this.controls[nameTyped].input.on('change', this.updateAbilities)
							break
						}

						case 'number': {
							const nameTyped = /** @type {import('./settings').OnlySettingsOfType<'number'>} */ (
								name
							)
							this.controls[nameTyped] = createNumberControl({
								.../** @type {import('./utils-oojs').NumberControlOptions} */ (data),
								value: /** @type {string} */ (/** @type {unknown} */ (settingValues[nameTyped])),
							})
							this.controls[nameTyped].input.on('change', this.updateAbilities)
							break
						}

						case 'multicheckbox': {
							const nameTyped =
								/** @type {import('./settings').OnlySettingsOfType<'multicheckbox'>} */ (name)
							this.controls[nameTyped] = createMulticheckboxControl({
								.../** @type {import('./utils-oojs').MulticheckboxControlOptions} */ (data),
								selected: /** @type {string[]} */ (settingValues[nameTyped]),
							})
							this.controls[nameTyped].input.on('select', this.updateAbilities)
							break
						}

						case 'multitag': {
							const nameTyped = /** @type {import('./settings').OnlySettingsOfType<'multitag'>} */ (
								name
							)
							this.controls[nameTyped] = createMultitagControl({
								.../** @type {import('./utils-oojs').MultitagControlOptions} */ (data),
								selected: /** @type {string[]} */ (settingValues[nameTyped]),
							})
							this.controls[nameTyped].input.on('change', this.updateAbilities)
							break
						}

						case 'button': {
							const nameTyped = /** @type {import('./settings').OnlySettingsOfType<'button'>} */ (
								name
							)
							this.controls[nameTyped] = createButtonControl({
								.../** @type {import('./utils-oojs').ButtonControlOptions} */ (data),
							})
							break
						}
					}

					return this.controls[name].field.$element.attr('data-cd-setting', name)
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
		 * @param {Partial<import('./settings').SettingsValues>} settingValues Values of settings
		 *   according to which to set the states of controls.
		 * @protected
		 */
		renderControls(settingValues) {
			cd.settings.initUi()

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
				this.pageBeforeSearch = this.bookletLayout.getCurrentPageName() || cd.settings.scheme.ui[0].name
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
					.filter(({ name }) => {
						const control = this.controls[name]
						let $text = control.field.$label.add(control.field.$help)
						if (control.type === 'radio' || control.type === 'multicheckbox') {
							control.input.getItems().forEach((item) => {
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
						const label = settingLabel ? cd.s('sd-search-jump', settingLabel) : cd.s('sd-search-jump-unlabeled')
						const button = new OO.ui.ButtonWidget({
							classes: ['cd-settings-search-jump', 'cd-icon'],
							framed: false,
							label,
							invisibleLabel: true,
							title: label,
						})
						button.$button.append(createIcon(cdxIconArrowNext, 16).attr('aria-hidden', 'true'))
						button.on('click', () => this.goToSetting(pageData.name, `[data-cd-setting="${name}"]`))
						const $anchor = settingLabel ? field.$label : input.$element
						$anchor.after(button.$element)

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
		 * Get an object with settings related to states (see {@link cd.settings.scheme}).
		 *
		 * @returns {Partial<import('./settings').SettingsValues>}
		 * @protected
		 */
		getStateSettings() {
			return cd.settings.scheme.states.reduce((obj, state) => {
				obj[state] = /** @type {any} */ (this.loadedSettings[state])

				return obj
			}, /** @type {Partial<import('./settings').SettingsValues>} */ ({}))
		}

		/**
		 * Get setting values from controls.
		 *
		 * @returns {Partial<import('./settings').SettingsValues>}
		 * @protected
		 */
		collectSettings() {
			this.collectedSettings = Object.entries(this.controls).reduce(
				(settingsValues, [name, control]) => {
					const n = /** @type {keyof import('./settings').DocumentedSettingsValues} */ (name)
					/**
					 * @typedef {Partial<import('./settings').DocumentedSettingsValues>[keyof import('./settings').DocumentedSettingsValues]} RelevantSettingType
					 */

					switch (control.type) {
						case 'checkbox': {
							const nTyped = /** @type {import('./settings').OnlySettingsOfType<'checkbox'>} */ (n)
							settingsValues[nTyped] = control.input.isSelected()
							break
						}

						case 'radio': {
							const nTyped = /** @type {import('./settings').OnlySettingsOfType<'radio'>} */ (n)
							settingsValues[nTyped] = /** @type {any} */ (
								control.input.findSelectedItem()?.getData() || cd.settings.scheme.default[nTyped]
							)
							break
						}

						case 'text': {
							const nTyped = /** @type {import('./settings').OnlySettingsOfType<'text'>} */ (n)
							settingsValues[nTyped] = control.input.getValue()
							break
						}

						case 'number': {
							const nTyped = /** @type {import('./settings').OnlySettingsOfType<'number'>} */ (n)
							settingsValues[nTyped] = Number(control.input.getValue())
							break
						}

						case 'multicheckbox': {
							const nTyped =
								/** @type {import('./settings').OnlySettingsOfType<'multicheckbox'>} */ (n)
							settingsValues[nTyped] = /** @type {any} */ (control.input.findSelectedItemsData())
							break
						}

						case 'multitag': {
							const nTyped = /** @type {import('./settings').OnlySettingsOfType<'multitag'>} */ (n)
							settingsValues[nTyped] = (control.uiToData || ((val) => val)).call(
								null,
								/** @type {string[]} */ (control.input.getValue()),
							)
							break
						}
					}

					return settingsValues
				},
				/** @type {Partial<import('./settings').SettingsValues>} */ ({}),
			)

			return {
				...cd.settings.scheme.default,
				...this.collectedSettings,
				...this.getStateSettings(),
				'insertButtons-altered':
					JSON.stringify(this.collectedSettings.insertButtons) !==
					JSON.stringify(cd.settings.scheme.default.insertButtons),
			}
		}

		/**
		 * Check if any setting whose control requires reboot has been changed.
		 *
		 * @param {Partial<import('./settings').SettingsValues>} collectedSettings
		 * @returns {boolean}
		 * @protected
		 */
		areRebootSettingsChanged(collectedSettings) {
			const loadedSettings = {
				...cd.settings.scheme.default,
				...this.loadedSettings,
			}

			return cd.settings.scheme.ui
				.flatMap((pageData) => pageData.controls)
				.some((controlData) => {
					const name = /** @type {keyof import('./settings').SettingsValues} */ (controlData.name)

					return (
						controlData.requiresReboot &&
						!areObjectsEqual(collectedSettings[name], loadedSettings[name])
					)
				})
		}

		/**
		 * Update the control states.
		 *
		 * @protected
		 */
		updateAbilities = async () => {
			const threadsEnabled = this.controls.enableThreads.input.isSelected()
			this.controls.collapseThreads.input.setDisabled(!threadsEnabled)
			this.controls.collapseThreadsLevel.input.setDisabled(
				!threadsEnabled || !this.controls.collapseThreads.input.isSelected(),
			)
			this.controls.collapseThreadsByMutees.input.setDisabled(!threadsEnabled)
			this.controls.hideTimezone.input.setDisabled(
				this.controls.timestampFormat.input.findSelectedItem()?.getData() === 'relative',
			)
			this.controls.notifyCollapsedThreads.input.setDisabled(
				this.controls.desktopNotifications.input.findSelectedItem()?.getData() === 'none' &&
					this.controls.notifications.input.findSelectedItem()?.getData() === 'none',
			)
			this.controls.outdentLevel.input.setDisabled(!this.controls.outdent.input.isSelected())
			this.controls.showContribsLink.input.setDisabled(
				this.controls.commentDisplay.input.findSelectedItem()?.getData() !== 'spacious',
			)
			this.controls.useTemplateData.input.setDisabled(
				!(
					/** @type {import('./RadioOptionWidget').default} */ (
						this.controls.autocompleteTypes.input.findItemFromData('templates')
					).isSelected()
				),
			)

			let valid = true
			await Promise.all(
				Object.values(this.controls)
					.filter((control) => control.type === 'number')
					.map((control) => control.input.getValidity()),
			).catch(() => {
				valid = false
			})

			const collectedSettings = this.collectSettings()
			this.actions.setAbilities({
				save: !areObjectsEqual(collectedSettings, this.loadedSettings) && valid,
				reset: !areObjectsEqual(
					{ ...collectedSettings },
					{
						...cd.settings.scheme.default,
						...cd.settings.scheme.resetsTo,
						...this.getStateSettings(),
					},
				),
			})
		}

		/**
		 * Handler of the event of change of the desktop notifications radio select.
		 *
		 * @param {OO.ui.OptionWidget} option
		 * @protected
		 */
		onDesktopNotificationsSelectChange = (option) => {
			if (typeof Notification === 'undefined') return

			if (option.getData() !== 'none' && Notification.permission !== 'granted') {
				showMessageDialog(cd.s('dn-grantpermission'))
				Notification.requestPermission((permission) => {
					if (permission !== 'granted') {
						this.controls.desktopNotifications.input.selectItemByData('none')
					}
				})
			}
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
					await Promise.all([
						saveLocalOption(cd.g.localSettingsOptionName, null),
						saveLocalOption(cd.g.visitsOptionName, null),
						saveLocalOption(cd.g.subscriptionsOptionName, null),
						saveGlobalOption(cd.g.settingsOptionName, null),
					])
				} catch (error) {
					this.handleError(error, 'sd-error-removedata', false)

					return
				}

				new LocalStorageItem('commentForms').removeItem()
				new LocalStorageItem('thanks').removeItem()
				new LocalStorageItem('seenRenderedChanges').removeItem()
				new LocalStorageItem('collapsedThreads').removeItem()
				new LocalStorageItem('mutedUsers').removeItem()

				this.stack.setItem(this.dataDeletedPanel)
				this.actions.setMode('dataRemoved')

				this.popPending()
			}
		}
	}

	es6ClassToOoJsClass(SettingsDialog)

	return SettingsDialog
}
