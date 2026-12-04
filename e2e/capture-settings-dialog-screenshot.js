// With npm run dev running, run node e2e/capture-settings-dialog-screenshot.js.
// Uses the browser tests' saved Test Wikipedia login.
import { fileURLToPath } from 'node:url'

import { chromium } from 'playwright'

import { loadScreenshotBuild, openScreenshotPage } from './helpers/screenshot-page.js'

const output = new URL('../assets/settings-dialog.png', import.meta.url)

const browser = await chromium.launch({ channel: 'chrome' })
try {
	const page = await openScreenshotPage(browser)
	await loadScreenshotBuild(page, {
		cdLocalAutopreview: false,
		cdLocalWatchOnReply: true,
		cdLocalSubscribeOnReply: true,
		cdLocalShowToolbar: true,
		cdLocalAlwaysExpandAdvanced: false,
		cdLocalOutdent: true,
		cdLocalOutdentLevel: 15,
		cdLocalUseNativeAutocomplete: false,
		cdLocalAutocompleteTypes: ['mentions', 'commentLinks', 'wikilinks', 'templates', 'tags'],
		cdLocalUseTemplateData: true,
		cdLocalInsertButtons: ['{{Done}}.', '{{Not done}}.'],
	})
	await page.locator('.cd-section-bar').first().waitFor()
	await page.evaluate(() => window.convenientDiscussions.tests.showSettingsDialog())
	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	await dialog.getByRole('tab', { name: 'Comment form', exact: true }).click()
	// Keep the insert-button examples in view below the newer comment-form controls.
	await dialog.evaluate((element) => {
		element.style.blockSize = '56.75rem'
	})

	// An unsaved change shows the primary Save action enabled, as in the reference.
	await dialog.getByRole('checkbox', { name: 'Preview the comment as I type', exact: true }).check()
	await dialog.getByRole('heading', { name: 'Convenient Discussions settings' }).click()
	await page.mouse.move(0, 0)
	await dialog.screenshot({ path: fileURLToPath(output), animations: 'disabled' })
	console.log('assets/settings-dialog.png')
} finally {
	await browser.close()
}
