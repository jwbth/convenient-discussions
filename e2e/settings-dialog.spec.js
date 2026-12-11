// @ts-check
import { expect, test } from '@playwright/test'

import {
	getApiRequestParams,
	interceptUserOptionWrites,
	MEDIAWIKI_API,
} from './helpers/mediawiki-api.js'
import {
	canUnload,
	DEV_STARTUP_URL,
	setupConvenientDiscussions,
	TEST_PAGES,
} from './helpers/test-utils.js'

const url = `${TEST_PAGES.JWBTH_TEST}?uselang=en`
const settings = { commentDisplay: 'spacious', desktopNotifications: 'none' }

/**
 * @param {import('@playwright/test').Page} page
 * @param {import('../src/settings.js').UiControlData['name']} field
 */
async function openSettings(page, field) {
	await page.evaluate((name) => window.convenientDiscussions.tests.showSettingsDialog(name), field)

	return page.getByRole('dialog', { name: 'Convenient Discussions settings' })
}

test('retries loading settings and focuses the initially requested control', async ({ page }) => {
	await interceptUserOptionWrites(page)
	await setupConvenientDiscussions(page, { url, settings })
	const response = Promise.withResolvers()
	let firstLoad = true
	await page.route(MEDIAWIKI_API, async (route) => {
		const params = await getApiRequestParams(route.request())
		if (firstLoad && params.get('meta') === 'userinfo') {
			firstLoad = false
			await response.promise
			await route.fulfill({ json: { error: { code: 'readonly', info: 'Test load rejected' } } })
		} else {
			await route.fallback()
		}
	})

	try {
		await page.evaluate(() => {
			void window.convenientDiscussions.tests.showSettingsDialog('signaturePrefix')
		})
		const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
		await expect(dialog.getByRole('progressbar')).toBeVisible()

		response.resolve(undefined)
		await expect(dialog.getByText("Couldn't load the settings", { exact: false })).toBeVisible()
		await dialog.getByRole('button', { name: 'Try again', exact: true }).click()
		await expect(dialog.getByRole('textbox', { name: /^Signature prefix/ })).toBeFocused()
	} finally {
		response.resolve(undefined)
	}
})

test('validates number settings, retries a failed save, and offers to reload', async ({ page }) => {
	await page.setViewportSize({ width: 1000, height: 500 })
	const response = Promise.withResolvers()
	const interval = '"highlightNewInterval":42'
	let firstSave = true
	const writes = await interceptUserOptionWrites(page, async (action, changes) => {
		if (firstSave && changes.some((change) => change.includes(interval))) {
			firstSave = false
			await response.promise

			return { error: { code: 'readonly', info: 'Test save rejected' } }
		}

		return { [action]: 'success' }
	})
	await setupConvenientDiscussions(page, {
		url,
		settings: { ...settings, highlightNewInterval: 15 },
	})

	try {
		const dialog = await openSettings(page, 'highlightNewInterval')
		const number = dialog.getByRole('spinbutton', { name: /Minutes to pass between page loads/ })
		const save = dialog.getByRole('button', { name: 'Save', exact: true })
		await number.fill('')
		await number.press('-')
		await expect(save).toBeDisabled()
		await number.fill('-1')
		await expect(save).toBeDisabled()
		await number.fill('42')
		const body = dialog.locator('.cdx-dialog__body')
		const scrollTop = await body.evaluate((element) => {
			element.scrollTop = element.scrollHeight

			return element.scrollTop
		})
		expect(scrollTop).toBeGreaterThan(0)
		await save.click()

		await expect(dialog.getByRole('progressbar')).toBeInViewport()
		await expect(body).toHaveJSProperty('scrollTop', scrollTop)
		await expect(save).toBeDisabled()
		await page.keyboard.press('Escape')
		await expect(dialog).toBeVisible()
		expect(await canUnload(page)).toBe(false)

		response.resolve(undefined)
		await expect(
			dialog.getByText("Couldn't save the settings to the server.", { exact: false }),
		).toBeVisible()
		await dialog.getByRole('button', { name: 'Try again', exact: true }).click()
		await expect(dialog.getByText('The settings have been saved.', { exact: false })).toBeVisible()
		await expect(dialog.getByRole('button', { name: 'Reload', exact: true })).toBeEnabled()
		expect(writes.filter((write) => write.includes(interval))).toHaveLength(2)
		expect(await canUnload(page)).toBe(true)
		await page.keyboard.press('Escape')
		await expect(dialog).toBeHidden()
	} finally {
		response.resolve(undefined)
	}
})

test('saves text, multicheckbox and text insert buttons across page and search changes', async ({
	page,
}) => {
	const writes = await interceptUserOptionWrites(page)
	await setupConvenientDiscussions(page, {
		url,
		settings: {
			...settings,
			autocompleteTypes: ['mentions', 'templates'],
			insertButtons: ['Example'],
		},
	})
	await page.setViewportSize({ width: 420, height: 680 })
	await page.evaluate(() => {
		const root = document.documentElement
		root.classList.remove('skin-theme-clientpref-day', 'skin-theme-clientpref-os')
		root.classList.add('skin-theme-clientpref-night')
	})
	const dialog = await openSettings(page, 'autocompleteTypes')
	await dialog.getByRole('checkbox', { name: 'templates', exact: true }).uncheck()
	await expect(
		dialog.getByRole('checkbox', { name: 'Use TemplateData in template autocomplete' }),
	).toBeDisabled()

	const newSnippet = ['New snippet', 'Test']
	const newButton = newSnippet.join(';')
	const chipInput = dialog.getByRole('textbox', { name: 'Text insert buttons', exact: true })
	await dialog.getByText('Text insert buttons', { exact: true }).click()
	await expect(chipInput).toBeFocused()
	await chipInput.fill(newButton)
	await chipInput.press('Enter')
	const chip = dialog.getByRole('option', { name: newButton, exact: true })
	await expect(chip).toBeVisible()
	await chipInput.fill(newButton)
	await chipInput.press('Enter')
	await expect(chip).toHaveCount(1)
	await chipInput.clear()

	await chip.press('Alt+ArrowUp')
	const chips = dialog.getByRole('option')
	await expect(chips).toHaveText([newButton, 'Example'])
	await dialog.getByRole('option', { name: 'Example', exact: true }).hover()
	await page.mouse.down()
	await chip.hover()
	await chip.hover({ position: { x: 8, y: 8 } })
	await page.mouse.up()
	await expect(chips).toHaveText(['Example', newButton])

	await dialog.getByRole('tab', { name: 'Comment', exact: true }).click()
	await dialog.getByRole('searchbox').fill('signature prefix')
	await dialog.getByRole('textbox', { name: /^Signature prefix/ }).fill('E2E signature')
	await dialog.getByRole('button', { name: 'Save', exact: true }).click()
	await expect(dialog).toBeHidden()

	expect(writes).toEqual(expect.arrayContaining([
		expect.stringContaining('"signaturePrefix":"E2E signature"'),
		expect.stringContaining('"autocompleteTypes":["mentions"]'),
		expect.stringContaining(`"insertButtons":${JSON.stringify(['Example', newSnippet])}`),
	]))
})

test('deletes server options and local data only after confirmation', async ({ page }) => {
	const writes = await interceptUserOptionWrites(page)
	await setupConvenientDiscussions(page, { url, settings })
	const optionNames = await page.evaluate(() => {
		const {
			settingsOptionName,
			localSettingsOptionName,
			visitsOptionName,
			subscriptionsOptionName,
		} = window.convenientDiscussions.g

		return [settingsOptionName, localSettingsOptionName, visitsOptionName, subscriptionsOptionName]
	})
	const storageKey = 'convenientDiscussions-thanks'
	await page.evaluate((key) => window.mw.storage.setObject(key, { test: true }), storageKey)

	const dialog = await openSettings(page, 'removeData')
	const remove = dialog.getByRole('button', { name: 'Delete all script data', exact: true })
	const confirmation = page
		.getByRole('dialog')
		.filter({ hasText: 'This will permanently delete your settings' })
	await remove.click()
	await page.keyboard.press('Escape')
	await expect(confirmation).toBeHidden()
	await expect(remove).toBeFocused()
	expect(writes).not.toContain(optionNames[0])
	expect(await page.evaluate((key) => window.mw.storage.getObject(key), storageKey)).toEqual({
		test: true,
	})

	await remove.click()
	await confirmation.getByRole('button', { name: /^ok(?:ay)?$/i }).click()
	await expect(dialog.getByText('Your data has been deleted.', { exact: false })).toBeVisible()
	expect(writes).toEqual(expect.arrayContaining(optionNames))
	expect(await page.evaluate((key) => window.mw.storage.get(key), storageKey)).toBeNull()
	await page.keyboard.press('Escape')
	await expect(dialog).toBeHidden()
})

test('opens, searches and saves through the OOUI fallback on MediaWiki 1.43', async ({ page }) => {
	const writes = await interceptUserOptionWrites(page)
	await page.route(
		DEV_STARTUP_URL,
		async (route) => {
			await page.evaluate(() => window.mw.config.set('wgVersion', '1.43.0'))
			await route.continue()
		},
		{ times: 1 },
	)
	await setupConvenientDiscussions(page, { url, settings })
	const dialog = await openSettings(page, 'signaturePrefix')
	const prefix = dialog.getByRole('textbox', { name: /^Signature prefix/ })
	await expect(prefix).toBeFocused()
	await dialog.getByRole('searchbox').fill('signature prefix')
	await prefix.fill('Fallback signature')
	const confirmation = page.getByRole('dialog').filter({ hasText: 'Discard your changes?' })
	await page.keyboard.press('Escape')
	await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
	await expect(prefix).toHaveValue('Fallback signature')
	await dialog.getByRole('button', { name: 'Save', exact: true }).click()
	await expect(dialog).toBeHidden()
	expect(writes.some((write) => write.includes('"signaturePrefix":"Fallback signature"'))).toBe(
		true,
	)
})
