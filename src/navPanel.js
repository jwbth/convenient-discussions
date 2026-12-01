import { cdxIconCheck, cdxIconOngoingConversation, cdxIconReload } from '@wikimedia/codex-icons'

import LiveTimestamp from './LiveTimestamp'
import NavPanelButton from './NavPanelButton'
import NewCommentNavButton, {
	createNewCommentNavigationIcon,
	newCommentNavigationKeyCodes,
} from './NewCommentNavButton'
import commentFormManager from './commentFormManager'
import commentManager from './commentManager'
import controller from './controller'
import cd from './loader/cd'
import readStatus from './readStatus'
import { removeWikiMarkup } from './shared/utils-wikitext'
import updateChecker from './updateChecker'
import { formatDate } from './utils-date'
import { isCmdModifierPressed, keyCombination } from './utils-keyboard'
import { createIcon, isInputFocused, mergeJquery, wrapHtml } from './utils-window'

const markAsReadCheck = `
	<g transform="translate(.2 7.74) scale(.65)" stroke-linejoin="round">
		${cdxIconCheck}
	</g>
`

const markAsReadMaskId = 'cd-navPanel-markAsReadKnockout'
const markAsReadIcon = `
	<defs>
		<mask id="${markAsReadMaskId}" maskUnits="userSpaceOnUse"
			x="0" y="0" width="20" height="20" mask-type="luminance">
			<rect width="20" height="20" fill="white" />
			<g fill="black" stroke="black" stroke-width="6.4">${markAsReadCheck}</g>
		</mask>
	</defs>
	<g mask="url(#${markAsReadMaskId})">${cdxIconReload}</g>
	<g stroke="currentColor" stroke-width="1.05">${markAsReadCheck}</g>
`

/**
 * @param {'previous' | 'next'} direction
 * @returns {NavPanelButton}
 */
function createNewCommentJumpButton(direction) {
	const first = direction === 'previous'
	const button = new NavPanelButton({
		classes: ['cd-navPanel-jumpButton', 'cd-icon'],
		id: first ? 'cd-navPanel-jumpToFirstButton' : 'cd-navPanel-jumpToLastButton',
		tooltip: cd.s(first ? 'navpanel-jumpfirst' : 'navpanel-jumplast'),
		action: () => {
			commentManager.goToNewCommentInDirection(direction, true)
		},
	}).hide()
	button.element.setAttribute(
		'aria-keyshortcuts',
		`Shift+${String.fromCodePoint(newCommentNavigationKeyCodes[direction])}`,
	)
	$(button.element).append(createNewCommentNavigationIcon())

	return button
}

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
	 * @property {NavPanelButton} refreshButton
	 * @property {NavPanelButton} jumpToFirstButton
	 * @property {NewCommentNavButton} previousButton
	 * @property {NewCommentNavButton} nextButton
	 * @property {NavPanelButton} jumpToLastButton
	 * @property {boolean} hasNewComments
	 * @property {NavPanelButton} firstUnreadButton
	 * @property {NavPanelButton} commentFormButton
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
	 * @type {OO.ui.PopupWidget | undefined}
	 * @private
	 */
	newCommentJumpPopup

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
					const { state } = this
					if (!state || isInputFocused()) return

					// R
					if (keyCombination(event, 82)) {
						state.refreshButton.flashKeyboardPress()
						this.refreshClick()
					}

					/** @type {'shift'[]} */
					const navigationModifiers = event.shiftKey ? ['shift'] : []
					// W, S, Shift+W or Shift+S
					for (const direction of /** @type {const} */ (['previous', 'next'])) {
						if (
							!keyCombination(event, newCommentNavigationKeyCodes[direction], navigationModifiers)
						)
							continue
						if (!commentManager.goToNewCommentInDirection(direction, event.shiftKey)) continue

						const useSeparateButton =
							event.shiftKey && cd.settings.get('firstLastNewCommentButtons')
						if (useSeparateButton) {
							const button =
								direction === 'previous' ? state.jumpToFirstButton : state.jumpToLastButton
							button.flashKeyboardPress()
						} else {
							state[`${direction}Button`].flashKeyboardPress(event.shiftKey)
						}
					}

					// F
					if (keyCombination(event, 70)) {
						state.firstUnreadButton.flashKeyboardPress()
						commentManager.goToFirstUnreadComment()
					}

					// C
					if (keyCombination(event, 67)) {
						event.preventDefault()
						state.commentFormButton.flashKeyboardPress()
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

		this.state.refreshButton = new NavPanelButton({
			classes: ['cd-icon'],
			id: 'cd-navPanel-refreshButton',
			action: (event) => {
				this.refreshClick(isCmdModifierPressed(event))
			},
		})
		this.updateRefreshButton(0)

		this.state.jumpToFirstButton = createNewCommentJumpButton('previous')
		this.state.previousButton = new NewCommentNavButton('previous', (extreme) => {
			commentManager.goToNewCommentInDirection('previous', extreme)
		}).hide()
		this.state.nextButton = new NewCommentNavButton('next', (extreme) => {
			commentManager.goToNewCommentInDirection('next', extreme)
		}).hide()
		this.state.jumpToLastButton = createNewCommentJumpButton('next')
		controller.on('modifierChange', this.updateModifierState)
		this.updateModifierState(controller.getModifierState())
		window.addEventListener('blur', this.cancelNewCommentButtonPresses)

		this.state.firstUnreadButton = new NavPanelButton({
			id: 'cd-navPanel-firstUnseenButton',
			tooltip: cd.s('navpanel-firstunseen') + cd.mws('word-separator') + cd.mws('parentheses', 'F'),
			action: () => {
				commentManager.goToFirstUnreadComment()
			},
		}).hide()

		this.state.commentFormButton = new NavPanelButton({
			classes: ['cd-icon'],
			id: 'cd-navPanel-commentFormButton',
			tooltip: cd.s('navpanel-commentform') + cd.mws('word-separator') + cd.mws('parentheses', 'C'),
			action: () => {
				commentFormManager.goToNextCommentForm()
			},
		}).hide()
		$(this.state.commentFormButton.element).append(createIcon(cdxIconOngoingConversation, 16))

		this.$element.append(
			this.state.refreshButton.element,
			this.state.jumpToFirstButton.element,
			this.state.previousButton.element,
			this.state.nextButton.element,
			this.state.jumpToLastButton.element,
			this.state.firstUnreadButton.element,
			this.state.commentFormButton.element,
		)
		cd.settings.on('set', this.updateNew)
	}

	/**
	 * Remove the navigation panel.
	 *
	 * @private
	 */
	unmount() {
		if (!this.isMounted()) return

		cd.settings.off('set', this.updateNew)
		controller
			.off('viewportMove', this.updateNewCommentButtons)
			.off('modifierChange', this.updateModifierState)
		window.removeEventListener('blur', this.cancelNewCommentButtonPresses)
		this.cancelNewCommentButtonPresses()
		this.hideNewCommentJumpPopup()
		this.$element.remove()
		const thisTyped = /** @type {{ $element: undefined }} */ (this)
		thisTyped.$element = undefined
	}

	/**
	 * @param {import('./controller').ModifierState} modifiers
	 * @private
	 */
	updateModifierState = ({ shift, cmd }) => {
		this.$element?.toggleClass('cd-navPanel-shift', shift).toggleClass('cd-navPanel-cmd', cmd)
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
		this.hideNewCommentJumpPopup()
		this.state.hasNewComments = false
		this.state.jumpToFirstButton.hide()
		this.state.previousButton.hide()
		this.state.nextButton.hide()
		this.state.jumpToLastButton.hide()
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
	 * Update the new-comment buttons for the current comments and settings.
	 *
	 * @private
	 */
	updateNew = () => {
		if (!this.isMounted() || !this.state) return

		const hasNewComments = commentManager.getAll().some((comment) => comment.hasFlag('new'))
		this.state.hasNewComments = hasNewComments
		const separateButtons = cd.settings.get('firstLastNewCommentButtons')
		this.$element.toggleClass('cd-navPanel-separateButtons', separateButtons)
		const showJumpButtons = hasNewComments && separateButtons
		if (hasNewComments) {
			this.state.previousButton.setCombinedJump(!showJumpButtons)
			this.state.nextButton.setCombinedJump(!showJumpButtons)
			this.updateNewCommentButtons()
		} else {
			this.cancelNewCommentButtonPresses()
		}
		this.state.previousButton.toggle(hasNewComments)
		this.state.nextButton.toggle(hasNewComments)
		this.state.jumpToFirstButton.toggle(showJumpButtons)
		this.state.jumpToLastButton.toggle(showJumpButtons)
		if (hasNewComments && !showJumpButtons) {
			this.maybeOnboardToNewCommentJump()
		} else {
			this.hideNewCommentJumpPopup()
		}
	}

	/** @private */
	maybeOnboardToNewCommentJump() {
		if (!this.state || this.newCommentJumpPopup || cd.settings.get('newCommentJump-onboarded'))
			return
		// Keep OOUI's positioning container in the same viewport coordinates as the button.
		const $overlay = $('<div>')
			.addClass('cd-navPanel-jumpOnboardingOverlay noprint')
			.appendTo(document.body)
		const dismiss = new OO.ui.ButtonWidget({
			label: cd.s('educationpopup-dismiss'),
			flags: ['progressive', 'primary'],
		})
		dismiss.on('click', this.finishNewCommentJumpOnboarding)
		this.newCommentJumpPopup = new OO.ui.PopupWidget({
			icon: 'newspaper',
			label: cd.s('navpanel-jump-popup-title'),
			$content: mergeJquery(
				wrapHtml(
					cd.sParse(
						'navpanel-jump-popup-text',
						String.fromCodePoint(newCommentNavigationKeyCodes.previous),
						String.fromCodePoint(newCommentNavigationKeyCodes.next),
						'#cd-settings-link',
					),
					{
						callbacks: {
							'cd-notification-settings-firstLastNewCommentButtons': (_event, button) => {
								cd.settings.showDialogOnButtonClick(
									button,
									'navigationPanel',
									'.cd-setting-firstLastNewCommentButtons input',
								)
							},
						},
					},
				).children(),
				$('<p>').append(dismiss.$element),
			),
			head: true,
			hideCloseButton: true,
			$floatableContainer: $(this.state.nextButton.element),
			$container: $overlay,
			// The fixed panel can extend a border width outside the viewport.
			hideWhenOutOfView: false,
			autoFlip: false,
			padded: true,
			classes: ['cd-popup-onboarding', 'cd-navPanel-jumpOnboarding'],
		})
		$overlay.append(this.newCommentJumpPopup.$element)
		this.positionNewCommentJumpPopup()
		this.newCommentJumpPopup.toggle(true)
		controller
			.on('resize', this.positionNewCommentJumpPopup)
			.on('startReboot', this.hideNewCommentJumpPopup)
	}

	/** @private */
	positionNewCommentJumpPopup = () => {
		const panel = this.$element?.[0]
		if (!this.newCommentJumpPopup || !panel) return
		const { left, right } = panel.getBoundingClientRect()
		const onRight = left + right > window.innerWidth
		const rtl = getComputedStyle(document.body).direction === 'rtl'
		this.newCommentJumpPopup.setPosition(onRight === rtl ? 'after' : 'before')
	}

	/** @private */
	finishNewCommentJumpOnboarding = () => {
		this.hideNewCommentJumpPopup()
		if (!cd.settings.get('newCommentJump-onboarded')) {
			cd.settings.saveSettingOnTheFly('newCommentJump-onboarded', true)
		}
	}

	/** @private */
	hideNewCommentJumpPopup = () => {
		if (!this.newCommentJumpPopup) return
		controller
			.off('resize', this.positionNewCommentJumpPopup)
			.off('startReboot', this.hideNewCommentJumpPopup)
		this.newCommentJumpPopup.toggle(false)
		this.newCommentJumpPopup.$element.parent().remove()
		this.newCommentJumpPopup = undefined
	}

	/**
	 * Update which new-comment navigation actions have a target outside the viewport.
	 *
	 * @private
	 */
	updateNewCommentButtons = () => {
		if (!this.isMounted() || !this.state?.hasNewComments) return

		const { previous, next } = commentManager.getNewCommentTargets()
		const firstAvailable = Boolean(
			commentManager.getNewCommentTarget('previous', { extreme: true }),
		)
		const lastAvailable = Boolean(commentManager.getNewCommentTarget('next', { extreme: true }))
		this.state.previousButton.setAvailability(Boolean(previous), firstAvailable)
		this.state.nextButton.setAvailability(Boolean(next), lastAvailable)
		this.state.jumpToFirstButton.setDisabled(!firstAvailable)
		this.state.jumpToLastButton.setDisabled(!lastAvailable)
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
				createIcon(markAsReadIcon, 16).addClass('cd-navPanel-markAsReadIcon'),
			)
			.toggleClass('cd-navPanel-addedCommentCount', Boolean(commentCount))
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
