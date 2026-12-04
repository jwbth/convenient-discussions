import LocalStorageItem from './LocalStorageItem'
import TextMasker from './TextMasker'
import controller from './controller'
import cd from './loader/cd'
import { showMessageDialog } from './messageDialog'
import CdError from './shared/CdError'
import { areObjectsEqual } from './shared/utils-general'
import { saveGlobalOption, saveOptions } from './utils-api'
import { wrapHtml } from './utils-window'

/** @typedef {Partial<import('./settings').SettingsValues>} Settings */
/** @typedef {import('./settings').OnlySettingsOfType<'number'>} NumberSetting */
/** @typedef {import('./settings').UiControlData['name']} SettingControlName */

/**
 * @param {SettingControlName} [name]
 * @returns {import('./settings').UiPageData}
 */
export function getSettingsDialogPage(name) {
	const pages = cd.settings.scheme.ui

	return pages.find(({ controls }) => controls.some((field) => field.name === name)) ?? pages[0]
}

/**
 * @param {import('./settings').UiControlData} field
 * @returns {field is Extract<import('./settings').UiControlData, { type: 'radio' | 'multicheckbox' }>}
 */
export function hasSettingsOptions(field) {
	return field.type === 'radio' || field.type === 'multicheckbox'
}

/**
 * @param {string} label
 * @returns {string}
 */
export function getSettingsJumpLabel(label) {
	return label ? cd.s('sd-search-jump', label) : cd.s('sd-search-jump-unlabeled')
}

/**
 * @param {string} html
 * @param {Record<string, SettingControlName | undefined>} destinations
 * @param {string} [tagName]
 * @returns {JQuery}
 */
export function wrapSettingsDialogLinks(html, destinations, tagName) {
	/** @type {import('./utils-window').WrapCallbacks} */
	const callbacks = Object.fromEntries(
		Object.entries(destinations).map(([className, settingName]) => [
			className,
			(_event, button) => cd.settings.showDialogOnButtonClick(button, settingName),
		]),
	)
	const $content = wrapHtml(html, { callbacks, tagName })
	Object.keys(destinations).forEach((className) => {
		$content.find(`.${className} a:not([href])`).attr({ role: 'button', tabindex: '0' })
	})

	return $content
}

/**
 * Wait for all preference writes before the dialog can retry after a failure.
 *
 * @param {(Promise<unknown> | false)[]} writes
 * @returns {Promise<void>}
 */
export async function finishSettingsWrites(writes) {
	const results = await Promise.allSettled(writes.filter((write) => write !== false))
	const failure = results.find((result) => result.status === 'rejected')
	if (failure) throw failure.reason
}

/**
 * @typedef {Partial<
 *   Omit<import('./settings').DocumentedSettingsValues, NumberSetting> &
 *   Record<NumberSetting, string | number>
 * >} SettingsDialogValues
 */

/** @typedef {import('./settings').SettingsValues['insertButtons']} InsertButtons */

/**
 * @returns {Promise<Settings>}
 */
export async function loadSettingsDialog() {
	const loaded = await cd.settings.load({ omitLocal: true })
	cd.settings.initUi()

	// The user may have cleared their persisted settings from a previous dialog.
	return Object.keys(loaded).length ? loaded : { ...cd.settings.get() }
}

/**
 * @param {Settings} settings
 * @returns {SettingsDialogValues}
 */
export function getSettingsDialogValues(settings) {
	const { scheme } = cd.settings
	const values = { ...scheme.default, ...settings }

	return Object.fromEntries(
		scheme.ui.flatMap(({ controls }) =>
			controls
				.filter((field) => field.type !== 'button')
				.map((field) => {
					switch (field.type) {
						case 'multitag':
						case 'multicheckbox':
							return [field.name, Array.isArray(values[field.name]) ? [...values[field.name]] : []]
						default:
							return [field.name, values[field.name]]
					}
				}),
		),
	)
}

/**
 * @returns {SettingsDialogValues}
 */
export function getSettingsDialogResetValues() {
	return getSettingsDialogValues({})
}

/**
 * @param {InsertButtons} buttons
 * @returns {string[]}
 */
export function getInsertButtonTags(buttons) {
	return buttons.map((button) => (Array.isArray(button) ? button.join(';') : button))
}

/**
 * Preserve the stored values of retained chips. Different values can have the same visible tag.
 *
 * @param {InsertButtons} previous
 * @param {string[]} tags
 * @returns {InsertButtons}
 */
export function updateSettingsInsertButtons(previous, tags) {
	const previousTags = getInsertButtonTags(previous)
	const available = previous.map((button, index) => ({ button, tag: previousTags[index] }))

	return tags.flatMap((tag) => {
		const index = available.findIndex((entry) => entry.tag === tag)
		if (index !== -1) return [available.splice(index, 1)[0].button]

		const textMasker = new TextMasker(tag).mask(/\\[+;\\]/g)
		const [, snippet = '', label] = textMasker.getText().match(/^(.*?)(?:;(.+))?$/) ?? []
		if (!snippet.replace(/^ +$/, '')) return []

		const text = textMasker.unmaskText(snippet)

		return label ? [[text, textMasker.unmaskText(label)]] : [[text]]
	})
}

/**
 * @param {string | JQuery | undefined} content
 * @returns {string}
 */
export function getSettingsText(content) {
	return typeof content === 'string' ? content : content?.text() || ''
}

/**
 * @param {{ min: number, max: number }} bounds
 * @param {string | number | undefined} value
 * @returns {boolean}
 */
export function isSettingsNumberValid({ min, max }, value) {
	const number = Number(value)

	return Number.isInteger(number) && number >= min && number <= max
}

/**
 * @param {SettingsDialogValues} values
 * @param {Settings} loaded
 * @returns {Settings}
 */
export function collectSettingsDialogValues(values, loaded) {
	const { scheme } = cd.settings
	const result = { ...scheme.default }
	scheme.ui.forEach(({ controls }) =>
		controls.forEach((field) => {
			if (field.type === 'button') return

			switch (field.type) {
				case 'number':
					result[field.name] = Number(values[field.name])
					break
				case 'radio': {
					const value = values[field.name]
					Object.assign(result, {
						[field.name]: field.options.some(({ data }) => data === value)
							? value
							: scheme.default[field.name],
					})
					break
				}
				case 'multicheckbox':
					result[field.name] = field.options
						.filter(({ data }) => values[field.name]?.includes(data))
						.map(({ data }) => data)
					break
				case 'multitag':
					result.insertButtons = values.insertButtons ?? []
					result['insertButtons-altered'] = !areObjectsEqual(
						result.insertButtons,
						scheme.default.insertButtons,
					)
					break
				default:
					Object.assign(result, { [field.name]: values[field.name] })
			}
		}),
	)
	scheme.states.forEach((name) => {
		if (name !== 'insertButtons-altered' && name in loaded) {
			Object.assign(result, { [name]: loaded[name] })
		}
	})

	return result
}

/**
 * @param {SettingsDialogValues} values
 * @returns {Set<SettingControlName>}
 */
function getDisabledSettingsDialogControls(values) {
	/** @type {[SettingControlName, boolean][]} */
	const dependencies = [
		['collapseThreads', !values.enableThreads],
		['collapseThreadsLevel', !values.enableThreads || !values.collapseThreads],
		['collapseThreadsByMutees', !values.enableThreads],
		['hideTimezone', values.timestampFormat === 'relative'],
		[
			'notifyCollapsedThreads',
			values.desktopNotifications === 'none' && values.notifications === 'none',
		],
		['outdentLevel', !values.outdent],
		['showContribsLink', values.commentDisplay !== 'spacious'],
		['useTemplateData', !values.autocompleteTypes?.includes('templates')],
	]

	return new Set(dependencies.filter(([, disabled]) => disabled).map(([name]) => name))
}

/**
 * @param {SettingsDialogValues} values
 * @param {Settings} loaded
 * @returns {{ save: boolean, reset: boolean, unsaved: boolean, disabled: Set<SettingControlName> }}
 */
export function getSettingsDialogAbilities(values, loaded) {
	const initial = getSettingsDialogValues(loaded)
	const collected = collectSettingsDialogValues(values, loaded)
	const numbers = cd.settings.scheme.ui
		.flatMap(({ controls }) => controls)
		.filter((field) => field.type === 'number')
	const invalid = numbers.some((field) => !isSettingsNumberValid(field, values[field.name]))
	const invalidEdit =
		invalid && numbers.some(({ name }) => String(values[name]) !== String(initial[name]))
	const unsaved =
		invalidEdit || !areObjectsEqual(collected, collectSettingsDialogValues(initial, loaded))

	return {
		save: unsaved && !invalid,
		reset:
			invalidEdit ||
			!areObjectsEqual(
				collected,
				collectSettingsDialogValues(getSettingsDialogResetValues(), loaded),
			),
		unsaved,
		disabled: getDisabledSettingsDialogControls(values),
	}
}

/**
 * @param {SettingsDialogValues} values
 * @param {Settings} loaded
 * @returns {Promise<boolean>} Whether the current page must reboot to apply the changes.
 */
export async function saveSettingsDialog(values, loaded) {
	const next = collectSettingsDialogValues(values, loaded)
	const initial = collectSettingsDialogValues(getSettingsDialogValues(loaded), loaded)
	const shouldReboot = cd.settings.scheme.ui.some(({ controls }) =>
		controls.some(
			({ name, requiresReboot }) =>
				name !== 'removeData' && requiresReboot && !areObjectsEqual(next[name], initial[name]),
		),
	)

	await cd.settings.save(next)
	cd.settings.set(next)

	return shouldReboot
}

/**
 * @returns {Promise<void>}
 */
export async function rebootAfterSettingsSave() {
	if (!(await controller.rebootPage())) {
		location.reload()
	}
}

/**
 * @returns {Promise<void>}
 */
export async function removeSettingsDialogData() {
	await finishSettingsWrites([
		saveOptions({
			[cd.g.localSettingsOptionName]: null,
			[cd.g.visitsOptionName]: null,
			[cd.g.subscriptionsOptionName]: null,
		}),
		saveGlobalOption(cd.g.settingsOptionName, null),
	])
	for (const name of [
		'commentForms',
		'thanks',
		'seenRenderedChanges',
		'collapsedThreads',
		'mutedUsers',
	]) {
		new LocalStorageItem(name).removeItem()
	}
}

/**
 * @param {import('./settings').SettingsValues['desktopNotifications']} value
 * @param {() => void} onDenied Revert the selection if it still needs permission.
 */
export function requestSettingsDesktopNotifications(value, onDenied) {
	if (
		value === 'none' ||
		typeof Notification === 'undefined' ||
		Notification.permission === 'granted'
	)
		return

	showMessageDialog(cd.s('dn-grantpermission'))
	Notification.requestPermission((permission) => {
		if (permission !== 'granted') onDenied()
	})
}

/**
 * @param {unknown} error
 * @param {'load' | 'save' | 'remove'} action
 * @returns {import('./processDialogError').ProcessDialogError}
 */
export function describeSettingsDialogError(error, action) {
	cd.debug.logWarn(error)
	const recoverable = error instanceof CdError && action !== 'remove'
	const messageKey = {
		load: 'error-settings-load',
		save: 'error-settings-save',
		remove: 'sd-error-removedata',
	}[action]
	const message =
		error instanceof CdError
			? cd.s(messageKey) +
				(error.getType() === 'network' ? cd.mws('word-separator') + cd.s('error-network') : '')
			: cd.s('error-javascript')

	return {
		message,
		recoverable,
		closeOnDismiss: action === 'remove' || (action === 'load' && !recoverable),
	}
}
