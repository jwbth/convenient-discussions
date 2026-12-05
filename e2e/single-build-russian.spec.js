// @ts-check
import { expect, test } from '@playwright/test'

const TEST_PAGE_URL =
	'https://ru.wikipedia.org/wiki/%D0%9E%D0%B1%D1%81%D1%83%D0%B6%D0%B4%D0%B5%D0%BD%D0%B8%D0%B5_%D1%83%D1%87%D0%B0%D1%81%D1%82%D0%BD%D0%B8%D0%BA%D0%B0:Jack_who_built_the_house/CD_test_page?uselang=ru'

test('the Russian single build parses comments and shows a Russian reply control', async ({ page }) => {
	test.setTimeout(60_000)
	await page.addInitScript(() => {
		window.cdLocalCommentDisplay = 'spacious'
	})
	await page.goto(TEST_PAGE_URL)
	await page.waitForFunction(() => window.mw && window.$, undefined, { timeout: 10_000 })
	await page.addScriptTag({ path: './dist/convenientDiscussions.single.w-ru.js' })

	await expect(page.locator('.cd-comment-part-first').first()).toBeVisible({ timeout: 30_000 })
	await expect(
		page.locator('.cd-comment-menu').getByRole('button', { name: 'Ответить', exact: true }).first(),
	).toBeVisible()
})
