import { cdxIconLightbulb, cdxIconNewspaper } from '@wikimedia/codex-icons'

import OnboardingPopover from './OnboardingPopover.vue'
import controller from './controller'
import cd from './loader/cd'
import { canUseCodex, mountVueApp, unmountVueApp } from './utils-vue'
import { isVisible, wrapHtml } from './utils-window'

/** @typedef {'below' | 'before' | 'after'} OnboardingPopupPosition */

/**
 * @typedef {Extract<import('./settings').SettingName, `${string}-onboarded`>} OnboardedSettingName
 */

/**
 * @typedef {object} OnboardingPopupOptions
 * @property {OnboardedSettingName} setting Setting saved as `true` when the user dismisses the popup
 *   with its button.
 * @property {'newspaper' | 'lightbulb'} icon
 * @property {string} title
 * @property {string} html Text of the popup.
 * @property {{ [linkClassName: string]: string }} [settingsLinks] Selectors of the inputs on the
 *   "Talk page" tab of the settings dialog that the links inside the elements with these class names
 *   open the dialog at.
 * @property {HTMLElement} anchor
 * @property {OnboardingPopupPosition} position
 * @property {boolean} [fixed] Whether the anchor is in a fixed-position container. The popup is then
 *   positioned in viewport coordinates so that it doesn't lag behind the anchor during scrolling, isn't
 *   hidden when the anchor is partly out of the viewport, and doesn't flip to the other side.
 * @property {JQuery} [ooUiContainer] Element that the OOUI popup is kept within; the body by default.
 *   The Codex popover is kept within the viewport.
 * @property {() => void} [onClose] Called once the popup is closed or torn down.
 */

/**
 * @typedef {object} OnboardingPopup
 * @property {(position: OnboardingPopupPosition) => void} setPosition
 * @property {() => void} position Update the position after the anchor moved without a page mutation,
 *   e.g. in comment layers.
 * @property {() => void} teardown Remove the popup without counting this as the user closing it, so
 *   that it may be shown again.
 */

/**
 * @typedef {object} PopupView
 * @property {(position: OnboardingPopupPosition) => void} setPosition
 * @property {() => void} position Update the position after the anchor may have moved.
 * @property {() => void} remove
 */

const codexIcons = { newspaper: cdxIconNewspaper, lightbulb: cdxIconLightbulb }

/**
 * Settings of the popups that the user closed with Esc during this page load.
 *
 * @type {Set<OnboardedSettingName>}
 */
const postponedSettings = new Set()

/**
 * Check whether the onboarding popup with this setting may be shown.
 *
 * @param {OnboardedSettingName} setting
 * @returns {boolean}
 */
export function canOnboard(setting) {
	return !cd.settings.get(setting) && !postponedSettings.has(setting)
}

/**
 * Show an onboarding popup: a Codex popover, or an OOUI popup on wikis that can't use Codex.
 *
 * The user closes the popup with its dismiss button, which saves the setting, or by pressing Esc,
 * which postpones it until the next page load. The popup is torn down without
 * counting as closed when CD reboots or its anchor becomes invisible.
 *
 * @param {OnboardingPopupOptions} options
 * @returns {OnboardingPopup}
 */
export function showOnboardingPopup({
	setting,
	icon,
	title,
	html,
	settingsLinks = {},
	anchor,
	position,
	fixed = false,
	ooUiContainer,
	onClose,
}) {
	const content = wrapHtml(html, {
		tagName: 'div',
		callbacks: Object.fromEntries(
			Object.entries(settingsLinks).map(([className, selector]) => [
				className,
				(/** @type {Event} */ _event, /** @type {import('./Button').default} */ button) => {
					cd.settings.showDialogOnButtonClick(button, 'talkPage', selector)
				},
			]),
		),
	})[0]
	const overlay = fixed ? $('<div>').addClass('cd-popup-onboarding-overlay noprint')[0] : undefined
	if (overlay) {
		document.body.append(overlay)
	}

	let isClosed = false

	/**
	 * @param {boolean} [acknowledged] Whether the user closed the popup with the dismiss button. If
	 *   `undefined`, the popup is torn down rather than closed by the user.
	 */
	const close = (acknowledged) => {
		if (isClosed) return

		isClosed = true
		if (acknowledged) {
			cd.settings.saveSettingOnTheFly(setting, true)
		} else if (acknowledged === false) {
			postponedSettings.add(setting)
		}
		controller.off('mutate', handleMutate).off('startReboot', teardown)
		document.removeEventListener('keydown', onKeydown)
		view.remove()
		overlay?.remove()
		onClose?.()
	}
	const teardown = () => {
		close()
	}
	/** @param {KeyboardEvent} event */
	const onKeydown = (event) => {
		if (event.key === 'Escape' && !event.defaultPrevented) {
			close(false)
		}
	}
	const handleMutate = () => {
		if (isVisible(anchor)) {
			view.position()
		} else {
			teardown()
		}
	}

	const view = (canUseCodex() ? createCodexView : createOoUiView)({
		icon,
		title,
		content,
		anchor,
		position,
		fixed,
		overlay,
		ooUiContainer,
		close,
	})
	controller.on('mutate', handleMutate).on('startReboot', teardown)
	document.addEventListener('keydown', onKeydown)

	return { setPosition: view.setPosition, position: view.position, teardown }
}

/**
 * @typedef {object} PopupViewOptions
 * @property {'newspaper' | 'lightbulb'} icon
 * @property {string} title
 * @property {HTMLElement} content
 * @property {HTMLElement} anchor
 * @property {OnboardingPopupPosition} position
 * @property {boolean} fixed
 * @property {HTMLElement} [overlay]
 * @property {JQuery} [ooUiContainer]
 * @property {(acknowledged?: boolean) => void} close See `close()` in {@link showOnboardingPopup}.
 */

/**
 * @param {PopupViewOptions} options
 * @returns {PopupView}
 */
function createCodexView({ icon, title, content, anchor, position, overlay, close }) {
	/**
	 * @typedef {import('./utils-vue').MountedApp & {
	 *   instance: { setPosition: (position: OnboardingPopupPosition) => void }
	 * }} MountedPopover
	 */

	/** @type {MountedPopover | undefined} */
	let mounted
	let isRemoved = false

	/** @type {Promise<MountedPopover>} */
	const mounting = mountVueApp(OnboardingPopover, {
		anchor,
		position,
		icon: codexIcons[icon],
		title,
		dismissLabel: cd.s('educationpopup-dismiss'),
		content,
		teleportTarget: overlay,
		onClose: close,
	})
	mounting.then(
		(mountedPopover) => {
			if (isRemoved) {
				unmountVueApp(mountedPopover)
			} else {
				mounted = mountedPopover
				mountedPopover.instance.setPosition(position)
			}
		},
		(/** @type {unknown} */ error) => {
			cd.debug.logWarn(error)
			close()
		},
	)

	return {
		setPosition: (newPosition) => {
			position = newPosition
			mounted?.instance.setPosition(position)
		},

		// Floating UI follows the anchor by itself.
		position: () => {},

		remove: () => {
			isRemoved = true
			if (mounted) {
				unmountVueApp(mounted)
			}
		},
	}
}

/**
 * @param {PopupViewOptions} options
 * @returns {PopupView}
 */
function createOoUiView({
	icon,
	title,
	content,
	anchor,
	position,
	fixed,
	overlay,
	ooUiContainer,
	close,
}) {
	const button = new OO.ui.ButtonWidget({
		label: cd.s('educationpopup-dismiss'),
		flags: ['progressive', 'primary'],
	})
	button.on('click', () => {
		close(true)
	})
	const popup = new OO.ui.PopupWidget({
		icon,
		label: title,
		$content: $(content).add($('<p>').append(button.$element)),
		head: true,
		hideCloseButton: true,
		$floatableContainer: $(anchor),
		$container: ooUiContainer || $(overlay || document.body),
		position,
		hideWhenOutOfView: !fixed,
		autoFlip: !fixed,
		padded: true,
		classes: ['cd-popup-onboarding'],
	})

	/** @param {KeyboardEvent} event */
	const onKeydownInAnchor = (event) => {
		// Give the popup precedence over the comment form's Esc shortcut.
		if (event.key === 'Escape' && event.target instanceof Node && anchor.contains(event.target)) {
			event.stopPropagation()
			close(false)
		}
	}

	$(overlay || document.body).append(popup.$element)
	popup.toggle(true)
	document.addEventListener('keydown', onKeydownInAnchor, { capture: true })

	return {
		setPosition: (newPosition) => {
			popup.setPosition(newPosition)
		},
		position: () => {
			popup.position()
		},
		remove: () => {
			document.removeEventListener('keydown', onKeydownInAnchor, { capture: true })
			popup.toggle(false)
			popup.$element.remove()
		},
	}
}
