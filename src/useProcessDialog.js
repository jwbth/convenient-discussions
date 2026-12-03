import { onMounted, onUnmounted, readonly, ref, shallowReadonly, shallowRef } from 'vue'

import controller from './controller'
import cd from './loader/cd'
import { showConfirmDialog } from './messageDialog'

/**
 * @typedef {object} ProcessDialogError
 * @property {string | JQuery} message Plain text or rendered message content.
 * @property {boolean} [recoverable] Offer Retry, which reruns the operation.
 * @property {boolean} [closeOnDismiss] Close the dialog on dismissal. Defaults to the inverse of
 *   recoverable.
 */

/**
 * @typedef {object} ProcessDialogState
 * @property {Readonly<import('vue').Ref<boolean>>} open
 * @property {Readonly<import('vue').Ref<boolean>>} pending
 * @property {Readonly<import('vue').ShallowRef<ProcessDialogError | undefined>>} error
 * @property {(value?: unknown) => void} close
 * @property {() => Promise<void>} requestClose
 * @property {(task: () => unknown, describeError?: (reason: unknown) => ProcessDialogError) => Promise<void>} run
 * @property {() => void} retry
 * @property {() => void} dismiss
 * @property {() => void} finishClose Used by the shell after removing the layer.
 */

/** @type {Set<() => boolean>} */
const unloadConditions = new Set()

/**
 * Own a {@link CodexProcessDialog} instance's lifecycle. Call in the consumer's setup and pass the
 * result as its `dialog` prop. Pass `onClose: (value) => emit('closed', value)` when mounting
 * the consumer with `showVueDialog`.
 *
 * Keep panel and form state in the consumer. Wrap loading and async actions in `run(task,
 * describeError?)`. The task changes panels or calls `close(value)` on success. Concurrent runs
 * are ignored, and an error is shown until dismissed or retried. Retry calls the same task again,
 * so mark an error recoverable only if it is safe to repeat every step of the task.
 *
 * `requestClose()` handles user dismissal and can open a confirmation. `close(value)` completes
 * the dialog directly, for example after saving. The shell forwards the optional result after
 * the dialog's layer closes. The same
 * `isUnsaved` predicate controls the confirmation and CD's beforeunload protection. It should
 * reflect changes the current panel can still lose, including after a successful save.
 *
 * @param {object} options
 * @param {(value?: unknown) => void} options.onClose Called once when the dialog closes.
 * @param {() => boolean} [options.isUnsaved]
 * @param {string} [options.confirmCloseMessage] Localized confirmation for unsaved changes.
 * @returns {ProcessDialogState}
 */
export function useProcessDialog({ onClose, isUnsaved, confirmCloseMessage }) {
	const open = ref(true)
	const pending = ref(false)
	const confirming = ref(false)

	/** @type {import('vue').ShallowRef<ProcessDialogError | undefined>} */
	const error = shallowRef()

	/** @type {(() => Promise<void>) | undefined} */
	let retryTask

	/** @type {unknown} */
	let result

	/**
	 * @returns {boolean}
	 */
	function shouldPreventUnload() {
		return open.value && Boolean(isUnsaved?.())
	}

	/**
	 * Release this dialog's unload check.
	 */
	function releaseUnloadCondition() {
		if (unloadConditions.delete(shouldPreventUnload) && !unloadConditions.size) {
			controller.removePreventUnloadCondition('codex-dialog')
		}
	}

	onMounted(() => {
		if (!isUnsaved || !open.value) return

		if (!unloadConditions.size) {
			controller.addPreventUnloadCondition('codex-dialog', () =>
				[...unloadConditions].some((condition) => condition()),
			)
		}
		unloadConditions.add(shouldPreventUnload)
	})
	onUnmounted(releaseUnloadCondition)

	/**
	 * @param {unknown} [value]
	 */
	function close(value) {
		if (!open.value) return

		result = value
		open.value = false
		releaseUnloadCondition()
	}

	/**
	 * Dismiss the error and keep the current panel if the caller can continue from it.
	 */
	function dismiss() {
		if (!error.value) return

		if (error.value.closeOnDismiss ?? !error.value.recoverable) {
			close()
		} else {
			error.value = undefined
			retryTask = undefined
		}
	}

	/**
	 * Request dismissal from a close button, Escape, or the backdrop.
	 *
	 * @returns {Promise<void>}
	 */
	async function requestClose() {
		if (!open.value || pending.value || confirming.value) return

		if (error.value) {
			dismiss()
		} else if (confirmCloseMessage && isUnsaved?.()) {
			confirming.value = true
			try {
				if ((await showConfirmDialog(confirmCloseMessage)) === 'accept') {
					close()
				}
			} finally {
				confirming.value = false
			}
		} else {
			close()
		}
	}

	/**
	 * @param {() => unknown | Promise<unknown>} task
	 * @param {(error: unknown) => ProcessDialogError} [describeError]
	 * @returns {Promise<void>}
	 */
	async function run(task, describeError) {
		if (!open.value || pending.value || error.value || confirming.value) return

		pending.value = true
		try {
			await task()
		} catch (reason) {
			// A task may close the dialog before rejecting.
			// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
			if (!open.value) return

			try {
				error.value = describeError?.(reason) ?? describeProcessDialogError(reason)
			} catch (descriptionError) {
				error.value = describeProcessDialogError(descriptionError)
			}
			retryTask = error.value.recoverable ? () => run(task, describeError) : undefined
		} finally {
			pending.value = false
		}
	}

	/**
	 * Clear the error and rerun its operation.
	 */
	function retry() {
		if (!retryTask) return

		const task = retryTask
		retryTask = undefined
		error.value = undefined
		task()
	}

	return {
		open: readonly(open),
		pending: readonly(pending),
		error: shallowReadonly(error),
		close,
		requestClose,
		run,
		retry,
		dismiss,
		finishClose: () => onClose(result),
	}
}

/**
 * @param {unknown} error
 * @returns {ProcessDialogError}
 */
function describeProcessDialogError(error) {
	cd.debug.logWarn(error)

	return { message: cd.s('error-javascript') }
}
