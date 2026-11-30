// @ts-check
import { test, expect } from '@playwright/test'

import { devPort } from '../dev-port.js'
import {
	setupConvenientDiscussions,
	TEST_PAGES,
	waitForConvenientDiscussions,
} from './helpers/test-utils.js'

/**
 * Tests for thread collapsing and expanding functionality.
 */
test.describe('Thread Collapsing', () => {
	test.beforeEach(async ({ page }) => {
		// Increase timeout for this test as setup might be slow
		test.setTimeout(60_000)

		// Use the JWBTH_TEST page as it's a compact test page, good for these tests.
		// We might want to use CD_TEST_CASES if JWBTH_TEST doesn't have suitable threaded comments.
		// Let's stick to JWBTH_TEST for now as it's used in other tests, but we should verify it has threads.
		// Actually, let's use CD_TEST_CASES if possible as it likely has more complex structures.
		// But the user guideline mentions "The user wants to find and run a test that logs into Wikipedia as user JWBTH and tests a page...".
		// The prompt says "Let's add a playwright test testing thread collapsing and expanding".
		// I'll use CD_TEST_CASES to be safe, assuming it exists and is public.
		// Re-reading test-utils.js: TEST_PAGES.CD_TEST_CASES is defined.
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

test('highlights a collapsed thread while it contains unread comments', async ({ page }) => {
	test.setTimeout(60_000)
	await setupConvenientDiscussions(page, {
		url: TEST_PAGES.JWBTH_TEST,
		settings: { collapseThreads: false, countEditsAsNewComments: true },
	})

	const threadState = await page.evaluateHandle(async (readStatusUrl) => {
		const { default: readStatus } = await import(readStatusUrl)
		const root = window.convenientDiscussions.comments.find(
			({ id }) => id === '202509141456_Test_account_8',
		)
		const thread = /** @type {{
			comments: {addFlag: (flag: string) => void}[],
			expandNote?: HTMLElement,
			collapse: (auto: boolean) => void,
			expand: (auto: boolean) => void,
		}} */ (root?.thread)
		if (!thread?.comments[1]) throw new Error('Test thread with a reply is missing')

		return { reply: thread.comments[1], thread, readStatus }
	}, `http://localhost:${devPort}/src/readStatus.js`)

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

	const thread = await page.evaluateHandle(() => {
		const comment = window.convenientDiscussions.comments.find(
			({ id }) => id === '202509141456_Test_account_8',
		)

		/** @type {{
			clickArea: HTMLElement,
			expandNote?: HTMLElement,
			handleClickAreaClick: (event: MouseEvent) => void,
		}} */
		const thread = /** @type {any} */ (comment?.thread)

		return thread
	})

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
