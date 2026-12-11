/**
 * Browser test utilities
 */

import { expect } from '@playwright/test'

import { devPort } from '../../dev-port.js'

import { ensureAuthenticated } from './login'

/**
 * Wait for Convenient Discussions to be fully loaded
 *
 * @param {import('@playwright/test').Page} page
 */
async function waitForConvenientDiscussions(page) {
	await page.waitForFunction(() => window._testCdPageReady === true)
}

/**
 * Wait until CD has attached the first comment form's input handlers. MediaWiki hooks remember
 * the last firing, so this also works if the form finished building before the call.
 *
 * @param {import('@playwright/test').Page} page
 */
async function waitForCommentFormBuilt(page) {
	await page.evaluate(
		() =>
			new Promise((resolve) => {
				window.mw.hook('convenientDiscussions.commentFormBuilt').add(() => resolve(undefined))
			}),
	)
}

const DEV_STARTUP_URL = `http://localhost:${devPort}/src/loader/startup.js`

/**
 * @param {import('@playwright/test').Page} page
 */
async function waitForMediaWiki(page) {
	await page.waitForFunction(() => window.mw && window.$)
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {() => Promise<void>} inject
 */
async function injectAndWaitForCd(page, inject) {
	await page.evaluate(() => {
		window.mw.hook('convenientDiscussions.pageReady').add(() => {
			window._testCdPageReady = true
		})
	})
	await inject()
	await waitForConvenientDiscussions(page)
}

/**
 * @param {import('@playwright/test').Page} page
 */
async function addDevScript(page) {
	await page.addScriptTag({ type: 'module', url: DEV_STARTUP_URL })
}

/**
 * @param {import('@playwright/test').Page} page
 */
async function injectDevBuild(page) {
	await waitForMediaWiki(page)
	await injectAndWaitForCd(page, () => addDevScript(page))
}

/**
 * Test page URLs for different scenarios
 */
const TEST_PAGES = {
	MAIN_PAGE: 'https://en.wikipedia.org/wiki/Talk:Main_Page',
	CD_TEST_CASES:
		'https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases',
	// Compact test page with few comments for quick testing
	JWBTH_TEST: 'https://test.wikipedia.org/wiki/User_talk:JWBTH/CD_test_page',
}

/**
 * Complete setup for Convenient Discussions browser testing
 * Handles all preparation steps: navigation, MediaWiki loading, script injection, and CD initialization
 *
 * @param {import('@playwright/test').Page} page
 * @param {string | { url?: string, settings?: Record<string, unknown> }} [urlOrOptions]
 *   Wikipedia talk page URL or options object with optional settings.
 */
async function setupConvenientDiscussionsFromDevBuild(page, urlOrOptions = TEST_PAGES.JWBTH_TEST) {
	const url =
		typeof urlOrOptions === 'object' ? (urlOrOptions.url ?? TEST_PAGES.JWBTH_TEST) : urlOrOptions
	const settings = typeof urlOrOptions === 'object' ? (urlOrOptions.settings ?? {}) : {}
	await internalSetup(
		page,
		url,
		async () => {
			// Inject your built Convenient Discussions script
			await page.addScriptTag({
				path: './dist/convenientDiscussions.dev.js',
			})
		},
		settings,
	)
}

/**
 * Common setup logic for Convenient Discussions browser testing.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} url
 * @param {() => Promise<void>} injectScriptCallback
 * @param {Record<string, unknown>} [settings]
 */
async function internalSetup(page, url, injectScriptCallback, settings = {}) {
	console.log(`🚀 Setting up Convenient Discussions on: ${url}`)

	// Set up console message capture
	/** @type {{ type: string; text: string }[]} */
	const consoleMessages = []
	page.on('console', (msg) => {
		const type = msg.type()
		const text = msg.text()

		// Filter out common noise
		if (shouldIgnoreConsoleMessage(text)) {
			return
		}

		consoleMessages.push({ type, text })

		// Log errors and warnings immediately
		if (type === 'error') {
			console.log(`❌ Browser Error: ${text}`)
		} else if (type === 'warning') {
			console.log(`⚠️ Browser Warning: ${text}`)
		}
	})

	// Set up page error capture
	page.on('pageerror', (error) => {
		const text = error.stack || error.message
		if (shouldIgnoreConsoleMessage(text)) {
			return
		}

		console.log(`💥 Page Error: ${text}`)
		consoleMessages.push({ type: 'pageerror', text })
		throw error
	})

	// Navigate to Wikipedia talk page
	await page.goto(url, { waitUntil: 'domcontentloaded' })
	console.log('📄 Navigated to Wikipedia page')

	await ensureAuthenticated(page)

	// Wait for MediaWiki globals to be available
	await waitForMediaWiki(page)
	console.log('⚙️ MediaWiki globals loaded')

	// Set settings before script injection
	if (Object.keys(settings).length > 0) {
		await page.evaluate((settingsObj) => {
			for (const [key, value] of Object.entries(settingsObj)) {
				// Convert setting name to CD global name (e.g. commentDisplay -> cdLocalCommentDisplay)
				const globalName = 'cdLocal' + key.charAt(0).toUpperCase() + key.slice(1)
				window[globalName] = value
			}
		}, settings)
		// console.log('🔧 Pre-injection settings applied:', settings)
	}

	try {
		await injectAndWaitForCd(page, injectScriptCallback)
	} catch (e) {
		const pageErrors = consoleMessages.filter((m) => m.type === 'pageerror')
		if (pageErrors.length > 0) {
			throw new Error(
				'Page errors occurred during initialization:\n' +
					pageErrors.map((m) => m.text).join('\n\n'),
			)
		}
		throw e
	}
	console.log('🎯 Convenient Discussions initialized')

	// Log summary of console messages
	const errors = consoleMessages.filter((msg) => msg.type === 'error' || msg.type === 'pageerror')
	const warnings = consoleMessages.filter((msg) => msg.type === 'warning')

	if (errors.length > 0) {
		console.log(`🔍 Found ${errors.length} console errors during setup`)
	}
	if (warnings.length > 0) {
		console.log(`🔍 Found ${warnings.length} console warnings during setup`)
	}

	// Store console messages on the page for tests to access
	await page.evaluate((messages) => {
		window._testConsoleMessages = messages
	}, consoleMessages)
}

/**
 * Get a comment by index with proper typing
 *
 * @param {import('@playwright/test').Page} page
 * @param {number} index
 * @returns {Promise<import('@playwright/test').Locator>}
 */
async function getCommentByIndex(page, index = 0) {
	await waitForConvenientDiscussions(page)

	return page.locator('.cd-comment').nth(index)
}

/**
 * Get a spacious comment
 *
 * @param {import('@playwright/test').Page} page
 * @param {number} index
 * @returns {Promise<import('@playwright/test').Locator>}
 */
async function getSpaciousComment(page, index = 0) {
	await waitForConvenientDiscussions(page)

	return page.locator('.cd-comment.cd-comment-reformatted').nth(index)
}

/**
 * Get a compact comment
 *
 * @param {import('@playwright/test').Page} page
 * @param {number} index
 * @returns {Promise<import('@playwright/test').Locator>}
 */
async function getCompactComment(page, index = 0) {
	await waitForConvenientDiscussions(page)

	return page.locator('.cd-comment:not(.cd-comment-reformatted)').nth(index)
}

/**
 * Toggle comment display
 *
 * @param {import('@playwright/test').Page} page
 * @param {'spacious' | 'compact'} display
 */
async function toggleCommentDisplay(page, display) {
	await page.evaluate((displayValue) => {
		if (window.convenientDiscussions?.settings) {
			window.convenientDiscussions.settings.set('commentDisplay', displayValue)
		} else {
			window.cdLocalCommentDisplay = displayValue
		}
	}, display)

	// Wait for setting to take effect
	await page.waitForTimeout(100)
}

/**
 * Create a test comment for testing purposes
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} content
 * @param {boolean} spacious
 */
async function createTestComment(page, content = 'Test comment content', spacious = false) {
	await page.evaluate(
		({ contentValue, spaciousValue }) => {
			// This would need to be implemented based on your test setup
			// For now, this is a placeholder
			console.log('Creating test comment:', contentValue, spaciousValue)
		},
		{ contentValue: content, spaciousValue: spacious },
	)
}

/**
 * Check if comment has layers
 *
 * @param {import('@playwright/test').Locator} comment
 * @returns {Promise<boolean>}
 */
async function commentHasLayers(comment) {
	const underlay = comment.locator('.cd-comment-underlay')
	const overlay = comment.locator('.cd-comment-overlay')

	return (await underlay.count()) > 0 && (await overlay.count()) > 0
}

/**
 * Trigger comment highlighting
 *
 * @param {import('@playwright/test').Locator} comment
 */
async function highlightComment(comment) {
	await comment.click()

	// Wait for layers to be created
	await comment.locator('.cd-comment-underlay').waitFor({ state: 'visible' })
	await comment.locator('.cd-comment-overlay').waitFor({ state: 'visible' })
}

/**
 * Check comment positioning
 *
 * @param {import('@playwright/test').Locator} comment
 * @returns {Promise<{comment: any, underlay: any, overlay: any}>}
 */
async function getCommentPositioning(comment) {
	const commentBox = await comment.boundingBox()
	const underlayBox = await comment.locator('.cd-comment-underlay').boundingBox()
	const overlayBox = await comment.locator('.cd-comment-overlay').boundingBox()

	return {
		comment: commentBox,
		underlay: underlayBox,
		overlay: overlayBox,
	}
}

/**
 * Get console messages captured during setup
 *
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<Array<{type: string, text: string}>>}
 */
async function getConsoleMessages(page) {
	return await page.evaluate(() => window._testConsoleMessages || [])
}

/**
 * Complete setup for Convenient Discussions browser testing using the development server.
 * This injects the script from the dev server instead of the built dist file.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string | { url?: string, settings?: Record<string, unknown> }} [urlOrOptions]
 *   Wikipedia talk page URL or options object with optional settings.
 */
async function setupConvenientDiscussions(page, urlOrOptions = TEST_PAGES.JWBTH_TEST) {
	const url =
		typeof urlOrOptions === 'object' ? (urlOrOptions.url ?? TEST_PAGES.JWBTH_TEST) : urlOrOptions
	const settings = typeof urlOrOptions === 'object' ? (urlOrOptions.settings ?? {}) : {}
	await internalSetup(
		page,
		url,
		() => addDevScript(page),
		settings,
	)
}

/**
 * Check if a console message should be ignored based on its text.
 *
 * @param {string} text
 * @returns {boolean}
 */
function shouldIgnoreConsoleMessage(text) {
	return !!text.match(
		/deprecated ResourceLoader module|The stream mediawiki|CdxPopover|adjacencies have left/,
	)
}

/**
 * Mark the actionsElement of a section with a data attribute, hover the hamburger button to
 * trigger lazy creation of the real OO.ui widget, then click it to open the dropdown.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} headline
 */
async function openSectionMoreMenu(page, headline) {
	const found = await page.evaluate((h) => {
		const section = window.convenientDiscussions.sections?.find((s) => s.headline === h)
		if (!section?.actionsElement) return false

		// Stamp actionsElement so we can scope our locators without relying on nth().
		section.actionsElement.dataset.testSectionActions = h

		return true
	}, headline)

	if (!found) {
		throw new Error(
			`Could not find the actions element for section "${headline}". ` +
				'Does it have the "More options" menu?',
		)
	}

	// Using a Playwright locator (not an ElementHandle) means it re-queries the DOM after hover
	// removes the dummy <a> and inserts the real OO.ui.ButtonMenuSelectWidget.
	const actionsContainer = page.locator(`[data-test-section-actions="${headline}"]`)
	const hamburger = actionsContainer.locator('.cd-section-bar-moremenu a')

	// Hover triggers the lazy widget-creation callback.
	await hamburger.hover()

	// Click now finds the newly-inserted widget element.
	await hamburger.click()
}

/**
 * Get the button container for a section by its headline text.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} headline
 * @returns {import('@playwright/test').Locator}
 */
function getSectionButtonContainer(page, headline) {
	return page
		.locator('.mw-heading')
		.filter({ has: page.locator('h1, h2, h3, h4, h5, h6', { hasText: headline }) })
		.locator('~ .cd-section-button-container')
		.first()
}

/**
 * Open reply forms and wait until the last opened one has focused its comment input, which it does after
 * loading its toolbar: the focus change would close a popover opened earlier.
 *
 * @param {import('@playwright/test').Page} page
 * @param {number[]} commentIndexes
 */
async function openReplyForms(page, commentIndexes) {
	await page.evaluate((indexes) => {
		indexes.forEach((index) => window.convenientDiscussions.comments[index].reply())
	}, commentIndexes)
	await expect(page.locator('.cd-commentForm .wikiEditor-ui-toolbar')).toHaveCount(
		await page.locator('.cd-commentForm').count(),
		{ timeout: 15_000 },
	)
	await expect
		.poll(
			() =>
				page.evaluate(
					() =>
						window.convenientDiscussions.commentForms.at(-1)?.commentInput.$input[0] ===
						document.activeElement,
				),
			{ timeout: 15_000 },
		)
		.toBe(true)
}

/** @param {import('@playwright/test').Page} page */
function canUnload(page) {
	return page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
}

export {
	injectDevBuild,
	DEV_STARTUP_URL,
	TEST_PAGES,
	waitForConvenientDiscussions,
	waitForCommentFormBuilt,
	setupConvenientDiscussionsFromDevBuild,
	setupConvenientDiscussions,
	shouldIgnoreConsoleMessage,
	getCommentByIndex,
	getSpaciousComment,
	getCompactComment,
	toggleCommentDisplay,
	createTestComment,
	commentHasLayers,
	highlightComment,
	getCommentPositioning,
	getConsoleMessages,
	openSectionMoreMenu,
	getSectionButtonContainer,
	openReplyForms,
	canUnload,
}
