// @ts-check
import path from 'node:path'

import { test, expect } from '@playwright/test'

import {
	DEV_STARTUP_URL,
	openSectionMoreMenu,
	setupConvenientDiscussions,
} from './helpers/test-utils.js'

const SECTION_HEADLINE = 'Section for moving'
const SOURCE_PAGE = 'User talk:JWBTH/CD test page'
const TARGET_PAGE = 'User talk:JWBTH/CD test page 2'
const TARGET_PREFIX = 'User talk:JWBTH/CD test'
const ARCHIVE_PAGE = SOURCE_PAGE + '/Archive 1'
const DISCARD_PROMPT = 'Discard your changes?'
const API = /\/w\/api\.php(?:\?|$)/
const success = { edit: { result: 'Success' } }
const settings = { commentDisplay: 'spacious', desktopNotifications: 'none' }

/**
 * Keep edits local to the test, including the second edit of a move. The API sends edits as
 * multipart form data, while the revision queries use URL-encoded parameters.
 *
 * @param {import('@playwright/test').Page} page
 * @param {(params: URLSearchParams) => object | Promise<object>} [editResponse]
 * @param {(params: URLSearchParams) => object | undefined | Promise<object | undefined>} [queryResponse]
 * @returns {Promise<URLSearchParams[]>}
 */
async function interceptMoves(page, editResponse = () => success, queryResponse = () => undefined) {
	/** @type {URLSearchParams[]} */
	const edits = []
	await page.route(API, async (route) => {
		const request = route.request()
		const url = new URL(request.url())
		const params = url.searchParams
		const body = request.postDataBuffer()
		if (body) {
			const contentType = request.headers()['content-type']
			if (contentType?.startsWith('multipart/form-data')) {
				const form = await new Request(url, {
					method: 'POST',
					headers: { 'content-type': contentType },
					body: new Uint8Array(body),
				}).formData()
				for (const [key, value] of form) {
					if (typeof value === 'string') params.set(key, value)
				}
			} else {
				for (const [key, value] of new URLSearchParams(body.toString())) {
					params.set(key, value)
				}
			}
		}

		if (params.get('action') === 'edit') {
			edits.push(params)
			await route.fulfill({ json: await editResponse(params) })
		} else {
			const json = await queryResponse(params)
			await (json ? route.fulfill({ json }) : route.fallback())
		}
	})

	return edits
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {'Move' | 'Archive'} [action]
 */
async function openMoveDialog(page, action = 'Move') {
	await openSectionMoreMenu(page, SECTION_HEADLINE)
	await page
		.locator(`[data-test-section-actions="${SECTION_HEADLINE}"]`)
		.getByRole('option', { name: action, exact: true })
		.click()
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} name
 */
async function screenshot(page, name) {
	const directory = process.env.CD_MOVE_SECTION_SCREENSHOT_DIR
	if (directory) {
		await page.screenshot({
			path: path.join(directory, 'process-dialog-' + name + '.png'),
			animations: 'disabled',
		})
	}
}

/**
 * @param {import('@playwright/test').Page} page
 */
function canUnload(page) {
	return page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
}

/**
 * @param {URLSearchParams} params
 * @param {string} title
 */
function isRevisionRequest(params, title) {
	return (
		params.get('action') === 'query' &&
		params.get('prop') === 'revisions' &&
		params.get('titles')?.replaceAll('_', ' ') === title
	)
}

/**
 * @param {URLSearchParams[]} edits
 */
function editedPages(edits) {
	return edits.map((params) => params.get('title')?.replaceAll('_', ' '))
}

test.describe('Move section', () => {
	test.beforeEach(async ({ page }) => {
		await setupConvenientDiscussions(page, { settings })
	})

	test('shows progress, retries a target edit conflict, and reports success', async ({ page }) => {
		await page.route(/\/rest\.php\/v1\/search\/title\?/, (route) =>
			route.fulfill({ json: { pages: [{ title: 'Main Page' }] } }),
		)
		const loading = Promise.withResolvers()
		const targetEdit = Promise.withResolvers()
		let editCount = 0
		const edits = await interceptMoves(
			page,
			async () => {
				editCount++
				if (editCount > 2) return success

				await targetEdit.promise

				return { errors: [{ code: 'editconflict', html: 'Conflicting edit' }] }
			},
			async (params) => {
				if (isRevisionRequest(params, SOURCE_PAGE)) await loading.promise
				if (params.get('list') === 'prefixsearch' && params.get('pssearch') === TARGET_PREFIX) {
					return { query: { prefixsearch: [{ title: SOURCE_PAGE }, { title: TARGET_PAGE }] } }
				}
			},
		)

		try {
			await openMoveDialog(page)
			const dialog = page.locator('.cd-dialog-moveSection')
			const move = dialog.getByRole('button', { name: 'Move', exact: true })
			const close = dialog.getByRole('button', { name: 'Close', exact: true })
			const title = dialog.getByLabel(/discussion page/)
			await expect(dialog.getByText('Loading…')).toBeVisible()
			await page.keyboard.press('Escape')
			await expect(dialog).toBeVisible()
			await screenshot(page, 'loading')
			loading.resolve(undefined)

			await expect(title).toBeFocused()
			await expect(move).toBeDisabled()
			await title.fill(SOURCE_PAGE)
			await expect(move).toBeDisabled()
			await title.fill(TARGET_PREFIX)
			const suggestion = dialog.getByRole('option', { name: TARGET_PAGE, exact: true })
			await expect(suggestion).toBeVisible()
			await expect(dialog.getByRole('option', { name: SOURCE_PAGE, exact: true })).toBeHidden()
			await title.press('Escape')
			await expect(suggestion).toBeHidden()
			await expect(page.getByText(DISCARD_PROMPT)).toBeHidden()
			await title.fill('')
			await title.fill(TARGET_PREFIX)
			await suggestion.click()
			await expect(title).toHaveValue(TARGET_PAGE)
			await expect(move).toBeEnabled()
			await dialog.getByRole('checkbox', { name: 'Leave a link to the new location' }).uncheck()
			const summary = dialog.getByRole('textbox', { name: /Edit summary/ })
			await summary.fill('Browser test summary ')
			await summary.pressSequentially('[[Main Pa')
			const linkSuggestion = page.locator('.cd-autocompleteContainer .tribute-item').filter({
				hasText: 'Main Page',
			})
			await linkSuggestion.click()
			await expect(summary).toHaveValue('Browser test summary [[Main Page]]')
			await screenshot(page, 'light')

			await move.click()
			await expect.poll(() => edits.length).toBe(1)
			await expect(dialog.getByRole('progressbar', { name: 'Loading…' })).toBeVisible()
			await expect(move).toBeDisabled()
			await expect(close).toBeDisabled()
			await page.keyboard.press('Escape')
			await expect(dialog).toBeVisible()
			await screenshot(page, 'pending')
			targetEdit.resolve(undefined)

			await expect(
				dialog.getByText("Couldn't edit the target page.", { exact: false }),
			).toBeVisible()
			await screenshot(page, 'retry')
			await dialog.getByRole('button', { name: 'Dismiss', exact: true }).click()
			await expect(title).toHaveValue(TARGET_PAGE)
			await move.click()
			await dialog.getByRole('button', { name: 'Try again', exact: true }).click()
			const location = dialog.getByRole('link', { name: 'the page where the topic was moved to' })
			await expect(location).toHaveAttribute('href', `/wiki/${`${TARGET_PAGE}#${SECTION_HEADLINE}`.replaceAll(' ', '_')}`)
			await expect(move).toBeHidden()
			expect(editedPages(edits)).toEqual([TARGET_PAGE, TARGET_PAGE, TARGET_PAGE, SOURCE_PAGE])
			const [destination, source] = edits.slice(-2)
			const heading = `== ${SECTION_HEADLINE} ==`
			expect(destination.get('text')).toContain(heading)
			expect(source.get('text')).not.toContain(heading)
			expect(destination.get('summary')).toContain('Browser test summary')
			expect(source.get('summary')).toContain('Browser test summary')
			expect(await canUnload(page)).toBe(true)
			await screenshot(page, 'success')
			await close.click()
			await expect(dialog).toBeHidden()
		} finally {
			loading.resolve(undefined)
			targetEdit.resolve(undefined)
		}
	})

	test('cannot select an old title suggestion while a new lookup is pending', async ({ page }) => {
		const nextQuery = TARGET_PREFIX + ' ['
		let newLookupStarted = false
		const response = Promise.withResolvers()
		const edits = await interceptMoves(page, undefined, async (params) => {
			if (params.get('list') !== 'prefixsearch') return

			const query = params.get('pssearch')
			if (query === TARGET_PREFIX) {
				return { query: { prefixsearch: [{ title: TARGET_PAGE }] } }
			}
			if (query === nextQuery) {
				newLookupStarted = true
				await response.promise

				return { query: { prefixsearch: [{ title: ARCHIVE_PAGE }] } }
			}
		})
		try {
			await openMoveDialog(page)
			const dialog = page.locator('.cd-dialog-moveSection')
			const title = dialog.getByLabel(/discussion page/)
			const suggestion = dialog.getByRole('option', { name: TARGET_PAGE, exact: true })
			await title.fill(TARGET_PREFIX)
			await expect(suggestion).toBeVisible()
			await title.press('ArrowDown')
			await title.fill(nextQuery)
			await expect(suggestion).toBeHidden()
			await expect.poll(() => newLookupStarted).toBe(true)
			await title.press('Enter')
			await expect(title).toHaveValue(nextQuery)
			expect(edits).toHaveLength(0)
			response.resolve(undefined)
			await expect(dialog.getByRole('option', { name: ARCHIVE_PAGE, exact: true })).toBeVisible()
			await title.press('Enter')
			await expect(title).toHaveValue(nextQuery)
		} finally {
			response.resolve(undefined)
		}
	})

	test('stacks message dialogs and confirms discarding changes in a narrow dark window', async ({
		page,
	}) => {
		await interceptMoves(page)
		await page.setViewportSize({ width: 420, height: 680 })
		await page.evaluate(() => {
			const root = document.documentElement
			root.classList.remove('skin-theme-clientpref-day', 'skin-theme-clientpref-os')
			root.classList.add('skin-theme-clientpref-night')
		})
		await openMoveDialog(page)
		const dialog = page.locator('.cd-dialog-moveSection')
		const title = dialog.getByLabel(/discussion page/)
		const close = dialog.getByRole('button', { name: 'Close', exact: true })
		await expect(title).toBeFocused()
		expect(await canUnload(page)).toBe(true)
		await title.fill(TARGET_PAGE)
		await expect(dialog.getByRole('button', { name: 'Move', exact: true })).toBeEnabled()
		expect(await canUnload(page)).toBe(false)

		await page.evaluate(() => {
			void window.convenientDiscussions.tests.showMessageDialog('Question over Move topic')
		})
		const message = page.getByRole('dialog').filter({ hasText: 'Question over Move topic' })
		await expect(message).toBeVisible()
		await expect
			.poll(() => message.evaluate((element) => element.contains(document.activeElement)))
			.toBe(true)
		expect(
			await message.evaluate((element) => {
				const { x, y, width, height } = element.getBoundingClientRect()

				return element.contains(document.elementFromPoint(x + width / 2, y + height / 2))
			}),
		).toBe(true)
		await page.keyboard.press('Escape')
		await expect(message).toBeHidden()
		await expect(dialog).toBeVisible()
		await expect(title).toBeFocused()
		await screenshot(page, 'dark-narrow')

		await page.keyboard.press('Escape')
		const confirmation = page.getByRole('dialog').filter({ hasText: DISCARD_PROMPT })
		await expect(confirmation).toBeVisible()
		await screenshot(page, 'confirm-dark-narrow')
		await page.keyboard.press('Escape')
		await expect(confirmation).toBeHidden()
		await expect(dialog).toBeVisible()
		await expect(title).toHaveValue(TARGET_PAGE)

		await close.click()
		await expect(confirmation).toBeVisible()
		await confirmation.getByRole('button', { name: 'Discard', exact: true }).click()
		await expect(dialog).toBeHidden()
		expect(await canUnload(page)).toBe(true)
	})

	test('does not retry after the target edit succeeds and the source edit fails', async ({
		page,
	}) => {
		await interceptMoves(page, (params) =>
			params.get('title')?.replaceAll('_', ' ') === SOURCE_PAGE
				? { errors: [{ code: 'protectedpage', html: 'The source page is protected.' }] }
				: success,
		)
		await openMoveDialog(page)
		const dialog = page.locator('.cd-dialog-moveSection')
		await dialog.getByLabel(/discussion page/).fill(TARGET_PAGE)
		await dialog.getByRole('button', { name: 'Move', exact: true }).click()
		await expect(
			dialog.getByText('The target page was edited, but the source page', { exact: false }),
		).toBeVisible()
		await expect(dialog.getByRole('button', { name: 'Try again', exact: true })).toBeHidden()
		await screenshot(page, 'fatal')
		await dialog.getByRole('button', { name: 'Dismiss', exact: true }).click()
		await expect(dialog).toBeHidden()
	})

	test('dismisses a failure to load the source page', async ({ page }) => {
		const edits = await interceptMoves(page, undefined, (params) =>
			isRevisionRequest(params, SOURCE_PAGE)
				? { error: { code: 'readapidenied', info: 'The source page cannot be read.' } }
				: undefined,
		)
		await openMoveDialog(page)
		const dialog = page.locator('.cd-dialog-moveSection')
		await expect(dialog.getByText("Couldn't get the page code.", { exact: false })).toBeVisible()
		await expect(dialog.getByRole('button', { name: 'Try again', exact: true })).toBeHidden()
		await dialog.getByRole('button', { name: 'Dismiss', exact: true }).click()
		await expect(dialog).toBeHidden()
		expect(edits).toHaveLength(0)
	})

	test('restores focus to the move dialog when an edit fails under a message', async ({ page }) => {
		const targetEdit = Promise.withResolvers()
		await interceptMoves(page, async () => {
			await targetEdit.promise

			return { errors: [{ code: 'editconflict', html: 'Conflicting edit' }] }
		})

		try {
			await openMoveDialog(page)
			const dialog = page.getByRole('dialog', { name: 'Move topic', includeHidden: true })
			const title = dialog.getByLabel(/discussion page/)
			await title.fill(TARGET_PAGE)
			await dialog.getByRole('button', { name: 'Move', exact: true }).click()
			await expect(dialog.getByRole('progressbar')).toBeVisible()

			await page.evaluate(() => {
				void window.convenientDiscussions.tests.showMessageDialog('Question during the move')
			})
			const message = page.getByRole('dialog').filter({ hasText: 'Question during the move' })
			await expect
				.poll(() => message.evaluate((element) => element.contains(document.activeElement)))
				.toBe(true)
			targetEdit.resolve(undefined)
			const error = dialog.getByText("Couldn't edit the target page.", { exact: false })
			await expect(error).toBeVisible()

			await page.keyboard.press('Escape')
			await expect(message).toBeHidden()
			await expect(error).toBeVisible()
			await expect
				.poll(() => dialog.evaluate((element) => element.contains(document.activeElement)))
				.toBe(true)
			await page.keyboard.press('Escape')
			await expect(error).toBeHidden()
			await expect(title).toBeFocused()
		} finally {
			targetEdit.resolve(undefined)
		}
	})

	test('offers archive subpages and returns to the form after an invalid target', async ({
		page,
	}) => {
		const edits = await interceptMoves(page, undefined, (params) => {
			if (params.get('list') === 'search' && params.get('srsearch')?.startsWith('prefix:')) {
				return { query: { search: [{ title: ARCHIVE_PAGE }] } }
			}
			if (isRevisionRequest(params, ARCHIVE_PAGE)) {
				return { query: { pages: [{ invalid: true }] } }
			}
		})
		await openMoveDialog(page, 'Archive')
		const dialog = page.locator('.cd-dialog-moveSection')
		const title = dialog.getByLabel(/discussion page/)
		const move = dialog.getByRole('button', { name: 'Move', exact: true })
		await expect(dialog.getByRole('heading', { name: 'Archive topic' })).toBeVisible()
		await expect(
			dialog.getByRole('checkbox', { name: 'Leave a link to the new location' }),
		).toBeHidden()
		await dialog.getByText(ARCHIVE_PAGE, { exact: true }).click()
		await expect(title).toHaveValue(ARCHIVE_PAGE)
		await screenshot(page, 'archive')
		await move.click()
		await expect(dialog.getByText('Invalid page name.', { exact: true })).toBeVisible()
		await expect(dialog.getByRole('button', { name: 'Try again', exact: true })).toBeHidden()
		await dialog.getByRole('button', { name: 'Dismiss', exact: true }).click()
		await expect(title).toBeVisible()
		await expect(title).toHaveValue(ARCHIVE_PAGE)
		expect(edits).toHaveLength(0)
	})
})

test('uses the OOUI dialog to move a section on MediaWiki 1.43', async ({ page }) => {
	await page.route(
		DEV_STARTUP_URL,
		async (route) => {
			await page.evaluate(() => window.mw.config.set('wgVersion', '1.43.0'))
			await route.continue()
		},
		{ times: 1 },
	)
	await setupConvenientDiscussions(page, { settings })
	const edits = await interceptMoves(page)
	await openMoveDialog(page)
	const dialog = page.locator('.oo-ui-processDialog:visible')
	await expect(dialog.getByText('Move topic', { exact: true })).toBeVisible()
	const title = dialog.getByLabel(/discussion page/)
	await title.fill(TARGET_PAGE)
	const confirmation = page.getByRole('dialog').filter({ hasText: DISCARD_PROMPT })
	await title.press('Escape')
	await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
	await expect(confirmation).toBeHidden()
	await expect(title).toHaveValue(TARGET_PAGE)
	await title.press('Escape')
	await confirmation.getByRole('button', { name: 'Discard', exact: true }).click()
	await expect(dialog).toBeHidden()

	await openMoveDialog(page)
	await title.fill(TARGET_PAGE)
	const move = dialog.getByRole('button', { name: 'Move', exact: true })
	await expect(move).toBeEnabled()
	await screenshot(page, 'ooui-fallback')
	await move.click()
	await expect(dialog.getByText('The topic has been moved.', { exact: false })).toBeVisible()
	expect(editedPages(edits)).toEqual([TARGET_PAGE, SOURCE_PAGE])
})
