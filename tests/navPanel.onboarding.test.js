import $ from 'jquery'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import commentManager from '../src/commentManager'
import controller from '../src/controller'
import cd from '../src/loader/cd'
import navPanel from '../src/navPanel'
import readStatus from '../src/readStatus'

const stateKey = 'newCommentJump-onboarded'
const popupSelector = '.cd-navPanel-jumpOnboarding'
const settings = { get: vi.fn(), saveSettingOnTheFly: vi.fn() }

vi.mock('../src/LiveTimestamp', () => ({ default: new OO.EventEmitter() }))
vi.mock('../src/commentFormManager', () => ({ default: new OO.EventEmitter() }))
vi.mock('../src/readStatus', () => ({ default: new OO.EventEmitter() }))
vi.mock('../src/updateChecker', () => ({ default: new OO.EventEmitter() }))

vi.mock('../src/commentManager', () => ({
	default: {
		getAll: vi.fn(),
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
	vi.stubGlobal('$', Object.assign($, { client: { profile: () => ({ platform: 'win' }) } }))
	vi.stubGlobal('OO', {
		...OO,
		ui: {
			ButtonWidget: class {
				$element = $('<button>')

				on = this.$element.on.bind(this.$element)
			},
			PopupWidget: class {
				/** @param {OO.ui.PopupWidget.ConfigOptions} config */
				constructor({ $content, classes }) {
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
	vi.mocked(commentManager.goToNewCommentInDirection).mockReturnValue(true)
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

test('only a dispatched jump clears the popup', () => {
	showNewCommentButtons()
	const nextButton = document.querySelector('#cd-navPanel-nextButton')
	nextButton?.dispatchEvent(new MouseEvent('click'))
	expect(document.querySelector(popupSelector)).not.toBeNull()

	vi.mocked(commentManager.goToNewCommentInDirection).mockReturnValueOnce(false)
	nextButton?.dispatchEvent(new MouseEvent('click', { shiftKey: true }))
	expect(document.querySelector(popupSelector)).not.toBeNull()
	expect(settings.saveSettingOnTheFly).not.toHaveBeenCalled()

	controller.emit('keyDown', new KeyboardEvent('keydown', { keyCode: 83, shiftKey: true }))
	expect(document.querySelector(popupSelector)).toBeNull()
	expect(settings.saveSettingOnTheFly).toHaveBeenCalledExactlyOnceWith(stateKey, true)
})
