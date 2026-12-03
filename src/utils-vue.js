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
 * Load Vue and Codex, then show a dialog component as an app of its own, unless that component is
 * already shown. The component emits `closed` when its dialog closes.
 *
 * @param {import('vue').Component} component
 * @param {Record<string, unknown>} props
 */
export async function showVueDialog(component, props) {
	if (shownComponents.has(component)) return

	shownComponents.add(component)
	try {
		await loadMwModules()
	} catch (error) {
		shownComponents.delete(component)
		throw error
	}

	closedApps.forEach(({ app, container }) => {
		app.unmount()
		container.remove()
	})
	closedApps = []

	const container = document.createElement('div')
	document.body.append(container)
	const app = /** @type {typeof import('vue') & { createMwApp: typeof import('vue').createApp }} */ (
		mw.loader.require('vue')
	).createMwApp(component, {
		...props,
		onClosed: () => {
			shownComponents.delete(component)
			closedApps.push({ app, container })
		},
	})
	app.mount(container)
}
