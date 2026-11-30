import { cdxIconOngoingConversation, cdxIconReload } from '@wikimedia/codex-icons'

import Button from './Button'
import LiveTimestamp from './LiveTimestamp'
import NewCommentNavButton from './NewCommentNavButton'
import commentFormManager from './commentFormManager'
import commentManager from './commentManager'
import controller from './controller'
import cd from './loader/cd'
import readStatus from './readStatus'
import { removeWikiMarkup } from './shared/utils-wikitext'
import updateChecker from './updateChecker'
import { formatDate } from './utils-date'
import { isCmdModifierPressed, keyCombination } from './utils-keyboard'
import { createIcon, isInputFocused } from './utils-window'

/**
 * Singleton representing the navigation panel.
 */
class NavPanel {
	/**
	 * Navigation panel element.
	 *
	 * @type {JQuery | undefined}
	 */
	$element

	/**
	 * Type of a property that keeps the state of a navigation panel button when it is mounted.
	 *
	 * @typedef {object} State
	 * @property {Button} refreshButton
	 * @property {NewCommentNavButton} previousButton
	 * @property {NewCommentNavButton} nextButton
	 * @property {boolean} hasNewComments
	 * @property {Button} firstUnreadButton
	 * @property {Button} commentFormButton
	 * @property {number} cachedCommentCount
	 * @property {import('./updateChecker').AddedComments['bySection']} cachedCommentsBySection
	 */

	/**
	 * Navigation panel buttons.
	 *
	 * @type {State | undefined}
	 * @private
	 */
	state

	/**
	 * @type {number | undefined}
	 * @private
	 */
	utirbtTimeout

	/**
	 * _For internal use._ Mount, unmount or reset the navigation panel based on the context.
	 */
	setup() {
		if (cd.page.isActive()) {
			// Can be mounted not only on first parse, if using RevisionSlider, for example.
			if (this.isMounted()) {
				this.reset()
			} else {
				this.mount()
				controller.on('viewportMove', this.updateNewCommentButtons)
				controller.on('viewportMove', this.updateCommentFormButton).on('keyDown', (event) => {
					if (isInputFocused()) return

					// R
					if (keyCombination(event, 82)) {
						this.refreshClick()
					}

					/** @type {'shift'[]} */
					const navigationModifiers = event.shiftKey ? ['shift'] : []
					// W or Shift+W
					if (keyCombination(event, 87, navigationModifiers)) {
						commentManager.goToPreviousNewComment(event.shiftKey)
					}

					// S or Shift+S
					if (keyCombination(event, 83, navigationModifiers)) {
						commentManager.goToNextNewComment(event.shiftKey)
					}

					// F
					if (keyCombination(event, 70)) {
						commentManager.goToFirstUnreadComment()
					}

					// C
					if (keyCombination(event, 67)) {
						event.preventDefault()
						commentFormManager.goToNextCommentForm(true)
					}
				})
				updateChecker.on('commentsUpdate', ({ all, relevant, bySection }) => {
					this.updateRefreshButton(all.length, bySection, Boolean(relevant.length))
				})
				commentFormManager
					.on('add', this.updateCommentFormButton)
					.on('remove', this.updateCommentFormButton)
				LiveTimestamp.on('updateImproved', this.updateTimestampsInRefreshButtonTooltip)
				readStatus
					.on('newOld', (change) => {
						if (change.type === 'visitStart') {
							this.fill()
						} else {
							this.updateNew()
						}
					})
					.on('readUnread', this.updateFirstUnreadButton)
			}
		} else if (this.isMounted()) {
			this.unmount()
		}
	}

	/**
	 * Render the navigation panel. This is done when the page is first loaded, or created using the
	 * script.
	 *
	 * @private
	 */
	mount() {
		this.$element = $('<div>').attr('id', 'cd-navPanel').addClass('noprint').appendTo(document.body)

		this.state = /** @type {State} */ ({ hasNewComments: false })

		this.state.refreshButton = new Button({
			tagName: 'div',
			classes: ['cd-navPanel-button'],
			id: 'cd-navPanel-refreshButton',
			action: (event) => {
				this.refreshClick(isCmdModifierPressed(event))
			},
		})
		this.updateRefreshButton(0)

		this.state.previousButton = new NewCommentNavButton('previous', (extreme) => {
			commentManager.goToPreviousNewComment(extreme)
		}).hide()
		this.state.nextButton = new NewCommentNavButton('next', (extreme) => {
			commentManager.goToNextNewComment(extreme)
		}).hide()
		controller.on('shiftChange', this.updateNewCommentButtonShiftState)
		this.updateNewCommentButtonShiftState(controller.getIsShiftPressed())
		window.addEventListener('blur', this.cancelNewCommentButtonPresses)

		this.state.firstUnreadButton = new Button({
			tagName: 'div',
			classes: ['cd-navPanel-button'],
			id: 'cd-navPanel-firstUnseenButton',
			tooltip: cd.s('navpanel-firstunseen') + cd.mws('word-separator') + cd.mws('parentheses', 'F'),
			action: () => {
				commentManager.goToFirstUnreadComment()
			},
		}).hide()

		this.state.commentFormButton = new Button({
			tagName: 'div',
			classes: ['cd-navPanel-button', 'cd-icon'],
			id: 'cd-navPanel-commentFormButton',
			tooltip: cd.s('navpanel-commentform') + cd.mws('word-separator') + cd.mws('parentheses', 'C'),
			action: () => {
				commentFormManager.goToNextCommentForm()
			},
		}).hide()
		$(this.state.commentFormButton.element).append(createIcon(cdxIconOngoingConversation, 16))

		this.$element.append(
			this.state.refreshButton.element,
			this.state.previousButton.element,
			this.state.nextButton.element,
			this.state.firstUnreadButton.element,
			this.state.commentFormButton.element,
		)
	}

	/**
	 * Remove the navigation panel.
	 *
	 * @private
	 */
	unmount() {
		if (!this.isMounted()) return

		controller
			.off('viewportMove', this.updateNewCommentButtons)
			.off('shiftChange', this.updateNewCommentButtonShiftState)
		window.removeEventListener('blur', this.cancelNewCommentButtonPresses)
		this.cancelNewCommentButtonPresses()
		this.$element.remove()
		const thisTyped = /** @type {{ $element: undefined }} */ (this)
		thisTyped.$element = undefined
	}

	/**
	 * @param {boolean} pressed Whether a Shift key is pressed.
	 * @private
	 */
	updateNewCommentButtonShiftState = (pressed) => {
		this.$element?.toggleClass('cd-navPanel-shift', pressed)
	}

	/**
	 * Keep the button interactive for the shortcut when ordinary navigation is unavailable.
	 *
	 * @param {NewCommentNavButton} button
	 * @param {boolean} available
	 * @private
	 */
	updateNewCommentButton(button, available) {
		button.element.classList.toggle('cd-navPanel-directionUnavailable', !available)
	}

	/** @private */
	cancelNewCommentButtonPresses = () => {
		this.state?.previousButton.cancelPress()
		this.state?.nextButton.cancelPress()
	}

	/**
	 * Check if the navigation panel is mounted. Is equivalent to checking the existence of
	 * {@link module:navPanel.$element}, and for most practical purposes, does the same as the
	 * {@link module:pageRegistry.Page#isActive} check.
	 *
	 * @returns {this is { $element: JQuery }}
	 */
	isMounted() {
		return Boolean(this.$element)
	}

	/**
	 * Reset the navigation panel to the initial state. This is done after page refreshes. (Comment
	 * forms are expected to be restored already.)
	 *
	 * @private
	 */
	reset() {
		if (!this.state) return

		this.updateRefreshButton(0)
		this.cancelNewCommentButtonPresses()
		this.state.hasNewComments = false
		this.state.previousButton.hide()
		this.state.nextButton.hide()
		this.state.firstUnreadButton.hide()
		this.state.commentFormButton.hide()
		clearTimeout(this.utirbtTimeout)
	}

	/**
	 * Count the new and unread comments on the page and update the navigation panel to reflect that.
	 *
	 * @private
	 */
	fill = () => {
		if (!this.state) return

		this.updateNew()
		if (this.state.hasNewComments) {
			this.updateRefreshButtonTooltip(0)
		}
		this.updateFirstUnreadButton()
	}

	/**
	 * Update the navigation panel when the new flag is removed from comments.
	 *
	 * @private
	 */
	updateNew = () => {
		if (!this.state) return

		const hasNewComments = commentManager.getAll().some((comment) => comment.hasFlag('new'))
		this.state.hasNewComments = hasNewComments
		if (hasNewComments) {
			this.updateNewCommentButtons()
		} else {
			this.cancelNewCommentButtonPresses()
		}
		this.state.previousButton.toggle(hasNewComments)
		this.state.nextButton.toggle(hasNewComments)
	}

	/**
	 * Update which directions have a new comment beyond the viewport.
	 *
	 * @private
	 */
	updateNewCommentButtons = () => {
		if (!this.isMounted() || !this.state?.hasNewComments) return

		const { previous, next } = commentManager.getNewCommentTargets()
		this.updateNewCommentButton(this.state.previousButton, Boolean(previous))
		this.updateNewCommentButton(this.state.nextButton, Boolean(next))
	}

	/**
	 * Perform routines at the refresh button click.
	 *
	 * @param {boolean} [markAsRead] Whether to mark all comments as read.
	 * @private
	 */
	refreshClick(markAsRead = false) {
		if (commentFormManager.getAll().some((commentForm) => commentForm.isBeingSubmitted())) return

		controller.rebootPage({
			commentIds: controller.getRelevantAddedCommentIds(),
			markAsRead,
			expandThreads: false,
		})
	}

	/**
	 * Update the refresh button to show the number of comments added to the page since it was loaded.
	 *
	 * @param {number} commentCount
	 * @param {import('./updateChecker').AddedComments['bySection']} [commentsBySection]
	 * @param {boolean} [areThereRelevant]
	 * @private
	 */
	updateRefreshButton(commentCount, commentsBySection, areThereRelevant = false) {
		if (!this.state) return

		$(this.state.refreshButton.element)
			.empty()
			.append(
				commentCount
					? $('<span>')
							// Can't set the attribute to the button as its tooltip may have another direction.
							.attr('dir', 'ltr')

							.text(`+${commentCount}`)
					: createIcon(cdxIconReload, 16),
			)
			.toggleClass('cd-navPanel-addedCommentCount', Boolean(commentCount))
			.toggleClass('cd-icon', !commentCount)
			.toggleClass('cd-navPanel-refreshButton-relevant', areThereRelevant)
		this.updateRefreshButtonTooltip(commentCount, commentsBySection)
	}

	/**
	 * Update the tooltip of the refresh button, displaying statistics of comments not yet displayed
	 * if there are such.
	 *
	 * @param {number} commentCount
	 * @param {import('./updateChecker').AddedComments['bySection']} [commentsBySection]
	 * @private
	 */
	updateRefreshButtonTooltip(commentCount, commentsBySection = new Map()) {
		if (!this.state) return

		// If the method was not called after a timeout and the timeout exists, clear it.
		clearTimeout(this.utirbtTimeout)

		this.state.cachedCommentCount = commentCount
		this.state.cachedCommentsBySection = commentsBySection

		/** @type {string} */
		let tooltipText
		const areThereNew = commentManager.getAll().some((comment) => comment.hasFlag('new'))
		if (commentCount) {
			tooltipText =
				cd.s('navpanel-newcomments-count', String(commentCount)) +
				cd.mws('word-separator') +
				cd.s('navpanel-newcomments-refresh') +
				cd.mws('word-separator') +
				cd.mws('parentheses', 'R')
			if (areThereNew && cd.settings.get('highlightNewInterval')) {
				tooltipText += '\n' + cd.s('navpanel-markasread', cd.g.cmdModifier)
			}
			const bullet = removeWikiMarkup(cd.s('bullet'))
			commentsBySection.forEach((comments, section) => {
				const headline = section?.headline
				tooltipText += headline ? `\n\n${headline}` : '\n'
				comments.forEach((comment) => {
					tooltipText += `\n`

					tooltipText +=
						bullet +
						' ' +
						// Names
						(comment.parent?.author && comment.level > 1
							? cd.s(
									'navpanel-newcomments-names',
									comment.author.getName(),
									comment.parent.author.getName(),
								)
							: comment.author.getName()) +
						// RTL mark if needed
						(cd.g.contentDirection === 'rtl' ? '\u200F' : '') +
						cd.mws('comma-separator') +
						// Date
						(comment.date ? formatDate(comment.date) : cd.s('navpanel-newcomments-unknowndate'))
				})
			})

			// When timestamps are relative, we need to update the tooltip manually every minute. When
			// `improved` timestamps are used, timestamps are updated in LiveTimestamp.updateImproved().
			if (cd.settings.get('timestampFormat') === 'relative') {
				this.utirbtTimeout = setTimeout(this.updateTimestampsInRefreshButtonTooltip, cd.g.msInMin)
			}
		} else {
			tooltipText = cd.s('navpanel-refresh') + cd.mws('word-separator') + cd.mws('parentheses', 'R')
			if (areThereNew && cd.settings.get('highlightNewInterval')) {
				tooltipText += '\n' + cd.s('navpanel-markasread', cd.g.cmdModifier)
			}
		}

		this.state.refreshButton.setTooltip(tooltipText)
	}

	/**
	 * Update the tooltip of the {@link module:navPanel.buttons.refresh refresh button}. This is
	 * called to update timestamps in the text.
	 *
	 * @private
	 */
	updateTimestampsInRefreshButtonTooltip = () => {
		if (!this.state) return

		this.updateRefreshButtonTooltip(
			this.state.cachedCommentCount,
			this.state.cachedCommentsBySection,
		)
	}

	/**
	 * Update the state of the
	 * {@link module:navPanel.firstUnreadButton "Go to the first unread comment"} button.
	 *
	 * @private
	 */
	updateFirstUnreadButton = () => {
		if (!this.state) return

		const unreadCommentCount = commentManager.query((c) => c.isRead() === false).length
		this.state.firstUnreadButton
			.toggle(Boolean(unreadCommentCount))
			.setLabel(String(unreadCommentCount))
	}

	/**
	 * Update the {@link module:navPanel.commentFormButton "Go to the next comment form out of sight"}
	 * button visibility.
	 *
	 * @private
	 */
	updateCommentFormButton = () => {
		if (!this.state || controller.isAutoScrolling()) return

		this.state.commentFormButton.toggle(
			commentFormManager.getAll().some((cf) => !cf.commentInput.$element.cdIsInViewport(true)),
		)
	}
}

export default new NavPanel()
