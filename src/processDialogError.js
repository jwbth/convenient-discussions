/**
 * @typedef {object} ProcessDialogError
 * @property {string | JQuery} message Plain text or rendered message content.
 * @property {boolean} [recoverable] Offer Retry, which reruns the operation.
 * @property {boolean} [closeOnDismiss] Override whether dismissal ends the dialog.
 */

/**
 * @param {Pick<ProcessDialogError, 'recoverable' | 'closeOnDismiss'>} error
 * @returns {boolean} Whether dismissal ends the dialog.
 */
export function shouldCloseOnErrorDismiss(error) {
	return error.closeOnDismiss ?? !error.recoverable
}
