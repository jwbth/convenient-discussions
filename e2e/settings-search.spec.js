// @ts-check
import { test, expect } from '@playwright/test'

import { interceptUserOptionWrites } from './helpers/mediawiki-api.js'
import { setupConvenientDiscussions, TEST_PAGES } from './helpers/test-utils.js'

test.beforeEach(async ({ page }) => {
	await interceptUserOptionWrites(page)
})

test('settings search matches visible Turkish text', async ({ page }) => {
	await setupConvenientDiscussions(page, `${TEST_PAGES.JWBTH_TEST}?uselang=tr`)
	await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog('modifyToc'))

	const dialog = page.getByRole('dialog', { name: 'Kullanışlı Tartışmalar ayarları' })
	await expect(dialog.getByRole('checkbox', { name: 'İçindekiler tablosunda yeni yorumları ve bölümleri göster', exact: true })).toBeVisible()
	await dialog.getByRole('searchbox').fill('İçindekiler')
	const results = dialog.locator('.cd-settings-searchResults')
	await expect(results.getByRole('checkbox', { name: 'İçindekiler tablosunda yeni yorumları ve bölümleri göster', exact: true })).toBeVisible()
	await expect(results.locator('.cd-searchHighlight')).toHaveText(['İçindekiler'])
})

test('settings search groups live controls and edits enable Save', async ({ page }) => {
	await setupConvenientDiscussions(page, `${TEST_PAGES.JWBTH_TEST}?uselang=en`)
	await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog())

	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	const search = dialog.getByRole('searchbox', { name: 'Search settings' })
	await expect(search).toHaveValue('')
	await expect(search).toBeFocused()
	await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()

	await search.fill('  CoMmEnTs  ')
	const results = dialog.locator('.cd-settings-searchResults')
	await expect(results.getByRole('heading')).toHaveText([
		'Comment',
		'Talk page',
		'Notifications',
		'Data deletion',
	])
	await expect(dialog.getByRole('tab', { selected: true })).toHaveCount(0)
	await results
		.getByRole('checkbox', { name: "Show a button to edit other users' comments", exact: true })
		.click()
	await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
})

test('settings search matches option help and keeps the whole setting', async ({ page }) => {
	await setupConvenientDiscussions(page, `${TEST_PAGES.JWBTH_TEST}?uselang=en`)
	await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog())

	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	await dialog.getByRole('searchbox', { name: 'Search settings' }).fill('overlay menu')
	const results = dialog.locator('.cd-settings-searchResults')
	await expect(results.getByRole('heading')).toHaveText(['Comment'])
	await expect(results.getByRole('radio')).toHaveCount(2)
	await expect(results.getByText('Spacious')).toBeVisible()
	await expect(results.getByText('Compact')).toBeVisible()
})

test('settings search ignores input values and keeps the requested initial focus', async ({ page }) => {
	await setupConvenientDiscussions(page, `${TEST_PAGES.JWBTH_TEST}?uselang=en`)
	await page.evaluate(() =>
		window.convenientDiscussions.tests.showSettingsDialog('signaturePrefix'),
	)

	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	const signaturePrefix = dialog.getByRole('textbox', { name: /^Signature prefix/ })
	await expect(signaturePrefix).toBeFocused()
	await expect(dialog.locator('.cd-setting-highlight')).toContainText('Signature prefix')
	await signaturePrefix.fill('quartzsignature')
	await dialog.getByRole('searchbox', { name: 'Search settings' }).fill('quartzsignature')
	await expect(dialog.locator('.cd-settings-searchResults').getByText('No settings match')).toBeVisible()
})

test('settings search keeps dependent settings disabled without adding their controller', async ({ page }) => {
	await setupConvenientDiscussions(page, `${TEST_PAGES.JWBTH_TEST}?uselang=en`)
	await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog())

	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	await dialog.getByRole('tab', { name: 'Talk page', exact: true }).click()
	await dialog.getByRole('checkbox', { name: 'Allow to collapse threads', exact: true }).uncheck()
	await dialog.getByRole('searchbox', { name: 'Search settings' }).fill('autocollapse')
	const results = dialog.locator('.cd-settings-searchResults')
	await expect(results.getByRole('heading')).toHaveText(['Talk page'])
	await expect(results.getByRole('checkbox')).toHaveCount(2)
	await expect(results.getByRole('checkbox').nth(0)).toBeDisabled()
	await expect(results.getByRole('checkbox').nth(1)).toBeDisabled()
})

test('settings search highlights matching substrings and preserves links as the query changes', async ({ page }) => {
	await setupConvenientDiscussions(page, `${TEST_PAGES.JWBTH_TEST}?uselang=en`)
	await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog())

	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	const search = dialog.getByRole('searchbox', { name: 'Search settings' })
	const results = dialog.locator('.cd-settings-searchResults')
	await search.fill('  MY WIKI PREF  ')
	const preferencesLink = results.getByRole('link', { name: 'my wiki preferences' })
	await expect(preferencesLink.locator('.cd-searchHighlight')).toHaveText('my wiki pref')
	await expect(preferencesLink).toHaveAttribute('href', /Special:Preferences/)

	await search.fill('overlay menu')
	await expect(results.locator('.cd-searchHighlight')).toHaveText(['overlay menu'])
	await expect(dialog.locator('.cd-searchHighlight .cd-searchHighlight')).toHaveCount(0)

	await search.fill('')
	await expect(dialog.locator('.cd-searchHighlight')).toHaveCount(0)
})

test('settings search shows every setting when the settings page name matches', async ({ page }) => {
	await setupConvenientDiscussions(page, `${TEST_PAGES.JWBTH_TEST}?uselang=en`)
	await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog())

	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	await dialog.getByRole('searchbox', { name: 'Search settings' }).fill('notifications')
	const results = dialog.locator('.cd-settings-searchResults')
	await expect(results.getByRole('heading').locator('.cd-searchHighlight')).toHaveText([
		'Notifications',
	])
	await expect(results.getByRole('checkbox', { name: 'Notify about comments in collapsed threads' })).toBeVisible()
	await expect(results.getByRole('radio')).toHaveCount(6)
})

for (const legacy of [false, true]) {
	for (const theme of ['day', 'night']) {
		test(`settings search aligns ${legacy ? 'OOUI' : 'Codex'} jump arrows in the ${theme} theme`, async ({ page }) => {
			const url = `${TEST_PAGES.JWBTH_TEST}?uselang=en&useskin=vector-2022`
			await setupConvenientDiscussions(page, legacy ? `${url}&cdcodex=0` : url)
			await page.evaluate((theme) => {
				const { classList } = document.documentElement
				classList.remove('skin-theme-clientpref-day', 'skin-theme-clientpref-night', 'skin-theme-clientpref-os')
				classList.add(`skin-theme-clientpref-${theme}`)
			}, theme)
			await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog())

			const dialog = page.locator('.cd-dialog-settings')
			await expect(dialog).toHaveClass(legacy ? /\boo-ui-dialog\b/ : /\bcdx-dialog\b/)
			const search = dialog.getByRole('searchbox', { name: 'Search settings' })
			await expect(search).toBeFocused()
			const [topLevel, indented, mutedUsers] = [
				'Allow to collapse threads',
				'Autocollapse threads at level',
				'Autocollapse threads started by muted users',
			].map((label) => dialog.getByRole('button', {
				name: `Go to the setting “${label}”`, exact: true,
			}))

			await search.fill('thr')
			for (const width of [1280, 420]) {
				await page.setViewportSize({ width, height: 720 })
				for (const arrow of [topLevel, indented, mutedUsers]) {
					await expect(arrow).toBeVisible()
					const { offset, wraps } = await arrow.evaluate((button) => {
						const field = button.closest('.cd-settings-field, .oo-ui-fieldLayout')
						const label = field?.querySelector(
							'.cdx-label__label, .oo-ui-fieldLayout-header > .oo-ui-labelElement-label',
						)
						if (!label) throw new Error('Missing settings label')
						const range = document.createRange()
						range.selectNodeContents(label)
						const lines = Array.from(range.getClientRects())
						const firstLine = lines[0]
						const icon = button.querySelector('svg')
						if (!icon) throw new Error('Missing jump icon')
						const { y, height } = icon.getBoundingClientRect()
						return {
							offset: Math.abs(y + height / 2 - (firstLine.y + firstLine.height / 2)),
							wraps: lines.some((line) => line.y > firstLine.y),
						}
					})
					expect(offset).toBeLessThanOrEqual(1)
					if (width === 420 && arrow === mutedUsers) expect(wraps).toBe(true)
				}
			}

			await search.fill('talk page')
			const twiceIndented = dialog.getByRole('button', { name: 'Go to setting', exact: true })
			await expect(twiceIndented).toBeVisible()
			const rightEdges = await topLevel.or(indented).or(twiceIndented).evaluateAll((buttons) =>
				buttons.map((button) => button.getBoundingClientRect().right),
			)
			expect(rightEdges).toHaveLength(3)
			expect(Math.max(...rightEdges)).toBeCloseTo(Math.min(...rightEdges), 1)
		})
	}
}

test('settings search reports when no settings match', async ({ page }) => {
	await setupConvenientDiscussions(page, `${TEST_PAGES.JWBTH_TEST}?uselang=en`)
	await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog())

	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	const search = dialog.getByRole('searchbox', { name: 'Search settings' })
	const results = dialog.locator('.cd-settings-searchResults')
	await search.fill('quartzpenguin')
	await expect(results.getByText('No settings match', { exact: true })).toBeVisible()
	await expect(results.getByRole('heading')).toHaveCount(0)
	await expect(results.getByRole('button')).toHaveCount(0)

	await search.fill('toolbar')
	await expect(results.getByText('No settings match', { exact: true })).toHaveCount(0)
	await expect(results.getByRole('checkbox', { name: 'Show the editing toolbar' })).toBeVisible()
})

test('a settings search result opens its section and highlights the live setting', async ({ page }) => {
	await setupConvenientDiscussions(page, {
		url: `${TEST_PAGES.JWBTH_TEST}?uselang=en`,
		settings: { showToolbar: true },
	})
	await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog('timestampFormat'))

	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	const search = dialog.getByRole('searchbox', { name: 'Search settings' })
	await search.fill('toolbar')
	const toolbar = dialog.getByRole('checkbox', { name: 'Show the editing toolbar', exact: true })
	await toolbar.uncheck()
	const jump = dialog.getByRole('button', { name: 'Go to the setting “Show the editing toolbar”', exact: true })
	await jump.click()

	await expect(search).toHaveValue('')
	await expect(dialog.getByRole('tab', { name: 'Comment form', exact: true })).toHaveAttribute(
		'aria-selected', 'true',
	)
	await expect(toolbar).toBeFocused()
	await expect(toolbar).not.toBeChecked()
	await expect(dialog.locator('.cd-setting-highlight').getByRole('checkbox')).toHaveCount(1)
	await expect(jump).toHaveCount(0)
	await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()

	await toolbar.click()
	await expect(toolbar).toBeChecked()
	await expect(dialog.locator('.cd-setting-highlight')).toHaveCount(0)
})

test('Escape clears a search before confirming close with unsaved changes', async ({ page }) => {
	await setupConvenientDiscussions(page, `${TEST_PAGES.JWBTH_TEST}?uselang=en`)
	await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog('showToolbar'))

	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	const search = dialog.getByRole('searchbox', { name: 'Search settings' })
	await search.fill('toolbar')
	await dialog.getByRole('checkbox', { name: 'Show the editing toolbar' }).click()
	await expect(dialog.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
	const confirmation = page.getByRole('dialog').filter({ hasText: 'Discard your changes?' })

	await search.press('Escape')
	await expect(search).toHaveValue('')
	await expect(dialog).toBeVisible()
	await expect(dialog.getByRole('textbox', { name: /^Signature prefix/ })).toBeVisible()
	await expect(confirmation).toBeHidden()

	await search.press('Escape')
	await expect(confirmation.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()
	await page.keyboard.press('Escape')
	await expect(confirmation).toBeHidden()
	await expect(dialog).toBeVisible()
	await expect(search).toBeFocused()

	await search.press('Escape')
	await confirmation.getByRole('button', { name: 'Discard', exact: true }).click()
	await expect(dialog).toBeHidden()
})

test('Reset keeps the search and shows the default values', async ({ page }) => {
	await setupConvenientDiscussions(page, {
		url: `${TEST_PAGES.JWBTH_TEST}?uselang=en`,
		settings: { showToolbar: true },
	})
	await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog('timestampFormat'))

	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	const search = dialog.getByRole('searchbox', { name: 'Search settings' })
	const results = dialog.locator('.cd-settings-searchResults')
	await search.fill('toolbar')
	await results.getByRole('checkbox', { name: 'Show the editing toolbar' }).uncheck()
	await dialog.getByRole('button', { name: 'Reset settings (in all sections)', exact: true }).click()
	const confirmation = page.getByRole('dialog').filter({ hasText: 'Are you sure you want to reset the settings?' })
	await confirmation.getByRole('button', { name: /^ok(?:ay)?$/i }).click()

	await expect(search).toHaveValue('toolbar')
	await expect(results).toBeVisible()
	await expect(results.getByRole('heading')).toHaveText(['Comment form'])
	await expect(results.getByRole('checkbox', { name: 'Show the editing toolbar' })).toBeChecked()
	await expect(results.locator('.cd-searchHighlight')).toHaveText(['toolbar'])

	await search.fill('')
	await expect(dialog.getByRole('tab', { name: 'Timestamps', exact: true })).toHaveAttribute(
		'aria-selected', 'true',
	)
	await expect(dialog.locator('.cd-searchHighlight')).toHaveCount(0)
})

for (const clearMethod of ['typing', 'clear indicator']) {
	test(`clearing settings search by ${clearMethod} restores settings pages and keeps edits`, async ({ page }) => {
		await setupConvenientDiscussions(page, {
			url: `${TEST_PAGES.JWBTH_TEST}?uselang=en`,
			settings: { showToolbar: true },
		})
		await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog())

		const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
		await dialog.getByRole('tab', { name: 'Timestamps', exact: true }).click()
		const search = dialog.getByRole('searchbox', { name: 'Search settings' })
		await search.fill('a')
		await dialog.locator('.cd-settings-searchResults')
			.getByRole('checkbox', { name: 'Show the editing toolbar', exact: true }).uncheck()
		if (clearMethod === 'typing') {
			await search.fill('')
		} else {
			await dialog.getByRole('button', { name: 'Clear search', exact: true }).click()
		}

		await expect(search).toHaveValue('')
		await expect(dialog.getByRole('tab', { name: 'Timestamps', exact: true })).toHaveAttribute(
			'aria-selected', 'true',
		)
		await expect(dialog.locator('.cd-settings-searchResults')).toBeHidden()
		await expect(dialog.locator('.cd-searchHighlight')).toHaveCount(0)
		await dialog.getByRole('tab', { name: 'Comment form', exact: true }).click()
		await expect(dialog.getByRole('checkbox', { name: 'Show the editing toolbar' })).not.toBeChecked()
	})
}
