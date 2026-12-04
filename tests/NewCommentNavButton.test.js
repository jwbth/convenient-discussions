import $ from 'jquery'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import NewCommentNavButton from '../src/NewCommentNavButton'
import cd from '../src/loader/cd'

vi.mock('../src/utils-window', () => ({
	createIcon: () => $(document.createElementNS('http://www.w3.org/2000/svg', 'svg')),
}))

beforeEach(() => {
	vi.useFakeTimers()
	vi.stubGlobal('$', { client: { profile: () => ({ platform: 'win' }) } })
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
	vi.advanceTimersByTime(999)
	element.dispatchEvent(pointer('pointerup'))
	element.dispatchEvent(new MouseEvent('click', { detail: 1 }))
	vi.advanceTimersByTime(1)

	expect(navigate.mock.calls).toEqual([[false]])
	expect(element.classList.contains('cd-navPanel-longPress')).toBe(false)
})

test('a long press activates the alternate action once at 1000 ms', () => {
	const navigate = vi.fn(() => true)
	const button = new NewCommentNavButton('next', navigate)
	const flashPress = vi.spyOn(button, 'flashPress')
	const { element } = button
	element.dispatchEvent(pointer('pointerdown'))
	vi.advanceTimersByTime(1000)

	expect(element.classList.contains('cd-navPanel-longPress')).toBe(true)
	expect(navigate.mock.calls).toEqual([[true]])

	element.dispatchEvent(pointer('pointerup'))
	element.dispatchEvent(new MouseEvent('click', { detail: 1 }))

	expect(element.classList.contains('cd-navPanel-longPress')).toBe(false)
	expect(navigate.mock.calls).toEqual([[true]])
	expect(flashPress).not.toHaveBeenCalled()
})

test.each(['pointercancel', 'pointerleave'])(
	'a press interrupted by %s before the threshold does not jump',
	(type) => {
		const navigate = vi.fn()
		const { element } = new NewCommentNavButton('previous', navigate)
		element.dispatchEvent(pointer('pointerdown'))
		vi.advanceTimersByTime(999)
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
	expect(element.classList.contains('cd-navPanel-pressed')).toBe(false)
})

test('Enter on an available arrow skips the flash when navigation does not start', () => {
	vi.stubGlobal('OO', { ui: { Keys: { ENTER: 13, SPACE: 32 } } })
	const navigate = vi.fn(() => false)
	const button = new NewCommentNavButton('next', navigate)
	const flashPress = vi.spyOn(button, 'flashPress')
	button.element.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 13 }))

	expect(navigate).toHaveBeenCalledExactlyOnceWith(false)
	expect(flashPress).not.toHaveBeenCalled()
})

test('with separate buttons, Shift+click and a long press use ordinary navigation on release', () => {
	const navigate = vi.fn()
	const button = new NewCommentNavButton('next', navigate)
	button.setCombinedJump(false)
	const { element } = button

	element.dispatchEvent(new MouseEvent('click', { shiftKey: true }))
	expect(navigate.mock.calls).toEqual([[false]])

	element.dispatchEvent(pointer('pointerdown'))
	vi.advanceTimersByTime(1000)
	expect(navigate).toHaveBeenCalledTimes(1)
	element.dispatchEvent(pointer('pointerup'))
	element.dispatchEvent(new MouseEvent('click', { detail: 1 }))

	expect(navigate.mock.calls).toEqual([[false], [false]])
})

test('Shift+Enter uses the alternate action and briefly shows its icon', () => {
	vi.stubGlobal('OO', { ui: { Keys: { ENTER: 13, SPACE: 32 } } })
	const navigate = vi.fn()
	const { element } = new NewCommentNavButton('next', navigate)
	element.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 13, shiftKey: true }))

	expect(navigate.mock.calls).toEqual([[true]])
	expect(element.classList.contains('cd-navPanel-pressed')).toBe(true)
	expect(element.classList.contains('cd-navPanel-pressedShift')).toBe(true)

	vi.runOnlyPendingTimers()

	expect(element.classList.contains('cd-navPanel-pressed')).toBe(false)
	expect(element.classList.contains('cd-navPanel-pressedShift')).toBe(false)
})
