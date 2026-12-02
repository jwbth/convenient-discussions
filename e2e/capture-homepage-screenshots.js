// With npm run dev running, run node e2e/capture-homepage-screenshots.js.
// Uses the browser tests' saved Test Wikipedia login.
import { writeFile } from 'node:fs/promises'

import { chromium } from 'playwright'

import { devPort } from '../dev-port.js'
import { getAuthStatePath } from './helpers/auth-state.js'
import prepareHomepageScreenshot, {
	homepageCommentIds,
	normalizeHomepageDiscussion,
} from './helpers/homepage-screenshot-scene.js'

const sectionId = 'Proposal_to_update_the_main_infobox_image'
const captureClass = 'cd-homepage-screenshot'
const wikiPage = new URL('https://test.wikipedia.org/wiki/User_talk:JWBTH/CD_example_page')
wikiPage.search = '?useskin=vector-2022&uselang=en'
wikiPage.hash = sectionId

const width = 840
const left = 24
const right = 20
const bottom = 14
const viewport = { width: 1440, height: 1200 }
const authFile = getAuthStatePath()
if (!authFile) {
	throw new Error('Run the Playwright setup project to save a Test Wikipedia login first.')
}
const startup = `http://localhost:${devPort}/src/loader/startup.js`
const variants = [
	{ dark: false, filename: 'hero.png' },
	{ dark: true, filename: 'hero-dark.png' },
]

const browser = await chromium.launch({ channel: 'chrome' })
try {
	const captures = []
	for (const { dark, filename } of variants) {
		const context = await browser.newContext({
			viewport,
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
			origin: wikiPage.origin,
			browserContextId: targetInfo.browserContextId,
		})
		// Show the example a few minutes after its latest comment.
		await page.clock.setFixedTime(new Date('2026-04-08T19:11:00Z'))
		await page.goto(wikiPage.href)
		await page.waitForFunction(() => 'mw' in window)
		const section = page.locator(`section:has(> .mw-heading > #${sectionId})`)
		await section.evaluate((element, className) => element.classList.add(className), captureClass)
		await section.evaluate(normalizeHomepageDiscussion, homepageCommentIds)
		await page.addStyleTag({
			content: `
				.${captureClass} {
					width: ${width - left - right}px;
				}
				.mw-parser-output:has(> .${captureClass}) > section:not(.${captureClass}),
				.${captureClass} .mw-editsection a:not([href]),
				.cd-addTopicButton-container,
				.cd-popup-onboarding,
				.imeselector,
				#vector-sticky-header,
				#mw-notification-area {
					display: none !important;
				}
				.${captureClass} > .mw-heading > h2 {
					font: bold 21px/1.4 sans-serif;
				}
				.${captureClass} .cd-commentForm {
					clear: both;
				}
				#content {
					min-height: 100vh;
				}
			`,
		})
		await page.evaluate(
			async ({ night, startupUrl }) => {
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
				Object.assign(window, {
					cdLocalCommentDisplay: night ? 'compact' : 'spacious',
					cdLocalTimestampFormat: night ? 'improved' : 'relative',
					cdLocalUseUiTime: false,
					cdLocalHideTimezone: night,
					cdLocalAutopreview: false,
					cdLocalShowContribsLink: true,
					cdLocalAllowEditOthersComments: true,
					cdLocalUseCodeMirror: true,
				})
				// Retain the authenticated UI without loading or saving visits at the capture time.
				const { default: visits } = /** @type {{ default: { load: () => Promise<undefined> } }} */ (
					await import(new URL('../visits.js', startupUrl).href)
				)
				visits.load = () => Promise.resolve(undefined)
				await import(startupUrl)
			},
			{ night: dark, startupUrl: startup },
		)
		await section.locator('.cd-section-bar-button-subscribe').waitFor()
		await page.evaluate(prepareHomepageScreenshot, { dark, sectionId, commentIds: homepageCommentIds })
		await page.waitForFunction((selector) => {
			const bell = document.querySelector(selector)

			return bell && getComputedStyle(bell).backgroundImage !== 'none'
		}, `.${captureClass} .cd-section-bar-button-subscribe .oo-ui-icon-bell`)
		await section.locator('figure img').evaluateAll(async (images) => {
			await document.fonts.ready
			await Promise.all(
				images.map(async (image) => {
					if (image instanceof HTMLImageElement) await image.decode()
				}),
			)
		})
		await section.evaluate((element) => element.scrollIntoView({ block: 'start' }))
		const bounds = await section.boundingBox()
		if (!bounds) throw new Error('The showcase section is hidden.')
		captures.push({ page, filename, bounds })
	}

	// Match the taller variant and keep the resulting extra space below the compact discussion.
	const height = Math.ceil(Math.max(...captures.map(({ bounds }) => bounds.height))) + bottom
	const screenshots = []
	for (const { page, filename, bounds } of captures) {
		screenshots.push({
			filename,
			buffer: await page.screenshot({
				clip: { x: Math.round(bounds.x) - left, y: Math.round(bounds.y), width, height },
				animations: 'disabled',
				caret: 'initial',
			}),
		})
	}
	for (const { filename, buffer } of screenshots) {
		await writeFile(new URL(`../assets/${filename}`, import.meta.url), buffer)
		console.log(`assets/${filename} (${width} × ${height})`)
	}
} finally {
	await browser.close()
}
