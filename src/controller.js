import AutocompleteManager from './AutocompleteManager'
import BootProcess from './BootProcess'
import Comment from './Comment'
import CommentForm from './CommentForm'
import CommentLayersOptionalBackgroundHighlightingCss from './CommentLayers.optionalBackgroundHighlighting.less?inline'
import CopyLinkDialog from './CopyLinkDialog.vue'
import DtSubscriptions from './DtSubscriptions'
import EventEmitter from './EventEmitter'
import getOoUiCopyLinkDialogClass from './OoUiCopyLinkDialog'
import Thread from './Thread'
import commentFormManager from './commentFormManager'
import commentManager from './commentManager'
import cd from './loader/cd'
import navPanel from './navPanel'
import notifications from './notifications'
import pageRegistry from './pageRegistry'
import sectionManager from './sectionManager'
import CdError from './shared/CdError'
import Parser from './shared/Parser'
import TreeWalker from './shared/TreeWalker'
import {
	defined,
	definedAndNotNull,
	getLastArrayElementOrSelf,
	isElement,
	isHeadingNode,
	isInline,
	sleep, parseWikiUrl } from './shared/utils-general'
import toc from './toc'
import updateChecker from './updateChecker'
import { getUserInfo } from './utils-api'
import { isCmdModifierPressed } from './utils-keyboard'
import { openOoUiWindow } from './utils-oojs'
import { canUseCodex, showVueDialog } from './utils-vue'
import { copyText, isVisible, wrapHtml } from './utils-window'
import workerCode from './worker/worker?worker&inline-string'

/**
 * @typedef {Readonly<{shift: boolean, cmd: boolean}>} ModifierState
 */

/**
 * @typedef {object} EventMap
 * @property {[]} boot
 * @property {[event: MouseEvent | JQuery.MouseMoveEvent | JQuery.MouseOverEvent]} mouseMove
 * @property {[]} resize
 * @property {[event: KeyboardEvent | JQuery.KeyDownEvent]} keyDown
 * @property {[modifiers: ModifierState]} modifierChange
 * @property {[]} viewportMove
 * @property {[]} horizontalScroll
 * @property {[fragment: string]} popState
 * @property {[]} selectionChange
 * @property {[]} mutate
 * @property {[passedData: import('./BootProcess').PassedData]} beforeReboot
 * @property {[]} startReboot
 * @property {[]} reboot
 * @property {[]} desktopNotificationClick
 */

/**
 * Singleton that stores and changes the overall state of the page, initiating boot processes and
 * reacting to events.
 *
 * @augments EventEmitter<EventMap>
 */
class Controller extends EventEmitter {
	/**
	 * @type {JQuery}
	 */
	$root

	/**
	 * @type {HTMLElement}
	 */
	rootElement

	/**
	 * The current (or last available) boot process.
	 *
	 * @type {import('./BootProcess').default}
	 */
	bootProcess

	/** @type {JQuery} */
	$contentColumn = cd.utils.skin$({
		timeless: '#mw-content',
		minerva: '#bodyContent',
		default: '#content',
	})

	/**
	 * @typedef {object} ContentColumnOffsets
	 * @property {number} startMargin The left margin of the content column.
	 * @property {number} start The left offset of the content column.
	 * @property {number} end The right offset of the content column.
	 */

	/**
	 * @type {ContentColumnOffsets | undefined}
	 * @private
	 */
	contentColumnOffsets

	/**
	 * @type {JQuery | undefined}
	 * @private
	 */
	$popupOverlay

	/**
	 * @type {MutationObserver|undefined}
	 * @private
	 */
	mutationObserver

	/**
	 * @type {JQuery|undefined}
	 * @private
	 */
	$addTopicButtons

	/**
	 * @type {JQuery<HTMLLIElement>|undefined}
	 * @private
	 */
	$emulatedAddTopicButton

	/**
	 * @type {import('./Subscriptions').default | undefined}
	 */
	subscriptionsInstance

	/**
	 * @type {mw.DiscussionToolsHeading[]|undefined}
	 * @private
	 */
	dtSubscribableThreads

	/**
	 * @type {HTMLElement | undefined}
	 * @private
	 */
	notificationArea

	/**
	 * @type {HTMLElement | undefined}
	 * @private
	 */
	tocButton

	/**
	 * @type {HTMLElement | undefined}
	 * @private
	 */
	stickyHeader

	/**
	 * @type {HTMLElement | undefined}
	 * @private
	 */
	tocContent

	/**
	 * @type {{
	 *   closedDiscussions?: HTMLElement[];
	 *   areThereOutdents?: boolean;
	 *   floatingElements?: HTMLElement[];
	 *   tsSelectorsFloating?: string[];
	 *   tsSelectorsHidden?: string[];
	 *   areThereLtrRtlMixes?: boolean;
	 *   longPage?: boolean;
	 * }}
	 * @private
	 */
	content = {}

	/**
	 * @type {{
	 *   offset?: number | undefined;
	 *   element?: Element | undefined;
	 *   elementTop?: number | undefined;
	 *   touchesBottom?: boolean;
	 *   offsetBottom?: number | undefined;
	 *   tocHeight?: number | undefined;
	 * }}
	 */
	scrollData = {}

	autoScrolling = false

	isUpdateThreadLinesHandlerAttached = false

	lastScrollX = 0

	originalPageTitle = document.title

	/** @type {number | undefined} */
	lastCheckedRevisionId

	addedCommentCount = 0

	areRelevantCommentsAdded = false

	/** @type {string[] | undefined} */
	relevantAddedCommentIds

	/** @type {import('./updateChecker').CommentWorkerMatched[]} */
	commentsNotifiedAbout = []

	/**
	 * @type {boolean}
	 */
	isObstructingElementHoveredCached = false

	/**
	 * @type {number | undefined}
	 * @private
	 */
	bodyScrollPaddingTop

	/** @type {Worker | undefined} */
	worker

	/**
	 * @type {{
	 *   [key: string]: (event: JQuery.Event) => void;
	 * }}
	 * @private
	 */
	beforeUnloadHandlers = {}

	/** @type {CSSStyleSheet | undefined} */
	commentLayersOptionalBackgroundHighlightingCss

	/**
	 * @type {ModifierState}
	 * @private
	 */
	modifiers = { shift: false, cmd: false }

	/**
	 * Set up the boot manager for use in the current boot process. (Executed at every page load.)
	 *
	 * If the content root element (`#mw-content-text` or its `.mw-parser-output`) is momentarily
	 * missing from the DOM, this waits and re-queries once before giving up, since such absence is
	 * usually transient.
	 *
	 * @param {string} [pageHtml] HTML to update the page with.
	 */
	async setup(pageHtml) {
		// RevisionSlider replaces the #mw-content-text element.
		if (!cd.loader.$content.get(0)?.parentNode) {
			cd.loader.$content = $('#mw-content-text')
		}

		if (pageHtml) {
			const div = document.createElement('div')
			div.innerHTML = pageHtml
			this.rootElement = /** @type {HTMLElement} */ (div.firstElementChild)
			this.$root = $(this.rootElement)
		} else {
			this.setRootFromContent()

			// #mw-content-text (or its .mw-parser-output) can be momentarily missing from the DOM - e.g.
			// removed or swapped out by another script or an extension, or during a RevisionSlider
			// transition. The absence is usually transient, so wait and re-query once before giving up
			// below.
			if (!this.$root.length) {
				await sleep(500)
				cd.loader.$content = $('#mw-content-text')
				this.setRootFromContent()
			}
		}

		// If a valid root element still can't be found, there is nothing to root the script to. Abort
		// the boot process cleanly instead of proceeding with an undefined root element, which would
		// otherwise throw an unclear error deep in parsing (this.parser.init()) and leave
		// already-registered deferred handlers (such as commentManager's handler of the start of a
		// visit) to crash later on `$root[0]` being undefined. The DOM/jQuery types claim rootElement is always an
		// HTMLElement, but at runtime it can be undefined here, so treat it as untrusted.
		if (!(this.rootElement instanceof HTMLElement)) {
			throw new CdError({ code: 'noRootElement' })
		}

		// Add the class immediately, not at the end of the boot process, to prevent the issue when any
		// unexpected error prevents this from being executed. Then, when
		// this.handleWikipageContentHookFirings() is called with #mw-content-text element for some
		// reason, the page can go into an infinite rebooting loop.
		this.$root.addClass('cd-parse-started')

		this.setupBackgroundHighlightingCss()
	}

	/**
	 * Set {@link Controller#$root} and {@link Controller#rootElement} from the current
	 * `cd.loader.$content` (the `#mw-content-text` element).
	 *
	 * @private
	 */
	setRootFromContent() {
		// There can be more than one .mw-parser-output child, e.g. on talk pages of IP editors.
		this.$root = cd.loader.$content.children('.mw-parser-output').first()

		// 404 pages
		if (!this.$root.length) {
			this.$root = cd.loader.$content
		}

		this.rootElement = this.$root[0]
	}

	/**
	 * Set up the optional background highlighting CSS and attach a settings listener to update it.
	 *
	 * @private
	 */
	setupBackgroundHighlightingCss() {
		if (!this.commentLayersOptionalBackgroundHighlightingCss) {
			this.commentLayersOptionalBackgroundHighlightingCss = mw.util.addCSS(
				CommentLayersOptionalBackgroundHighlightingCss,
			)
			cd.settings.on('set', this.updateBackgroundHighlightingCss)
		}
		this.updateBackgroundHighlightingCss()
	}

	/**
	 * Update the background highlighting CSS based on the current setting.
	 *
	 * @private
	 */
	updateBackgroundHighlightingCss = () => {
		if (this.commentLayersOptionalBackgroundHighlightingCss) {
			this.commentLayersOptionalBackgroundHighlightingCss.disabled = !cd.settings.get(
				'useBackgroundHighlighting',
			)
		}
	}

	/**
	 * Get the content root element (`.mw-parser-output` or `#mw-content-text`). Supposed to be used
	 * via {@link convenientDiscussions.api.getRootElement}; inside the script, direct reference to
	 * {@link Controller#rootElement} is practiced.
	 *
	 * @returns {Element}
	 */
	getRootElement() {
		return this.rootElement
	}

	/**
	 * Get the offset data related to `.$contentColumn`.
	 *
	 * @param {boolean} [bypassCache] Whether to bypass cache.
	 * @returns {ContentColumnOffsets}
	 */
	getContentColumnOffsets(bypassCache = false) {
		if (!this.contentColumnOffsets || bypassCache) {
			let startMargin = Math.max(
				Number.parseFloat(
					this.$contentColumn.css(
						cd.g.contentDirection === 'ltr' ? 'padding-left' : 'padding-right',
					),
				),
				cd.g.contentFontSize,
			)

			// The content column in Timeless has no _borders_ as such, so it's wrong to penetrate the
			// surrounding area from the design point of view.
			if (cd.g.skin === 'timeless') {
				startMargin--
			}

			const left = /** @type {JQuery.Coordinates} */ (this.$contentColumn.offset()).left
			const width = /** @type {number} */ (this.$contentColumn.outerWidth())
			this.contentColumnOffsets = {
				startMargin,
				start: cd.g.contentDirection === 'ltr' ? left : left + width,
				end: cd.g.contentDirection === 'ltr' ? left + width : left,
			}
		}

		return this.contentColumnOffsets
	}

	/**
	 * Reset the cached content column offsets so they are recalculated on the next access.
	 */
	resetContentColumnOffsets() {
		delete this.contentColumnOffsets
	}

	/**
	 * Get the popup overlay used for OOUI components.
	 *
	 * @returns {JQuery}
	 */
	getPopupOverlay() {
		this.$popupOverlay ??= $('<div>').addClass('cd-popupOverlay').appendTo(document.body)

		return this.$popupOverlay
	}

	/**
	 * Save the scroll position relative to the first element in the viewport looking from the top of
	 * the page.
	 *
	 * @param {boolean | undefined} [switchToAbsolute] If this value is `true` or `false` and the
	 *   viewport is above the bottom of the table of contents, then use
	 *   {@link Controller#saveScrollPosition} (this allows for better precision).
	 * @param {import('./BootProcess').ScrollData} [scrollData] Data about the page's Y offset to
	 *   avoid reflow.
	 */
	saveRelativeScrollPosition(switchToAbsolute, { scrollY = window.scrollY, offsetBottom } = {}) {
		// The viewport has the TOC bottom or is above it.
		if (
			switchToAbsolute !== undefined &&
			!toc.isInSidebar() &&
			toc.isPresent() &&
			scrollY < /** @type {number} */ (toc.getBottomOffset())
		) {
			this.saveScrollPosition(switchToAbsolute)
		} else {
			this.scrollData.element = undefined
			this.scrollData.elementTop = undefined
			this.scrollData.touchesBottom = false
			this.scrollData.offsetBottom =
				offsetBottom ?? document.documentElement.scrollHeight - (scrollY + window.innerHeight)

			// How far is the bottom of the viewport from the bottom of the page. The number 100 is to
			// capture various episodes of shifting the content down by scripts running on the page (like
			// HotCat that may add an empty category list).
			if (this.scrollData.offsetBottom < 100) {
				this.scrollData.touchesBottom = true
			} else if (
				scrollY !== 0 &&
				this.rootElement.getBoundingClientRect().top <= this.getBodyScrollPaddingTop()
			) {
				const treeWalker = new TreeWalker(
					this.rootElement,
					/** @type {(node: NodeLike) => node is Element} */ (
						// className may be SVGAnimatedString for SVG elements, e.g. https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_page#c-JWBTH-20241208085100-Test_charts
						(node) =>
							isElement(node) &&
							typeof node.className === 'string' &&
							!node.className.startsWith('ext-discussiontools')
					),
					true,
					this.rootElement.firstElementChild || undefined,
				)
				while (true) {
					const el = treeWalker.currentNode

					if (!isInline(el) && !this.getFloatingElements().includes(el)) {
						const rect = el.getBoundingClientRect()

						// By default, in a conversation between two people, replies are nested and there is no
						// way to isolate the parent comment from the child, which would be desirable to find a
						// good reference element. To work around this, we resort to this line, which stops the
						// search at the first element fully below the viewport top (if there is a reference
						// element already). Its shortcoming is that if 1) the only element we met with its
						// bottom below the viewport top is too large to be used as a reference, 2) the first
						// element small enough has its top below the viewport (i.e., there is a gap between it
						// and the previous element that has the viewport top right in the middle) - we end up
						// without a convenient reference element. To compensate for this, we use an offset of
						// cd.g.contentFontSize (we're unlikely to see a bigger gap between elements).
						if (
							rect.top > this.getBodyScrollPaddingTop() + cd.g.contentFontSize &&
							this.scrollData.element &&
							!isHeadingNode(el)
						) {
							break
						}

						if (rect.height !== 0 && rect.bottom >= this.getBodyScrollPaddingTop()) {
							this.scrollData.element = el
							this.scrollData.elementTop = rect.top
							if (treeWalker.firstChild()) {
								continue
							} else {
								break
							}
						}
					}
					if (!treeWalker.nextSibling()) break
				}
			}
		}
	}

	/**
	 * Restore the scroll position saved in {@link Controller#saveRelativeScrollPosition}.
	 *
	 * @param {boolean} [switchToAbsolute] Restore the absolute position using
	 *   {@link Controller#restoreScrollPosition} if
	 *   {@link Controller#saveScrollPosition} was previously used for saving the position.
	 */
	restoreRelativeScrollPosition(switchToAbsolute = false) {
		if (switchToAbsolute && this.scrollData.offset !== undefined) {
			this.restoreScrollPosition()
		} else if (this.scrollData.touchesBottom && window.scrollY !== 0) {
			window.scrollTo(
				0,
				document.documentElement.scrollHeight -
					window.innerHeight -
					/** @type {number} */ (this.scrollData.offsetBottom),
			)
		} else if (this.scrollData.element) {
			if (isVisible(this.scrollData.element, this.rootElement)) {
				const rect = this.scrollData.element.getBoundingClientRect()
				window.scrollTo(
					0,
					window.scrollY + rect.top - /** @type {number} */ (this.scrollData.elementTop),
				)
			} else {
				// In a collapsed thread?
				const closestHidden = /** @type {HTMLElement | undefined} */ (
					this.scrollData.element.closest('[hidden]')
				)
				if (closestHidden) {
					commentManager
						.getAll()
						.map((comment) => comment.thread)
						.filter(defined)
						.filter((thread) => thread.isCollapsed())
						.find((thread) =>
							/** @type {HTMLElement[]} */ (thread.collapsedRange).includes(closestHidden),
						)
						?.$expandNote?.cdScrollTo('top', false)
				}
			}
		}
	}

	/**
	 * _For internal use._ Replace the element used for restoring saved relative scroll position with
	 * a new element if it coincides with the provided element.
	 *
	 * @param {Element} element
	 * @param {Element} newElement
	 */
	replaceScrollAnchorElement(element, newElement) {
		if (this.scrollData.element && element === this.scrollData.element) {
			this.scrollData.element = newElement
		}
	}

	/**
	 * Save the scroll position to restore it later with
	 * {@link Controller#restoreScrollPosition}.
	 *
	 * @param {boolean} [saveTocHeight] `false` is used for more fine control of scroll behavior
	 *   when visits are loaded after a page reboot.
	 */
	saveScrollPosition(saveTocHeight = true) {
		this.scrollData.offset = window.scrollY
		this.scrollData.tocHeight =
			(saveTocHeight || this.scrollData.tocHeight) &&
			!toc.isInSidebar() &&
			toc.isPresent() &&
			!toc.isFloating() &&
			window.scrollY !== 0 &&
			// There is some content below the TOC in the viewport.
			/** @type {number} */ (toc.getBottomOffset()) < window.scrollY + window.innerHeight
				? toc.$element.outerHeight()
				: undefined
	}

	/**
	 * Restore the scroll position saved in {@link Controller#saveScrollPosition}.
	 *
	 * @param {boolean} [resetTocHeight] `false` is used for more fine control of scroll behavior
	 *   after page reboots.
	 */
	restoreScrollPosition(resetTocHeight = true) {
		if (this.scrollData.offset === undefined) return

		if (this.scrollData.tocHeight) {
			const $elementTyped = /** @type {JQuery} */ (toc.$element)
			this.scrollData.offset += ($elementTyped.outerHeight() || 0) - this.scrollData.tocHeight
		}
		window.scrollTo(0, this.scrollData.offset)

		this.scrollData.offset = undefined
		if (resetTocHeight) {
			this.scrollData.tocHeight = undefined
		}
	}

	/**
	 * Find closed discussions on the page.
	 *
	 * @returns {HTMLElement[]}
	 */
	getClosedDiscussions() {
		this.content.closedDiscussions ??= this.$root
			.find(cd.g.closedDiscussionClasses.map((name) => `.${name}`).join(', '))
			.get()

		return this.content.closedDiscussions
	}

	/**
	 * Check whether there is at least one outdent template on the page. (If there is no, we don't
	 * need to run many expensive operations.)
	 *
	 * @returns {boolean}
	 */
	areThereOutdents = () => {
		this.content.areThereOutdents ??= Boolean(this.$root.find('.' + cd.config.outdentClass).length)

		return this.content.areThereOutdents
	}

	/**
	 * Find floating elements on the page.
	 *
	 * @returns {Element[]}
	 */
	getFloatingElements() {
		if (!this.content.floatingElements) {
			// Describe all floating elements on the page in order to calculate the correct border
			// (temporarily setting `overflow: hidden`) for all comments they intersect with.
			// eslint-disable-next-line no-one-time-vars/no-one-time-vars
			const floatingElementSelector = [
				'.cd-floating',
				'.tleft',
				'.floatright',
				'.floatleft',
				'.mw-halign-right',
				'.mw-halign-left',
				'*[style*="float:right"]',
				'*[style*="float: right"]',
				'*[style*="float:left"]',
				'*[style*="float: left"]',
				'figure[typeof~="mw:File/Thumb"]',
				'figure[typeof~="mw:File/Frame"]',
				...this.getTsFloatingElementSelectors(),
			].join(', ')

			// Can't use jQuery here anyway, as .find() doesn't take into account ancestor elements, such
			// as .mw-parser-output, in selectors. Remove all known elements that never intersect comments
			// from the collection.
			this.content.floatingElements = /** @type {HTMLElement[]} */ (
				[...this.rootElement.querySelectorAll(floatingElementSelector)].filter(
					(el) => !el.classList.contains('cd-ignoreFloating'),
				)
			)
		}

		return this.content.floatingElements
	}

	/**
	 * Reset the cached floating elements so they are recalculated on the next access.
	 */
	resetFloatingElements() {
		delete this.content.floatingElements
	}

	/**
	 * Find floating and hidden (`display: none`) elements on the page.
	 *
	 * @returns {Element[]}
	 */
	getHiddenElements() {
		if (!this.hiddenElements) {
			const hiddenElementSelector = this.getTsHiddenElementSelectors().join(', ')
			this.hiddenElements = hiddenElementSelector
				? [...this.rootElement.querySelectorAll(hiddenElementSelector)]
				: []
		}

		return this.hiddenElements
	}

	/**
	 * Get the selectors for floating elements mentioned in the TemplateStyles tags on the page.
	 *
	 * @returns {string[]}
	 * @private
	 */
	getTsFloatingElementSelectors() {
		if (!this.content.tsSelectorsFloating) {
			this.extractTemplateStylesSelectors()
		}

		return /** @type {string[]} */ (this.content.tsSelectorsFloating)
	}

	/**
	 * Get the selectors for hidden elements mentioned in the TemplateStyles tags on the page.
	 *
	 * @returns {string[]}
	 * @private
	 */
	getTsHiddenElementSelectors() {
		if (!this.content.tsSelectorsHidden) {
			this.extractTemplateStylesSelectors()
		}

		return /** @type {string[]} */ (this.content.tsSelectorsHidden)
	}

	/**
	 * Extract and memorize the classes mentioned in the TemplateStyles tags on the page.
	 *
	 * @private
	 */
	extractTemplateStylesSelectors() {
		const floating = /** @type {string[]} */ ([])
		const hidden = /** @type {string[]} */ ([])
		const extractSelectors = (/** @type {CSSRule} */ rule) => {
			if (rule instanceof CSSStyleRule) {
				const style = rule.style
				if (style.float === 'left' || style.float === 'right') {
					floating.push(rule.selectorText)
				}
				if (style.display === 'none') {
					hidden.push(rule.selectorText)
				}
			} else if (rule instanceof CSSMediaRule) {
				;[...rule.cssRules].forEach(extractSelectors)
			}
		}
		;[...document.styleSheets]
			.filter((sheet) => sheet.href?.includes('site.styles'))
			.forEach((el) => {
				try {
					;[...el.cssRules].forEach(extractSelectors)
				} catch {
					// CSS rules on other domains can be inaccessible
				}
			})
		;[...this.rootElement.querySelectorAll('style')].forEach((el) => {
			;[...(el.sheet?.cssRules || [])].forEach(extractSelectors)
		})

		this.content.tsSelectorsFloating = floating
		this.content.tsSelectorsHidden = hidden
	}

	/**
	 * Check whether there is "LTR inside RTL" or "RTL inside LTR" nesting on the page.
	 *
	 * @returns {boolean}
	 */
	areThereLtrRtlMixes() {
		this.content.areThereLtrRtlMixes ??= Boolean(
			document.querySelector('.mw-content-ltr .mw-content-rtl, .mw-content-rtl .mw-content-ltr'),
		)

		return this.content.areThereLtrRtlMixes
	}

	/**
	 * _For internal use._ Handle a mouse move event (including `mousemove` and `mouseover`).
	 *
	 * @param {MouseEvent | JQuery.MouseMoveEvent | JQuery.MouseOverEvent} event
	 */
	handleMouseMove(event) {
		if (
			cd.settings.get('commentDisplay') !== 'compact' ||
			this.mouseMoveBlocked ||
			this.isAutoScrolling() ||
			cd.loader.isPageOverlayOn()
		)
			return

		// Don't throttle. Without throttling, performance is generally OK, while the "frame rate" is
		// about 50 (so, the reaction time is about 20ms). Lower values would be less comfortable.
		this.emit('mouseMove', event)
	}

	/**
	 * _For internal use._ Are there elements obstructing the content area, like popups or windows.
	 *
	 * @returns {boolean}
	 */
	isObstructingElementHovered() {
		if (this.notificationArea === undefined) {
			this.notificationArea = $('.mw-notification-area')[0]
			this.tocButton = $('#vector-page-titlebar-toc')[0]
			this.stickyHeader = $('#vector-sticky-header')[0]
			this.tocContent = $('.vector-dropdown-content')[0]
		}

		OO.ui.throttle(() => {
			// We just list everything we know that can stand between the user and the content area where
			// comments reside. This is a very ugly method I resorted to because I honestly don't know the
			// alternatives. We can't put any element out there to check :hover on it because the
			// absence of such an element for comments is the reason why we need to check for obstructing
			// elements in the first place. On the other hand, if this incorrectly returns `false`, this
			// doesn't really affect anything important. It's just for better visual effects. Use vanilla
			// JS where possible.
			this.isObstructingElementHoveredCached = Boolean(
				[
					...(this.notificationArea?.querySelectorAll('.mw-notification') || []),
					AutocompleteManager.getActiveMenu(),
					navPanel.$element?.[0],
					...document.body.querySelectorAll('.oo-ui-popupWidget:not(.oo-ui-element-hidden)'),
					$(document.body).children('dialog')[0],
					this.stickyHeader,
					sectionManager
						.getAll()
						.map((section) => section.actions.moreMenuSelect?.getMenu())
						.find((menu) => menu?.isVisible())?.$element[0],
					this.tocButton,
					this.tocContent,
				]
					.filter(definedAndNotNull)
					.some((el) => el.matches(':hover')) ||
				// WikiEditor dialog
				$(document.body).children('.ui-dialog').not('[style*="display: none"]').length,
			)
		}, 100)()

		return this.isObstructingElementHoveredCached
	}

	/**
	 * Handles the window `resize` event as well as `orientationchange`.
	 *
	 * @private
	 */
	handleWindowResize = async () => {
		// sleep(), because it seems like sometimes it doesn't have time to update.
		await sleep(cd.g.skin === 'vector-2022' ? 100 : 0)

		this.resetContentColumnOffsets()
		this.emit('resize')
		this.handleViewportMove()
	}

	/**
	 * Handles `keydown` event on the document.
	 *
	 * @param {KeyboardEvent | JQuery.KeyDownEvent} event
	 * @private
	 */
	handleGlobalKeyDown = (event) => {
		this.updateModifiers(event)

		// CodeMirror events duplicate textarea events, so ignore them
		if (cd.loader.isPageOverlayOn() || event.target.classList?.contains('cm-content')) return

		this.emit('keyDown', event)
	}

	/**
	 * Handles `keyup` event on the document.
	 *
	 * @param {KeyboardEvent | JQuery.KeyUpEvent} event
	 * @private
	 */
	handleGlobalKeyUp = (event) => {
		this.updateModifiers(event)
	}

	/**
	 * Handles window `blur` event to reset modifier key state.
	 *
	 * @private
	 */
	handleWindowBlur = () => {
		this.updateModifiers()
	}

	/**
	 * @param {KeyboardEvent | JQuery.KeyboardEventBase} [event]
	 * @private
	 */
	updateModifiers(event) {
		const shift = event?.shiftKey ?? false
		const cmd = event ? isCmdModifierPressed(event) : false
		if (shift === this.modifiers.shift && cmd === this.modifiers.cmd) return

		this.modifiers = { shift, cmd }
		this.emit('modifierChange', this.modifiers)
	}

	/**
	 * _For internal use._ Handle a document's `scroll` event: Register read comments, update the
	 * navigation panel's first unread button, and update the current section block. Trigger the
	 * `horizontalscroll` event.
	 */
	handleViewportMove = () => {
		// Scroll will be handled when the autoscroll is finished by means of the initiator of the
		// autoscroll.
		if (this.isAutoScrolling()) return

		this.mouseMoveBlocked = true
		this.throttledActuallyHandleViewportMove()

		if (window.scrollX !== this.lastScrollX) {
			$(document).trigger('horizontalscroll.cd')
		}
		this.lastScrollX = window.scrollX
	}

	/**
	 * Actually handle a `viewportMove` event.
	 *
	 * @private
	 */
	actuallyHandleViewportMove = () => {
		this.mouseMoveBlocked = false
		if (this.isAutoScrolling()) return

		this.emit('viewportMove')
	}

	/**
	 * Handle a `horizontalscroll` event, triggered from {@link Controller#handleViewportMove}.
	 *
	 * @private
	 */
	handleHorizontalScroll = () => {
		this.emit('horizontalScroll')
	}

	/**
	 * Handle a `popstate` event, including clicks on links pointing to comment anchors.
	 *
	 * @private
	 */
	handlePopState = () => {
		// Use `popstate`, not `hashchange`, because we need to handle cases when the user clicks a link
		// with the same fragment as is in the URL.
		try {
			const fragment = decodeURIComponent(location.hash.slice(1))
			this.emit('popState', fragment)
		} catch (error) {
			cd.debug.logError(error)
		}

		// Make sure the title has no incorrect new comment count when the user presses the "Back"
		// button after an (internal) page reboot.
		this.updatePageTitle()
	}

	/**
	 * Handle a `selectionchange` event.
	 *
	 * @private
	 */
	handleSelectionChange = () => {
		this.emit('selectionChange')
	}

	/**
	 * Handle page (content area) mutations.
	 *
	 * @private
	 */
	handlePageMutate = () => {
		if (cd.loader.isBooting()) return

		this.animationFrameRequestedToHandlePageMutate = false
		this.emit('mutate')

		// Could also run this.handleViewportMove() here, but not sure, as it would double the execution
		// time with rare effect.
	}

	/**
	 * Handle a click on an "Add topic" button excluding those added by the script.
	 *
	 * @param {JQuery.TriggeredEvent} event
	 * @private
	 */
	handleAddTopicButtonClick = (event) => {
		if (event.ctrlKey || event.shiftKey || event.metaKey) return

		// Prevent running handlers attached to content or document elements (like DT's).
		event.stopPropagation()

		const $button = $(/** @type {EventTarget} */ (event.currentTarget))
		let preloadConfig
		let newTopicOnTop = false
		if ($button.is('a')) {
			const { searchParams } = new URL(/** @type {HTMLAnchorElement} */ ($button[0]).href)
			preloadConfig = {
				editIntro: getLastArrayElementOrSelf(searchParams.getAll('editintro')),
				commentTemplate: getLastArrayElementOrSelf(searchParams.getAll('preload')),
				headline: getLastArrayElementOrSelf(searchParams.getAll('preloadtitle')),
				params: searchParams.getAll('preloadparams[]'),
				summary: getLastArrayElementOrSelf(searchParams.getAll('summary'))?.replace(
					/^.+?\*\/ */,
					'',
				),
				noHeadline: Boolean(getLastArrayElementOrSelf(searchParams.getAll('nosummary'))),
				omitSignature: Boolean(searchParams.get('cdomitsignature')),
			}
			newTopicOnTop = getLastArrayElementOrSelf(searchParams.getAll('section')) === '0'
		} else {
			// <input>
			const $form = $button.closest('form')
			preloadConfig = {
				editIntro: $form.find('input[name="editintro"]').val(),
				commentTemplate: $form.find('input[name="preload"]').val(),
				headline: $form.find('input[name="preloadtitle"]').val(),
				params: $form
					.find('input[name="preloadparams[]"]')
					.get()
					.map((el) => /** @type {HTMLInputElement} */ (el).value),
				summary: $form.find('input[name="summary"]').val(),
				noHeadline: Boolean($form.find('input[name="nosummary"]').val()),
				omitSignature: false,
			}
		}

		event.preventDefault()
		cd.page.addSection(undefined, undefined, preloadConfig, newTopicOnTop)
	}

	throttledHandleSelectionChange = OO.ui.throttle(this.handleSelectionChange, 200)

	throttledHandlePageMutate = () => {
		if (!this.animationFrameRequestedToHandlePageMutate)
			requestAnimationFrame(this.handlePageMutate)
		this.animationFrameRequestedToHandlePageMutate = true
	}

	animationFrameRequestedToHandlePageMutate = false

	// Throttle handling scroll to run not more than once in 300ms. Wait before running, otherwise
	// comments may be registered as read after a press of Page Down/Page Up. One scroll in Chrome,
	// Firefox with Page Up/Page Down takes a little less than 200ms, but 200ms proved to benot
	// enough, so we try 300ms.
	throttledActuallyHandleViewportMove = OO.ui.throttle(this.actuallyHandleViewportMove, 300)

	/**
	 * _For internal use._ Add event listeners to `window`, `document`, hooks.
	 */
	addEventListeners() {
		// The `mouseover` event allows to capture the state when the cursor is not moving but ends up
		// above a comment but not above any comment parts (for example, as a result of scrolling).
		// The benefit may be low compared to the performance cost, but it's unexpected when the user
		// scrolls a comment and it suddenly stops being highlighted because the cursor is between
		// neighboring <p>s.
		// `dragover` stands in for `mousemove` during a drag, so that the menu with the Reply button,
		// a drop target, appears.
		$(document).on('mousemove.cd mouseover.cd dragover.cd', (event) => {
			this.handleMouseMove(/** @type {JQuery.MouseMoveEvent | JQuery.MouseOverEvent} */ (event))
		})

		// We need the `visibilitychange` event because many things may move while the document is
		// hidden, and movements are not processed when the document is hidden.
		$(document)
			.on('scroll.cd visibilitychange.cd', this.handleViewportMove)
			.on('horizontalscroll.cd visibilitychange.cd', this.handleHorizontalScroll)
			.on('selectionchange.cd', this.throttledHandleSelectionChange)

		$(window)
			.on('resize.cd orientationchange.cd', this.handleWindowResize)
			.on('popstate.cd', this.handlePopState)

		// Should be above mw.hook('wikipage.content').fire so that it runs for the whole page content
		// as opposed to $('.cd-comment-author-wrapper').
		mw.hook('wikipage.content').add(this.connectToCommentLinks, this.highlightMentions)
		mw.hook('convenientDiscussions.previewReady').add(this.connectToCommentLinks)

		// Mutation observer doesn't follow all possible comment position changes (e.g., initiated with
		// adding new CSS or changes in the DOM outside of the observed area) unfortunately.
		setInterval(this.handlePageMutate, 1500)

		if (cd.page.isCommentable()) {
			$(document).on('keydown.cd', this.handleGlobalKeyDown).on('keyup', this.handleGlobalKeyUp)
			$(window).on('blur.cd', this.handleWindowBlur)
		}

		mw.hook('wikipage.content').add(this.handleWikipageContentHookFirings.bind(this))

		updateChecker
			.on('check', (revisionId) => {
				this.lastCheckedRevisionId = revisionId
			})
			.on('commentsUpdate', this.updateAddedComments)

		Thread.on('toggle', this.handleViewportMove)
	}

	/**
	 * Bind a click handler to comment links to make them work as in-script comment links.
	 *
	 * This method exists in addition to {@link Controller#handlePopState}. It's preferable to
	 * have click events handled by this method instead of `.handlePopState()` because that method, if
	 * encounters `cdTargetComment` in the history state, doesn't scroll to the comment which is a
	 * wrong behavior when the user clicks a link.
	 *
	 * @param {JQuery} $content
	 */
	connectToCommentLinks = ($content) => {
		if (!$content.is('#mw-content-text, #mw-content-subtitle, .cd-commentForm-previewArea')) return

		const goToCommentUrl = mw.util.getUrl('Special:GoToComment/')
		const extractCommentId = (/** @type {HTMLElement} */ el) => {
			const href = /** @type {string} */ ($(el).attr('href'))
			if (href.startsWith('#')) {
				return href.slice(1)
			}
			if (href.startsWith(goToCommentUrl)) {
				return href.replace(mw.util.escapeRegExp(goToCommentUrl), '#').slice(1)
			}

			// Absolute URL (external link to this page): return just the fragment
			return href.slice(href.indexOf('#') + 1)
		}
		$content
			.find(`a[href^="#"], a[href^="${goToCommentUrl}"], a.external[href*="#"]`)
			.filter((_, el) => {
				if (el.classList.contains('cd-clickHandled')) return false
				const href = /** @type {string} */ ($(el).attr('href'))
				if (!href.startsWith('#') && !href.startsWith(goToCommentUrl)) {
					// External link: only handle if it points to the current page
					const target = parseWikiUrl(href)
					if (target?.hostname !== cd.g.serverName || pageRegistry.get(target.pageName) !== cd.page) {
						return false
					}
				}

				return Boolean(commentManager.getByAnyId(extractCommentId(el), true))
			})
			.on('click', function onCommentLinkClick(event) {
				event.preventDefault()
				commentManager.getByAnyId(extractCommentId(this), true)?.scrollTo({
					expandThreads: true,
					pushState: true,
				})
			})
	}

	/**
	 * Highlight mentions of the current user.
	 *
	 * @param {JQuery} $content
	 * @private
	 */
	highlightMentions = ($content) => {
		if (!$content.is('#mw-content-text, .cd-comment-part')) return

		const currentUserName = cd.user.getName()
		const excludeSelector = [
			cd.settings.get('commentDisplay') === 'compact' ? 'cd-signature' : 'cd-comment-author',
		]
			.concat(cd.config.noSignatureClasses)
			.map((name) => `.${name}`)
			.join(', ')
		$content
			.find(
				$content.hasClass('cd-comment-part')
					? `a[title$=":${currentUserName}"], a[title*=":${currentUserName} ("]`
					: `.cd-comment-part a[title$=":${currentUserName}"], .cd-comment-part a[title*=":${currentUserName} ("]`,
			)
			.filter(function filterMentions() {
				return (
					cd.g.userLinkRegexp.test(this.title) &&
					!this.closest(excludeSelector) &&
					Parser.processLink(this)?.userName === cd.user.getName()
				)
			})
			.each((_, link) => {
				link.classList.add('cd-currentUserLink')
			})
	}

	/**
	 * _For internal use._ Update the page's HTML and certain configuration values.
	 *
	 * @param {import('./utils-api').ApiResponseParseContent} parseData
	 */
	updatePageContents(parseData) {
		cd.loader.$content.children('.mw-parser-output').first().replaceWith(this.$root)

		// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
		mw.util.clearSubtitle?.()
		// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
		mw.util.addSubtitle?.(parseData.subtitle)

		if ($('#catlinks').length) {
			const $categories = $(parseData.categorieshtml)
			mw.hook('wikipage.categories').fire($categories)
			$('#catlinks').replaceWith($categories)
		}

		mw.config.set({
			wgRevisionId: parseData.revid,
			wgCurRevisionId: parseData.revid,
		})
	}

	/**
	 * Reset the controller data and state. (Executed between page loads.)
	 */
	reset() {
		this.cleanUpUrlAndDom()
		this.mutationObserver?.disconnect()
		commentManager.reset()
		sectionManager.reset()
		CommentForm.unregisterOnTarget(cd.page, 'addSection')
		this.$emulatedAddTopicButton?.remove()
		delete this.$addTopicButtons
		this.content = {}
		this.addedCommentCount = 0
		this.areRelevantCommentsAdded = false
		this.relevantAddedCommentIds = undefined
		delete this.dtSubscribableThreads
		this.updatePageTitle()
	}

	/**
	 * Set the page title to use as a base for possible transformations (like adding "Replying on"
	 * when there is a reply form and "(1)" when there is 1 new comment).
	 */
	resetPageTitle() {
		this.originalPageTitle = cd.mws('pagetitle', cd.page.name)
		document.title = this.originalPageTitle
	}

	/**
	 * _For internal use._ Update the page title to show:
	 * - What state the page is in according to the user's action (replying, editing, starting a
	 *   section or subsection, or none).
	 * - The number of comments added to the page since it was loaded. If used without parameters,
	 *   restore the previous value (if could be changed by the browser when the "Back" button is
	 *   clicked).
	 */
	updatePageTitle() {
		let title = this.originalPageTitle
		const lastActiveCommentForm = commentFormManager.getLastActive()
		if (lastActiveCommentForm) {
			const ending = lastActiveCommentForm
				.getTarget()
				.getCommentFormMethodName(lastActiveCommentForm.getMode())
				.toLowerCase()
			title = cd.s(`page-title-${ending}`, title)
		}

		if (this.addedCommentCount === 0) {
			// A hack for Chrome (at least) for cases when the "Back" button of the browser is clicked.
			document.title = ''
		}

		const relevantMark = this.areRelevantCommentsAdded ? '*' : ''
		document.title = title.replace(
			/^(?:\(\d+\*?\) )?/,
			this.addedCommentCount ? `(${this.addedCommentCount}${relevantMark}) ` : '',
		)
	}

	/**
	 * _For internal use._ Check whether the page qualifies to be considered a long page (which
	 * affects attempting performance improvements).
	 *
	 * @returns {boolean}
	 */
	isLongPage() {
		this.content.longPage ??= /** @type {number} */ ($(document).height()) > 15_000

		return this.content.longPage
	}

	/**
	 * Show a copy link dialog.
	 *
	 * @param {import('./Comment').default|import('./Section').default} object Comment or section to copy a link to.
	 * @param {JQuery.TriggeredEvent | MouseEvent | KeyboardEvent} event
	 */
	showCopyLinkDialog(object, event) {
		if (cd.loader.isPageOverlayOn()) return

		event.preventDefault()

		const fragment = /** @type {string} */ (object.getUrlFragment())

		// For sections, check if there's a first comment to use for permanent links
		const relevantComment = object.getRelevantComment()
		const permanentFragment = relevantComment?.getUrlFragment() || fragment

		const permalinkSpecialPagePrefix =
			mw.config.get('wgFormattedNamespaces')[-1] +
			':' +
			(relevantComment
				? 'GoToComment/'
				: cd.g.specialPageAliases.PermanentLink[0] +
					'/' +
					String(mw.config.get('wgRevisionId')) +
					'#')
		const permalinkPage = permanentFragment.includes('#')
			? undefined
			: pageRegistry.get(permalinkSpecialPagePrefix + permanentFragment)

		const pipe =
			object instanceof Comment
				? '|' +
					cd.s('cf-autocomplete-commentlinks-text', object.author.getName(), object.timestamp || '')
				: ''

		/** @type {import('./copyLinkDialogContent').CopyLinkDialogContent} */
		const content = {
			copyMessages: {
				success: cd.s('copylink-copied'),
				fail: cd.s('copylink-error'),
			},
			fragment,
			wikilink: `[[${cd.page.name}#${fragment}${pipe}]]`,
			currentPageWikilink: `[[#${fragment}${pipe}]]`,
			// See https://phabricator.wikimedia.org/T426732#11947138 for why it can be undefined
			permanentWikilink: permalinkPage ? `[[${permalinkPage.name}${pipe}]]` : undefined,

			// This dialog should be shown only for comments that have a timestamp; therefore a date;
			// therefore an ID. In that case Comment#getUrl() returns a string.
			link: /** @type {string} */ (object.getUrl()),

			permanentLink: relevantComment
				? permalinkPage?.getDecodedUrl() ||
					/** @type {import('./Page').default} */ (
						pageRegistry.get('Special:FindComment')
					).getDecodedUrl({
						idorname: permanentFragment,
					})
				: /** @type {string} */ (object.getUrl(true)),
			jsCall:
				object instanceof Comment
					? `let c = convenientDiscussions.api.getCommentById('${object.id?.replace(/'/g, String.raw`\'`) || ''}');`
					: `let s = convenientDiscussions.api.getSectionById('${object.id.replace(/'/g, String.raw`\'`) || ''}');`,
			jsBreakpoint: `this.id === '${object.id || ''}'`,
			jsBreakpointTimestamp:
				object instanceof Comment
					? `timestamp.element.textContent === '${object.timestampText || ''}'`
					: undefined,
		}

		// Undocumented feature allowing to copy a link of a default type without opening a dialog.
		const relevantSetting =
			object instanceof Comment
				? cd.settings.get('defaultCommentLinkType')
				: cd.settings.get('defaultSectionLinkType')
		if (!event.shiftKey && relevantSetting) {
			switch (relevantSetting) {
				case 'wikilink':
					copyText(content.wikilink, content.copyMessages)
					break
				case 'link':
					copyText(content.link, content.copyMessages)
					break
			}

			return
		}

		if (canUseCodex()) {
			showVueDialog(CopyLinkDialog, { object, content }).catch((/** @type {unknown} */ error) => {
				cd.debug.logWarn(error)
				mw.notify(cd.s('error-unknown'), { type: 'error' })
			})
		} else {
			openOoUiWindow(() => new (getOoUiCopyLinkDialogClass())(object, content))
		}
	}

	/**
	 * Scroll to a specified position vertically.
	 *
	 * @param {number} y
	 * @param {boolean} [smooth]
	 * @param {AnyFunction} [callback]
	 */
	scrollToY(y, smooth = true, callback) {
		const onComplete = () => {
			this.toggleAutoScrolling(false)
			this.handleViewportMove()
			callback?.()
		}

		if (smooth) {
			$('body, html').animate(
				{ scrollTop: y },
				{
					complete() {
						if (this !== document.documentElement) return
						onComplete()
					},
				},
			)
		} else {
			window.scrollTo(window.scrollX, y)
			onComplete()
		}
	}

	/**
	 * Set whether the viewport is currently automatically scrolled to some position. To get that
	 * state, use {@link Controller#isAutoScrolling}.
	 *
	 * @param {boolean} value
	 */
	toggleAutoScrolling(value) {
		this.autoScrolling = value
	}

	/**
	 * Check whether the viewport is currently automatically scrolled to some position. To set that
	 * state, use {@link Controller#toggleAutoScrolling}.
	 *
	 * @returns {boolean}
	 */
	isAutoScrolling() {
		return this.autoScrolling
	}

	/**
	 * Check whether the Shift key is currently pressed.
	 *
	 * @returns {boolean}
	 */
	getIsShiftPressed() {
		return this.modifiers.shift
	}

	/** @returns {ModifierState} */
	getModifierState() {
		return this.modifiers
	}

	/**
	 * Set up a
	 * {@link https://developer.mozilla.org/en-US/docs/Web/API/MutationObserver MutationObserver}
	 * instance to handle page mutations.
	 */
	async setupMutationObserver() {
		// Create the mutation observer in the next event loop iteration - let most DOM changes by CD
		// and scripts attached to the hooks to be made first to reduce the number of times it runs in
		// vain. But if we set a long delay, users will see comment backgrounds mispositioned for some
		// time.
		await sleep()

		this.mutationObserver = new MutationObserver((records) => {
			if (
				records.every(
					(record) =>
						record.target instanceof HTMLElement &&
						(/^cd-comment(-underlay|-overlay|Layers)|cd-thread-clickArea/.test(
							record.target.className,
						) ||
							// Fight infinite loop caused by `el.style.overflow = 'hidden';` in
							// Comment#getAdjustedRects()
							(record.target.className.startsWith('cd-comment-part') &&
								record.attributeName === 'style')),
				)
			)
				return

			this.throttledHandlePageMutate()
		})
		this.mutationObserver.observe($('#bodyContent').get(0) || cd.loader.$content[0], {
			attributes: true,
			childList: true,
			subtree: true,
		})
	}

	/**
	 * Show a regular notification ({@link external:mw.notification}) to the user.
	 *
	 * @param {import('./updateChecker').CommentWorkerNew[]} comments
	 * @private
	 */
	showRegularNotification(comments) {
		/** @type {import('./updateChecker').CommentWorkerNew[]} */
		let filteredComments = []
		if (cd.settings.get('notifications') === 'all') {
			filteredComments = comments
		} else if (cd.settings.get('notifications') === 'toMe') {
			filteredComments = comments.filter((comment) => comment.toMe)
		}

		if (cd.settings.get('notifications') !== 'none' && filteredComments.length) {
			// Combine with content of notifications that were displayed but are still open (i.e., the
			// user most likely didn't see them because the tab is in the background). In the past there
			// could be more than one notification, now there can be only one.
			const openNotification = notifications
				.get()
				.find((data) => data.comments && data.notification.isOpen)
			if (openNotification) {
				filteredComments.push(...openNotification.comments)
			}
		}

		const wordSeparator = cd.mws('word-separator')

		if (filteredComments.length) {
			let html
			const rebootHtml = cd.sParse(
				'notification-reload',
				commentFormManager.maybeGetFormDataWontBeLostString(),
			)
			if (filteredComments.length === 1) {
				const comment = filteredComments[0]
				html = comment.toMe
					? cd.sParse(
							'notification-toyou',
							comment.author.getName(),
							comment.author,

							wordSeparator +
								// Where the comment is
								(comment.sectionSubscribedTo
									? cd.s('notification-part-insection', comment.sectionSubscribedTo.headline)
									: cd.s('notification-part-onthispage')),
						) +
						wordSeparator +
						rebootHtml
					: cd.sParse(
							'notification-insection',
							comment.author.getName(),
							comment.author,
							/** @type {import('./Section').default} */ (comment.sectionSubscribedTo).headline,
						) +
						wordSeparator +
						rebootHtml
			} else {
				const section =
					// Is there a common section?
					filteredComments.every(
						(comment) => comment.sectionSubscribedTo === filteredComments[0].sectionSubscribedTo,
					)
						? filteredComments[0].sectionSubscribedTo
						: undefined

				let mayBeRelevantString = cd.s('notification-newcomments-mayberelevant')
				if (!mayBeRelevantString.startsWith(cd.mws('comma-separator'))) {
					mayBeRelevantString = wordSeparator + mayBeRelevantString
				}

				html =
					cd.sParse(
						'notification-newcomments',
						filteredComments.length,

						wordSeparator +
							// Where the comments are
							(section
								? cd.s('notification-part-insection', section.headline)
								: cd.s('notification-part-onthispage')),

						// "that may be relevant to you" text is not needed when the section is watched and the
						// user can clearly understand why they are notified.
						section ? '' : mayBeRelevantString,
					) +
					wordSeparator +
					rebootHtml
			}

			// eslint-disable-next-line no-one-time-vars/no-one-time-vars
			const notification = notifications.add(
				wrapHtml(html),
				{ tag: 'cd-newComments' },
				{ comments: filteredComments },
			)
			notification.$notification.on('click', () => {
				this.rebootPage({ commentIds: filteredComments.map((comment) => comment.id) })
			})
		}
	}

	/**
	 * Show a desktop notification to the user.
	 *
	 * @param {import('./updateChecker').CommentWorkerNew[]} comments
	 * @private
	 */
	showDesktopNotification(comments) {
		/** @type {import('./updateChecker').CommentWorkerNew[]} */
		let filteredComments = []
		if (cd.settings.get('desktopNotifications') === 'all') {
			filteredComments = comments
		} else if (cd.settings.get('desktopNotifications') === 'toMe') {
			filteredComments = comments.filter((comment) => comment.toMe)
		}

		if (
			typeof Notification === 'undefined' ||
			Notification.permission !== 'granted' ||
			!filteredComments.length ||
			document.hasFocus()
		) {
			return
		}

		const wordSeparator = cd.mws('word-separator')

		let body
		const comment = filteredComments[0]
		const currentPageName = cd.page.name
		if (filteredComments.length === 1) {
			body = comment.toMe
				? cd.s(
						'notification-toyou-desktop',
						comment.author.getName(),
						comment.author,

						// Where the comment is
						comment.section?.headline
							? wordSeparator + cd.s('notification-part-insection', comment.section.headline)
							: '',

						currentPageName,
					)
				: cd.s(
						'notification-insection-desktop',
						comment.author.getName(),
						comment.author,
						/** @type {import('./updateChecker').SectionWorkerMatched} */ (comment.section)
							.headline,
						currentPageName,
					)
		} else {
			const section =
				// Is there a common section?
				filteredComments.every(
					(c) => c.sectionSubscribedTo === filteredComments[0].sectionSubscribedTo,
				)
					? filteredComments[0].sectionSubscribedTo
					: undefined

			let mayBeRelevantString = cd.s('notification-newcomments-mayberelevant')
			if (!mayBeRelevantString.startsWith(cd.mws('comma-separator'))) {
				mayBeRelevantString = wordSeparator + mayBeRelevantString
			}

			body = cd.s(
				'notification-newcomments-desktop',
				String(filteredComments.length),

				// Where the comments are
				section ? wordSeparator + cd.s('notification-part-insection', section.headline) : '',

				currentPageName,

				// "that may be relevant to you" text is not needed when the section is watched and the user
				// can clearly understand why they are notified.
				section ? '' : mayBeRelevantString,
			)
		}

		// eslint-disable-next-line no-one-time-vars/no-one-time-vars
		const notification = new Notification(mw.config.get('wgSiteName'), {
			body,

			// We use a tag so that there aren't duplicate notifications when the same page is opened in
			// two tabs. (Seems it doesn't work? :-/)
			tag: 'cd-' + (filteredComments[filteredComments.length - 1].id || ''),
		})
		notification.addEventListener('click', () => {
			parent.focus()

			// Just in case, old browsers. TODO: delete?
			window.focus()

			this.emit('desktopNotificationClick')

			this.rebootPage({
				commentIds: [comment.id],
				closeNotificationsSmoothly: false,
			})
		})
	}

	/**
	 * Update the data about added comments (new comments added while the page was idle), update page
	 * components accordingly, show notifications.
	 *
	 * @param {import('./updateChecker').AddedComments} addedComments
	 */
	updateAddedComments = ({ all, relevant }) => {
		this.addedCommentCount = all.length
		this.areRelevantCommentsAdded = Boolean(relevant.length)
		if (relevant.length) {
			this.relevantAddedCommentIds = relevant.map((comment) => comment.id).filter(definedAndNotNull)
		} else if (all.length) {
			this.relevantAddedCommentIds = all.map((comment) => comment.id).filter(definedAndNotNull)
		}

		this.updatePageTitle()

		const commentsToNotifyAbout = relevant.filter(
			(comment) => !this.commentsNotifiedAbout.some((cna) => cna.id === comment.id),
		)
		this.showRegularNotification(commentsToNotifyAbout)
		this.showDesktopNotification(commentsToNotifyAbout)
		this.commentsNotifiedAbout.push(...commentsToNotifyAbout)
	}

	/**
	 * Get the IDs of the comments that should be jumped to after rebooting the page.
	 *
	 * @returns {string[] | undefined}
	 */
	getRelevantAddedCommentIds() {
		return this.relevantAddedCommentIds
	}

	/**
	 * _For internal use._ If every changed comment on the page has been seen and there are no new
	 * comments on the page that are not displayed, mark the page as read.
	 */
	maybeMarkPageAsRead() {
		if (
			!this.addedCommentCount &&
			commentManager.getAll().every((comment) => !comment.willFlashChangedOnSight) &&
			this.lastCheckedRevisionId
		) {
			cd.page.markAsRead(this.lastCheckedRevisionId)
		}
	}

	/**
	 * Create an appropriate {@link Subscriptions} singleton based on the user settings. (There was
	 * formerly LegacySubscriptions; we ditched them.)
	 *
	 * @returns {import('./Subscriptions').default}
	 */
	getSubscriptionsInstance() {
		this.subscriptionsInstance ??= new DtSubscriptions()

		return this.subscriptionsInstance
	}

	/**
	 * _For internal use._ Bind a click handler to every known "Add topic" button out of our
	 * control (and update the behavior of the native "Add topic" button).
	 */
	connectToAddTopicButtons() {
		this.$addTopicButtons = $(
			[
				'#ca-addsection a',
				'.cd-addTopicButton a',
				'a.cd-addTopicButton',
				'a[href*="section=new"]',
				'a[href*="Special:NewSection/"]',
				'a[href*="Special:Newsection/"]',
				'a[href*="special:newsection/"]',
				'.commentbox input[type="submit"]',
				'.createbox input[type="submit"]',
			]
				.concat(cd.config.addTopicButtonSelectors)
				.join(', '),
		).filter((_, el) => {
			const $button = $(el)

			// When DT's new topic tool is enabled
			if (
				mw.util.getParamValue('section') === 'new' &&
				$button.parent().attr('id') !== 'ca-addsection' &&
				!$button.closest(this.$root).length
			) {
				return false
			}

			let pageName
			/** @type {URL | undefined} */
			let url
			if ($button.is('a')) {
				url = new URL(/** @type {HTMLAnchorElement} */ ($button[0]).href)

				// The raw href, so that a fragment-only link isn't taken for a link to this page
				const target = parseWikiUrl($button.attr('href') || '')
				if (target?.hostname === cd.g.serverName) {
					pageName = target.pageName.replace(/^Special:NewSection\//i, '')
				}
			} else if ($button.is('input')) {
				pageName = /** @type {string} */ (
					$button.closest('form').find('input[name="title"][type="hidden"]').val()
				)
			}
			if (!pageName) {
				return false
			}

			const page = pageRegistry.get(pageName)
			if (!page || page !== cd.page) {
				return false
			}

			if (url) {
				url.searchParams.set('dtenable', '0')
				$button.attr('href', url.toString())
			}

			return true
		})

		if (!$('#ca-addsection a').length && this.$addTopicButtons.length === 1) {
			this.$emulatedAddTopicButton = $(
				/** @type {HTMLLIElement} */ (
					mw.util.addPortletLink(
						'p-views',
						this.$addTopicButtons.attr('href') || '#',
						cd.s('addtopic'),
						'ca-addsection',
						cd.s('addtopicbutton-tooltip'),
						'+',
						'#ca-history',
					)
				),
			)
			this.$addTopicButtons = this.$addTopicButtons.add(
				/** @type {JQuery} */ (this.$emulatedAddTopicButton).children(),
			)
		}

		this.$addTopicButtons
			// DT may add its handler (as adds to a "Start new discussion" button on 404 pages). DT's "Add
			// topic" button click handler is trickier, see below.
			.off('click')

			.on('click.cd', this.handleAddTopicButtonClick)
			.filter(
				(_, el) =>
					!cd.g.isDtNewTopicToolEnabled &&
					!($(el).is('a') && Number(mw.util.getParamValue('cdaddtopic', $(el).attr('href')))),
			)
			.attr('title', cd.s('addtopicbutton-tooltip'))

		$('#ca-addsection a').updateTooltipAccessKeys()

		// In case DT's new topic tool is enabled, remove the handler of the "Add topic" button.
		const dtHandler = $._data(document.body, 'events')?.click?.find(
			(/** @type {JQuery.HandleObject<EventTarget, any>} */ event) =>
				event.selector?.includes('data-mw-comment'),
		)?.handler
		if (dtHandler) {
			$(document.body).off('click', dtHandler)
		}
	}

	/**
	 * Get the list of DiscussionTools threads that are related to subscribable (2-level) threads.
	 * This is updated on page reboot.
	 *
	 * @returns {mw.DiscussionToolsHeading[] | undefined}
	 */
	getDtSubscribableThreads() {
		const threads = /** @type {mw.DiscussionToolsHeading[] | undefined} */ (
			mw.config.get('wgDiscussionToolsPageThreads')
		)
		this.dtSubscribableThreads ??= threads
			?.concat(
				threads.filter((thread) => thread.headingLevel === 1).flatMap((thread) => thread.replies),
			)
			.filter((thread) => 'headingLevel' in thread && thread.headingLevel === 2)

		return this.dtSubscribableThreads
	}

	/**
	 * Check whether subscribing is disabled on this page despite it being an active page (because
	 * it's a user's own talk page).
	 *
	 * @returns {boolean}
	 */
	isSubscribingDisabled() {
		return (
			cd.page.isOwnTalkPage() && !['all', 'toMe'].includes(cd.settings.get('desktopNotifications'))
		)
	}

	/**
	 * Get the page's `scroll-padding-top` property as number.
	 *
	 * @returns {number}
	 */
	getBodyScrollPaddingTop() {
		if (this.bodyScrollPaddingTop === undefined) {
			let bodyScrollPaddingTop = Number.parseFloat($('html, body').css('scroll-padding-top')) || 0

			if (cd.g.skin === 'timeless') {
				bodyScrollPaddingTop -= 5
			}
			if (cd.g.skin === 'vector-2022') {
				// When jumping to the parent comment that is opening a section, the active section shown in
				// the TOC is wrong. Probably some mechanisms in the scripts or the browser are out of sync.
				bodyScrollPaddingTop -= 1
			}

			this.bodyScrollPaddingTop = bodyScrollPaddingTop
		}

		return this.bodyScrollPaddingTop || 0
	}

	/**
	 * Get the vertical viewport edges in document coordinates, leaving out the sticky header.
	 *
	 * @returns {{ top: number, bottom: number }}
	 */
	getViewportBounds() {
		const scrollY = window.scrollY

		// Round to account for subpixel differences between scrolling and element positioning.
		return {
			top: Math.floor(scrollY + this.getBodyScrollPaddingTop()),
			bottom: Math.ceil(scrollY + window.innerHeight),
		}
	}

	/**
	 * _For internal use._ Get the worker object.
	 *
	 * @returns {Worker}
	 */
	getWorker() {
		if (!this.worker) {
			// Create a worker from inlined code using a Blob URL. This avoids CSP issues with separate
			// worker files on Wikimedia sites.
			const blob = new Blob([cd.loader.maybeRemoveSourceMap(workerCode)], {
				type: 'application/javascript',
			})
			const blobUrl = URL.createObjectURL(blob)
			this.worker = new Worker(blobUrl)
		}

		return this.worker
	}

	/**
	 * Add a condition preventing page unload.
	 *
	 * @param {string} name
	 * @param {() => boolean} condition
	 */
	addPreventUnloadCondition(name, condition) {
		this.beforeUnloadHandlers[name] = (/** @type {JQuery.Event} */ event) => {
			if (!condition()) return

			event.preventDefault()
			// @ts-expect-error: Compatibility
			event.returnValue = '1'
		}
		$(window).on('beforeunload.cd', this.beforeUnloadHandlers[name])
	}

	/**
	 * Remove a condition preventing page unload.
	 *
	 * @param {string} name
	 */
	removePreventUnloadCondition(name) {
		if (!(name in this.beforeUnloadHandlers)) return

		$(window).off('beforeunload.cd', this.beforeUnloadHandlers[name])
		delete this.beforeUnloadHandlers[name]
	}

	/**
	 * Get the current (or last available) boot process.
	 *
	 * @returns {import('./BootProcess').default}
	 */
	getBootProcess() {
		return this.bootProcess
	}

	/**
	 * Run the current boot process and catch errors.
	 *
	 * @param {import('./BootProcess').default} [bootProcess] Boot process
	 * @param {boolean} [isReload] Is the page reloaded, not booted the first time.
	 */
	async bootTalkPage(bootProcess, isReload = false) {
		cd.loader.setBooting(true)
		this.bootProcess =
			bootProcess ||
			new BootProcess({
				scrollData: {
					scrollY: window.scrollY,
					offsetBottom:
						document.documentElement.scrollHeight - (window.scrollY + window.innerHeight),
				},
			})

		try {
			await this.bootProcess.execute(isReload)
		} catch (error) {
			mw.notify(cd.prependScriptName(cd.s('error-processpage')), { type: 'error' })
			cd.debug.logError(error)
		}
		this.debugLog()
		cd.loader.setBooting(false)
	}

	/**
	 * Log debug data to the console.
	 *
	 * @private
	 */
	debugLog() {
		cd.debug.stopTimer('total time')

		const totalTimeOnComments =
			// eslint-disable-next-line @typescript-eslint/restrict-plus-operands
			/** @type {number} */ (cd.debug.getTimerTotal('main code')) +
			// eslint-disable-next-line @typescript-eslint/restrict-plus-operands
			/** @type {number} */ (cd.debug.getTimerTotal('final code')) +
			// eslint-disable-next-line @typescript-eslint/restrict-plus-operands
			/** @type {number} */ (cd.debug.getTimerTotal('final rendering'))
		const timePerComment = (totalTimeOnComments / commentManager.getCount()).toFixed(2)

		cd.debug.logAndResetEverything(false, [
			`number of comments: ${commentManager.getCount()}`,
			`per comment: ${timePerComment}`,
		])
	}

	/**
	 * Reload the page via Ajax.
	 *
	 * @param {import('./BootProcess').PassedData} [passedData]
	 * @returns {Promise<boolean>} Successful?
	 * @throws {import('./shared/CdError').default|Error}
	 */
	async rebootPage(passedData = {}) {
		if (cd.loader.isBooting() || !cd.loader.isPageOfType('talk')) {
			return false
		}

		passedData.isRevisionSliderRunning = Boolean(history.state?.sliderPos)

		this.emit('beforeReboot', passedData)

		cd.loader.setBooting(true)

		if (!passedData.commentIds && !passedData.sectionId) {
			this.saveScrollPosition()
		}

		cd.debug.init()
		cd.debug.startTimer('total time')
		cd.debug.startTimer('get HTML')

		getUserInfo().catch((/** @type {unknown} */ error) => {
			cd.debug.logWarn(error)
		})

		const bootProcess = new BootProcess(passedData)

		try {
			bootProcess.passedData.parseData = await cd.page.parse(undefined, false, true)
		} catch (error) {
			cd.loader.setBooting(false)
			if (bootProcess.passedData.submittedCommentForm) {
				cd.loader.setBooting(false)
				throw error
			} else {
				mw.notify(cd.s('error-reloadpage'), { type: 'error' })
				cd.debug.logWarn(error)

				return false
			}
		}

		mw.loader.load(bootProcess.passedData.parseData.modules)
		mw.loader.load(bootProcess.passedData.parseData.modulestyles)
		mw.config.set(bootProcess.passedData.parseData.jsconfigvars)

		bootProcess.passedData.unreadComments = commentManager.query(
			(comment) => comment.isRead() === false,
		)

		if (bootProcess.passedData.submittedCommentForm?.getMode() === 'addSection') {
			bootProcess.passedData.submittedCommentForm.teardown()
		}

		cd.debug.stopTimer('get HTML')

		// The startReboot listeners detach the forms before we replace the page content.
		const restoreInputFocus = commentFormManager.getInputFocusRestorer()
		this.emit('startReboot')

		await this.bootTalkPage(bootProcess, true)
		restoreInputFocus?.()

		this.emit('reboot')

		if (!bootProcess.passedData.commentIds && !bootProcess.passedData.sectionId) {
			this.restoreScrollPosition(false)
		}

		return true
	}

	/**
	 * Handle firings of the wikipage.content hook.
	 *
	 * @param {JQuery} $content
	 */
	handleWikipageContentHookFirings($content) {
		if (!$content.is('#mw-content-text')) return

		const $root = $content.children('.mw-parser-output')
		if ($root.length && !$root.hasClass('cd-parse-started')) {
			this.rebootPage({ isPageReloadedExternally: true })
		}
	}

	/**
	 * Remove fragment and revision parameters from the URL; remove DOM elements related to the diff.
	 */
	cleanUpUrlAndDom() {
		if (this.bootProcess.passedData.isRevisionSliderRunning) return

		const { searchParams } = new URL(location.href)
		this.cleanUpDom(searchParams)
		this.cleanUpUrl(searchParams)
	}

	/**
	 * Remove diff-related DOM elements.
	 *
	 * @param {URLSearchParams} searchParams
	 * @private
	 */
	cleanUpDom(searchParams) {
		if (!searchParams.has('diff') && !searchParams.has('oldid')) return

		cd.loader.$content
			.children(
				'.mw-revslider-container, .mw-diff-table-prefix, .diff, .oo-ui-element-hidden, .diff-hr, .diff-currentversion-title',
			)
			.remove()

		$('.mw-revision').remove()

		$('#firstHeading').text(cd.page.name)

		this.resetPageTitle()
	}

	/**
	 * Remove fragment and revision parameters from the URL.
	 *
	 * @param {URLSearchParams} searchParams
	 * @private
	 */
	cleanUpUrl(searchParams) {
		const newQuery = Object.fromEntries(searchParams.entries())

		delete newQuery.title
		delete newQuery.curid
		delete newQuery.action
		delete newQuery.redlink
		delete newQuery.section
		delete newQuery.cdaddtopic
		delete newQuery.dtnewcommentssince
		delete newQuery.dtinthread
		delete newQuery.cdauthor

		/** @type {'pushState' | 'replaceState' | undefined} */
		let methodName
		if (newQuery.diff || newQuery.oldid) {
			methodName = 'pushState'

			delete newQuery.diff
			delete newQuery.oldid
			delete newQuery.diffmode
			delete newQuery.type

			$(window).on('popstate.cd', () => {
				const { searchParams: newSearchParams } = new URL(location.href)
				if (newSearchParams.has('diff') || newSearchParams.has('oldid')) {
					location.reload()
				}
			})

			cd.loader.setPageType('diff', false)
		} else if (!this.bootProcess.passedData.pushState) {
			methodName = 'replaceState'
		}

		if (methodName) {
			history[methodName](history.state, '', cd.page.getUrl(newQuery))
		}
	}
}

export default new Controller()
