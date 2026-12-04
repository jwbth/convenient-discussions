import jquery from 'jquery'
import { afterEach, expect, test, vi } from 'vitest'

import { loadDiffPanelContent } from '../src/copyLinkDialogContent'

afterEach(() => {
	vi.unstubAllGlobals()
})

test.each([
	{ version: 'older MediaWiki', hasDiffScript: false },
	{ version: 'newer MediaWiki', hasDiffScript: true },
])('shows the comment diff with the available modules on $version', async ({ hasDiffScript }) => {
	const styles = 'mediawiki.diff.styles'
	const script = 'mediawiki.diff'
	const modules = hasDiffScript ? [styles, script] : [styles]
	const loaded = new Set()
	vi.stubGlobal('mw', {
		...mw,
		loader: {
			...mw.loader,
			getState: (/** @type {string} */ name) => {
				if (!modules.includes(name)) return null

				return loaded.has(name) ? 'ready' : 'registered'
			},
			using: async (/** @type {string[]} */ names) => {
				for (const name of names) {
					if (!modules.includes(name)) throw new Error('Unknown module: ' + name)

					loaded.add(name)
				}
			},
		},
	})
	const $diffView = jquery('<table class="diff"><tr><td>A comment</td></tr></table>')
	const comment = /** @type {import('../src/Comment').default} */ ({
		getDiffLink: async () => 'https://example.org/?diff=42',
		generateDiffView: async () => $diffView,
	})

	const panel = await loadDiffPanelContent(comment)

	expect(panel).toHaveProperty('$diffView', $diffView)
	expect([...loaded].sort()).toEqual([...modules].sort())
})
