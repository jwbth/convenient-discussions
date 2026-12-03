import $ from 'jquery'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'

import cd from '../src/loader/cd'
import settings from '../src/settings'
import {
	collectSettingsDialogValues,
	getSettingsDialogAbilities,
	getSettingsDialogResetValues,
	getSettingsDialogValues,
	saveSettingsDialog,
} from '../src/settingsDialogContent'
import * as api from '../src/utils-api'
import { initDayjs } from '../src/utils-date'

import { initCommonsGlobals } from './utils-wikiGlobals'

beforeAll(async () => {
	vi.stubGlobal('$', $)
	initCommonsGlobals({ defaultInsertButtons: ['plain', ['[[Example]]', 'Example']] })
	cd.s = cd.sParse = (key) => key
	cd.i18n = {}
	cd.g.timestampTools.user.dateFormat = 'H:i'
	cd.user = /** @type {import('../src/User').default} */ ({ isRegistered: () => true })
	initDayjs()

	const load = vi.spyOn(settings, 'load').mockResolvedValue({})
	const save = vi.spyOn(settings, 'save').mockResolvedValue()
	await settings.getInitPromise()
	load.mockRestore()
	save.mockRestore()
	settings.initUi()
})

afterEach(() => {
	vi.restoreAllMocks()
})

afterAll(() => {
	vi.unstubAllGlobals()
})

test('keeps older saved data and uses defaults for controls missing from storage', () => {
	const loaded = { 'authorsSort': /** @type {const} */ ('date'), 'upload-onboarded': true }
	const values = getSettingsDialogValues(loaded)

	expect(values.insertButtons).toEqual(['plain', '[[Example]];Example'])
	expect(getSettingsDialogAbilities(values, loaded).save).toBe(false)
	const collected = collectSettingsDialogValues({ ...values, showToolbar: false }, loaded)
	expect(collected).toMatchObject({
		'authorsSort': 'date',
		'upload-onboarded': true,
		'insertButtons': ['plain', ['[[Example]]', 'Example']],
		'insertButtons-altered': false,
		'showToolbar': false,
	})
})

test('collects insert button tags and treats checkbox selection order as independent of edits', () => {
	const loaded = { insertButtons: ['literal;text'] }
	const values = getSettingsDialogValues(loaded)
	const autocompleteTypes = [...(values.autocompleteTypes ?? [])].reverse()
	expect(getSettingsDialogAbilities({ ...values, autocompleteTypes }, loaded).unsaved).toBe(false)
	expect(
		collectSettingsDialogValues({ ...values, showToolbar: false }, loaded).insertButtons,
	).toEqual(['literal;text'])

	const collected = collectSettingsDialogValues(
		{
			...values,
			insertButtons: [String.raw`a\;b;Label`, 'literal;text', '  '],
		},
		loaded,
	)
	expect(collected.insertButtons).toEqual([[String.raw`a\;b`, 'Label'], 'literal;text'])
	expect(collected['insertButtons-altered']).toBe(true)
})

test('keeps invalid numeric edits unsaved and resets the fields and their dependencies', () => {
	const loaded = { commentDisplay: /** @type {const} */ ('compact') }
	const values = getSettingsDialogValues(loaded)
	const edited = { ...values, outdent: false, collapseThreadsLevel: '1.5', autocompleteTypes: [] }
	const abilities = getSettingsDialogAbilities(edited, loaded)
	expect(abilities).toMatchObject({ save: false, reset: true, unsaved: true })
	expect(abilities.disabled).toEqual(
		new Set(['outdentLevel', 'showContribsLink', 'useTemplateData']),
	)
	expect(
		collectSettingsDialogValues({ ...values, collapseThreadsLevel: '' }, loaded)
			.collapseThreadsLevel,
	).toBe(0)

	const reset = getSettingsDialogResetValues()
	expect(reset.commentDisplay).toBe('spacious')
	expect(getSettingsDialogAbilities(reset, loaded)).toMatchObject({
		save: true,
		reset: false,
		unsaved: true,
	})
})

test('waits for both preference writes before rejecting the save without applying the draft', async () => {
	const failure = new Error('Local preferences failed')
	const { promise, resolve } = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers())
	const local = vi.spyOn(api, 'saveLocalOption').mockRejectedValue(failure)
	const global = vi.spyOn(api, 'saveGlobalOption').mockReturnValue(promise)
	const apply = vi.spyOn(settings, 'set')
	const loaded = { ...settings.scheme.default }
	const values = {
		...getSettingsDialogValues(loaded),
		signaturePrefix: 'example',
		enableThreads: false,
	}
	const rejected = vi.fn()
	const result = saveSettingsDialog(values, loaded).catch(rejected)
	await Promise.resolve()

	expect(local).toHaveBeenCalledOnce()
	expect(global).toHaveBeenCalledOnce()
	expect(rejected).not.toHaveBeenCalled()
	expect(apply).not.toHaveBeenCalled()
	resolve()
	await result
	expect(rejected).toHaveBeenCalledWith(failure)
	expect(apply).not.toHaveBeenCalled()

	local.mockResolvedValue()
	await expect(saveSettingsDialog(values, loaded)).resolves.toBe(true)
	expect(apply).toHaveBeenCalledWith(
		expect.objectContaining({
			signaturePrefix: 'example',
			enableThreads: false,
		}),
	)
})
