export const homepageCommentIds = {
	opening: 'c-WikiEditor99-20260408144500',
	supporting: 'c-DesertRose87-20260408154200',
	historian: 'c-HistorianX-20260408190800',
}

/**
 * Stage the homepage's example discussion in a freshly loaded CD tab.
 *
 * @param {{ dark: boolean, sectionId: string, commentIds: typeof homepageCommentIds }} options
 */
export default async function prepareHomepageScreenshot({ dark, sectionId, commentIds }) {
	const cd = /** @type {import('../../src/loader/cd.js').ConvenientDiscussions} */ (
		Reflect.get(window, 'cd')
	)
	const section = cd.api.getSectionById(sectionId)
	const opening = cd.api.getCommentByDtId(commentIds.opening)
	const supporting = cd.api.getCommentByDtId(commentIds.supporting)
	const historian = cd.api.getCommentByDtId(commentIds.historian)
	if (!section || !opening || !supporting?.thread || !historian) {
		throw new Error('The homepage example discussion has changed')
	}

	for (const comment of section.comments) {
		if (comment.$changeNote) {
			comment.unmarkAsChanged('changed')
			comment.changedSincePreviousVisit = false
			comment.stopAnimations()
		}
		for (const flag of ['new', 'own', 'target']) {
			comment.removeFlag(/** @type {import('../../src/CommentFlagSet.js').CommentFlag} */ (flag))
		}
	}
	Object.assign(opening, { own: true })
	opening.addFlag('own')
	opening.actions.thankButton?.hide()
	if (!opening.actions.editButton) {
		opening.actions.addEditButton()
	}

	supporting.thread.expand(true)
	supporting.thread.collapse(true)
	opening.updateToggleChildThreadsButton()

	historian.addFlag('new')
	historian.markAsChanged(
		'changed',
		true,
		cd.page.revisionId,
		/** @type {import('../../src/updateChecker.js').CommentsData} */ ({}),
	)
	section.getUnreadAtLoad = () => [historian]
	section.updateUnreadAtLoadCount()

	// This comment represents a live update that has yet to be loaded into the discussion.
	const pendingComment = {
		author: { getName: () => 'Blue Penguin', getGender: () => 'unknown' },
	}
	Reflect.apply(Reflect.get(historian.manager, 'addNewCommentsNote'), historian.manager, [
		section,
		[pendingComment],
		'thread',
		[],
	])

	historian.reply({ focus: false })
	const form = historian.replyForm
	if (!form) {
		throw new Error('Could not open the reply form for the homepage screenshot')
	}
	await form.buildPromise
	const draft = "That's a great compromise, HistorianX. I completely agree with moving the current image down to the history section instead of removing it altogether. I'll draft the proposed layout in my [[User:WikiEditor99/sandbox|sandbox]] first so everyone can see how it flows before we take it live"
	const input = /** @type {typeof form.commentInput & { setValue: (value: string) => void }} */ (
		form.commentInput
	)
	input.setValue(draft)
	form.previewButton.toggle(false)
	form.$previewArea.remove()
	input.focus()
	input.selectRange(draft.length)

	const sectionElement = /** @type {HTMLElement} */ (section.headingElement).closest('section')
	for (const link of sectionElement?.querySelectorAll('a.new') ?? []) {
		link.classList.remove('new')
	}
	document.querySelector('#cd-navPanel')?.remove()
	historian.manager.maybeRedrawLayers(true)
	Reflect.apply(Reflect.get(section, 'changeSubscriptionState'), section, [true])
	if (dark) {
		opening.addFlag('hovered')
		const overlay = /** @type {HTMLElement|undefined} */ (opening.layers?.overlay)
		overlay?.querySelector('.cd-comment-overlay-gradient')?.remove()
		const menu = overlay?.querySelector('.cd-comment-overlay-menu')
		if (menu instanceof HTMLElement) {
			menu.style.paddingInlineStart = '0'
		}
	}
}
