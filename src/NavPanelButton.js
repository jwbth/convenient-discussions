import Button from './Button'

/** A navigation panel button with feedback for keyboard activation. */
export default class NavPanelButton extends Button {
	/**
	 * @type {number | undefined}
	 * @private
	 */
	pressFlashTimeout

	/** @param {import('./Button').ButtonConfig} config */
	constructor({ classes = [], ...config }) {
		super({ ...config, tagName: 'div', classes: ['cd-navPanel-button', ...classes] })
	}

	/**
	 * An action that returns false skips the press feedback.
	 *
	 * @param {import('./Button').Action} action
	 * @param {MouseEvent | KeyboardEvent} event
	 * @override
	 */
	maybeExecuteAction(action, event) {
		super.maybeExecuteAction((actionEvent, button) => {
			if (action(actionEvent, button) !== false && actionEvent instanceof KeyboardEvent) {
				this.flashPress(actionEvent.shiftKey)
			}
		}, event)
	}

	/** @param {boolean} [shifted] Whether to display the Shift action on navigation arrows. */
	flashPress(shifted = false) {
		const { classList } = this.element
		classList.add('cd-navPanel-pressed')
		classList.toggle('cd-navPanel-pressedShift', shifted)
		clearTimeout(this.pressFlashTimeout)
		this.pressFlashTimeout = window.setTimeout(() => {
			classList.remove('cd-navPanel-pressed', 'cd-navPanel-pressedShift')
		}, 300)
	}
}
