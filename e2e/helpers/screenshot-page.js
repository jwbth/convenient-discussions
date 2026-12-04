import { devPort } from '../../dev-port.js'
import { getAuthStatePath } from './auth-state.js'
import { interceptUserOptionWrites } from './mediawiki-api.js'

const testTalkPage = 'https://test.wikipedia.org/wiki/User_talk:JWBTH/CD_test_page'

/**
 * Open an authenticated page with consistent browser and Vector display settings.
 *
 * @param {import('playwright').Browser} browser
 * @param {URL | string} [wikiPage]
 * @param {{ dark?: boolean, fixedTime?: Date }} [options]
 * @returns {Promise<import('playwright').Page>}
 */
export async function openScreenshotPage(
	browser,
	wikiPage = testTalkPage,
	{ dark = false, fixedTime } = {},
) {
	const url = new URL(wikiPage)
	url.searchParams.set('useskin', 'vector-2022')
	url.searchParams.set('uselang', 'en')
	const authFile = getAuthStatePath()
	if (!authFile) {
		throw new Error('Run the Playwright setup project to save a Test Wikipedia login first.')
	}
	const context = await browser.newContext({
		viewport: { width: 1440, height: 1200 },
		deviceScaleFactor: 1,
		timezoneId: 'UTC',
		locale: 'en-US',
		colorScheme: dark ? 'dark' : 'light',
		storageState: authFile,
		bypassCSP: true,
	})
	const page = await context.newPage()
	const devtools = await context.newCDPSession(page)
	const { targetInfo } = await devtools.send('Target.getTargetInfo')
	await devtools.send('Browser.setPermission', {
		permission: { name: 'loopback-network' },
		setting: 'granted',
		origin: url.origin,
		browserContextId: targetInfo.browserContextId,
	})
	if (fixedTime) await page.clock.setFixedTime(fixedTime)
	await page.goto(url.href)
	await page.waitForFunction(() => 'mw' in window)
	await page.evaluate((night) => {
		const mw = /** @type {{ config: { get: (name: string) => unknown } }} */ (
			Reflect.get(window, 'mw')
		)
		if (!mw.config.get('wgUserName')) {
			throw new Error('The saved Test Wikipedia login has expired. Refresh the browser test login.')
		}
		const root = document.documentElement
		root.classList.remove(
			'skin-theme-clientpref-day',
			'skin-theme-clientpref-night',
			'skin-theme-clientpref-os',
			'vector-feature-custom-font-size-clientpref-1',
			'vector-feature-custom-font-size-clientpref-2',
		)
		root.classList.add(
			'skin-theme-clientpref-' + (night ? 'night' : 'day'),
			'vector-feature-custom-font-size-clientpref-0',
		)
	}, dark)

	return page
}

/**
 * Load the dev build without loading visits or writing account options.
 *
 * @param {import('playwright').Page} page
 * @param {Record<string, unknown>} [settings] CD local overrides, keyed by their global names.
 */
export async function loadScreenshotBuild(page, settings = {}) {
	await interceptUserOptionWrites(page)
	await page.evaluate(
		async ({ startupUrl, overrides }) => {
			Object.assign(window, overrides)
			const { default: visits } = /** @type {{ default: { load: () => Promise<undefined> } }} */ (
				await import(new URL('../visits.js', startupUrl).href)
			)
			visits.load = () => Promise.resolve(undefined)
			await import(startupUrl)
		},
		{ startupUrl: `http://localhost:${devPort}/src/loader/startup.js`, overrides: settings },
	)
}
