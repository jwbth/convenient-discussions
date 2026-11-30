import $ from 'jquery'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import NewCommentNavButton from '../src/NewCommentNavButton'
import { createBaseGlobals } from '../src/loader/baseGlobals'
import cd from '../src/loader/cd'

vi.mock('../src/utils-window', () => ({
	createIcon: () => $(document.createElementNS('http://www.w3.org/2000/svg', 'svg')),
}))

beforeEach(() => {
	vi.useFakeTimers()
	vi.stubGlobal('$', { client: { profile: () => ({ platform: 'win' }) } })
	Object.assign(cd.g, createBaseGlobals())
	cd.s = (name) => name
	cd.mws = (name) => name
})

afterEach(() => {
	vi.useRealTimers()
	vi.unstubAllGlobals()
})

/**
 * @param {string} type
 * @returns {PointerEvent}
 */
function pointer(type) {
	return new PointerEvent(type, { button: 0, isPrimary: true, pointerId: 3 })
}

test('a press released before the long-press threshold uses ordinary navigation', () => {
	const navigate = vi.fn()
	const { element } = new NewCommentNavButton('previous', navigate)
	element.dispatchEvent(pointer('pointerdown'))
	vi.advanceTimersByTime(cd.g.longPressDuration - 1)
	element.dispatchEvent(pointer('pointerup'))
	element.dispatchEvent(new MouseEvent('click', { detail: 1 }))
	vi.advanceTimersByTime(1)

	expect(navigate.mock.calls).toEqual([[false]])
	expect(element.classList.contains('cd-navPanel-longPress')).toBe(false)
})

test('a long press activates the alternate action once at the threshold', () => {
	const navigate = vi.fn()
	const { element } = new NewCommentNavButton('next', navigate)
	element.dispatchEvent(pointer('pointerdown'))
	vi.advanceTimersByTime(cd.g.longPressDuration)

	expect(element.classList.contains('cd-navPanel-longPress')).toBe(true)
	expect(navigate.mock.calls).toEqual([[true]])

	element.dispatchEvent(pointer('pointerup'))
	element.dispatchEvent(new MouseEvent('click', { detail: 1 }))

	expect(element.classList.contains('cd-navPanel-longPress')).toBe(false)
	expect(navigate.mock.calls).toEqual([[true]])
})

test.each(['pointercancel', 'pointerleave'])(
	'a press interrupted by %s before the threshold does not jump',
	(type) => {
		const navigate = vi.fn()
		const { element } = new NewCommentNavButton('previous', navigate)
		element.dispatchEvent(pointer('pointerdown'))
		vi.advanceTimersByTime(cd.g.longPressDuration - 1)
		element.dispatchEvent(pointer(type))
		vi.advanceTimersByTime(1)
		element.dispatchEvent(pointer('pointerup'))
		element.dispatchEvent(new MouseEvent('click', { detail: 1 }))

		expect(element.classList.contains('cd-navPanel-longPress')).toBe(false)
		expect(navigate).not.toHaveBeenCalled()
	},
)

test('Shift+click uses the alternate action', () => {
	const navigate = vi.fn()
	const { element } = new NewCommentNavButton('next', navigate)
	element.dispatchEvent(new MouseEvent('click', { shiftKey: true }))

	expect(navigate.mock.calls).toEqual([[true]])
})
