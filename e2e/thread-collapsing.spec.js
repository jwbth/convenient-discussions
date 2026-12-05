// @ts-check
import { test, expect } from '@playwright/test'

import { devPort } from '../dev-port.js'
import {
	setupConvenientDiscussions,
	TEST_PAGES,
	waitForConvenientDiscussions,
} from './helpers/test-utils.js'

const ROOT_COMMENT_ID = '202509141456_Test_account_8'

/**
 * Tests for thread collapsing and expanding functionality.
 */
test.describe('Thread Collapsing', () => {
	test.beforeEach(async ({ page }) => {
		test.setTimeout(60_000)
		await setupConvenientDiscussions(page, TEST_PAGES.CD_TEST_CASES)
	})

	test('should collapse and expand a thread', async ({ page }) => {
		await waitForConvenientDiscussions(page)

		// Find the first thread's click area.
		// CD injects .cd-thread-clickArea elements for threads.
		const firstClickArea = page.locator('.cd-thread-clickArea').first()

		// Ensure there is at least one thread click area
		await expect(firstClickArea).toBeVisible()

		// Get the thread line element associated with this click area (it's inside it or related)
		// In Thread.js: this.line = this.clickArea.firstChild
		const threadLine = firstClickArea.locator('.cd-thread-line')
		await expect(threadLine).toBeVisible()

		// === COLLAPSE ===
		await firstClickArea.click()

		// Verify that the thread is collapsed.
		// When collapsed, CD usually hides the thread content and shows an expand note.
		// The expand note has class .cd-thread-expandNote
		const expandNote = page.locator('.cd-thread-expandNote').first()
		await expect(expandNote).toBeVisible()

		// The click area (and thus the line) might be hidden or removed when collapsed,
		// OR it might stay but the content is hidden.
		// Thread.js: this.clickArea is a wrapper. When collapsed, this.expandNote is created.
		// The original comments are hidden.
		// Let's check that the expand note appears.

		// === EXPAND ===
		// The expand note contains a button clearly.
		const expandButton = expandNote.getByRole('button')
		await expect(expandButton).toBeVisible()

		await expandButton.click()

		// Verify that the thread is expanded.
		// The expand note should be gone.
		await expect(expandNote).toBeHidden()
	})
})

test('the compact comment menu has one control that collapses and expands its replies', async ({ page }) => {
	await setupConvenientDiscussions(page, {
		url: `${TEST_PAGES.JWBTH_TEST}?uselang=en`,
		settings: { collapseThreads: false, commentDisplay: 'compact' },
	})

	const reply = page.locator('.cd-comment-part', { hasText: /Comment beginning\s+Comment ending/ })
	await expect(reply).toBeVisible()
	const parent = page.getByRole('region', { name: 'Last subsection', exact: true })
		.locator('.cd-comment-part-first')
		.filter({ has: page.getByRole('link', { name: '14:56, 14 September 2025 (UTC)', exact: true }) })
	const index = await parent.getAttribute('data-cd-comment-index')
	await parent.hover()
	const overlay = page.locator(`.cd-comment-overlay[data-cd-comment-index="${index}"]`)
	const toggle = overlay.getByRole('button', { name: 'Collapse/expand replies', exact: true })

	await expect(toggle).toHaveCount(1)
	await toggle.click()
	await expect(reply).toBeHidden()
	await toggle.click()
	await expect(reply).toBeVisible()
})

test('highlights a collapsed thread while it contains unread comments', async ({ page }) => {
	test.setTimeout(60_000)
	await setupConvenientDiscussions(page, {
		url: TEST_PAGES.JWBTH_TEST,
		settings: { collapseThreads: false, countEditsAsNewComments: true },
	})

	const threadState = await page.evaluateHandle(async ({ readStatusUrl, rootId }) => {
		const { default: readStatus } = await import(readStatusUrl)
		const root = window.convenientDiscussions.comments.find(
			({ id }) => id === rootId,
		)
		const thread = /** @type {{
			comments: {addFlag: (flag: string) => void}[],
			expandNote?: HTMLElement,
			collapse: (auto: boolean) => void,
			expand: (auto: boolean) => void,
		}} */ (root?.thread)
		if (!thread?.comments[1]) throw new Error('Test thread with a reply is missing')

		return { reply: thread.comments[1], thread, readStatus }
	}, { readStatusUrl: `http://localhost:${devPort}/src/readStatus.js`, rootId: ROOT_COMMENT_ID })

	const unreadClass = 'cd-thread-expandNote-unread'
	const isHighlighted = () =>
		threadState.evaluate(
			({ thread }, className) => thread.expandNote?.classList.contains(className),
			unreadClass,
		)

	await threadState.evaluate(({ reply, thread, readStatus }) => {
		readStatus.markAsRead(thread.comments)
		thread.collapse(true)
		readStatus.markAsChanged(reply)
	})
	expect(await isHighlighted()).toBe(true)

	await threadState.evaluate(({ reply, thread, readStatus }) => {
		thread.expand(true)
		reply.addFlag('new')
		readStatus.registerInView(reply)
		thread.collapse(true)
	})
	expect(await isHighlighted()).toBe(false)
})

test('should scroll to the clicked thread after collapsing all threads at its level', async ({
	page,
}) => {
	test.setTimeout(60_000)
	await setupConvenientDiscussions(page, {
		url: TEST_PAGES.JWBTH_TEST,
		settings: { collapseThreads: false },
	})

	const thread = await page.evaluateHandle((rootId) => {
		const comment = window.convenientDiscussions.comments.find(
			({ id }) => id === rootId,
		)

		/** @type {{
			clickArea: HTMLElement,
			expandNote?: HTMLElement,
			handleClickAreaClick: (event: MouseEvent) => void,
		}} */
		const thread = /** @type {any} */ (comment?.thread)

		return thread
	}, ROOT_COMMENT_ID)

	await thread.evaluate(({ clickArea, handleClickAreaClick }) => {
		clickArea.scrollIntoView({ block: 'center' })
		clickArea.classList.add('cd-thread-clickArea-hovered')
		handleClickAreaClick(new MouseEvent('click', { altKey: true, shiftKey: true }))
	})
	expect(await thread.evaluate(({ expandNote }) => Boolean(expandNote))).toBe(true)
	await expect
		.poll(() =>
			thread.evaluate(({ expandNote }) => {
				const rect = expandNote?.getBoundingClientRect()

				return Boolean(rect && rect.top >= 0 && rect.bottom <= window.innerHeight)
			}),
		)
		.toBe(true)
})
