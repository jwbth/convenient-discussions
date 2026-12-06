/**
 * Message dialogs: alerts, confirmations and other messages with up to two actions. They are Codex
 * dialogs where {@link canUseCodex} allows and OOUI message dialogs elsewhere.
 *
 * @module messageDialog
 */

import MessageDialog from './MessageDialog.vue'
import cd from './loader/cd'
import { defined } from './shared/utils-general'
import { loadOoUiWindows } from './utils-oojs'
import { canUseCodex, getDialogZIndex, showVueDialog } from './utils-vue'
import { fireContentHooks } from './utils-window'

/**
 * @typedef {object} MessageDialogAction
 * @property {string} action The value the dialog resolves with when the user picks the action.
 * @property {string} label
 */

/** @typedef {'small' | 'medium' | 'large' | 'larger'} MessageDialogSize */

/**
 * @typedef {object} MessageDialogOptions
 * @property {string} [title]
 * @property {MessageDialogSize} [size='small'] OOUI's dialog size. Codex dialogs are as wide as
 *   "medium" when it is "small".
 * @property {MessageDialogAction} [primaryAction] The progressive action. Without either action,
 *   the dialog has an "OK" button, resolving with `'accept'`.
 * @property {MessageDialogAction} [defaultAction] The other action.
 * @property {string} [textArea] Text to show in an editable text area below the message, which
 *   labels it, so that the user can copy it.
 */

/**
 * The z-index of a message dialog when no OOUI window is open: below the windows that the message can
 * lead to, like the settings dialog or Instant Diffs dialogs.
 */
const baseZIndex = 100

const textAreaRows = 20

/**
 * @returns {MessageDialogAction}
 */
function getAcceptAction() {
	return { action: 'accept', label: OO.ui.msg('ooui-dialog-message-accept') }
}

/**
 * @param {string | JQuery} message
 * @param {MessageDialogOptions & { size: MessageDialogSize, zIndex: number }} options
 * @returns {Promise<string | undefined>}
 */
async function showOoUiMessageDialog(
	message,
	{ title, size, primaryAction, defaultAction, textArea, zIndex },
) {
	await loadOoUiWindows()
	const dialog = new OO.ui.MessageDialog({ classes: ['cd-dialog-message'] })
	dialog.$element.css('z-index', zIndex)

	// A window manager of its own: one can show one window at a time, and a message can come from
	// another window.
	const windowManager = new OO.ui.WindowManager()
	// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
	$(OO.ui.getTeleportTarget?.() || document.body).append(windowManager.$element)
	windowManager.addWindows([dialog])
	const lifecycle = windowManager.openWindow(dialog, {
		title,
		size,
		message:
			textArea === undefined
				? message
				: new OO.ui.FieldLayout(new OO.ui.MultilineTextInputWidget({ value: textArea, rows: textAreaRows }), {
						align: 'top',
						label: message,
					}).$element,
		actions: [
			primaryAction && { ...primaryAction, flags: ['primary', 'progressive'] },
			defaultAction,
		].filter(defined),
	})
	lifecycle.opened.then(() => {
		if (message instanceof $) {
			fireContentHooks(message)
		}
	})
	const closeData = await lifecycle.closed
	windowManager.destroy()

	// Esc gives an empty action.
	return closeData?.action || undefined
}

/**
 * @param {string | JQuery} message Text or HTML content. Content hooks are fired on HTML content
 *   once it is shown.
 * @param {MessageDialogOptions} [options]
 * @returns {Promise<string | undefined>} The action the user picked, or `undefined` if they
 *   dismissed the dialog otherwise, like with Esc.
 */
export async function showMessageDialog(message, options = {}) {
	const fullOptions = {
		...options,
		size: options.size || 'small',
		primaryAction:
			options.primaryAction ||
			(options.defaultAction ? undefined : getAcceptAction()),
	}

	if (canUseCodex()) {
		try {
			return /** @type {string | undefined} */ (
				await showVueDialog(
					MessageDialog,
				{ message, textAreaRows, baseZIndex, ...fullOptions },
					{ allowMultiple: true },
				)
			)
		} catch (error) {
			cd.debug.logWarn(error)
		}
	}

	return showOoUiMessageDialog(message, { ...fullOptions, zIndex: getDialogZIndex(baseZIndex) })
}

/**
 * Show a message dialog asking to confirm something, with "OK" and "Cancel" buttons.
 *
 * @param {string | JQuery} message
 * @param {Omit<MessageDialogOptions, 'primaryAction' | 'defaultAction'>} [options]
 * @returns {Promise<'accept' | 'reject' | undefined>}
 */
export function showConfirmDialog(message, options = {}) {
	return /** @type {Promise<'accept' | 'reject' | undefined>} */ (
		showMessageDialog(message, {
			...options,
			primaryAction: getAcceptAction(),
			defaultAction: getRejectAction(),
		})
	)
}

/**
 * @param {string} [message] Localized prompt for the dialog being closed.
 * @returns {Promise<boolean>} Whether the user chose to discard unsaved changes.
 */
export async function showDiscardDialog(message = cd.s('dialog-discard-confirm')) {
	const discardAction = { action: 'discard', label: cd.s('dialog-discard') }
	const action = await showMessageDialog(message, {
		primaryAction: discardAction,
		defaultAction: getRejectAction(),
	})

	return action === discardAction.action
}

/**
 * @returns {MessageDialogAction}
 */
function getRejectAction() {
	return { action: 'reject', label: OO.ui.msg('ooui-dialog-message-reject') }
}
