import { cdxIconFeedback } from '@wikimedia/codex-icons'

import Comment from './Comment'
import SectionAuthorsPopover from './SectionAuthorsPopover.vue'
import controller from './controller'
import cd from './loader/cd'
import { highlightLinkedComments } from './processUrl'
import { unique } from './shared/utils-general'
import { getReplyToWikitext } from './shared/utils-wikitext'
import { formatDate } from './utils-date'
import { canUseCodex, createLazyPopover } from './utils-vue'
import { copyText, createIcon } from './utils-window'

/**
 * @typedef {'name'|'count'|'date'} AuthorsSort
 */

/**
 * @typedef {object} AuthorsLink
 * @property {string} href
 * @property {(event: MouseEvent) => void} onClick
 */

/**
 * @typedef {object} AuthorsItem
 * @property {string} name
 * @property {AuthorsLink} link Link, labeled with the name, that highlights the author's comments in
 *   the section.
 * @property {string} countText The author's comment count, in parentheses after a space.
 * @property {AuthorsLink & { text: string }} [newestCommentLink]
 */

/**
 * @typedef {object} AuthorsContent
 * @property {{ value: AuthorsSort, label: string }[]} sortOptions
 * @property {AuthorsSort} sort The sort selected when the popup opens.
 * @property {Record<AuthorsSort, AuthorsItem[]>} itemsBySort
 * @property {string} copyLabel
 */

/**
 * Get the content of a section's authors popup, shared by its Codex and OOUI versions.
 *
 * @param {import('./Section').default} section
 * @returns {AuthorsContent}
 */
function getAuthorsContent(section) {
	const items = section.comments
		.map((comment) => comment.author)
		.filter(unique)
		.map((author) => {
			const comments = section.comments.filter((comment) => comment.author === author)
			const newestComment = /** @type {Comment} */ (Comment.getNewest(comments, true))

			let href
			// TODO: Change that to the format that doesn't require comment dates (thus oldestComment).
			// We may use CD's IDs in parameters as well. Our dtnewcommentssince handler understands
			// them; unlikely that they will be used outside of CD. Or we might even use our versions of
			// parameters, e.g. cdnewcommentssince.
			if (section.oldestComment?.dtId) {
				const url = new URL(location.href)
				url.searchParams.set('cdauthor', author.getName())
				url.searchParams.set('dtnewcommentssince', section.oldestComment.dtId)
				url.searchParams.set('dtinthread', '1')
				url.hash = ''
				href = url.toString()
			} else {
				href = `#${section.oldestComment?.getUrlFragment() || ''}`
			}

			/** @type {AuthorsItem} */
			const item = {
				name: author.getName(),
				link: {
					href,
					onClick: (event) => {
						event.preventDefault()
						if (event.altKey) return

						if (section.oldestComment?.dtId) {
							history.pushState(null, '', href)
							highlightLinkedComments()
						} else {
							Comment.markAsLinked(comments, true, false)
						}
					},
				},
				countText: cd.mws('word-separator') + cd.mws('parentheses', String(comments.length)),
				newestCommentLink: newestComment.date
					? {
							text: formatDate(newestComment.date),
							href: `#${newestComment.getUrlFragment() || ''}`,

							// Without the handler, there will be a problem jumping to the comment when the URL
							// already has its ID.
							onClick: (event) => {
								if (event.altKey) return

								event.preventDefault()
								newestComment.scrollTo({ pushState: true })
							},
						}
					: undefined,
			}

			return { item, count: comments.length, date: newestComment.date?.getTime() || 0 }
		})

	const byName = items.sort((a, b) => (b.item.name > a.item.name ? -1 : 1))
	const byCount = [...byName].sort((a, b) => b.count - a.count)
	const byDate = [...byCount].sort((a, b) => b.date - a.date)

	/** @type {AuthorsSort[]} */
	const sorts = ['name', 'count', 'date']
	const savedSort = cd.settings.get('authorsSort')

	return {
		sortOptions: sorts.map((value) => ({ value, label: cd.s(`section-authors-sort-${value}`) })),
		sort: sorts.includes(savedSort) ? savedSort : 'date',
		itemsBySort: {
			name: byName.map(({ item }) => item),
			count: byCount.map(({ item }) => item),
			date: byDate.map(({ item }) => item),
		},
		copyLabel: cd.s('section-authors-copy'),
	}
}

/**
 * @param {AuthorsSort} sort
 */
function saveSort(sort) {
	cd.settings.saveSettingOnTheFly('authorsSort', sort)
}

/**
 * Copy wikitext that notifies the listed authors.
 *
 * @param {AuthorsItem[]} items
 * @param {HTMLElement} [container] See {@link copyText}.
 */
function copyMentions(items, container) {
	copyText(
		getReplyToWikitext(
			items.map((item) => item.name),
			cd.config.replyToTemplate,
			cd.config.replyToTemplateMaxUsers,
		),
		{
			success: cd.s('section-authors-copy-success'),
			fail: cd.s('section-authors-copy-error'),
		},
		container,
	)
}

/**
 * @param {AuthorsLink} link
 * @param {string} text
 * @returns {HTMLAnchorElement}
 */
function createLinkElement({ href, onClick }, text) {
	const element = document.createElement('a')
	element.textContent = text
	element.href = href
	element.addEventListener('click', onClick)

	return element
}

/**
 * @param {AuthorsItem[]} items
 * @param {AuthorsSort} sort
 * @returns {HTMLUListElement}
 */
function createOoUiList(items, sort) {
	const list = document.createElement('ul')
	list.className = 'cd-hlist'
	list.append(
		...items.map((item) => {
			const li = document.createElement('li')
			if (sort === 'date') {
				li.append(item.name)
				if (item.newestCommentLink) {
					li.append(
						cd.mws('word-separator') + cd.mws('parentheses-start'),
						createLinkElement(item.newestCommentLink, item.newestCommentLink.text),
						cd.mws('parentheses-end'),
					)
				}
			} else {
				li.append(createLinkElement(item.link, item.name))
				if (sort === 'count') {
					li.append(item.countText)
				}
			}

			return li
		}),
	)

	return list
}

/**
 * @param {import('./Section').default} section
 * @param {HTMLElement} anchor
 * @returns {OO.ui.PopupWidget}
 */
function createOoUiPopup(section, anchor) {
	const content = getAuthorsContent(section)
	let sort = content.sort

	const sortSelect = new OO.ui.ButtonSelectWidget({
		items: content.sortOptions.map(
			({ value, label }) =>
				new OO.ui.ButtonOptionWidget({ data: value, label, selected: value === sort }),
		),
		classes: ['cd-popup-authors-sort'],
	})

	const copyButton = new OO.ui.ButtonWidget({
		classes: ['cd-popup-authors-copy', 'cd-icon'],
		framed: false,
		label: content.copyLabel,
		invisibleLabel: true,
		title: content.copyLabel,
	})
	copyButton.$button.append(createIcon(cdxIconFeedback, 16).attr('aria-hidden', 'true'))
	copyButton.on('click', () => {
		copyMentions(content.itemsBySort[sort])
	})

	const $list = $('<div>')
	const showList = () => {
		const list = createOoUiList(content.itemsBySort[sort], sort)
		list.lastElementChild?.append(copyButton.$element[0])
		$list.empty().append(list)
	}
	sortSelect.on('choose', (item) => {
		sort = /** @type {AuthorsSort} */ (item.getData())
		showList()
		saveSort(sort)
	})
	showList()

	const popup = new OO.ui.PopupWidget({
		$content: $().add(sortSelect.$element).add($list),
		head: false,
		padded: true,
		autoClose: true,
		$autoCloseIgnore: $(anchor),
		position: 'above',
		$floatableContainer: $(anchor),
		classes: ['cd-popup-authors'],
	})
	$(controller.getPopupOverlay()).append(popup.$element)

	return popup
}

/**
 * Create the popup with the list of users who have posted in a section, toggled by an anchor
 * element. It is a Codex popover if Codex is available and an OOUI popup otherwise. It is removed
 * when the page reboots.
 *
 * @param {import('./Section').default} section
 * @param {HTMLElement} anchor
 * @returns {import('./utils-vue').LazyPopover}
 */
export function createAuthorsPopup(section, anchor) {
	/** @type {import('./utils-vue').LazyPopover} */
	let popup
	if (canUseCodex()) {
		popup = createLazyPopover(anchor, SectionAuthorsPopover, () => ({
			content: getAuthorsContent(section),
			onSortChange: saveSort,
			onCopy: copyMentions,
		}))
	} else {
		/** @type {OO.ui.PopupWidget | undefined} */
		let ooUiPopup
		popup = {
			toggle: () => {
				ooUiPopup ??= createOoUiPopup(section, anchor)
				ooUiPopup.toggle()
			},
			teardown: () => {
				// Closing first removes the popup's document listeners.
				ooUiPopup?.toggle(false).$element.remove()
			},
		}
	}
	controller.once('startReboot', popup.teardown)

	return popup
}
