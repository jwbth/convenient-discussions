import { cdxIconCollapse, cdxIconExpand, cdxIconMoveFirst, cdxIconMoveLast } from '@wikimedia/codex-icons'

import Button from './Button'
import cd from './loader/cd'
import { createIcon } from './utils-window'

const iconSize = 20

/**
 * A navigation button whose secondary action jumps to the first or last new comment.
 */
export default class NewCommentNavButton extends Button {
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
		const shortcut = previous ? 'W' : 'S'
		super({
			tagName: 'div',
			classes: ['cd-navPanel-button', 'cd-navPanel-newCommentButton', 'cd-icon'],
			id: `cd-navPanel-${direction}Button`,
			tooltip:
				cd.s(previous ? 'navpanel-previous' : 'navpanel-next') +
				cd.mws('word-separator') +
				cd.mws('parentheses', shortcut) +
				'\n' +
				cd.s(previous ? 'navpanel-jumptofirst' : 'navpanel-jumptolast'),
		})
		const { element } = this
		element.setAttribute('aria-keyshortcuts', `${shortcut} Shift+Enter Shift+Space`)
		element.append(
			createIcon(previous ? cdxIconCollapse : cdxIconExpand, iconSize)
				.addClass('cd-navPanel-chevron')[0],
			createIcon((previous ? cdxIconMoveFirst : cdxIconMoveLast).ltr, iconSize)
				.addClass('cd-navPanel-jumpIcon')[0],
		)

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
				element.classList.add('cd-navPanel-longPress')
			}, cd.g.longPressDuration)
		})
		element.addEventListener('pointerup', (event) => {
			if (event.pointerId !== this.pointerId) return
			const longPress = element.classList.contains('cd-navPanel-longPress')
			this.cancelPress()
			this.suppressClick = longPress
			if (longPress) navigate(true)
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
	 * Stop a pending press and ignore any click that ends it.
	 */
	cancelPress() {
		if (this.pointerId === undefined) return
		clearTimeout(this.pressTimeout)
		this.pointerId = undefined
		this.suppressClick = true
		this.element.classList.remove('cd-navPanel-longPress')
	}
}
