// With npm run dev running, run node e2e/capture-topic-menu-screenshot.js.
// Uses the browser tests' saved Test Wikipedia login.
import { fileURLToPath } from 'node:url'

import { chromium } from 'playwright'

import { loadScreenshotBuild, openScreenshotPage } from './helpers/screenshot-page.js'

const sectionId = 'Section_for_moving'
const captureClass = 'cd-topic-menu-screenshot'
const output = new URL('../assets/topic-menu.png', import.meta.url)

const browser = await chromium.launch({ channel: 'chrome' })
try {
	const page = await openScreenshotPage(browser)
	await loadScreenshotBuild(page)
	await page.locator('.cd-section-bar-button-subscribe').first().waitFor()
	await page.evaluate(
		({ sectionId, captureClass }) => {
			const cd = /** @type {import('../src/loader/cd.js').ConvenientDiscussions} */ (
				Reflect.get(window, 'cd')
			)
			const section = cd.api.getSectionById(sectionId)
			if (!section?.comments.length) throw new Error('The topic menu example has changed.')

			section.comments[0].addFlag('new')
			Reflect.apply(Reflect.get(section, 'changeSubscriptionState'), section, [false])
			section.actionsElement.classList.add(captureClass)
		},
		{ sectionId, captureClass },
	)
	await page.addStyleTag({
		content: `
			body { padding-bottom: 50vh; }
			body *:not(:has(.${captureClass}), .${captureClass}, .${captureClass} *) {
				visibility: hidden !important;
			}
		`,
	})
	const actions = page.locator(`.${captureClass}`)
	await actions.evaluate((element) => element.scrollIntoView({ block: 'center' }))
	const subscribe = actions.locator('.cd-section-bar-button-subscribe a')
	const more = actions.locator('.cd-section-bar-moremenu a')
	await more.hover()
	await page.mouse.move(0, 0)
	await more.press('Enter')
	const menu = actions.getByRole('listbox')
	await menu.waitFor()
	const labels = await menu.getByRole('option').allInnerTexts()
	if (labels.join('|') !== 'Edit subject|Move|Archive|Mark as read|Add subsection') {
		throw new Error(`Unexpected topic menu options: ${labels.join(', ')}`)
	}
	await page.evaluate(() => document.fonts.ready)
	const [subscribeBounds, moreBounds, menuBounds] = await Promise.all([
		subscribe.boundingBox(),
		more.boundingBox(),
		menu.boundingBox(),
	])
	if (!subscribeBounds || !moreBounds || !menuBounds) {
		throw new Error('The topic menu is hidden.')
	}
	const bounds = [subscribeBounds, moreBounds, menuBounds]
	const x = Math.floor(Math.min(...bounds.map(({ x }) => x)))
	const y = Math.floor(Math.min(...bounds.map(({ y }) => y))) - 8
	const width = Math.ceil(Math.max(...bounds.map(({ x, width }) => x + width))) + 7 - x
	const height = Math.ceil(Math.max(...bounds.map(({ y, height }) => y + height))) + 9 - y
	await page.screenshot({
		path: fileURLToPath(output),
		clip: { x, y, width, height },
		animations: 'disabled',
	})
	console.log(`assets/topic-menu.png (${width} × ${height})`)
} finally {
	await browser.close()
}
