import { onMounted, onUnmounted, readonly, ref, shallowReadonly, shallowRef } from 'vue'

import controller from './controller'
import cd from './loader/cd'
import { showConfirmDialog, showDiscardDialog } from './messageDialog'
import { shouldCloseOnErrorDismiss } from './processDialogError'

/** @typedef {import('./processDialogError').ProcessDialogError} ProcessDialogError */

/**
 * @typedef {object} ProcessDialogState
 * @property {Readonly<import('vue').Ref<boolean>>} open
 * @property {Readonly<import('vue').Ref<boolean>>} pending
 * @property {Readonly<import('vue').ShallowRef<ProcessDialogError | undefined>>} error
 * @property {() => void} close
 * @property {() => Promise<void>} requestClose
 * @property {(message: string) => Promise<boolean>} confirm
 * @property {(task: () => unknown, describeError?: (reason: unknown) => ProcessDialogError) => Promise<void>} run
 * @property {() => void} retry
 * @property {() => void} dismiss
 * @property {() => void} finishClose Used by the shell after removing the layer.
 */

/** @type {Set<() => boolean>} */
const unloadConditions = new Set()
const unloadKey = 'codex-dialog'

/**
 * Own a {@link CodexProcessDialog} instance's lifecycle. Call in the consumer's setup and pass the
 * result as its `dialog` prop. Pass `onClose: () => emit('closed')` when mounting
 * the consumer with `showVueDialog`.
 *
 * Keep panel and form state in the consumer. Wrap loading and async actions in `run(task,
 * describeError?)`. The task changes panels or calls `close()` on success. Concurrent runs
 * are ignored, and an error is shown until dismissed or retried. Retry calls the same task again,
 * so mark an error recoverable only if it is safe to repeat every step of the task.
 *
 * `requestClose()` handles user dismissal and can open a confirmation. `close()` completes
 * the dialog directly, for example after saving. The `isUnsaved` predicate controls the
 * confirmation and CD's beforeunload protection. It should
 * reflect changes the current panel can still lose, including after a successful save.
 * Use `confirm(message)` to ask for confirmation before running an action.
 *
 * @param {object} options
 * @param {() => void} options.onClose Called after the dialog layer closes.
 * @param {() => boolean} [options.isUnsaved]
 * @param {string} [options.discardMessage] Localized close confirmation prompt.
 * @returns {ProcessDialogState}
 */
export function useProcessDialog({ onClose, isUnsaved, discardMessage }) {
	const open = ref(true)
	const pending = ref(false)
	const confirming = ref(false)

	/** @type {import('vue').ShallowRef<ProcessDialogError | undefined>} */
	const error = shallowRef()

	/** @type {(() => Promise<void>) | undefined} */
	let retryTask

	/**
	 * @returns {boolean}
	 */
	function shouldPreventUnload() {
		return open.value && Boolean(isUnsaved?.())
	}

	/**
	 * Other open process dialogs can still have unsaved changes.
	 */
	function releaseUnloadCondition() {
		if (unloadConditions.delete(shouldPreventUnload) && !unloadConditions.size) {
			controller.removePreventUnloadCondition(unloadKey)
		}
	}

	onMounted(() => {
		if (!isUnsaved || !open.value) return

		if (!unloadConditions.size) {
			controller.addPreventUnloadCondition(unloadKey, () =>
				[...unloadConditions].some((condition) => condition()),
			)
		}
		unloadConditions.add(shouldPreventUnload)
	})
	onUnmounted(releaseUnloadCondition)

	/**
	 * Successful tasks can close the dialog while it is still pending.
	 */
	function close() {
		if (!open.value) return

		open.value = false
		releaseUnloadCondition()
	}

	/**
	 * Dismiss the error and keep the current panel if the caller can continue from it.
	 */
	function dismiss() {
		if (!error.value) return

		if (shouldCloseOnErrorDismiss(error.value)) {
			close()
		} else {
			error.value = undefined
			retryTask = undefined
		}
	}

	/**
	 * Hold the process while the confirmation is open.
	 *
	 * @param {() => Promise<boolean>} ask
	 * @returns {Promise<boolean>}
	 */
	async function confirmWhileOpen(ask) {
		if (!open.value || pending.value || error.value || confirming.value) return false

		confirming.value = true
		try {
			return (await ask()) && open.value
		} finally {
			confirming.value = false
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
		} else if (isUnsaved?.()) {
			if (await confirmWhileOpen(() => showDiscardDialog(discardMessage))) {
				close()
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
	 * Clear the error first so the run guard lets the task start.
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
		confirm: (message) => confirmWhileOpen(async () => await showConfirmDialog(message) === 'accept'),
		run,
		retry,
		dismiss,
		finishClose: onClose,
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
