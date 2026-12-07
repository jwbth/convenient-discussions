// With npm run dev running, run node e2e/capture-homepage-screenshots.js.
// Uses the browser tests' saved Test Wikipedia login.
import { writeFile } from 'node:fs/promises'

import { chromium } from 'playwright'

import prepareHomepageScreenshot, {
	homepageCommentIds,
} from './helpers/homepage-screenshot-scene.js'
import { loadScreenshotBuild, openScreenshotPage } from './helpers/screenshot-page.js'

const sectionId = 'Proposal_to_update_the_main_infobox_image'
const captureClass = 'cd-homepage-screenshot'
const wikiPage = new URL('https://test.wikipedia.org/wiki/User_talk:JWBTH/CD_example_page')
wikiPage.hash = sectionId

const width = 840
const left = 24
const right = 20
const bottom = 14
const variants = [
	{ dark: false, filename: 'hero.png' },
	{ dark: true, filename: 'hero-dark.png' },
]

const browser = await chromium.launch({ channel: 'chrome' })
try {
	const captures = []
	for (const { dark, filename } of variants) {
		// Show the example a few minutes after its latest comment.
		const page = await openScreenshotPage(browser, wikiPage, {
			dark,
			fixedTime: new Date('2026-04-08T19:11:00Z'),
		})
		const section = page.locator(`section:has(> .mw-heading > #${sectionId})`)
		await section.evaluate((element, className) => element.classList.add(className), captureClass)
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
				.${captureClass} .cd-commentForm {
					clear: both;
				}
				#content {
					min-height: 100vh;
				}
			`,
		})
		await loadScreenshotBuild(page, {
			cdLocalCommentDisplay: dark ? 'compact' : 'spacious',
			cdLocalTimestampFormat: dark ? 'improved' : 'relative',
			cdLocalUseUiTime: false,
			cdLocalHideTimezone: dark,
			cdLocalAutopreview: false,
			cdLocalShowContribsLink: true,
			cdLocalAllowEditOthersComments: true,
			cdLocalUseCodeMirror: true,
		})
		await section.locator('.cd-section-bar-button-subscribe').waitFor()
		await page.evaluate(prepareHomepageScreenshot, {
			dark,
			sectionId,
			commentIds: homepageCommentIds,
		})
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
		// The topic's top border separates it from the topic above, which the screenshot leaves out.
		const topBorder = await section.locator('> .mw-heading').evaluate((heading) => heading.clientTop)
		captures.push({ page, filename, bounds, topBorder })
	}

	// Match the taller variant and keep the resulting extra space below the compact discussion.
	const height = Math.ceil(Math.max(...captures.map(({ bounds, topBorder }) => bounds.height - topBorder))) + bottom
	const screenshots = []
	for (const { page, filename, bounds, topBorder } of captures) {
		screenshots.push({
			filename,
			buffer: await page.screenshot({
				clip: { x: Math.round(bounds.x) - left, y: Math.round(bounds.y + topBorder), width, height },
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
