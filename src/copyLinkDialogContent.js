import Comment from './Comment'
import cd from './loader/cd'
import CdError from './shared/CdError'
import { loadDiffModules } from './utils-window'

/**
 * @typedef {object} CopyLinkDialogContent
 * @property {object} copyMessages
 * @property {string} copyMessages.success
 * @property {string} copyMessages.fail
 * @property {string | undefined} fragment
 * @property {string} wikilink
 * @property {string} currentPageWikilink
 * @property {string | undefined} permanentWikilink
 * @property {string} link
 * @property {string} permanentLink
 * @property {string} jsCall
 * @property {string} jsBreakpoint
 * @property {string | undefined} jsBreakpointTimestamp
 */

/**
 * @typedef {object} CopyLinkRow
 * @property {string} label
 * @property {string} value Empty when there is nothing to copy; the row is then disabled.
 * @property {string} [help]
 * @property {string} [helpHtml] Help as HTML, for messages with links.
 */

/**
 * @typedef {object} CopyLinkGroup
 * @property {string} heading
 * @property {CopyLinkRow[]} rows
 */

/**
 * Get the groups of rows of the copy link dialog's "Anchor" panel, the only panel for sections.
 *
 * @param {import('./Comment').default|import('./Section').default} object
 * @param {CopyLinkDialogContent} content
 * @returns {CopyLinkGroup[]}
 */
export function getAnchorGroups(object, content) {
	// Doesn't apply to DT IDs.
	let helpOnlyCd
	let helpNotOnlyCdHtml
	if (object instanceof Comment && content.fragment === object.id) {
		helpOnlyCd = cd.s('cld-help-onlycd')
		helpNotOnlyCdHtml = cd.sParse('cld-help-notonlycd')
	}

	/** @type {{ heading: string, rows: (CopyLinkRow | false)[] }[]} */
	const groups = [
		{
			heading: cd.s('cld-group-wikilinks'),
			rows: [
				{ label: cd.s('cld-wikilink'), value: content.wikilink, help: helpOnlyCd },
				{
					label: cd.s('cld-currentpagewikilink'),
					value: content.currentPageWikilink,
					helpHtml: helpNotOnlyCdHtml,
				},
				Boolean(content.permanentWikilink) && {
					label: cd.s('cld-permanentwikilink'),
					value: /** @type {string} */ (content.permanentWikilink),
					help: helpOnlyCd,
				},
			],
		},
		{
			heading: cd.s('cld-group-links'),
			rows: [
				{ label: cd.s('cld-link'), value: content.link, help: helpOnlyCd },
				{ label: cd.s('cld-permanentlink'), value: content.permanentLink, help: helpOnlyCd },
			],
		},
	]
	if (cd.g.debug) {
		groups.push({
			heading: 'Debugging',
			rows: [
				{ label: 'JS call', value: content.jsCall },
				{ label: 'JS conditional breakpoint', value: content.jsBreakpoint },
				Boolean(content.jsBreakpointTimestamp) && {
					label: 'JS conditional breakpoint (timestamp)',
					value: /** @type {string} */ (content.jsBreakpointTimestamp),
				},
			],
		})
	}

	return groups.map((group) => ({
		heading: group.heading,
		rows: group.rows.filter((row) => row !== false),
	}))
}

/**
 * @typedef {object} DiffPanelContent
 * @property {CopyLinkRow[]} rows
 * @property {JQuery} $diffView
 */

/**
 * Load the content of the copy link dialog's "Diff" panel for a comment, or the error text on failure.
 *
 * @param {import('./Comment').default} comment
 * @returns {Promise<DiffPanelContent | { errorText: string }>}
 */
export async function loadDiffPanelContent(comment) {
	try {
		const rows = [
			{ label: cd.s('cld-diff'), value: await comment.getDiffLink('standard') },
			{ label: cd.s('cld-shortdiff'), value: await comment.getDiffLink('short') },
			{ label: cd.s('cld-diffwikilink'), value: await comment.getDiffLink('wikilink') },
		]
		const $diffView = await comment.generateDiffView()
		await loadDiffModules()

		return { rows, $diffView }
	} catch (error) {
		let errorText = cd.s('error-diffnotfound')
		if (error instanceof CdError) {
			if (error.getType() === 'network') {
				errorText += cd.mws('word-separator') + cd.s('error-network')
			}
		} else {
			errorText += cd.mws('word-separator') + cd.s('error-unknown')
			cd.debug.logWarn(error)
		}

		return { errorText }
	}
}
