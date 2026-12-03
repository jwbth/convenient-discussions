import $ from 'jquery'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import commentManager from '../src/commentManager'
import controller from '../src/controller'
import cd from '../src/loader/cd'
import navPanel from '../src/navPanel'
import readStatus from '../src/readStatus'

const stateKey = 'newCommentJump-onboarded'
const popupSelector = '.cd-popup-onboarding'
const settings = Object.assign(new OO.EventEmitter(), {
	get: vi.fn(),
	saveSettingOnTheFly: vi.fn(),
})

vi.mock('../src/LiveTimestamp', () => ({ default: new OO.EventEmitter() }))
vi.mock('../src/commentFormManager', () => ({ default: new OO.EventEmitter() }))
vi.mock('../src/readStatus', () => ({ default: new OO.EventEmitter() }))
vi.mock('../src/updateChecker', () => ({ default: new OO.EventEmitter() }))

vi.mock('../src/commentManager', () => ({
	default: {
		getAll: vi.fn(),
		getNewCommentTarget: vi.fn(),
		getNewCommentTargets: () => ({}),
		goToNewCommentInDirection: vi.fn(),
		query: () => [],
	},
}))

vi.mock('../src/controller', () => ({
	default: Object.assign(new OO.EventEmitter(), {
		getModifierState: () => ({ shift: false, cmd: false }),
	}),
}))

vi.mock('../src/utils-window', () => ({
	createIcon: () => $(),
	isInputFocused: () => false,
	mergeJquery: (...elements) => $().add(elements.flatMap(($element) => $element.get())),
	wrapHtml: (html) => $('<div>').html(html),
}))

beforeEach(() => {
	vi.useFakeTimers()
	vi.stubGlobal('$', Object.assign($, { client: { profile: () => ({ platform: 'win' }) } }))
	vi.stubGlobal('OO', {
		...OO,
		ui: {
			ButtonWidget: class {
				$element = $('<button>')

				on = this.$element.on.bind(this.$element)
			},
			PopupWidget: class extends OO.EventEmitter {
				/** @param {OO.ui.PopupWidget.ConfigOptions} config */
				constructor({ $content, classes }) {
					super()
					this.$element = $('<div>')
						.addClass(classes || [])
						.append($content || $())
				}

				setPosition = vi.fn()

				toggle = vi.fn()
			},
		},
	})
	cd.s = (name) => name
	cd.sParse = () => '<p>Jump to a new comment</p>'
	cd.mws = (name) => name
	cd.page.isActive = () => true
	vi.mocked(commentManager.getAll).mockReturnValue([])
	vi.mocked(commentManager.getNewCommentTarget).mockReset()
	vi.mocked(commentManager.goToNewCommentInDirection).mockReset().mockReturnValue(true)
	const values = new Map()
	settings.get.mockImplementation((key) => values.get(key))
	settings.saveSettingOnTheFly
		.mockClear()
		.mockImplementation((key, value) => values.set(key, value))
	cd.settings = /** @type {typeof cd.settings} */ (/** @type {unknown} */ (settings))
	navPanel.setup()
})

afterEach(() => {
	controller.emit('startReboot')
	vi.runOnlyPendingTimers()
	vi.useRealTimers()
	vi.unstubAllGlobals()
})

function showNewCommentButtons() {
	vi.mocked(commentManager.getAll).mockReturnValue([
		/** @type {import('../src/Comment').default} */ (
			/** @type {unknown} */ ({ hasFlag: () => true })
		),
	])
	readStatus.emit('newOld', { type: 'visitStart', previousVisitTime: undefined })
}

test('the popup appears with the new comment buttons and stays dismissed after acknowledgement', () => {
	expect(document.querySelector(popupSelector)).toBeNull()
	showNewCommentButtons()
	const popup = document.querySelector(popupSelector)
	expect(popup).not.toBeNull()
	popup?.querySelector('button')?.click()

	expect(document.querySelector(popupSelector)).toBeNull()
	expect(settings.saveSettingOnTheFly).toHaveBeenCalledExactlyOnceWith(stateKey, true)
	navPanel.setup()
	showNewCommentButtons()
	expect(document.querySelector(popupSelector)).toBeNull()
})

test.each([
	['previous', 87],
	['next', 83],
])('jumping in the %s direction leaves onboarding pending', (direction, keyCode) => {
	showNewCommentButtons()
	controller.emit('keyDown', new KeyboardEvent('keydown', { keyCode, shiftKey: true }))

	expect(commentManager.goToNewCommentInDirection).toHaveBeenCalledExactlyOnceWith(direction, true)
	expect(document.querySelector(popupSelector)).not.toBeNull()
	expect(settings.saveSettingOnTheFly).not.toHaveBeenCalled()
})

test.each([false, true])(
	'navigation shortcuts flash only when navigation starts (separate buttons: %s)',
	(separateButtons) => {
		settings.get.mockImplementation(
			(key) => separateButtons && key === 'firstLastNewCommentButtons',
		)
		showNewCommentButtons()

		for (const shiftKey of [false, true]) {
			const button = document.getElementById(
				shiftKey && separateButtons ? 'cd-navPanel-jumpToLastButton' : 'cd-navPanel-nextButton',
			)
			const event = new KeyboardEvent('keydown', { keyCode: 83, shiftKey })
			vi.mocked(commentManager.goToNewCommentInDirection).mockReturnValueOnce(false)
			controller.emit('keyDown', event)
			expect(button?.classList.contains('cd-navPanel-keyboardPressed')).toBe(false)
		}

		const [newComment] = commentManager.getAll()
		vi.mocked(commentManager.getNewCommentTarget).mockReturnValue(newComment)
		showNewCommentButtons()
		controller.emit('keyDown', new KeyboardEvent('keydown', { keyCode: 83, shiftKey: true }))
		const button = document.getElementById(
			separateButtons ? 'cd-navPanel-jumpToLastButton' : 'cd-navPanel-nextButton',
		)
		expect(button?.classList.contains('cd-navPanel-keyboardPressed')).toBe(true)
	},
)

test('changing the setting toggles dedicated jump buttons without a reboot', () => {
	showNewCommentButtons()
	const first = document.getElementById('cd-navPanel-jumpToFirstButton')
	const last = document.getElementById('cd-navPanel-jumpToLastButton')
	expect(first).toHaveProperty('style.display', 'none')
	expect(last).toHaveProperty('style.display', 'none')

	const [newComment] = commentManager.getAll()
	vi.mocked(commentManager.getNewCommentTarget).mockImplementation((direction) =>
		direction === 'previous' ? newComment : undefined,
	)
	settings.get.mockImplementation((key) => key === 'firstLastNewCommentButtons')
	settings.emit('set', settings)
	expect(document.querySelector(popupSelector)).toBeNull()
	expect(settings.saveSettingOnTheFly).not.toHaveBeenCalled()

	const visibleButtons = [
		...document.querySelectorAll('.cd-navPanel-newCommentButton, .cd-navPanel-jumpButton'),
	]
		.filter((element) => !element.matches('[style*="display: none"]'))
		.map(({ id }) => id)
	expect(visibleButtons).toEqual([
		'cd-navPanel-jumpToFirstButton',
		'cd-navPanel-previousButton',
		'cd-navPanel-nextButton',
		'cd-navPanel-jumpToLastButton',
	])
	expect(first?.ariaDisabled).toBe('false')
	expect(last?.ariaDisabled).toBe('true')
	expect(document.getElementById('cd-navPanel-previousButton')?.ariaDisabled).toBe('true')
	first?.click()
	last?.click()
	expect(commentManager.goToNewCommentInDirection).toHaveBeenCalledExactlyOnceWith('previous', true)

	settings.get.mockReturnValue(false)
	settings.emit('set', settings)
	expect(document.querySelector(popupSelector)).not.toBeNull()
	expect(first).toHaveProperty('style.display', 'none')
	expect(last).toHaveProperty('style.display', 'none')
})
