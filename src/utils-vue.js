import { loadMwModules } from 'virtual:mw-modules'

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
 * Check whether the wiki's MediaWiki ships Vue and Codex recent enough for CD's Vue components.
 * MediaWiki 1.44 ships the versions package.json pins, so that the components are compiled and
 * type-checked against them.
 *
 * @returns {boolean}
 */
export function canUseCodex() {
	return cd.utils.isMwVersionEqualOrHigher('1.44')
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
 * already shown. The component emits `closed` when its dialog closes.
 *
 * @param {import('vue').Component} component
 * @param {Record<string, unknown>} props
 */
export async function showVueDialog(component, props) {
	if (shownComponents.has(component)) return

	shownComponents.add(component)

	/** @type {MountedApp | undefined} */
	let mountedApp
	try {
		mountedApp = await mountVueApp(component, {
			...props,
			onClosed: () => {
				shownComponents.delete(component)
				closedApps.push(/** @type {MountedApp} */ (mountedApp))
			},
		})
	} catch (error) {
		shownComponents.delete(component)
		throw error
	}

	closedApps.forEach(unmountVueApp)
	closedApps = []
}
