/**
 * Utilities for the window context. DOM, rendering, visual effects, user input, etc.
 *
 * @module utilsWindow
 */

import { resolveIcon, shouldIconFlip } from '@wikimedia/codex-icons'

import Button from './Button'
import cd from './loader/cd'
import ElementsTreeWalker from './shared/ElementsTreeWalker'
import Parser from './shared/Parser'
import {
	decodeHtmlEntities,
	defined,
	isInline,
	removeDirMarks,
	spacesToUnderlines,
	ucFirst,
	underlinesToSpaces,
} from './shared/utils-general'
import { parseTimestamp } from './shared/utils-timestamp'
import { maskDistractingCode } from './shared/utils-wikitext'
import userRegistry from './userRegistry'

/**
 * Read a wiki title from a live URL, which may have extra query parameters or a rewritten redlink.
 *
 * @param {string | URL} href
 * @returns {(import('./shared/utils-general').ParsedWikiUrl & {search: string}) | undefined}
 */
export function parseLiveWikiUrl(href) {
	if (typeof href === 'string' && !href.trim()) return

	try {
		const { protocol, hostname, pathname, search, searchParams, hash } =
			typeof href === 'string' ? new URL(href, document.baseURI) : href
		if (protocol !== 'https:' && protocol !== 'http:') return

		const pathTitle = cd.g.articlePathRegexp.exec(pathname)?.[1]
		const hasQueryTitle =
			pathname === mw.config.get('wgScript') ||
			(pathTitle === undefined && cd.g.articlePathRegexp.test(pathname + '?title='))
		const title = hasQueryTitle
			? searchParams.getAll('title').at(-1)
			: pathTitle && decodeURIComponent(pathTitle)
		if (title) {
			return {
				pageName: underlinesToSpaces(title),
				hostname,
				fragment: hash.slice(1) || undefined,
				search,
			}
		}
	} catch {
		return
	}
}

/**
 * Identify the user linked from a live DOM anchor.
 *
 * @param {HTMLElement} element
 * @returns {ReturnType<typeof Parser.processLink>}
 */
export function getUserLink(element) {
	return Parser.processLink(element, parseLiveWikiUrl)
}

/**
 * List of tags allowed in user input. See
 * {@link https://www.mediawiki.org/wiki/Help:HTML_in_wikitext#Allowed_HTML_tags},
 * {@link https://en.wikipedia.org/wiki/Help:HTML_in_wikitext#Parser_and_extension_tags}.
 * Deprecated tags are not included.
 *
 * @type {string[]}
 */
export const allowedTags = [
	'abbr',
	'b',
	'bdi',
	'bdo',
	'blockquote',
	'br',
	'caption',
	'cite',
	'code',
	'data',
	'dd',
	'del',
	'dfn',
	'div',
	'dl',
	'dt',
	'em',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'hr',
	'i',
	'ins',
	'kbd',
	'li',
	'link',
	'mark',
	'meta',
	'ol',
	'p',
	'pre',
	'q',
	'rp',
	'rt',
	'rtc',
	'ruby',
	's',
	'samp',
	'small',
	'span',
	'strong',
	'sub',
	'sup',
	'table',
	'td',
	'th',
	'time',
	'tr',
	'translate',
	'tvar',
	'u',
	'ul',
	'var',
	'wbr',
	'gallery',
	'includeonly',
	'noinclude',
	'nowiki',
	'onlyinclude',
	'categorytree',
	'charinsert',
	'chem',
	'ce',
	'graph',
	'hiero',
	'imagemap',
	'indicator',
	'inputbox',
	'mapframe',
	'maplink',
	'math',
	'poem',
	'ref',
	'references',
	'score',
	'section',
	'syntaxhighlight',
	'templatedata',
	'templatestyles',
	'timeline',
]

/**
 * CSS properties that affect coordinates when changed on an input element.
 *
 * @type {(keyof CSSStyleDeclaration)[]}
 */
export const inputPropsAffectingCoords = /** @type {(keyof CSSStyleDeclaration)[]} */ ([
	'borderBottomStyle',
	'borderBottomWidth',
	'borderLeftStyle',
	'borderLeftWidth',
	'borderRightStyle',
	'borderRightWidth',
	'borderTopStyle',
	'borderTopWidth',
	'boxSizing',
	'direction',
	'fontFamily',
	'fontSize',
	'fontSizeAdjust',
	'fontStretch',
	'fontStyle',
	'fontVariant',
	'fontWeight',
	'height',
	'letterSpacing',
	'lineHeight',
	'overflowX',
	'overflowY',
	'paddingBottom',
	'paddingLeft',
	'paddingRight',
	'paddingTop',
	'tabSize',
	'textAlign',
	'textDecoration',
	'textIndent',
	'textTransform',
	'width',
	'wordSpacing',
])

/**
 * Set of interlanguage prefixes used in MediaWiki interwiki links.
 *
 * To generate a new list, use this. See *interlanguage* prefixes at
 * https://en.wikipedia.org/wiki/Special:Interwiki for the generated list.
 *
 * ```js
 * const response = await fetch(
 *   'https://en.wikipedia.org/w/api.php?action=query&meta=siteinfo&siprop=interwikimap&format=json&origin=*'
 * )
 * const data = await response.json()
 * const interlanguagePrefixes = data.query.interwikimap
 *   .filter(entry => entry.language !== undefined)
 *   .map(entry => entry.prefix)
 *   // Couldn't figure out the logic why 'en-simple' is also an interlanguage prefix
 *   .concat('en-simple')
 * console.log(JSON.stringify(interlanguagePrefixes))
 * ```
 *
 * @type {Set<string>}
 */
export const interlanguagePrefixes = new Set([
	'aa',
	'ab',
	'ace',
	'ady',
	'af',
	'als',
	'alt',
	'am',
	'ami',
	'an',
	'ang',
	'ann',
	'anp',
	'ar',
	'arc',
	'ary',
	'arz',
	'as',
	'ast',
	'atj',
	'av',
	'avk',
	'awa',
	'ay',
	'az',
	'azb',
	'ba',
	'ban',
	'bar',
	'bat-smg',
	'bbc',
	'bcl',
	'bdr',
	'be',
	'be-tarask',
	'be-x-old',
	'bew',
	'bg',
	'bh',
	'bi',
	'bjn',
	'blk',
	'bm',
	'bn',
	'bo',
	'bpy',
	'br',
	'bs',
	'btm',
	'bug',
	'bxr',
	'ca',
	'cbk-zam',
	'cdo',
	'ce',
	'ceb',
	'ch',
	'cho',
	'chr',
	'chy',
	'ckb',
	'co',
	'cr',
	'crh',
	'cs',
	'csb',
	'cu',
	'cv',
	'cy',
	'da',
	'dag',
	'de',
	'dga',
	'din',
	'diq',
	'dsb',
	'dtp',
	'dty',
	'dv',
	'dz',
	'ee',
	'el',
	'eml',
	'en',
	'eo',
	'es',
	'et',
	'eu',
	'ext',
	'fa',
	'fat',
	'ff',
	'fi',
	'fiu-vro',
	'fj',
	'fo',
	'fon',
	'fr',
	'frp',
	'frr',
	'fur',
	'fy',
	'ga',
	'gag',
	'gan',
	'gcr',
	'gd',
	'gl',
	'glk',
	'gn',
	'gom',
	'gor',
	'got',
	'gpe',
	'gsw',
	'gu',
	'guc',
	'gur',
	'guw',
	'gv',
	'ha',
	'hak',
	'haw',
	'he',
	'hi',
	'hif',
	'ho',
	'hr',
	'hsb',
	'ht',
	'hu',
	'hy',
	'hyw',
	'hz',
	'ia',
	'iba',
	'id',
	'ie',
	'ig',
	'igl',
	'ii',
	'ik',
	'ilo',
	'inh',
	'io',
	'is',
	'it',
	'iu',
	'ja',
	'jam',
	'jbo',
	'jv',
	'ka',
	'kaa',
	'kab',
	'kai',
	'kaj',
	'kbd',
	'kbp',
	'kcg',
	'kg',
	'kge',
	'ki',
	'kj',
	'kk',
	'kl',
	'km',
	'kn',
	'knc',
	'ko',
	'koi',
	'kr',
	'krc',
	'ks',
	'ksh',
	'ku',
	'kus',
	'kv',
	'kw',
	'ky',
	'la',
	'lad',
	'lb',
	'lbe',
	'lez',
	'lfn',
	'lg',
	'li',
	'lij',
	'lld',
	'lmo',
	'ln',
	'lo',
	'lrc',
	'lt',
	'ltg',
	'lv',
	'lzh',
	'mad',
	'mai',
	'map-bms',
	'mdf',
	'mg',
	'mh',
	'mhr',
	'mi',
	'min',
	'mk',
	'ml',
	'mn',
	'mni',
	'mnw',
	'mo',
	'mos',
	'mr',
	'mrj',
	'ms',
	'mt',
	'mus',
	'mwl',
	'my',
	'myv',
	'mzn',
	'na',
	'nah',
	'nan',
	'nap',
	'nds',
	'nds-nl',
	'ne',
	'new',
	'ng',
	'nia',
	'nl',
	'nn',
	'no',
	'nov',
	'nqo',
	'nr',
	'nrm',
	'nso',
	'nup',
	'nv',
	'ny',
	'oc',
	'olo',
	'om',
	'or',
	'os',
	'pa',
	'pag',
	'pam',
	'pap',
	'pcd',
	'pcm',
	'pdc',
	'pfl',
	'pi',
	'pih',
	'pl',
	'pms',
	'pnb',
	'pnt',
	'ppl',
	'ps',
	'pt',
	'pwn',
	'qu',
	'rki',
	'rm',
	'rmy',
	'rn',
	'ro',
	'roa-rup',
	'roa-tara',
	'rsk',
	'ru',
	'rue',
	'rup',
	'rw',
	'sa',
	'sah',
	'sat',
	'sc',
	'scn',
	'sco',
	'sd',
	'se',
	'sg',
	'sgs',
	'sh',
	'shi',
	'shn',
	'shy',
	'si',
	'simple',
	'sk',
	'skr',
	'sl',
	'sm',
	'smn',
	'sn',
	'so',
	'sq',
	'sr',
	'srn',
	'ss',
	'st',
	'stq',
	'su',
	'sv',
	'sw',
	'syl',
	'szl',
	'szy',
	'ta',
	'tay',
	'tcy',
	'tdd',
	'te',
	'tet',
	'tg',
	'th',
	'ti',
	'tig',
	'tk',
	'tl',
	'tly',
	'tn',
	'to',
	'tok',
	'tpi',
	'tr',
	'trv',
	'ts',
	'tt',
	'tum',
	'tw',
	'ty',
	'tyv',
	'udm',
	'ug',
	'uk',
	'ur',
	'uz',
	've',
	'vec',
	'vep',
	'vi',
	'vls',
	'vo',
	'vro',
	'wa',
	'war',
	'wo',
	'wuu',
	'xal',
	'xh',
	'xmf',
	'yi',
	'yo',
	'yue',
	'za',
	'zea',
	'zgh',
	'zh',
	'zh-classical',
	'zh-min-nan',
	'zh-yue',
	'zu',
	'zh-cn',
	'zh-tw',
	'egl',
	'nb',
	'en-simple',
])

/**
 * @typedef {{ [key: string]: import('./Button').Action }} WrapCallbacks
 */

/**
 * Wrap a HTML string into a `<span>` (or other element) suitable as an argument for various
 * methods. It fills the same role as
 * {@link https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.HtmlSnippet.html OO.ui.HtmlSnippet}, but
 * works not only with OOUI widgets. Optionally, attach callback functions and `target="_blank"`
 * attribute to links with the provided class names. See also
 * {@link mergeJquery}.
 *
 * @param {string} html
 * @param {object} [options]
 * @param {WrapCallbacks} [options.callbacks]
 * @param {string} [options.tagName]
 * @param {boolean} [options.targetBlank]
 * @returns {JQuery}
 */
export function wrapHtml(html, options = {}) {
	const tagName = options.tagName || 'span'
	const $wrapper = $($.parseHTML(html)).wrapAll(`<${tagName}>`).parent()
	const callbacks = options.callbacks
	if (callbacks) {
		Object.keys(callbacks).forEach((className) => {
			const $linkWrapper = $wrapper.find(`.${className}`)
			let $link = /** @type {JQuery} */ ($linkWrapper.find('a'))
			const href = $link.attr('href')
			if (href && /\$\d$/.test(href)) {
				// Handle dummy links we put into strings for translation so that translators understand
				// this will be a link.
				$link.removeAttr('href').removeAttr('title')
			} else if (!$link.length) {
				$link = $linkWrapper.wrapInner('<a>').children().first()
			}
			new Button({ buttonElement: $link[0] }).setAction(callbacks[className])
		})
	}
	if (options.targetBlank) {
		$wrapper.find('a[href]').attr('target', '_blank')
	}

	return $wrapper
}

/**
 * Create an `<svg>` element for a Codex icon, resolving its direction-specific variant and flipping
 * it horizontally in RTL mode when the icon requires it.
 *
 * @param {import('@wikimedia/codex-icons').Icon} icon Codex icon.
 * @param {number} size Rendered width and height of the icon in pixels.
 * @returns {JQuery<SVGElement>}
 */
export function createIcon(icon, size) {
	const resolvedIcon = resolveIcon(icon, cd.g.contentLanguage, cd.g.contentDirection)
	const $svg = cd.utils
		.createSvg(size, size, 20, 20)
		.html(typeof resolvedIcon === 'string' ? resolvedIcon : `<path d="${resolvedIcon.path}" />`)
	if (cd.g.contentDirection === 'rtl' && shouldIconFlip(icon, cd.g.contentLanguage)) {
		$svg.css('transform', 'scaleX(-1)')
	}

	return $svg
}

/**
 * Create a `data:` URI of an `<svg>` for a Codex icon, suitable for use as a CSS `background-image`
 * (for example, a WikiEditor toolbar button icon). The icon's direction-specific variant is
 * resolved, and the icon is mirrored horizontally in RTL mode when it requires it (since a
 * background image can't be flipped via CSS the way an inline element can).
 *
 * @param {import('@wikimedia/codex-icons').Icon} icon Codex icon.
 * @param {string} langCode Language code.
 * @param {string} dir Direction (`'ltr'` or `'rtl'`).
 * @returns {string}
 */
export function createIconDataUri(icon, langCode, dir) {
	const resolvedIcon = resolveIcon(icon, langCode, dir)
	let inner = typeof resolvedIcon === 'string' ? resolvedIcon : `<path d="${resolvedIcon.path}" />`
	if (dir === 'rtl' && shouldIconFlip(icon, langCode)) {
		inner = `<g transform="matrix(-1 0 0 1 20 0)">${inner}</g>`
	}
	const svg =
		`<svg width="20" height="20" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg">` +
		`${inner}</svg>`

	return `data:image/svg+xml,${svg.replace(/</g, '%3C').replace(/>/g, '%3E')}`
}

/**
 * Fire the `wikipage.content` hook for content added outside the page, plus `wikipage.diff` if it
 * contains diffs, so that scripts like SmartDiff can process them.
 *
 * @param {JQuery} $content
 */
export function fireContentHooks($content) {
	mw.hook('wikipage.content').fire($content)

	// MediaWiki passes the table, so we do too.
	const $diff = /** @type {JQuery<HTMLTableElement>} */ ($content.find('table.diff'))
	if ($diff.length) {
		mw.hook('wikipage.diff').fire($diff)
	}
}

/**
 * Load the styles and any available script for rendering an inline diff.
 *
 * @returns {ReturnType<typeof mw.loader.using>}
 */
export function loadDiffModules() {
	const modules = ['mediawiki.diff.styles']
	if (mw.loader.getState('mediawiki.diff')) {
		modules.push('mediawiki.diff')
	}

	return mw.loader.using(modules)
}

/**
 * Wrap the response to the `compare` API request in a table.
 *
 * @param {string} body
 * @returns {string}
 */
export function wrapDiffBody(body) {
	const className = [
		'diff',
		mw.user.options.get('editfont') === 'monospace' ? 'diff-editfont-monospace' : undefined,
		'diff-contentalign-' + (cd.g.contentDirection === 'ltr' ? 'left' : 'right'),
	]
		.filter(defined)
		.join(' ')

	return (
		`<table class="${className}">` +
		'<col class="diff-marker"><col class="diff-content">' +
		'<col class="diff-marker"><col class="diff-content">' +
		body +
		'</table>'
	)
}

/**
 * Check if an input or editable element is focused.
 *
 * @returns {boolean}
 */
export function isInputFocused() {
	// Use document.activeElement instead of $(':input') for performance reasons - this runs very
	// often
	if (!document.activeElement) {
		return false
	}

	const $active = $(document.activeElement)

	return Boolean(
		$active.is(':input, [role="textbox"]') ||
		('isContentEditable' in $active[0] && $active[0].isContentEditable),
	)
}

/**
 * @typedef {object} ExtendedDOMRect
 * @property {number} top
 * @property {number} bottom
 * @property {number} left
 * @property {number} right
 * @property {number} width
 * @property {number} height
 * @property {number} outerTop
 * @property {number} outerBottom
 * @property {number} outerLeft
 * @property {number} outerRight
 */

/**
 * @typedef {DOMRect | ExtendedDOMRect} AnyDOMRect
 */

/**
 * Get the bounding client rectangle of an element, setting values that include margins to the
 * `outerTop`, `outerBottom`, `outerLeft`, and `outerRight` properties. The margins are cached.
 *
 * @param {Element} el
 * @returns {ExtendedDOMRect}
 */
export function getExtendedRect(el) {
	if (el.cdMargin === undefined) {
		const style = window.getComputedStyle(el)
		el.cdMargin = {
			top: Number.parseFloat(style.marginTop),
			bottom: Number.parseFloat(style.marginBottom),
			left: Number.parseFloat(style.marginLeft),
			right: Number.parseFloat(style.marginRight),
		}
	}
	const rect = el.getBoundingClientRect()
	const visible = isVisible(el)

	return $.extend(
		{
			outerTop: rect.top - (visible ? el.cdMargin.top : 0),
			outerBottom: rect.bottom + (visible ? el.cdMargin.bottom : 0),
			outerLeft: rect.left - (visible ? el.cdMargin.left : 0),
			outerRight: rect.right + (visible ? el.cdMargin.right : 0),
		},
		rect,
	)
}

/**
 * Given bounding client rectangle(s), determine whether the element is fully visible (not
 * necessarily in the viewport).
 *
 * @param {...AnyDOMRect} rects
 * @returns {boolean} `true` if visible, `false` if not.
 */
export function getVisibilityByRects(...rects) {
	// If the element has 0 as the left position and height, it's probably invisible for some reason.
	return rects.every((rect) => rect.left !== 0 || rect.height !== 0)
}

/**
 * Check if elements are visible, using modern checkVisibility API when available, falling back to
 * rectangle-based and hidden="until-found" checks.
 *
 * @param {Element | (Element | undefined)[] | undefined} elements
 * @param {HTMLElement} [rootElement]
 * @returns {boolean} `true` if all elements exist and are visible, `false` otherwise.
 */
export function isVisible(elements, rootElement) {
	if (!Array.isArray(elements)) {
		elements = [elements]
	}
	if (!elements.length) {
		return false
	}

	return elements.every((element) => {
		if (!element) {
			return false
		}

		// Use modern checkVisibility API if available
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
		if (element?.checkVisibility) {
			return (
				element.checkVisibility() &&
				// Elements that directly have hidden="until-found" are considered visible
				element.getAttribute('hidden') !== 'until-found'
			)
		}

		// Fallback: check rectangles first
		return (
			getVisibilityByRects(element.getBoundingClientRect()) &&
			!isHiddenByUntilFound(element, rootElement)
		)
	})
}

/**
 * Check if an element is hidden by a `hidden="until-found"` ancestor.
 *
 * @param {Element} element The element to check
 * @param {HTMLElement} [rootElement]
 * @returns {boolean}
 */
export function isHiddenByUntilFound(element, rootElement) {
	for (
		let current = /** @type {Element | null} */ (element);
		current && current !== rootElement;
		current = current.parentElement
	) {
		if (current.getAttribute('hidden') === 'until-found') {
			return true
		}
	}

	return false
}

/**
 * @typedef {{
 *   higherNode: Node;
 *   higherOffset: number;
 * }} HigherNodeAndOffsetInSelection
 */

/**
 * Given a {@link https://developer.mozilla.org/en-US/docs/Web/API/Selection selection}, get a
 * node and offset that are higher in the document, regardless if they belong to an anchor node or
 * focus node.
 *
 * @param {Selection} selection
 * @returns {HigherNodeAndOffsetInSelection | undefined}
 */
export function getHigherNodeAndOffsetInSelection(selection) {
	if (!selection.anchorNode) {
		return
	}

	const isAnchorHigher =
		selection.anchorNode.compareDocumentPosition(/** @type {Node} */ (selection.focusNode)) &
		Node.DOCUMENT_POSITION_FOLLOWING

	return {
		higherNode: isAnchorHigher ? selection.anchorNode : /** @type {Node} */ (selection.focusNode),
		higherOffset: isAnchorHigher ? selection.anchorOffset : selection.focusOffset,
	}
}

/**
 * @typedef {object} SuccessAndFailMessages
 * @property {string|JQuery} success Success message.
 * @property {string|JQuery} fail Fail message.
 */

/**
 * @overload
 * @param {string} text Text to copy.
 * @param {SuccessAndFailMessages} messages
 * @param {HTMLElement} [container]
 * @returns {void}
 *
 * @overload
 * @param {string} text Text to copy.
 * @returns {boolean}
 */

/**
 * Copy text and notify whether the operation was successful. Focus returns to where it was.
 *
 * @param {string} text Text to copy.
 * @param {SuccessAndFailMessages} [messages]
 * @param {HTMLElement} [container] Element to put the temporary textarea in. Focus moves to the
 *   textarea, so a popup that closes when focus leaves it must pass an element inside it.
 * @returns {boolean|undefined}
 * @private
 */
export function copyText(text, messages, container = document.body) {
	const activeElement = document.activeElement

	// Keep any input method selector attached on focus outside the viewport.
	// eslint-disable-next-line no-one-time-vars/no-one-time-vars
	const $textarea = $('<textarea>')
		.css({ position: 'fixed', top: '-9999px' })
		.val(text)
		.appendTo(container)
		.trigger('select')
	// eslint-disable-next-line @typescript-eslint/no-deprecated
	const successful = document.execCommand('copy')
	$textarea.remove()
	if (activeElement instanceof HTMLElement) {
		activeElement.focus({ preventScroll: true })
	}

	if (messages) {
		if (text && successful) {
			mw.notify(messages.success)
		} else {
			mw.notify(messages.fail, { type: 'error' })
		}
	} else {
		return successful
	}
}

/**
 * @typedef {object} CleanUpPasteDomReturn
 * @property {HTMLElement} element
 * @property {string} text
 * @property {(string|undefined)[]} syntaxHighlightLanguages
 * @property {boolean} isConvertible Whether the element has markup that makes converting it to
 *   wikitext worthwhile.
 */

/**
 * Clean up the contents of an element created based on the HTML code of a paste.
 *
 * @param {HTMLElement} element
 * @param {HTMLElement} containerElement
 * @returns {CleanUpPasteDomReturn}
 */
export function cleanUpPasteDom(element, containerElement) {
	// Get all styles (such as `user-select: none`) from classes applied when the element is added
	// to the DOM. If HTML is retrieved from a paste, this is not needed (styles are added to
	// elements themselves in the text/html format), but won't hurt.
	element.className = 'cd-commentForm-dummyElement'
	containerElement.append(element)

	// Hidden elements, such as table sort keys, get into the DOM of a selection but are not seen by
	// the user. Runs before the inline styles are removed below.
	;[...element.querySelectorAll('*')]
		.filter((el) => {
			const style = window.getComputedStyle(el)

			return style.userSelect === 'none' || style.display === 'none'
		})
		.forEach((el) => {
			el.remove()
		})

	const styledElements = /** @type {HTMLElement[]} */ ([
		...element.querySelectorAll('[style]:not(pre [style])'),
	])
	styledElements.forEach((el) => {
		if (el.style.textDecoration === 'underline' && !['U', 'INS', 'A'].includes(el.tagName)) {
			$(el).wrapInner('<u>')
		}
		if (
			el.style.textDecoration === 'line-through' &&
			!['STRIKE', 'S', 'DEL'].includes(el.tagName)
		) {
			$(el).wrapInner('<s>')
		}
		if (el.style.fontStyle === 'italic' && !['I', 'EM'].includes(el.tagName)) {
			$(el).wrapInner('<i>')
		}
		if (['bold', '700'].includes(el.style.fontWeight) && !['B', 'STRONG'].includes(el.tagName)) {
			$(el).wrapInner('<b>')
		}
		el.removeAttribute('style')
	})

	const removeElement = (/** @type {Element} */ el) => {
		el.remove()
	}
	const replaceWithChildren = (/** @type {Element} */ el) => {
		if (
			['DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DD'].includes(el.tagName) &&
			(el.nextElementSibling ||
				// Cases like `<div><div>Quote</div>Text</div>`, e.g. created by
				// https://ru.wikipedia.org/wiki/Template:Цитата_сообщения
				el.nextSibling?.textContent.trim())
		) {
			el.after('\n')
		}
		el.replaceWith(...el.childNodes)
	}

	// The cleanup below would strip images, so they wait it out in placeholders.
	const filePlaceholders = [...element.querySelectorAll('[typeof^="mw:File"]')]
		.filter(prepareFileForConversion)
		.map((el) => {
			const placeholder = document.createComment('')
			el.replaceWith(placeholder)

			return { placeholder, el }
		})

	// Replace paragraph break divs with <p> elements
	;[...element.querySelectorAll('div')]
		.filter((el) => {
			// Check if it has the paragraphbreak class
			if (el.classList.contains('paragraphbreak')) {
				return true
			}

			// Check if it matches paragraph templates via data-mw attribute
			const dataMw = el.dataset.mw
			if (dataMw) {
				try {
					const mwData = JSON.parse(dataMw)
					const templateName = mwData?.parts?.[0]?.template?.target?.wt
					if (templateName) {
						const normalizedTemplateName = ucFirst(underlinesToSpaces(templateName))

						return cd.config.paragraphTemplates.some(
							(template) => ucFirst(underlinesToSpaces(template)) === normalizedTemplateName,
						)
					}
				} catch {
					// Invalid JSON, skip this element
				}
			}

			return false
		})
		.forEach((el) => {
			el.replaceWith(document.createElement('p'))
		})

	// Should run after removing elements with `user-select: none`, to remove their wrappers that
	// now have no content.
	;[...element.querySelectorAll('*:not(p)')]
		.filter(
			(el) =>
				(!isInline(el) || el.classList.contains('Apple-interchange-newline')) &&
				// Need to keep non-breaking spaces.
				!el.textContent.replace(/[ \n]+/g, '') &&
				// An image alone in its line, e.g. `<dd><span typeof="mw:File">`
				!filePlaceholders.some(({ placeholder }) => el.contains(placeholder)) &&
				// Parsoid's autonumbered external links have no text (see below).
				!el.querySelector('.autonumber'),
		)

		.forEach(removeElement)
	;[...element.querySelectorAll('style, meta')].forEach(removeElement)

	const topElements = /** @type {Element[]} */ (
		Parser.prototype.getTopElementsWithText(
			element,
			true,
			Parser.prototype.getChildElements.bind({ context: { childElementsProp: 'children' } }),
		).nodes
	)
	if (topElements[0] !== element) {
		element.innerHTML = ''
		element.append(...topElements)
	}

	;[...element.querySelectorAll('code.mw-highlight')].forEach((el) => {
		// eslint-disable-next-line no-self-assign
		el.textContent = el.textContent
	})

	// eslint-disable-next-line no-one-time-vars/no-one-time-vars
	const syntaxHighlightLanguages = [...element.querySelectorAll('pre, .mw-highlight')].map(
		(el) =>
			((el.tagName === 'PRE' ? /** @type {HTMLElement} */ (el.parentElement) : el).className.match(
				'mw-highlight-lang-([0-9a-z_-]+)',
			) || [])[1],
	)

	;[...element.querySelectorAll('div, span, h1, h2, h3, h4, h5, h6')].forEach(replaceWithChildren)
	;[...element.querySelectorAll('p > br')].forEach((el) => {
		el.after('\n')
		el.remove()
	})

	// Normalize protocol-relative links to https:// and turn links to unexistent pages to actual red
	// links. Should be above the removal of classes.
	;[...element.querySelectorAll('a')].forEach((el) => {
		let href = el.getAttribute('href')
		if (!href) {
			return
		}

		if (href.startsWith('//')) {
			href = 'https:' + href
			el.setAttribute('href', href)
		}

		// The legacy parser puts the number of an autonumbered external link into its text, while
		// Parsoid leaves the link empty and numbers it with CSS. The transform API turns only an empty
		// link into `[https://example.org]`.
		if (el.classList.contains('autonumber')) {
			el.textContent = ''
			el.setAttribute('rel', 'mw:ExtLink')
		}

		if (el.classList.contains('new')) {
			const urlData = parseLiveWikiUrl(href)
			if (urlData?.hostname === location.hostname) {
				el.setAttribute('href', mw.util.getUrl(urlData.pageName))
			}
		}
	})

	const allowedTagsSet = new Set(allowedTags.concat('a', 'center', 'big', 'strike', 'tt'))
	;[...element.querySelectorAll('*')].forEach((el) => {
		if (!allowedTagsSet.has(el.tagName.toLowerCase())) {
			replaceWithChildren(el)

			return
		}

		// Parsoid's `typeof` and `about` describe the removed `data-mw`, and the transform API fails
		// on a transclusion without it or returns an empty syntaxhighlight tag.
		;[...el.attributes]
			.filter(
				(attr) => ['class', 'typeof', 'about'].includes(attr.name) || attr.name.startsWith('data-'),
			)
			.forEach((attr) => {
				el.removeAttribute(attr.name)
			})
	})

	// Links that wrapped only images with an unknown file name, which are not kept as they are not
	// in allowedTags.
	;[...element.querySelectorAll('a:not([rel="mw:ExtLink"])')]
		.filter((el) => !el.textContent.trim())
		.forEach(removeElement)
	;[...element.children]
		// <dd>s out of <dl>s are likely comment parts that should not create `:` markup. (Bare <li>s
		// don't create `*` markup in the API.)
		.filter((el) => el.tagName === 'DD')

		.forEach(replaceWithChildren)

	// Firefox adds newlines of unclear nature. In general, two newlines should be enough for anyone.
	// Runs of spaces, e.g. left around removed links, render as one space but would stay in the
	// wikitext.
	element.normalize()
	getAllTextNodes(element)
		.filter((node) => !(/** @type {HTMLElement} */ (node.parentElement).closest('pre, code')))
		.forEach((node) => {
			node.textContent = node.textContent.replace(/\n\s*\n\s+/g, '\n\n').replace(/ {2,}/g, ' ')
		})

	// Need to do it before removing the element; if we do it later, the literal textual content of
	// the elements equivalent to .textContent will be used instead of the rendered appearance.
	// eslint-disable-next-line no-one-time-vars/no-one-time-vars
	const text = element.innerText

	element.remove()

	// Parser converts `<p></p>` inside li items into spaces, even if they end up starting a line
	// (which is easily confused with code markup) which completely throws us off. So, *after* we
	// extracted innerText, we replace <p>s with empty <ul>s which produce newlines. Example:
	// https://ru.wikipedia.org/wiki/Служебная:GoToComment/c-Shabe-20260524164300-Mikhail_Ryazanov-20260524050300
	;[...element.querySelectorAll('li p, dd p')]
		.filter((el) => el.textContent === '')
		.forEach((el) => {
			el.after(document.createElement('ul'), document.createElement('ul'))
			el.remove()
		})

	filePlaceholders.forEach(({ placeholder, el }) => {
		placeholder.replaceWith(el)
	})

	const allElements = [...element.querySelectorAll('*')]

	return {
		element,
		text,
		syntaxHighlightLanguages,
		isConvertible: Boolean(
			allElements.length &&
			!(
				allElements.length === 1 &&
				element.childNodes.length === 1 &&
				['P', 'LI', 'DD'].includes(allElements[0].tagName)
			) &&
			!allElements.every((el) => el.tagName === 'BR'),
		),
	}
}

/**
 * Bring a pasted image (an element with `typeof="mw:File…"`) to the form that the transform API
 * turns into `[[File:…]]`, keeping the size, alignment, link, alt text, and caption. The API needs
 * `resource` and the link target relative to the wiki, while copying makes them absolute.
 *
 * @param {Element} fileElement
 * @returns {boolean} Whether the file is known to exist on this wiki.
 */
function prepareFileForConversion(fileElement) {
	const img = fileElement.querySelector('img')
	const src = img?.getAttribute('src') || ''

	// Take the name from the upload path, e.g. `…/commons/thumb/d/db/Name.svg/40px-Name.svg.png`,
	// as the legacy parser doesn't add `resource`.
	const fileName = src.match(/\/[\da-f]\/[\da-f]{2}\/([^/?#]+)/)?.[1]
	const link = img?.closest('a')
	const filePageUrl =
		img?.getAttribute('resource') ||
		(link?.classList.contains('mw-file-description') && link.getAttribute('href'))
	if (
		!img ||
		!fileName ||
		// A link to a file missing on this wiki would be worse than no image.
		!(
			(cd.g.isProbablyWmfSulWiki && src.includes('/wikipedia/commons/')) ||
			(filePageUrl && parseLiveWikiUrl(filePageUrl)?.hostname === location.hostname)
		)
	) {
		return false
	}

	const resource =
		'./' +
		mw.config.get('wgFormattedNamespaces')[6] +
		':' +
		decodeURIComponent(fileName).replace(/_/g, ' ')
	img.setAttribute('resource', resource)

	if (link?.classList.contains('mw-file-description')) {
		link.setAttribute('href', resource)
	} else if (link) {
		const urlData = parseLiveWikiUrl(link.getAttribute('href') || '')
		if (urlData?.hostname === location.hostname && !urlData.search) {
			link.setAttribute(
				'href',
				'./' + urlData.pageName + (urlData.fragment ? '#' + urlData.fragment : ''),
			)
		}
	}

	const figcaption = fileElement.querySelector('figcaption')
	if (figcaption) {
		// eslint-disable-next-line no-self-assign
		figcaption.textContent = figcaption.textContent
	}

	return true
}

/**
 * Turn HTML code of a paste into an element.
 *
 * @param {string} html
 * @returns {HTMLElement}
 */
export function getElementFromPasteHtml(html) {
	const div = document.createElement('div')
	div.innerHTML = html
		.replace(/^[^]*<!-- *StartFragment *-->/, '')
		.replace(/<!-- *EndFragment *-->[^]*$/, '')

	return div
}

/**
 * Get all nodes between the two specified, including them. This works equally well if they are at
 * different nesting levels. Descendants of nodes that are already included are not included.
 *
 * For simplicity, consider the results `HTMLElement`s – we have yet to encounter a case where one
 * of the elements in a range is simply an `Element`.
 *
 * @param {HTMLElement} start
 * @param {?HTMLElement} end
 * @param {HTMLElement} rootElement
 * @returns {HTMLElement[] | undefined}
 */
export function getRangeContents(start, end, rootElement) {
	// Fight infinite loops
	if (!end || start.compareDocumentPosition(end) & Node.DOCUMENT_POSITION_PRECEDING) {
		return
	}

	let commonAncestor
	for (let /** @type {HTMLElement | null} */ el = start; el; el = el.parentElement) {
		if (el.contains(end)) {
			commonAncestor = el
			break
		}
	}
	if (!commonAncestor) return

	/*
		Here we should equally account for all cases of the start and end item relative position.

			<ul>         <!-- Say, may start anywhere from here... -->
				<li></li>
				<li>
					<div></div>
				</li>
				<li></li>
			</ul>
			<div></div>  <!-- ...to here. And, may end anywhere from here... -->
			<ul>
				<li></li>
				<li>
					<div></div>
				</li>
				<li></li>  <-- ...to here. -->
			</ul>
	*/
	const rangeContents = [start]

	// The start container could contain the end container and be different from it in the case with
	// adjusted end items.
	if (!start.contains(end)) {
		const treeWalker = new ElementsTreeWalker(rootElement, start)

		while (treeWalker.currentNode.parentNode !== commonAncestor) {
			while (treeWalker.nextSibling()) {
				rangeContents.push(treeWalker.currentNode)
			}
			treeWalker.parentNode()
		}
		treeWalker.nextSibling()
		while (!treeWalker.currentNode.contains(end)) {
			rangeContents.push(treeWalker.currentNode)
			treeWalker.nextSibling()
		}

		// This step fixes some issues with .cd-connectToPreviousItem like wrong margins below the
		// expand note of the comment
		// https://commons.wikimedia.org/w/index.php?title=User_talk:Jack_who_built_the_house/CD_test_page&oldid=678031044#c-Example-2021-10-02T05:14:00.000Z-Example-2021-10-02T05:13:00.000Z
		// if you collapse its thread.
		let parent
		while (
			(parent = end.parentElement) &&
			// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
			parent?.lastChild === end &&
			treeWalker.currentNode.contains(parent)
		) {
			end = parent
		}

		while (treeWalker.currentNode !== end) {
			treeWalker.firstChild()
			while (!treeWalker.currentNode.contains(end)) {
				rangeContents.push(treeWalker.currentNode)
				treeWalker.nextSibling()
			}
		}
		rangeContents.push(end)
	}

	return rangeContents
}

/**
 * Get all text nodes under the root element in the window (not worker) context.
 *
 * @param {Element} rootNode
 * @returns {Text[]}
 * @private
 */
export function getAllTextNodes(rootNode) {
	// eslint-disable-next-line no-one-time-vars/no-one-time-vars
	const treeWalker = document.createNodeIterator(rootNode, NodeFilter.SHOW_TEXT)
	const nodes = []
	let node
	while ((node = /** @type {?Text} */ (treeWalker.nextNode()))) {
		nodes.push(node)
	}

	return nodes
}

/**
 * Check if an anchor is existent on the page (in an element ID or the `name` of an `<a>` element).
 *
 * @param {string} anchor
 * @param {boolean} [isWikilink] The anchor is part of a wikilink string (e.g. [[#test
 *   test]]). If so, we will replace spaces with underlines.
 * @returns {boolean | undefined}
 */
export function isExistentAnchor(anchor, isWikilink = false) {
	if (!anchor) {
		return
	}

	if (isWikilink) {
		anchor = spacesToUnderlines(anchor)
	}
	const escaped = CSS.escape(anchor)

	return Boolean($(`*[id="${escaped}"], a[name="${escaped}"]`).length)
}

/**
 * Merge many jQuery objects into one. Works like {@link https://api.jquery.com/add/ .add()}, but
 * accepts many parameters and is faster. Unlike `.add()`, only accepts jQuery objects though and
 * doesn't reorder elements based on their relative position in the DOM.
 *
 * @param {Array.<JQuery|undefined>} arrayOfJquery jQuery objects. Undefined values will be
 *   omitted.
 * @returns {JQuery} jQuery
 */
export function mergeJquery(...arrayOfJquery) {
	return $($.map(arrayOfJquery.filter(defined), ($object) => $object.get()))
}

/**
 * Get the name of the anchor in the `href` attribute of an anchor element. If anything is not
 * right, returns `null`.
 *
 * @param {HTMLAnchorElement} element
 * @returns {string | undefined}
 */
export function getLinkedAnchor(element) {
	const href = element.getAttribute('href')

	return href?.startsWith('#') ? href.slice(1) : undefined
}

/**
 * The object returned from `extractSignatures()`.
 *
 * @typedef {object} SignatureInWikitext
 * @property {import('./User').default} author The author name.
 * @property {number} index The array index of the signature (not the index of the signature's text
 *   in the code - excuse me the ambiguity here).
 * @property {string} [timestamp] The timestamp of the signature.
 * @property {Date} [date] The timestamp parsed to a Date object.
 * @property {number} startIndex The start index of the signature in the code.
 * @property {number} endIndex The end index of the signature in the code.
 * @property {number} commentStartIndex The start index of the signature's comment in the code.
 * @property {number} [nextCommentStartIndex] The start index of the next signature's comment in the
 *   code. This is temporary and deleted in `extractSignatures()`.
 * @property {string} dirtyCode The whole signature with all the wikitext.
 */

/**
 * @typedef {MakeOptional<
 *   Omit<SignatureInWikitext, 'commentStartIndex' | 'index' | 'date'> & {
 *     nextCommentStartIndex: NonNullable<SignatureInWikitext['nextCommentStartIndex']>
 *   },
 *   'author'
 * >} SignatureInWikitextDraft
 */

/**
 * Extract signatures from wikitext.
 *
 * Only basic signature parsing is performed here; more precise signature text identification is
 * performed in `CommentSource#adjustSignature()`. See also `CommentSource#adjust()`.
 *
 * @param {string} code Code to extract signatures from.
 * @returns {SignatureInWikitext[]}
 */
export function extractSignatures(code) {
	// TODO: Instead of removing only lines containing antipatterns from wikitext, hide entire
	// templates and tags?
	// But keep in mind that this code may still be part of comments.
	// Hide HTML comments, quotes and lines containing antipatterns.
	const adjustedCode = maskDistractingCode(code)
		.replace(
			cd.g.quoteRegexp,
			/** @type {ReplaceCallback<4>} */
			(_, beginning, content, ending) => beginning + ' '.repeat(content.length) + ending,
		)
		.replace(new RegExp(`^.*(?:${cd.g.commentAntipatternsPattern}).*$`, 'mg'), (s) =>
			' '.repeat(s.length),
		)

	const signatureDrafts = extractRegularSignatures(adjustedCode, code)
	const unsigneds = extractUnsigneds(adjustedCode, code, signatureDrafts)
	signatureDrafts.push(...unsigneds)

	// This is for the procedure adding anchors to comments linked from the comment in
	// buildEdit.
	const signatureIndex = adjustedCode.indexOf(cd.g.signCode)
	if (signatureIndex !== -1) {
		// Dummy signature
		signatureDrafts.push({
			author: cd.user,
			startIndex: signatureIndex,
			nextCommentStartIndex: signatureIndex + adjustedCode.slice(signatureIndex).indexOf('\n') + 1,

			// These are not used. Purely for the sake of type checking.
			endIndex: signatureIndex + cd.g.signCode.length,
			dirtyCode: cd.g.signCode,
			timestamp: '',
		})
	}

	if (unsigneds.length || signatureIndex !== -1) {
		signatureDrafts.sort((sig1, sig2) => (sig1.startIndex > sig2.startIndex ? 1 : -1))
	}

	const signatures = /** @type {SignatureInWikitext[]} */ (
		signatureDrafts.filter((sig) => sig.author)
	)
	signatures.forEach((sig, i) => {
		sig.commentStartIndex =
			i === 0 ? 0 : /** @type {number} */ (signatures[i - 1].nextCommentStartIndex)
	})
	signatures.forEach((sig, i) => {
		const { date } = (sig.timestamp && parseTimestamp(sig.timestamp)) || {}
		sig.index = i
		sig.date = date
		delete sig.nextCommentStartIndex
	})

	return signatures
}

/**
 * Extract signatures that don't come from the unsigned templates from wikitext.
 *
 * @param {string} adjustedCode Adjusted page code.
 * @param {string} code Page code.
 * @returns {SignatureInWikitextDraft[]}
 * @private
 */
function extractRegularSignatures(adjustedCode, code) {
	const timestampToolsContent = cd.g.timestampTools.content
	const ending = `(?:\\n*|$)`
	const afterTimestamp = `(?!["»])(?:\\}\\}|</small>)?`

	// Use (?:^|[^=]) to filter out timestamps in a parameter (in quote templates)
	// eslint-disable-next-line no-one-time-vars/no-one-time-vars
	const timestampRegexp = new RegExp(
		`^((.*?(?:^|[^=]))(${timestampToolsContent.regexp.source})${afterTimestamp}).*${ending}`,
		'igm',
	)

	// After capturing the first signature with `.*?` we make another capture (with authorLinkRegexp)
	// to make sure we take the first link to the same author as the author in the last link. 251 is
	// not arbitrary: it's 255 (maximum allowed signature length) minus `'[[u:a'.length` plus
	// `' '.length` (the space before the timestamp).
	// eslint-disable-next-line no-one-time-vars/no-one-time-vars
	const signatureScanLimit = 251
	// eslint-disable-next-line no-one-time-vars/no-one-time-vars
	const signatureRegexp = new RegExp(
		/*
			Captures:
			1 - the whole line with the signature
			2 - text before the timestamp
			3 - text before the first user link
			4 - author name (inside `cd.g.captureUserNamePattern`)
			5 - sometimes, a slash appears here (inside `cd.g.captureUserNamePattern`)
			6 - timestamp
		 */
		`^(((.*?)${cd.g.captureUserNamePattern}.{1,${signatureScanLimit - 1}}?[^=])` +
			`(${timestampToolsContent.regexp.source})${afterTimestamp}.*)${ending}`,
		'im',
	)
	// eslint-disable-next-line no-one-time-vars/no-one-time-vars
	const lastAuthorLinkRegexp = new RegExp(`^.*${cd.g.captureUserNamePattern}`, 'i')
	const authorLinkRegexp = new RegExp(cd.g.captureUserNamePattern, 'ig')

	const signatures = []
	let timestampMatch
	while ((timestampMatch = timestampRegexp.exec(adjustedCode))) {
		// eslint-disable-next-line no-one-time-vars/no-one-time-vars
		const line = timestampMatch[0]
		const lineStartIndex = timestampMatch.index
		const authorTimestampMatch = line.match(signatureRegexp)

		let author
		let timestamp
		let startIndex
		let endIndex
		let nextCommentStartIndex
		let dirtyCode
		if (authorTimestampMatch) {
			// Extract the timestamp data
			const timestampStartIndex = lineStartIndex + authorTimestampMatch[2].length
			// eslint-disable-next-line no-one-time-vars/no-one-time-vars
			const timestampEndIndex = timestampStartIndex + authorTimestampMatch[6].length
			timestamp = removeDirMarks(code.slice(timestampStartIndex, timestampEndIndex))

			// Extract the signature data
			startIndex = lineStartIndex + authorTimestampMatch[3].length
			endIndex = lineStartIndex + authorTimestampMatch[1].length
			dirtyCode = code.slice(startIndex, endIndex)

			nextCommentStartIndex = lineStartIndex + authorTimestampMatch[0].length

			// Find the first link to this author in the preceding text.

			let authorLinkMatch
			authorLinkRegexp.lastIndex = 0
			const commentEndingStartIndex = Math.max(0, timestampStartIndex - lineStartIndex - 255)
			const commentEnding = authorTimestampMatch[0].slice(commentEndingStartIndex)

			const [, lastAuthorLink] = commentEnding.match(lastAuthorLinkRegexp) || []

			// Locically it should always be non-empty. There is an unclear problem with
			// https://az.wikipedia.org/w/index.php?title=Vikipediya:Kənd_meydanı&diff=prev&oldid=7223881,
			// probably having something to do with difference between regular length and byte length.
			if (!lastAuthorLink) continue

			author = userRegistry.get(decodeHtmlEntities(lastAuthorLink))

			// Rectify the author name if needed.
			while ((authorLinkMatch = authorLinkRegexp.exec(commentEnding))) {
				// Slash can be present in authorLinkMatch[2]. It often indicates a link to a page in the
				// author's userspace that is not part of the signature (while some such links are, and we
				// don't want to eliminate those cases).
				if (authorLinkMatch[2]) continue

				if (userRegistry.get(decodeHtmlEntities(authorLinkMatch[1])) === author) {
					startIndex = lineStartIndex + commentEndingStartIndex + authorLinkMatch.index
					dirtyCode = code.slice(startIndex, endIndex)
					break
				}
			}
		} else {
			startIndex = lineStartIndex + timestampMatch[2].length
			endIndex = lineStartIndex + timestampMatch[1].length
			dirtyCode = code.slice(startIndex, endIndex)

			// eslint-disable-next-line no-one-time-vars/no-one-time-vars
			const timestampEndIndex = startIndex + timestampMatch[3].length
			timestamp = removeDirMarks(code.slice(startIndex, timestampEndIndex))

			nextCommentStartIndex = lineStartIndex + timestampMatch[0].length
		}

		signatures.push({ author, timestamp, startIndex, endIndex, dirtyCode, nextCommentStartIndex })
	}

	return signatures
}

/**
 * Extract signatures that come from the unsigned templates from wikitext.
 *
 * @param {string} adjustedCode Adjusted page code.
 * @param {string} code Page code.
 * @param {SignatureInWikitextDraft[]} signatures Existing signatures.
 * @returns {SignatureInWikitextDraft[]}
 * @private
 */
function extractUnsigneds(adjustedCode, code, signatures) {
	if (!cd.g.unsignedTemplatesPattern) {
		return []
	}

	const timestampTools = cd.g.timestampTools.content

	// eslint-disable-next-line no-one-time-vars/no-one-time-vars
	const unsigneds = /** @type {SignatureInWikitextDraft[]} */ ([])
	// eslint-disable-next-line no-one-time-vars/no-one-time-vars
	const unsignedTemplatesRegexp = new RegExp(cd.g.unsignedTemplatesPattern + String.raw`.*\n`, 'g')
	let match
	while ((match = unsignedTemplatesRegexp.exec(adjustedCode))) {
		const [first, second] = [match[2], match.at(3)].map(
			(parameter) => parameter?.replace(/^\s*[12]\s*=\s*/, ''),
		)
		let authorString
		let timestamp
		if (first && timestampTools.noTzRegexp.test(first)) {
			timestamp = first
			authorString = second
		} else if (second && timestampTools.noTzRegexp.test(second)) {
			timestamp = second
			authorString = first
		} else {
			authorString = first
		}

		// Append "(UTC)" to the `timestamp` of templates that allow to omit the timezone. The timezone
		// could be not UTC, but currently the timezone offset is taken from the wiki configuration, so
		// it doesn't have effect.
		if (timestamp && !cd.g.timestampTools.content.regexp.test(timestamp)) {
			timestamp += ' (UTC)'

			// Workaround for "undated" templates. I think (need to recheck) in most cases that signature
			// would qualify as a regular signature, not an unsigned one, just with the timestamp in a
			// template. But when there is no author, we need to fill the author field.
			authorString ??= '<undated>'
		}

		// Double spaces
		timestamp = timestamp?.replace(/ +/g, ' ')

		const startIndex = match.index
		const endIndex = match.index + match[1].length
		const nextCommentStartIndex = match.index + match[0].length

		unsigneds.push({
			// A situation is also possible when we could parse neither the author nor the timestamp. (If
			// we could parse the timestamp, the author becomes `<undated>`). Let's assume that the
			// template still contains a signature and is not a "stray" template and still include it
			// (we'll filter out authorless signatures later anyway, but we need them now to figure out
			// where comments start).
			author: authorString ? userRegistry.get(decodeHtmlEntities(authorString)) : undefined,

			timestamp,
			startIndex,
			endIndex,
			dirtyCode: code.slice(startIndex, endIndex),
			nextCommentStartIndex,
		})

		// `[5 tildes] {{unsigned|...}}` cases. In these cases, both the signature and
		// {{unsigned|...}} are considered signatures and added to the array. We could combine them
		// but that would need corresponding code in Parser.js which could be tricky, so for now we just
		// remove the duplicate. That still allows to reply to the comment.
		const relevantSignatureIndex = signatures.findIndex(
			(sig) => sig.nextCommentStartIndex === nextCommentStartIndex,
		)
		if (relevantSignatureIndex !== -1) {
			signatures.splice(relevantSignatureIndex, 1)
		}
	}

	return unsigneds
}

/**
 * Find the first timestamp related to a comment in the code.
 *
 * @param {string} code
 * @returns {string | undefined}
 */
export function findFirstTimestamp(code) {
	return extractSignatures(code)[0]?.timestamp
}

/**
 * Get the gender that is common for a list of users (`'unknown'` is treated as `'male'`) or
 * `'unknown'` if there is no such.
 *
 * @param {import('./User').default[]} users
 * @returns {string}
 */
export function getCommonGender(users) {
	const genders = users.map((user) => user.getGender())
	let commonGender
	if (genders.every((gender) => gender === 'female')) {
		commonGender = 'female'
	} else if (genders.every((gender) => gender !== 'female')) {
		commonGender = 'male'
	} else {
		commonGender = 'unknown'
	}

	return commonGender
}

/**
 * Provided an end boundary element, make sure the selection doesn't go beyond it.
 *
 * @param {Element} endBoundary
 */
export function limitSelectionAtEndBoundary(endBoundary) {
	const selection = window.getSelection()
	if (selection.containsNode(endBoundary, true)) {
		const { higherNode, higherOffset } = /** @type {HigherNodeAndOffsetInSelection} */ (
			getHigherNodeAndOffsetInSelection(selection)
		)
		selection.setBaseAndExtent(higherNode, higherOffset, endBoundary, 0)
	}
}

/**
 * Combine the section headline, summary text, and, optionally, summary postfix to create an edit
 * summary.
 *
 * @param {object} options
 * @param {string} options.text Summary text. Can be clipped if there is not enough space.
 * @param {string} [options.optionalText] Optional text added to the end of the summary if there is
 *   enough space. Ignored if there is not.
 * @param {string} [options.section] Section name.
 * @param {boolean} [options.addPostfix] Whether to add `cd.g.summaryPostfix` to the summary.
 * @returns {string}
 */
export function buildEditSummary({ text, optionalText, section, addPostfix = true }) {
	let fullText = (section ? `/* ${section} */ ` : '') + text.trim()

	let wasOptionalTextAdded
	if (optionalText) {
		let projectedText = fullText + optionalText

		if (cd.config.transformSummary) {
			projectedText = cd.config.transformSummary(projectedText)
		}

		if (projectedText.length <= cd.g.summaryLengthLimit) {
			fullText = projectedText
			wasOptionalTextAdded = true
		}
	}

	if (!wasOptionalTextAdded) {
		if (cd.config.transformSummary) {
			fullText = cd.config.transformSummary(fullText)
		}

		if (fullText.length > cd.g.summaryLengthLimit) {
			fullText = fullText.slice(0, cd.g.summaryLengthLimit - 1) + '…'
		}
	}

	if (addPostfix) {
		fullText += cd.g.summaryPostfix
	}

	return fullText
}

/**
 * Check if a comment or section is probably editable at all, which means that either the user is
 * probably permitted to edit the page or the item is transcluded (therefore, it may be editable on
 * the source page, even if the user is not permitted to edit the current page).
 *
 * @param {import('./Page').default} sourcePage
 * @returns {boolean}
 */
export function isItemProbablyEditableAtAll(sourcePage) {
	return mw.config.get('wgIsProbablyEditable') || sourcePage !== cd.page
}
