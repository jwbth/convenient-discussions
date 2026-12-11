// @ts-check
import { expect, test } from '@playwright/test'

import { interceptUserOptionWrites } from './helpers/mediawiki-api.js'
import { setupConvenientDiscussions, TEST_PAGES } from './helpers/test-utils.js'

const testPageUrl = `${TEST_PAGES.JWBTH_TEST}?uselang=en`

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} [url]
 */
async function setUpNewComment(page, url = testPageUrl) {
	await interceptUserOptionWrites(page)
	await setupConvenientDiscussions(page, {
		url,
		settings: { 'newCommentJump-onboarded': false, firstLastNewCommentButtons: false },
	})
	await page.evaluate(async () => {
		// The initial visit can finish after pageReady and replace the comment's new flag.
		await new Promise((resolve) => {
			window.mw.hook('convenientDiscussions.newCommentsHighlighted').add(() => resolve(undefined))
		})

		const moduleUrl = performance
			.getEntriesByType('resource')
			.find(({ name }) => new URL(name).pathname === '/src/readStatus.js')?.name
		if (!moduleUrl) throw new Error('Could not find the loaded read status module')

		/** @type {typeof import('../src/readStatus.js')} */
		const { default: readStatus } = await import(moduleUrl)
		const [firstComment, ...otherComments] = /** @type {import('../src/Comment.js').default[]} */ (
			/** @type {unknown} */ (window.convenientDiscussions.comments)
		)
		firstComment.addFlag('new', false)
		otherComments.forEach((comment) => comment.removeFlag('new', false))
		window.scrollTo({ top: 0, behavior: 'instant' })
		readStatus.announceVisitStart()
	})
}

test('new comment onboarding stays beside the next button while scrolling', async ({ page }) => {
	await setUpNewComment(page)
	const popup = page.locator('.cdx-popover.cd-popup-onboarding')
	await expect(popup).toBeInViewport()
	const before = await popup.evaluate((element) => element.getBoundingClientRect().top)
	await page.evaluate(async () => {
		window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
	})

	await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
	await expect(popup).toBeInViewport()
	const after = await popup.evaluate((element) => element.getBoundingClientRect().top)
	expect(after).toBeCloseTo(before, 0)
})

test('new comment onboarding opens and focuses the separate jump buttons setting', async ({ page }) => {
	await setUpNewComment(page)
	const popup = page.locator('.cd-popup-onboarding')
	await popup.getByRole('link', { name: 'enable separate buttons for these actions' }).press('Enter')

	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	const checkbox = dialog.getByRole('checkbox', {
		name: 'Show separate buttons in the navigation panel to go to the first and last new comments',
		exact: true,
	})
	await expect(checkbox).toBeFocused()
})

test('a navigation arrow stays pressed until mouse release in the day theme', async ({ page }) => {
	await setUpNewComment(page, `${testPageUrl}&useskin=vector-2022`)
	await page.evaluate(() => {
		const root = document.documentElement
		root.classList.remove(
			'skin-theme-clientpref-day',
			'skin-theme-clientpref-night',
			'skin-theme-clientpref-os',
		)
		root.classList.add('skin-theme-clientpref-day')
		const firstComment = /** @type {import('../src/Comment.js').default} */ (
			/** @type {unknown} */ (window.convenientDiscussions.comments?.[0])
		)
		// Keep the same destination available for both activations.
		firstComment.scrollTo = () => {}
		window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
	})

	const previous = page.locator('#cd-navPanel-previousButton')
	const jumpBar = previous.locator('.cd-navPanel-chevronLine')
	await expect(previous).toBeEnabled()
	await previous.hover()
	const background = () => previous.evaluate((button) => getComputedStyle(button).backgroundColor)
	const restingColor = await background()
	const clockStart = new Date()
	await page.clock.install({ time: clockStart })
	await page.clock.pauseAt(new Date(clockStart.getTime() + 1000))

	await page.keyboard.press('Shift+W')
	const pressedColor = await background()
	expect(pressedColor).not.toBe(restingColor)
	await expect(jumpBar).toBeVisible()
	await page.clock.runFor(300)
	await expect(jumpBar).toBeHidden()
	await expect(previous).toHaveCSS('background-color', restingColor)

	await page.mouse.down()
	await expect(previous).toHaveCSS('background-color', pressedColor)
	await page.clock.runFor(300)
	await expect(previous).toHaveCSS('background-color', pressedColor)
	await page.mouse.up()
	await expect(previous).not.toHaveCSS('background-color', pressedColor)

	const next = page.locator('#cd-navPanel-nextButton')
	await expect(next).toBeEnabled()
	await next.hover()
	const nextRestingColor = await next.evaluate((button) => getComputedStyle(button).backgroundColor)
	await page.keyboard.press('s')
	await expect(next).toHaveCSS('background-color', nextRestingColor)
	await page.mouse.down()
	await expect(next).toHaveCSS('background-color', pressedColor)
	await page.mouse.up()
	await expect(next).not.toHaveCSS('background-color', pressedColor)
})
