import { loadMwModules } from 'virtual:mw-modules'

import CommentFormHelpPopover from './CommentFormHelpPopover.vue'
import controller from './controller'
import cd from './loader/cd'
import { canUseCodex, mountVueApp, unmountVueApp } from './utils-vue'
import { wrapHtml } from './utils-window'

/**
 * @typedef {object} HelpSection
 * @property {string} heading
 * @property {string[]} itemsHtml
 * @property {boolean} [hideForReformattedComments]
 */

/**
 * @typedef {object} HelpContent
 * @property {HelpSection[]} sections
 * @property {string} footerHtml
 */

/**
 * @typedef {object} HelpPopover
 * @property {() => void} toggle
 */

/**
 * Width of the help popup, in pixels, in both its Codex and OOUI versions; both narrow it to fit the
 * viewport.
 */
const helpPopupWidth = 500

/**
 * Get the content of the comment form's help popup, shared by its Codex and OOUI versions.
 *
 * The links get the help button's tab index: the popup sits at the end of the body, so this puts them
 * right after the button in the order of the form's positive tab indexes.
 *
 * @param {number} tabIndex
 * @returns {HelpContent}
 */
function getHelpContent(tabIndex) {
	/**
	 * @param {string} html
	 * @returns {string}
	 */
	const processLinks = (html) =>
		wrapHtml(html, { targetBlank: true }).find('a').attr('tabindex', tabIndex).end().html()

	return {
		sections: [
			{
				heading: cd.s('cf-help-heading-autocomplete'),
				itemsHtml: [
					cd.sParse(
						'cf-help-autocomplete-mention',
						cd.config.mentionCharacter,
						'mw:Special:MyLanguage/Help:Notifications/Mention',
					),
					cd.sParse('cf-help-autocomplete-punctuation'),
					cd.sParse('cf-help-autocomplete-commentlink', '[[#'),
					cd.sParse('cf-help-autocomplete-displaytext'),
					cd.sParse('cf-help-autocomplete-nameonly'),
					cd.sParse('cf-help-autocomplete-wraptext', '<nowiki><blockquote></nowiki>'),
					cd.sParse('cf-help-autocomplete-backticks', '`...`', '```lang ...`'),
				].map(processLinks),
			},
			{
				heading: cd.s('cf-help-heading-problems'),
				itemsHtml: [cd.sParse('cf-help-problems-menu')].map(processLinks),
				hideForReformattedComments: true,
			},
		],
		footerHtml: [
			cd.sParse(
				'cf-help-footer-documentation',
				// FIXME: April 2026: Wait for some time for translations to catch up, then add
				// Special:MyLanguage/ prefix to the following page name.
				'mw:c:User:Jack who built the house/Convenient Discussions',
			),
			cd.sParse(
				'cf-help-footer-feedback',
				'mw:c:User talk:Jack who built the house/Convenient Discussions',
			),
		]
			.map(processLinks)
			.join(cd.sParse('dot-separator')),
	}
}

/**
 * @param {HelpContent} content
 * @returns {JQuery}
 */
function buildOoUiHelpContent(content) {
	return $('<div>').append(
		content.sections.map((section) =>
			$('<div>')
				.toggleClass('cd-helpPopup-hideForReformattedComments', Boolean(section.hideForReformattedComments))
				.append(
					$('<p>').append($('<strong>').text(section.heading)),
					$('<ul>').append(section.itemsHtml.map((html) => $('<li>').html(html))),
				),
		),
		$('<p>').html(content.footerHtml),
	)
}

/**
 * Create the comment form's help button. With Codex available, it is an OOUI button, like its
 * neighbours, that toggles a Codex popover; otherwise, an OOUI popup button.
 *
 * @param {import('./CommentForm').default} form
 * @param {OO.ui.ButtonWidget.ConfigOptions & { tabIndex: number }} config
 * @returns {OO.ui.ButtonWidget}
 */
export function createHelpButton(form, config) {
	const tabIndex = config.tabIndex
	if (!canUseCodex()) {
		return new OO.ui.PopupButtonWidget({
			...config,
			popup: {
				head: false,
				$content: buildOoUiHelpContent(getHelpContent(tabIndex)),
				padded: true,
				align: 'center',
				width: helpPopupWidth,
				classes: ['cd-helpPopup'],
			},
			$overlay: controller.getPopupOverlay(),
		})
	}

	const button = new OO.ui.ButtonWidget(config)
	const anchor = button.$button[0]
	anchor.setAttribute('aria-expanded', 'false')

	/** @typedef {import('./utils-vue').MountedApp & { instance: HelpPopover }} MountedPopover */

	/** @type {Promise<MountedPopover> | undefined} */
	let mounting

	/**
	 * @returns {Promise<MountedPopover>}
	 */
	const mountPopover = () => {
		if (!mounting) {
			/** @type {Promise<MountedPopover>} */
			const promise = mountVueApp(CommentFormHelpPopover, {
				anchor,
				content: getHelpContent(tabIndex),
				width: helpPopupWidth,
				onToggle: (/** @type {boolean} */ open) => {
					anchor.setAttribute('aria-expanded', String(open))
				},
			})
			mounting = promise.catch((/** @type {unknown} */ error) => {
				mounting = undefined
				throw error
			})
		}

		return mounting
	}

	// Start loading Vue and Codex as soon as the user shows the intent to open the popover, so that
	// the first click usually finds them loaded.
	button.$button.one('pointerenter focus', () => {
		loadMwModules().catch(() => {})
	})

	button.on('click', async () => {
		if (anchor.getAttribute('aria-busy')) return

		anchor.setAttribute('aria-busy', 'true')
		try {
			const { instance } = await mountPopover()
			if (!form.torndown) {
				instance.toggle()
			}
		} catch (error) {
			cd.debug.logWarn(error)
			mw.notify(cd.s('error-unknown'), { type: 'error' })
		} finally {
			anchor.removeAttribute('aria-busy')
		}
	})

	form.on('teardown', () => {
		mounting?.then(unmountVueApp, () => {})
	})

	return button
}
