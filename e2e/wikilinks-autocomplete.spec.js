// @ts-check
import { test, expect } from '@playwright/test'

import {
	setupConvenientDiscussions,
	TEST_PAGES,
	getSectionButtonContainer,
	waitForCommentFormBuilt,
} from './helpers/test-utils.js'

const SEARCH_QUERY = 'Main Pa'
const PAGE_TITLE = 'Main Page'

/** @type {import('@playwright/test').Locator} */
let textarea

// Insertion logic, including the label, fragment, tail-length, and saved selection cases, is
// unit-tested through getReplacements() in tests/autocompleteInsertion.test.js, and the lookup of
// the input's saved selection through AutocompleteManager#onOptionChoose in
// tests/AutocompleteManager.test.js. These tests check it end-to-end with real keystrokes.
test.describe('Wikilinks autocomplete', () => {
	test.beforeEach(async ({ page }) => {
		await setupConvenientDiscussions(page, {
			url: TEST_PAGES.JWBTH_TEST,
			settings: { autocompleteTypes: ['wikilinks'], autopreview: false, useCodeMirror: false },
		})

		const replyLink = getSectionButtonContainer(page, 'Section to add test comments').locator(
			'.cd-replyButtonWrapper a',
		)
		await expect(replyLink).toBeVisible({ timeout: 10_000 })
		await replyLink.click()
		await waitForCommentFormBuilt(page)

		const commentForm = page.locator('.cd-commentForm')
		textarea = commentForm.locator('.cd-commentForm-commentInput').getByRole('textbox')
		await textarea.click()

		await page.route(/\/rest\.php\/v1\/search\/title\?/, (route) => {
			const query = new URL(route.request().url()).searchParams.get('q')
			return route.fulfill({
				json: { pages: query === SEARCH_QUERY ? [{ title: PAGE_TITLE }] : [] },
			})
		})
	})

	test('replaces the rest of the link target when typing over a selection', async () => {
		await textarea.pressSequentially('[[Main Px (old tail)]] after')
		await placeCaretAfter('[[Main P')
		await textarea.press('Shift+ArrowRight')
		await textarea.press('a')
		await chooseHighlighted()

		await expect(textarea).toHaveValue(`[[${PAGE_TITLE}]] after`)
	})

	test('wraps the selection as the link label when typing a trigger over it', async () => {
		await textarea.pressSequentially('see label')
		await textarea.press('Shift+Home')
		await textarea.pressSequentially(`[[${SEARCH_QUERY}`)
		await chooseHighlighted()

		await expect(textarea).toHaveValue(`[[${PAGE_TITLE}|see label]]`)
	})

	test('selects the label on Shift+Enter, firing input and tribute-replaced once each', async () => {
		await textarea.pressSequentially(`[[${SEARCH_QUERY}`)
		const firedEvents = await textarea.evaluateHandle((element) => {
			/** @type {string[]} */
			const types = []
			for (const type of ['input', 'tribute-replaced']) {
				element.addEventListener(type, (event) => {
					// The browser's own `input` from the undo-preserving edit is trusted; this counts the
					// ones CD dispatches.
					if (!event.isTrusted) {
						types.push(type)
					}
				})
			}

			return types
		})
		await chooseHighlighted('Shift+Enter')

		await expect(textarea).toHaveValue(`[[${PAGE_TITLE}|${PAGE_TITLE}]]`)
		expect(
			await textarea.evaluate((/** @type {HTMLTextAreaElement} */ element) =>
				element.value.slice(element.selectionStart, element.selectionEnd),
			),
		).toBe(PAGE_TITLE)
		expect(await firedEvents.jsonValue()).toEqual(['input', 'tribute-replaced'])
	})
})

/**
 * Put the caret at the end of the textarea value's first occurrence of `prefix`, using the keyboard
 * so that the widget sees ordinary caret movement.
 *
 * @param {string} prefix
 */
async function placeCaretAfter(prefix) {
	const value = await textarea.inputValue()
	await textarea.press('Home')
	for (let i = 0; i < value.indexOf(prefix) + prefix.length; i++) {
		await textarea.press('ArrowRight')
	}
}

/**
 * Choose the search result once it replaces the typed-text fallback as the highlighted suggestion.
 *
 * @param {string} [key]
 */
async function chooseHighlighted(key = 'Enter') {
	const page = textarea.page()
	const highlightedItem = page.locator('.tribute-container li.tribute-item.highlight')
	const searchResult = highlightedItem.and(page.getByText(PAGE_TITLE, { exact: true }))
	await expect(searchResult).toBeVisible({ timeout: 10_000 })
	await textarea.press(key)
	await expect(highlightedItem).toBeHidden()
}
