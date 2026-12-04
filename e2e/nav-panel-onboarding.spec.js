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
		const moduleUrl = performance
			.getEntriesByType('resource')
			.find(({ name }) => new URL(name).pathname === '/src/readStatus.js')?.name
		if (!moduleUrl) throw new Error('Could not find the loaded read status module')

		/** @type {typeof import('../src/readStatus.js')} */
		const { default: readStatus } = await import(moduleUrl)
		const comment = /** @type {import('../src/Comment.js').default | undefined} */ (
			/** @type {unknown} */ (window.convenientDiscussions.comments?.[0])
		)
		comment?.addFlag('new', false)
		readStatus.announceVisitStart()
		window.scrollTo({ top: 0, behavior: 'instant' })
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

	const arrow = popup.locator('.cdx-popover__arrow')
	const nextButton = page.locator('#cd-navPanel-nextButton')
	const [arrowCenterY, nextButtonCenterY] = await Promise.all(
		[arrow, nextButton].map((locator) =>
			locator.evaluate((element) => {
				const { top, height } = element.getBoundingClientRect()
				return top + height / 2
			}),
		),
	)
	// The arrow and button can round to different subpixel positions.
	expect(Math.abs(arrowCenterY - nextButtonCenterY)).toBeLessThanOrEqual(1)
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

for (const theme of ['day', 'night']) {
	test(`a navigation arrow stays pressed until mouse release in the ${theme} theme`, async ({
		page,
	}) => {
		await setUpNewComment(page, `${testPageUrl}&useskin=vector-2022`)
		await page.evaluate((theme) => {
			const root = document.documentElement
			root.classList.remove(
				'skin-theme-clientpref-day',
				'skin-theme-clientpref-night',
				'skin-theme-clientpref-os',
			)
			root.classList.add(`skin-theme-clientpref-${theme}`)
			const firstComment = /** @type {import('../src/Comment.js').default} */ (
				/** @type {unknown} */ (window.convenientDiscussions.comments?.[0])
			)
			// Keep the same destination available for both activations.
			firstComment.scrollTo = () => {}
			window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
		}, theme)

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
		await expect(previous).toHaveCSS('background-color', restingColor)

		const next = page.locator('#cd-navPanel-nextButton')
		await expect(next).toBeEnabled()
		await next.hover()
		await expect(next).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
		await page.keyboard.press('s')
		await expect(next).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
		await page.mouse.down()
		await expect(next).toHaveCSS('background-color', pressedColor)
		await page.mouse.up()
		await expect(next).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
	})
}
