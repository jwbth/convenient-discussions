import { describe, test, expect, beforeEach, vi, afterEach } from 'vitest'

import defaultPayload from './worker-default-payload'
import { revealIpButtonHtml } from './utils-checkuser'

describe('worker', () => {
	let postMessageSpy

	beforeEach(async () => {
		// Silence console output
		vi.spyOn(console, 'log').mockImplementation(() => {})
		vi.spyOn(console, 'warn').mockImplementation(() => {})
		vi.spyOn(console, 'error').mockImplementation(() => {})
		vi.spyOn(console, 'info').mockImplementation(() => {})
		vi.spyOn(console, 'debug').mockImplementation(() => {})

		vi.stubGlobal(
			'Worker',
			class Worker {
				constructor() {}
			},
		)

		postMessageSpy = vi.spyOn(window, 'postMessage').mockImplementation(() => {})

		await import('../src/worker/worker')
	})

	afterEach(() => {
		vi.unstubAllGlobals()
		vi.restoreAllMocks()
	})

	test('parse identifies comment, author, and date correctly', () => {
		const text = `<div class="mw-content-ltr mw-parser-output" lang="en" dir="ltr"><div class="mw-heading mw-heading2"><h2 id="Section">Section</h2></div>\n<p>Comment. <a href="/wiki/User:Example" title="User:Example">Example</a> (<a href="/wiki/User_talk:Example" title="User talk:Example">talk</a>) 00:00, 1 January 2026 (UTC)\n</p></div>`

		const payload = structuredClone(defaultPayload)
		payload.text = text

		window.dispatchEvent(new MessageEvent('message', { data: payload }))

		expect(postMessageSpy).toHaveBeenCalled()

		const msg = postMessageSpy.mock.calls.find((call) => call[0]?.task === 'parse')
		expect(msg).toBeDefined()
		const parseResult = msg[0]

		// console.log(parseResult.comments[0])

		expect(parseResult.comments).toHaveLength(1)
		expect(parseResult.comments[0].authorName).toBe('Example')
		expect(parseResult.comments[0].date.toISOString()).toBe('2026-01-01T00:00:00.000Z')
		expect(parseResult.comments[0].text).toBe('Section\nComment.')
	})

	test('parse identifies sections correctly', () => {
		const text = `<div class="mw-content-ltr mw-parser-output" lang="en" dir="ltr"><div class="mw-heading mw-heading2"><h2 id="Section">Section</h2></div>\n<p>Comment. <a href="/wiki/User:Example" title="User:Example">Example</a> (<a href="/wiki/User_talk:Example" title="User talk:Example">talk</a>) 00:00, 1 January 2026 (UTC)\n</p></div>>`

		const payload = structuredClone(defaultPayload)
		payload.text = text

		window.dispatchEvent(new MessageEvent('message', { data: payload }))
		expect(postMessageSpy).toHaveBeenCalled()
		const msg = postMessageSpy.mock.calls.find((call) => call[0]?.task === 'parse')
		const parseResult = msg[0]

		expect(parseResult.sections).toHaveLength(1)
		expect(parseResult.sections[0].headline).toBe('Section')
		expect(parseResult.comments).toHaveLength(1)
		expect(parseResult.comments[0].authorName).toBe('Example')
	})

	const parse = (/** @type {string} */ text) => {
		const payload = structuredClone(defaultPayload)
		payload.text = `<div class="mw-content-ltr mw-parser-output" lang="en" dir="ltr">${text}</div>`
		window.dispatchEvent(new MessageEvent('message', { data: payload }))

		return postMessageSpy.mock.calls.find((call) => call[0]?.task === 'parse')[0]
	}
	const heading = '<div class="mw-heading mw-heading2"><h2 id="Section">Section</h2></div>\n'
	const firstComment =
		'<p>Comment. <a href="/wiki/User:Alice" title="User:Alice">Alice</a> 00:00, 1 January 2026 (UTC)\n</p>\n'

	test.each([
		[
			'a previous numbered item',
			'<ol><li><dl><dd><dl><dd>Indented text.</dd></dl></dd></dl></li>\n<li>',
		],
		[
			'a preceding description list',
			'<dl><dd><dl><dd>Indented text.</dd></dl></dd></dl>\n<ol><li>',
		],
	])('a numbered comment after %s', (_, before) => {
		const signature = '<a href="/wiki/User:Bob" title="User:Bob">Bob</a> 01:00, 1 January 2026 (UTC)'
		const after = '</li><li>Another entry. <a href="/wiki/User:Alice">Alice</a> 02:00, 1 January 2026 (UTC)</li></ol>'
		const { comments } = parse(heading + before + 'Signed reply. ' + signature + after)

		expect(comments).toHaveLength(2)
		expect(comments[0].text).toBe('Signed reply.')
		expect(comments[0].level).toBe(1)

		postMessageSpy.mockClear()
		const signatureOnly = parse(heading + before + signature + after).comments

		expect(signatureOnly).toHaveLength(2)
		expect(signatureOnly[0].text).toContain('Indented text.')
	})

	test('a note under a signed numbered item stays outside the next numbered comment', () => {
		const { comments } = parse(
			heading +
				'<ol><li>First entry. <a href="/wiki/User:Alice">Alice</a> 00:00, 1 January 2026 (UTC)' +
				'<dl><dd><dl><dd>Unsigned note.</dd></dl></dd></dl></li>\n' +
				'<li>Next entry. <a href="/wiki/User:Bob">Bob</a> 01:00, 1 January 2026 (UTC)</li></ol>',
		)

		expect(comments.map((comment) => comment.text)).toEqual(['First entry.', 'Next entry.'])
	})

	test('embedded diffs do not contribute comments or sections', () => {
		const diff = `<table class="diff"><tbody><tr><td class="diff-addedline">
			<h2 id="Copied_heading">Copied heading</h2>
			<p>Copied comment. <a href="/wiki/User:Bob">Bob</a> 01:00, 1 January 2026 (UTC)</p>
			<p>Copied unsigned comment. <span class="autosigned"><a href="/wiki/User:Carol">Carol</a></span></p>
		</td></tr></tbody></table>`
		const { comments, sections } = parse(diff + heading + firstComment)

		expect(comments.map((comment) => comment.authorName)).toEqual(['Alice'])
		expect(sections.map((section) => section.headline)).toEqual(['Section'])
	})

	test('CheckUser between the user and talk links does not enter signature text or change the author', () => {
		const authorName = '~2026-58191-23'
		const { comments } = parse(`<p>Comment. <a href="/wiki/User:${authorName}" class="mw-tempuserlink">${authorName}</a>${revealIpButtonHtml} (<a href="/wiki/User_talk:${authorName}">talk</a>) 00:00, 1 January 2026 (UTC)</p>`)

		expect(comments).toHaveLength(1)
		expect(comments[0].authorName).toBe(authorName)
		expect(comments[0].signatureText).toBe(`${authorName} (talk) 00:00, 1 January 2026 (UTC)`)
		expect(comments[0].text).toBe('Comment.')
	})

	test.each([false, true])('DiscussionTools signature markup keeps the UserInfoCard button (bdi: %s)', (wrapAuthorLink) => {
		const id = 'c-Example-20260101000000'
		const button = '<button type="button" class="ext-checkuser-userinfocard-button" data-username="Example"><span class="ext-checkuser-userinfocard-button__icon"></span></button>'
		const authorLink = '<a href="/wiki/User:Example" title="User:Example">Example</a>'
		const authorMarkup = wrapAuthorLink ? `<bdi lang="en" dir="ltr">${authorLink}</bdi>` : authorLink
		const parseWithSignatureMarker = (/** @type {string} */ markerContents) =>
			parse(
				`<p><span data-mw-comment-start="" id="${id}"></span>Comment. <span data-mw-comment-sig="${id}">${markerContents}</span>${authorMarkup} 00:00, 1 January 2026 (UTC)<span data-mw-comment-end="${id}"></span></p>`,
			).comments
		const comments = parseWithSignatureMarker(button)

		expect(comments).toHaveLength(1)
		expect(comments[0].authorName).toBe('Example')
		expect(comments[0].text).toBe('Comment.')
		expect(comments[0].elementHtmls.join('')).toContain(`<span data-mw-comment-sig="${id}">${button}</span><span class="cd-signature">${authorMarkup}`)
		expect(comments[0].htmlToCompare).toContain(`<span>${button}</span>`)

		postMessageSpy.mockClear()
		expect(parseWithSignatureMarker('')[0].htmlToCompare).not.toContain('<span></span>')
	})

	describe('move marks', () => {
		const moveMark =
			'<div class="mw-notalk cd-moveMark">Moved to <a href="/wiki/Elsewhere" title="Elsewhere">Elsewhere</a>. <a href="/wiki/User:Carol" title="User:Carol">Carol</a> 02:00, 1 January 2026 (UTC)</div>'
		// Parsoid wraps the TemplateStyles output of a template into a span
		const parsoidStyle =
			'<span class="mw-empty-elt" typeof="mw:Transclusion"><style data-mw-deduplicate="TemplateStyles:r1">.x{}</style></span>'
		const thread = (/** @type {string} */ style) =>
			heading +
			firstComment +
			'<ul><li>Reply. <a href="/wiki/User:Bob" title="User:Bob">Bob</a> 01:00, 1 January 2026 (UTC)</li>\n' +
			`<li>${style}${moveMark}</li>\n` +
			'<li>Another reply. <a href="/wiki/User:Dave" title="User:Dave">Dave</a> 03:00, 1 January 2026 (UTC)</li></ul>'

		test.each([
			['the legacy parser', '<style>.x{}</style>'],
			['Parsoid', parsoidStyle],
		])('a move mark in a list item is not a part of the next comment (%s)', (_, style) => {
			const { comments } = parse(thread(style))

			expect(comments.map((c) => c.authorName)).toEqual(['Alice', 'Bob', 'Dave'])
			expect(comments[2].text).toBe('Another reply.')
		})

		test('a move mark after a heading is not highlighted with the opening comment (Parsoid)', () => {
			const { comments } = parse(heading + parsoidStyle + moveMark + '\n' + firstComment)

			expect(comments).toHaveLength(1)
			// A standalone element outside the highlightables, which are marked with `cd-comment-part-first`
			expect(comments[0].elementHtmls).toContainEqual(
				expect.stringMatching(/^<div class="mw-notalk cd-moveMark cd-comment-part">/),
			)
		})
	})

	test.each([
		[
			'the legacy parser',
			'<a class="external autonumber" href="https://example.org/a">[1]</a>',
			['autonumber'],
		],
		[
			'Parsoid',
			'<a rel="mw:ExtLink" href="https://example.org/a" class="external autonumber" id="mwAdc"></a>',
			[],
		],
	])('an autonumbered external link is hidden only when numbered in text (%s)', (_, link, types) => {
		const { comments } = parse(
			heading +
				`<p>See ${link}. <a href="/wiki/User:Alice" title="User:Alice">Alice</a> 00:00, 1 January 2026 (UTC)
</p>`,
		)

		expect(comments[0].hiddenElementsData.map((data) => data.type)).toEqual(types)
		expect(comments[0].htmlToCompare.includes('https://example.org/a')).toBe(!types.length)
	})

	describe('quotes', () => {
		// The output of {{tqb}}
		const quote = '<style>.x{}</style><blockquote class="talkquote"><p>Quote.</p></blockquote>'

		test('a quote in its own list item opens a reply', () => {
			const { comments } = parse(
				heading +
					firstComment +
					'<dl><dd>Reply. <a href="/wiki/User:Bob" title="User:Bob">Bob</a> 01:00, 1 January 2026 (UTC)</dd>\n' +
					`<dd>${quote}</dd>\n` +
					'<dd>Another reply. <a href="/wiki/User:Carol" title="User:Carol">Carol</a> 02:00, 1 January 2026 (UTC)</dd></dl>',
			)

			expect(comments.map((c) => c.authorName)).toEqual(['Alice', 'Bob', 'Carol'])
			expect(comments[2].text).toBe('Quote.\nAnother reply.')
		})

		test('a quote opens an unindented comment', () => {
			const { comments } = parse(
				heading +
					firstComment +
					`${quote}\n` +
					'<p>Another comment. <a href="/wiki/User:Carol" title="User:Carol">Carol</a> 02:00, 1 January 2026 (UTC)</p>',
			)

			expect(comments.map((c) => c.authorName)).toEqual(['Alice', 'Carol'])
			expect(comments[1].text).toBe('Quote.\nAnother comment.')
		})
	})

	test('TemplateStyles inside a comment part are hidden from comparison', () => {
		// TemplateStyles emits <style> for the first use of a template on the page and <link> for the
		// rest, so which one a comment gets depends on the comments above it.
		const parseReply = (/** @type {string} */ styles) =>
			parse(
				heading +
					firstComment +
					`<dl><dd>${styles}<blockquote class="talkquote"><p>Quote.</p></blockquote>Reply. <a href="/wiki/User:Bob" title="User:Bob">Bob</a> 01:00, 1 January 2026 (UTC)</dd></dl>`,
			).comments[1]
		const withStyle = parseReply('<style data-mw-deduplicate="TemplateStyles:r1">.x{}</style>')
		const withLink = parseReply(
			'<link rel="mw-deduplicated-inline-style" href="mw-data:TemplateStyles:r1">',
		)

		expect(withStyle.text).toBe('Quote.Reply.')
		expect(withStyle.htmlToCompare).toBe(withLink.htmlToCompare)
		expect(withStyle.elementHtmls).toEqual(withLink.elementHtmls)
		expect(withStyle.hiddenElementsData).toEqual([
			{
				type: 'templateStyles',
				tagName: 'STYLE',
				html: '<style>.x{}</style>',
			},
		])
	})
})
