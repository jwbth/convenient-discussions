import AutocompleteManager from './AutocompleteManager'
import getProcessDialogClass from './ProcessDialog'
import Pseudolink from './Pseudolink'
import TextInputWidget from './TextInputWidget'
import cd from './loader/cd'
import { showDiscardDialog } from './messageDialog'
import {
	describeMoveSectionError,
	getMoveSectionDialogTitle,
	getMoveTarget,
	hasMoveSectionChanges,
	loadMoveSectionDialog,
	moveSection,
	MOVE_SUMMARY_AUTOCOMPLETE_TYPES,
	MOVE_SUMMARY_MAX_LENGTH,
	renderMoveSectionSuccess,
} from './moveSectionDialogContent'
import { sleep } from './shared/utils-general'
import { createCheckboxControl, createTitleControl } from './utils-oojs'
import { es6ClassToOoJsClass } from './utils-oojs-class'

// eslint-disable-next-line jsdoc/require-jsdoc
export default function getMoveSectionDialogClass() {
	/**
	 * Class used to create a move section dialog.
	 *
	 * @augments ProcessDialog
	 */
	class MoveSectionDialog extends getProcessDialogClass() {
		// @ts-expect-error: https://phabricator.wikimedia.org/T358416
		static name = 'moveSectionDialog'

		static title = getMoveSectionDialogTitle('move')

		static actions = /** @type {const} */ ([
			{
				action: 'close',
				modes: ['move', 'success'],
				flags: ['safe', 'close'],
				disabled: true,
			},
			{
				action: 'move',
				modes: ['move'],
				label: cd.s('msd-move'),
				flags: ['primary', 'progressive'],
				disabled: true,
			},
		])

		/** @type {OO.ui.StackLayout} */
		stack

		/** @type {OO.ui.PanelLayout} */
		loadingPanel

		/** @type {OO.ui.PanelLayout} */
		movePanel

		/** @type {OO.ui.PanelLayout} */
		successPanel

		/** @type {import('./moveSectionDialogContent').MoveSectionAction} */
		action = 'move'

		/** @type {Awaited<ReturnType<typeof loadMoveSectionDialog>> | undefined} */
		initialValues

		/**
		 * @typedef {object} MoveSectionDialogControlTypes
		 * @property {'title'} title
		 * @property {'checkbox'} keepLink
		 * @property {'checkbox'} chronologicalOrder
		 * @property {'text'} summaryEnding
		 */
		controls = /** @type {ControlTypesByName<MoveSectionDialogControlTypes>} */ ({})

		/**
		 * Create a move section dialog.
		 *
		 * @param {import('./Section').default} section
		 */
		constructor(section) {
			super()
			this.section = section
		}

		/**
		 * OOUI native method to get the height of the window body.
		 *
		 * @override
		 * @returns {number}
		 * @see https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.ProcessDialog.html#getBodyHeight
		 * @ignore
		 */
		getBodyHeight() {
			return this.$errorItems ? this.$errors[0].scrollHeight : this.$body[0].scrollHeight
		}

		/**
		 * OOUI native method that initializes window contents.
		 *
		 * @override
		 * @see https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.ProcessDialog.html#initialize
		 * @see https://www.mediawiki.org/wiki/OOUI/Windows#Window_lifecycle
		 * @ignore
		 */
		initialize() {
			super.initialize()

			this.pushPending()

			this.loadingPanel = new OO.ui.PanelLayout({
				padded: true,
				expanded: false,
			})
			this.loadingPanel.$element.append($('<div>').text(cd.s('loading-ellipsis')))

			this.movePanel = new OO.ui.PanelLayout({
				padded: true,
				expanded: false,
			})

			this.successPanel = new OO.ui.PanelLayout({
				padded: true,
				expanded: false,
			})

			this.stack = new OO.ui.StackLayout({
				items: [this.loadingPanel, this.movePanel, this.successPanel],
			})
			this.$body.append(this.stack.$element)

			return this
		}

		/**
		 * OOUI native method that returns a "setup" process which is used to set up a window for use in a
		 * particular context, based on the `data` argument.
		 *
		 * @override
		 * @param {object} [data] Dialog opening data
		 * @param {import('./moveSectionDialogContent').MoveSectionAction} [data.action] Action type
		 * @returns {OO.ui.Process}
		 * @see https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.ProcessDialog.html#getSetupProcess
		 * @see https://www.mediawiki.org/wiki/OOUI/Windows#Window_lifecycle
		 * @ignore
		 */
		getSetupProcess(data) {
			return super.getSetupProcess(data).next(() => {
				this.action = data?.action || 'move'
				this.stack.setItem(this.loadingPanel)
				this.actions.setMode('move')

				// @ts-ignore: private prop
				this.title.setLabel(getMoveSectionDialogTitle(this.action))
			})
		}

		/**
		 * OOUI native method that returns a "ready" process which is used to ready a window for use in a
		 * particular context, based on the `data` argument.
		 *
		 * @override
		 * @param {object} data Window opening data
		 * @returns {OO.ui.Process}
		 * @see https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.ProcessDialog.html#getReadyProcess
		 * @see https://www.mediawiki.org/wiki/OOUI/Windows#Window_lifecycle
		 * @ignore
		 */
		getReadyProcess(data) {
			return super.getReadyProcess(data).next(async () => {
				let values
				try {
					;[values] = await Promise.all([
						loadMoveSectionDialog(this.section, this.action),
						mw.loader.using('mediawiki.widgets'),
					])
				} catch (error) {
					this.abort(error)

					return
				}

				this.controls.title = createTitleControl({
					label: cd.s('msd-targetpage'),
					$overlay: this.$overlay,
					excludeCurrentPage: true,
					showMissing: false,
					showSuggestionsOnFocus: false,
					value: values.title,
					validate: (value) => Boolean(getMoveTarget(this.section, value)),
				})

				this.controls.title.input.on('change', this.onTitleInputChange).on('enter', () => {
					if (!this.actions.get({ actions: 'move' })[0].isDisabled()) {
						this.executeAction('move')
					}
				})

				this.controls.keepLink = createCheckboxControl({
					value: 'keepLink',
					selected: values.keepLink,
					label: cd.s('msd-keeplink'),
				})
				this.controls.chronologicalOrder = createCheckboxControl({
					value: 'chronologicalOrder',
					selected: values.chronologicalOrder,
					label: cd.s('msd-chronologicalorder'),
				})

				this.controls.summaryEnding = /** @type {TextControl} */ ({})
				this.controls.summaryEnding.input = new TextInputWidget({
					// TODO: Take into account the whole summary length, updating the maximum value dynamically.
					maxLength: MOVE_SUMMARY_MAX_LENGTH,
				})
				this.summaryEndingAutocomplete = new AutocompleteManager({
					types: MOVE_SUMMARY_AUTOCOMPLETE_TYPES,
					inputs: [this.controls.summaryEnding.input],
				})
				this.summaryEndingAutocomplete.init()
				this.controls.summaryEnding.field = new OO.ui.FieldLayout(
					this.controls.summaryEnding.input,
					{
						label: cd.s('msd-summaryending'),
						align: 'top',
					},
				)

				this.movePanel.$element.append(
					this.controls.title.field.$element,
					...values.suggestions.map((title) =>
						new Pseudolink({ label: title, input: this.controls.title.input }).element,
					),
					this.controls.keepLink.field.$element,
					this.controls.chronologicalOrder.field.$element,
					this.controls.summaryEnding.field.$element,
				)
				this.controls.keepLink.field.toggle(values.showKeepLink)
				this.controls.chronologicalOrder.field.toggle(values.showChronologicalOrder)

				this.initialValues = values
				this.stack.setItem(this.movePanel)
				this.controls.title.input.focus()
				this.onTitleInputChange()
				this.actions.setAbilities({ close: true })

				// A dirty workaround to avoid a scrollbar appearing when the window is loading. Couldn't
				// figure out a way to do this out of the box.
				this.$body.css('overflow', 'hidden')
				sleep(500).then(() => {
					this.$body.css('overflow', '')
				})

				this.updateSize()
				this.popPending()
			})
		}

		/**
		 * OOUI native method that returns a process for taking action.
		 *
		 * @override
		 * @param {(typeof MoveSectionDialog.actions)[number]['action']} action Symbolic name of the
		 *   action.
		 * @returns {OO.ui.Process}
		 * @see https://doc.wikimedia.org/oojs-ui/master/js/OO.ui.ProcessDialog.html#getActionProcess
		 * @ignore
		 */
		getActionProcess(action) {
			if (action === 'move') {
				return new OO.ui.Process(async () => {
					this.pushPending()
					this.controls.title.input.$input.trigger('blur')

					let targetLink
					try {
						targetLink = await moveSection(this.section, this.action, this.getValues())
					} catch (error) {
						this.abort(error)

						return
					}

					this.successPanel.$element.append(renderMoveSectionSuccess(targetLink, 'div'))

					this.stack.setItem(this.successPanel)
					this.actions.setMode('success')
					this.popPending()
				})
			}

			return new OO.ui.Process(async () => {
				if (
					this.$errorItems ||
					this.stack.getCurrentItem() !== this.movePanel ||
					!this.initialValues ||
					!hasMoveSectionChanges(this.getValues(), this.initialValues) ||
					await showDiscardDialog()
				) {
					this.close()
				}
			})
		}

		/**
		 * @returns {import('./moveSectionDialogContent').MoveSectionValues}
		 */
		getValues() {
			return {
				title: this.controls.title.input.getValue(),
				keepLink: this.controls.keepLink.input.isSelected(),
				chronologicalOrder: this.controls.chronologicalOrder.input.isSelected(),
				summaryEnding: this.controls.summaryEnding.input.getValue(),
			}
		}

		/**
		 * Handler of the event of change of the title input.
		 *
		 * @protected
		 */
		onTitleInputChange = async () => {
			let move = true
			await this.controls.title.input.getValidity().catch(() => {
				move = false
			})
			this.actions.setAbilities({ move })
		}

		/**
		 * Abort an operation and show an error.
		 *
		 * @param {unknown} error
		 * @protected
		 */
		abort(error) {
			const { message, recoverable, closeOnDismiss } = describeMoveSectionError(
				error,
				() => this.close(),
			)

			this.showErrors(new OO.ui.Error(message, { recoverable }))
			this.$errors.find('.oo-ui-buttonElement-button').on('click', () => {
				if (closeOnDismiss) {
					this.close()
				} else {
					this.updateSize()
				}
			})

			this.actions.setAbilities({
				close: true,
				move: recoverable,
			})

			this.updateSize()
			this.popPending()
		}

		/**
		 * @override
		 * @param {object} [data]
		 * @returns {OO.ui.Process}
		 * @ignore
		 */
		getTeardownProcess(data) {
			return super.getTeardownProcess(data).next(() => {
				this.summaryEndingAutocomplete?.terminate()
			})
		}
	}

	es6ClassToOoJsClass(MoveSectionDialog)

	return MoveSectionDialog
}
