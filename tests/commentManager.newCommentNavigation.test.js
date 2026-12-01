import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import Comment from '../src/Comment'
import CommentFlagSet from '../src/CommentFlagSet'
import { CommentManager } from '../src/commentManager'
import controller from '../src/controller'

const manager = new CommentManager()

/**
 * @param {number} top
 * @param {number} bottom
 * @param {{ isNew?: boolean, collapsed?: boolean }} [options]
 */
function addComment(top, bottom, { isNew = true, collapsed = false } = {}) {
	const part = document.createElement('p')
	const measure = () => new DOMRect(10, top - window.scrollY, 200, bottom - top)
	if (!collapsed) vi.spyOn(part, 'getBoundingClientRect').mockImplementation(measure)
	const comment = /** @type {Comment} */ (
		Object.assign(Object.create(Comment.prototype), {
			index: manager.getCount(),
			flags: new CommentFlagSet(isNew ? ['new'] : undefined),
			elements: [part],
			highlightables: [part],
			collapsed,
		})
	)
	if (collapsed) {
		const note = document.createElement('div')
		vi.spyOn(note, 'getBoundingClientRect').mockImplementation(measure)
		Object.assign(comment, { collapsedThread: { $expandNote: [note] } })
	}
	manager.add(comment)

	return comment
}

beforeEach(() => {
	manager.reset()
	vi.stubGlobal('innerHeight', 300)
	vi.stubGlobal('scrollY', 100)
	vi.spyOn(controller, 'getBodyScrollPaddingTop').mockReturnValue(0)
})

afterEach(() => {
	vi.unstubAllGlobals()
	vi.restoreAllMocks()
})

test('finds the nearest new comments beyond the viewport in both directions', () => {
	addComment(0, 10)
	const previous = addComment(30, 40)
	addComment(60, 99, { isNew: false })
	addComment(90, 110)
	addComment(130, 150)
	addComment(390, 410)
	const next = addComment(420, 440)
	addComment(450, 460)

	expect(manager.getNewCommentTargets()).toEqual({ previous, next })
})

test('finds targets across a gap and never wraps at the page ends', () => {
	const first = addComment(0, 10)
	const last = addComment(430, 440)

	expect(manager.getNewCommentTargets()).toEqual({ previous: first, next: last })

	vi.stubGlobal('scrollY', 0)
	expect(manager.getNewCommentTargets()).toEqual({ previous: undefined, next: last })

	vi.stubGlobal('scrollY', 400)
	expect(manager.getNewCommentTargets()).toEqual({ previous: first, next: undefined })
})

test('finds the first and last new comments, including a collapsed one in the viewport', () => {
	addComment(0, 10, { isNew: false })
	const first = addComment(80, 90)
	const last = addComment(110, 120, { collapsed: true })
	addComment(210, 220, { isNew: false })

	expect(manager.getNewCommentTarget('previous', { extreme: true })).toBe(first)
	expect(manager.getNewCommentTarget('next', { extreme: true })).toBe(last)
})

test.each(/** @type {const} */ (['previous', 'next']))(
	'direct jump in the %s direction skips a tall endpoint that counts as visible',
	(direction) => {
		if (direction === 'next') addComment(0, 20)
		const endpoint = addComment(130, 600)
		if (direction === 'previous') addComment(650, 660)
		const scrollTo = vi.spyOn(endpoint, 'scrollTo').mockImplementation(() => {})
		vi.spyOn(controller, 'isAutoScrolling').mockReturnValue(false)

		expect(manager.goToNewCommentInDirection(direction, true)).toBe(false)
		expect(scrollTo).not.toHaveBeenCalled()

		vi.stubGlobal('scrollY', 250)
		expect(manager.goToNewCommentInDirection(direction, true)).toBe(true)
		expect(scrollTo).toHaveBeenCalledOnce()
	},
)

test('can navigate to an out-of-view collapsed thread when no visible new comment is in that direction', () => {
	addComment(130, 150)
	addComment(165, 175, { collapsed: true })
	const next = addComment(440, 450, { collapsed: true })

	expect(manager.getNewCommentTargets()).toEqual({ previous: undefined, next })
})
