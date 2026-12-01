import NavPanelButton from './NavPanelButton'
import cd from './loader/cd'
import { createIcon } from './utils-window'

const chevronPath = 'M1.5 13.25l1.5 1.5 7-7 7 7 1.5-1.5-7.75-7.75h-1.5l-7.75 7.75z'
const longPressDuration = 1000

export const newCommentNavigationKeyCodes = { previous: 87, next: 83 }

/**
 * The bar is shown when the button offers the jump action.
 *
 * @returns {JQuery<SVGElement>}
 */
export function createNewCommentNavigationIcon() {
	return createIcon(
		`
		<path d="${chevronPath}" />
		<rect class="cd-navPanel-chevronLine" x="1.5" y="0" width="17" height="2" />
	`,
		16,
	)
}

/**
 * A navigation button whose secondary action jumps to the first or last new comment.
 */
export default class NewCommentNavButton extends NavPanelButton {
	/**
	 * @type {number | undefined}
	 * @private
	 */
	pressTimeout

	/**
	 * @type {number | undefined}
	 * @private
	 */
	pointerId

	/** @private */
	suppressClick = false

	/**
	 * @param {'previous' | 'next'} direction
	 * @param {(extreme: boolean) => void} navigate
	 */
	constructor(direction, navigate) {
		const previous = direction === 'previous'
		const shortcut = String.fromCodePoint(newCommentNavigationKeyCodes[direction])
		const jumpShortcut = `Shift+${shortcut}`
		super({
			classes: ['cd-navPanel-newCommentButton', 'cd-icon'],
			id: `cd-navPanel-${direction}Button`,
			tooltip:
				cd.s(previous ? 'navpanel-previous' : 'navpanel-next') +
				cd.mws('word-separator') +
				cd.mws('parentheses', shortcut) +
				'\n' +
				cd.s(previous ? 'navpanel-jumptofirst' : 'navpanel-jumptolast', jumpShortcut),
		})
		const { element } = this
		element.setAttribute('aria-keyshortcuts', `${shortcut} ${jumpShortcut} Shift+Enter Shift+Space`)
		element.append(createNewCommentNavigationIcon()[0])

		this.setAction((event) => {
			if (event.type === 'click' && event.detail && this.suppressClick) {
				this.suppressClick = false

				return
			}
			navigate(event.shiftKey)
		})
		element.addEventListener('pointerdown', (event) => {
			if (!event.isPrimary || event.button !== 0 || this.pointerId !== undefined) return
			this.pointerId = event.pointerId
			this.suppressClick = false
			this.pressTimeout = window.setTimeout(() => {
				this.suppressClick = true
				element.classList.add('cd-navPanel-longPress')
				navigate(true)
			}, longPressDuration)
		})
		element.addEventListener('pointerup', (event) => {
			if (event.pointerId !== this.pointerId) return
			this.cancelPress(this.suppressClick)
		})
		const cancelPointer = (/** @type {PointerEvent} */ event) => {
			if (event.pointerId === this.pointerId) this.cancelPress()
		}
		element.addEventListener('pointercancel', cancelPointer)
		element.addEventListener('pointerleave', cancelPointer)
		element.addEventListener('lostpointercapture', cancelPointer)
		element.addEventListener('pointermove', (event) => {
			// Touch implicitly captures the pointer, so leaving the button doesn't fire pointerleave.
			if (event.pointerId !== this.pointerId || !element.hasPointerCapture(event.pointerId)) return
			const hovered = document.elementFromPoint(event.clientX, event.clientY)
			if (!element.contains(hovered)) this.cancelPress()
		})
		element.addEventListener('contextmenu', (event) => {
			if (this.pointerId !== undefined) event.preventDefault()
		})
	}

	/**
	 * @param {boolean} directionAvailable
	 * @param {boolean} jumpAvailable
	 */
	setAvailability(directionAvailable, jumpAvailable) {
		this.element.classList.toggle('cd-navPanel-directionUnavailable', !directionAvailable)
		this.element.classList.toggle('cd-navPanel-jumpUnavailable', !jumpAvailable)
		this.setDisabled(!directionAvailable && !jumpAvailable)
	}

	/**
	 * End the active press.
	 *
	 * @param {boolean} [suppressClick] Whether to ignore the click that ends the press.
	 */
	cancelPress(suppressClick = true) {
		if (this.pointerId === undefined) return
		clearTimeout(this.pressTimeout)
		this.pointerId = undefined
		this.suppressClick = suppressClick
		this.element.classList.remove('cd-navPanel-longPress')
	}
}
