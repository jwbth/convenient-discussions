import Button from './Button'

/** A navigation panel button with feedback for keyboard activation. */
export default class NavPanelButton extends Button {
	/**
	 * @type {number | undefined}
	 * @private
	 */
	keyboardPressTimeout

	/** @param {import('./Button').ButtonConfig} config */
	constructor({ classes = [], ...config }) {
		super({ ...config, tagName: 'div', classes: ['cd-navPanel-button', ...classes] })
	}

	/**
	 * @param {import('./Button').Action} action
	 * @param {MouseEvent | KeyboardEvent} event
	 * @override
	 */
	maybeExecuteAction(action, event) {
		super.maybeExecuteAction((actionEvent, button) => {
			if (actionEvent instanceof KeyboardEvent) this.flashKeyboardPress(actionEvent.shiftKey)
			action(actionEvent, button)
		}, event)
	}

	/** @param {boolean} [shifted] Whether to display the Shift action on navigation arrows. */
	flashKeyboardPress(shifted = false) {
		const { classList } = this.element
		classList.add('cd-navPanel-keyboardPressed')
		classList.toggle('cd-navPanel-keyboardShift', shifted)
		clearTimeout(this.keyboardPressTimeout)
		this.keyboardPressTimeout = window.setTimeout(() => {
			classList.remove('cd-navPanel-keyboardPressed', 'cd-navPanel-keyboardShift')
		}, 300)
	}
}
