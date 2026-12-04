import { loadMwModules } from 'virtual:mw-modules'
import { onUnmounted, ref, watch } from 'vue'

import cd from './loader/cd'

/**
 * @typedef {object} MountedApp
 * @property {import('vue').App} app
 * @property {HTMLElement} container
 */

/** @type {Set<import('vue').Component>} */
const shownComponents = new Set()

/**
 * Apps of closed dialogs, unmounted when the next dialog is shown rather than right away: Codex
 * dialogs fade out, and unmounting would cut that short.
 *
 * @type {MountedApp[]}
 */
let closedApps = []

let isResizeObserverNotificationHidden = false

/**
 * Hide notifications of an error that Codex dialogs cause and that breaks nothing, for users whose
 * scripts show errors as notifications. A dialog observes its body's size and adds dividers when the
 * body scrolls, which resizes the body again in the same frame. MediaWiki's `window.onerror`,
 * registered before CD, reports the error before CD could stop it.
 */
function hideResizeObserverNotifications() {
	if (isResizeObserverNotificationHidden) return

	isResizeObserverNotificationHidden = true
	window.addEventListener('error', (event) => {
		if (!event.message.startsWith('ResizeObserver loop')) return

		// Error-reporting scripts show the notification asynchronously; mutation callbacks run before
		// the browser paints it.
		const hide = () => {
			$('.mw-notification:contains("ResizeObserver loop completed")').hide()
		}
		hide()
		const observer = new MutationObserver(hide)
		observer.observe(document.body, { childList: true, subtree: true })
		setTimeout(() => {
			observer.disconnect()
		}, 3000)
	})
}

/**
 * Check whether Codex is enabled and the wiki's MediaWiki ships Vue and Codex recent enough for
 * CD's Vue components.
 * MediaWiki 1.44 ships the versions package.json pins, so that the components are compiled and
 * type-checked against them.
 *
 * @returns {boolean}
 */
export function canUseCodex() {
	return cd.g.codexEnabled && cd.utils.isMwVersionEqualOrHigher('1.44')
}

/**
 * Place a dialog above windows that are already open.
 *
 * @param {number} baseZIndex Layer to use when no other window is open.
 * @returns {number}
 */
export function getDialogZIndex(baseZIndex) {
	return Math.max(
		baseZIndex,
		...[...document.querySelectorAll('.oo-ui-window-active, .cd-dialog-layer-open')].map(
			(element) => (Number(getComputedStyle(element).zIndex) || 0) + 1,
		),
	)
}

/**
 * Load Vue and Codex, then mount a component as an app of its own, in a new container at the end of
 * the body.
 *
 * @template {object} [Instance=import('vue').ComponentPublicInstance] What the component's instance
 *   exposes, inferred from the type the caller expects
 * @param {import('vue').Component} component
 * @param {Record<string, unknown>} props
 * @returns {Promise<MountedApp & { instance: Instance }>}
 */
export async function mountVueApp(component, props) {
	await loadMwModules()
	hideResizeObserverNotifications()

	const container = document.createElement('div')
	document.body.append(container)
	try {
		const app = /** @type {typeof import('vue') & { createMwApp: typeof import('vue').createApp }} */ (
			mw.loader.require('vue')
		).createMwApp(component, props)

		return { app, container, instance: /** @type {Instance} */ (app.mount(container)) }
	} catch (error) {
		container.remove()
		throw error
	}
}

/**
 * Unmount an app mounted by {@link mountVueApp} and remove its container.
 *
 * @param {MountedApp} mountedApp
 */
export function unmountVueApp({ app, container }) {
	app.unmount()
	container.remove()
}

/**
 * Load Vue and Codex, then show a dialog component as an app of its own, unless that component is
 * already shown and `allowMultiple` is not set. The component emits `closed`, with an optional
 * value, when its dialog closes.
 *
 * @param {import('vue').Component} component
 * @param {Record<string, unknown>} props
 * @param {object} [options]
 * @param {boolean} [options.allowMultiple] Show the component even if it is already shown.
 * @returns {Promise<unknown>} Resolves with the value emitted with `closed`, or right away with
 *   `undefined` if the component is already shown.
 */
export async function showVueDialog(component, props, { allowMultiple = false } = {}) {
	if (!allowMultiple) {
		if (shownComponents.has(component)) return

		shownComponents.add(component)
	}

	/** @type {(value: unknown) => void} */
	let resolveClosed = () => {}
	const closed = new Promise((resolve) => {
		resolveClosed = resolve
	})

	/** @type {{ mountedApp?: MountedApp, closed: boolean }} */
	const state = { closed: false }
	try {
		state.mountedApp = await mountVueApp(component, {
			...props,
			onClosed: (/** @type {unknown} */ value) => {
				if (state.closed) return

				state.closed = true
				shownComponents.delete(component)
				if (state.mountedApp) {
					closedApps.push(state.mountedApp)
				}
				resolveClosed(value)
			},
		})
	} catch (error) {
		shownComponents.delete(component)
		throw error
	}

	closedApps.forEach(unmountVueApp)
	closedApps = state.closed ? [state.mountedApp] : []

	return closed
}

/**
 * @typedef {object} LazyPopover
 * @property {() => void} toggle Open or close the popover, mounting it first if needed.
 * @property {() => void} teardown Unmount the popover; later toggles do nothing.
 */

/**
 * Make a popover component toggled by an anchor element, mounted on the first toggle. Vue and Codex
 * start loading as soon as the user shows the intent to open the popover, so that the first toggle
 * usually finds them loaded. The caller calls `toggle()` on the anchor's activation.
 *
 * The component gets the `anchor` prop and the props from `getProps`, and sets up its state with
 * {@link useAnchoredPopover}.
 *
 * @param {HTMLElement} anchor
 * @param {import('vue').Component} component
 * @param {() => Record<string, unknown>} getProps Called once, when the popover is mounted.
 * @returns {LazyPopover}
 */
export function createLazyPopover(anchor, component, getProps) {
	anchor.setAttribute('aria-expanded', 'false')

	/** @typedef {MountedApp & { instance: { toggle: () => void } }} MountedPopover */

	/** @type {Promise<MountedPopover> | undefined} */
	let mounting

	let isTornDown = false

	/**
	 * @returns {Promise<MountedPopover>}
	 */
	const mount = () => {
		mounting ??= /** @type {Promise<MountedPopover>} */ (
			mountVueApp(component, { ...getProps(), anchor })
		).catch((/** @type {unknown} */ error) => {
			mounting = undefined
			throw error
		})

		return mounting
	}

	const abortController = new AbortController()
	const preload = () => {
		abortController.abort()
		loadMwModules().catch(() => {})
	}
	anchor.addEventListener('pointerenter', preload, { signal: abortController.signal })
	anchor.addEventListener('focus', preload, { signal: abortController.signal })

	return {
		async toggle() {
			if (isTornDown || anchor.getAttribute('aria-busy')) return

			anchor.setAttribute('aria-busy', 'true')
			try {
				const { instance } = await mount()

				// teardown() may have run while mounting.
				// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
				if (!isTornDown) {
					instance.toggle()
				}
			} catch (error) {
				cd.debug.logWarn(error)
				mw.notify(cd.s('error-unknown'), { type: 'error' })
			} finally {
				anchor.removeAttribute('aria-busy')
			}
		},
		teardown() {
			isTornDown = true
			mounting?.then(unmountVueApp, () => {})
		},
	}
}

/**
 * Set up the state of a popover component mounted by {@link createLazyPopover}: bind `open` to
 * CdxPopover's `v-model:open`, put `contentRef` on the element wrapping the popover's content, and
 * expose `toggle`. The anchor's `aria-expanded` follows `open`. The keyboard works as
 * {@link useAnchoredPopoverKeyboard} describes; CdxPopover closes the popover on Esc pressed elsewhere.
 *
 * @param {HTMLElement} anchor
 * @returns {{
 *   open: import('vue').Ref<boolean>,
 *   contentRef: import('vue').Ref<HTMLElement | undefined>,
 *   toggle: () => void,
 * }}
 */
export function useAnchoredPopover(anchor) {
	const open = ref(false)

	/** @type {import('vue').Ref<HTMLElement | undefined>} */
	const contentRef = ref()

	watch(open, (value) => {
		anchor.setAttribute('aria-expanded', String(value))
	})
	useAnchoredPopoverKeyboard(anchor, contentRef, open, () => {
		open.value = false
	})

	return {
		open,
		contentRef,
		toggle: () => {
			open.value = !open.value
		},
	}
}

/**
 * Make the keyboard work across a popover and its anchor while `isOpen` is true.
 *
 * Esc pressed in the popover or on its anchor calls `close` ahead of other handlers (e.g. the comment
 * form's, which cancels the form on Esc) and returns focus to the anchor, as it may be in the popover.
 *
 * The popover sits at the end of the body, so Tab on the anchor moves focus to the popover's first
 * focusable element, and Shift+Tab on that element moves it back; otherwise, the focus would leave
 * the anchor for the next element on the page.
 *
 * The anchor is either focusable itself or wraps focusable elements, e.g. a comment input's toolbar
 * and textarea; the focus returns to the one it left.
 *
 * @param {HTMLElement} anchor
 * @param {Readonly<import('vue').Ref<HTMLElement | undefined>>} popoverRef Element with the popover's
 *   focusable elements
 * @param {Readonly<import('vue').Ref<boolean>>} isOpen
 * @param {() => void} close
 */
export function useAnchoredPopoverKeyboard(anchor, popoverRef, isOpen, close) {
	const focusableSelector =
		'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

	/** @type {HTMLElement | undefined} */
	let leftElement

	const focusAnchor = () => {
		const element = leftElement?.isConnected
			? leftElement
			: anchor.matches(focusableSelector)
				? anchor
				: anchor.querySelector(focusableSelector)
		if (element instanceof HTMLElement) {
			element.focus()
		}
	}

	/**
	 * @param {KeyboardEvent} event
	 */
	const onKeydown = (event) => {
		if (!(event.target instanceof Node)) return

		const isOnAnchor = anchor.contains(event.target)
		if (event.key === 'Tab') {
			const firstFocusable = popoverRef.value?.querySelector(focusableSelector)
			if (!(firstFocusable instanceof HTMLElement)) return

			if (!event.shiftKey && isOnAnchor) {
				event.preventDefault()
				if (event.target instanceof HTMLElement) {
					leftElement = event.target
				}
				firstFocusable.focus()
			} else if (event.shiftKey && event.target === firstFocusable) {
				event.preventDefault()
				focusAnchor()
			}
		} else if (
			event.key === 'Escape' &&
			(isOnAnchor || popoverRef.value?.contains(event.target))
		) {
			event.stopPropagation()
			focusAnchor()
			close()
		}
	}

	const removeListener = () => {
		document.removeEventListener('keydown', onKeydown, { capture: true })
	}

	watch(
		isOpen,
		(value) => {
			if (value) {
				document.addEventListener('keydown', onKeydown, { capture: true })
			} else {
				removeListener()
			}
		},
		{ immediate: true },
	)

	onUnmounted(removeListener)
}
