// @ts-check
import { expect, test } from '@playwright/test'

import { interceptUserOptionWrites } from './helpers/mediawiki-api.js'
import { setupConvenientDiscussions, TEST_PAGES } from './helpers/test-utils.js'

test.beforeEach(async ({ page }) => {
	await interceptUserOptionWrites(page)
	await setupConvenientDiscussions(page, {
		url: `${TEST_PAGES.JWBTH_TEST}?uselang=en`,
		settings: { 'newCommentJump-onboarded': false },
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
})

test('new comment onboarding stays beside the next button while scrolling', async ({ page }) => {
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
	expect(arrowCenterY).toBeCloseTo(nextButtonCenterY, 0)
})

test('new comment onboarding opens and focuses the separate jump buttons setting', async ({ page }) => {
	const popup = page.locator('.cd-popup-onboarding')
	await popup.getByRole('link', { name: 'enable separate buttons for these actions' }).press('Enter')

	const dialog = page.getByRole('dialog', { name: 'Convenient Discussions settings' })
	const checkbox = dialog.getByRole('checkbox', {
		name: 'Show separate buttons in the navigation panel to go to the first and last new comments',
		exact: true,
	})
	await expect(checkbox).toBeFocused()
})
