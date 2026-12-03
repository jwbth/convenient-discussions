import CommentLinksAutocomplete from './CommentLinksAutocomplete'
import MentionsAutocomplete from './MentionsAutocomplete'
import TagsAutocomplete from './TagsAutocomplete'
import TemplatesAutocomplete from './TemplatesAutocomplete'
import WikilinksAutocomplete from './WikilinksAutocomplete'
import { getReplacements } from './autocompleteInsertion'
import cd from './loader/cd'
import Tribute from './tribute/Tribute'

/**
 * @typedef {'mentions' | 'commentLinks' | 'wikilinks' | 'templates' | 'tags'} AutocompleteType
 */

/** @type {Record<AutocompleteType, new (options: AutocompleteConfigShared) => import('./BaseAutocomplete').default>} */
const autocompleteClasses = {
	mentions: MentionsAutocomplete,
	commentLinks: CommentLinksAutocomplete,
	wikilinks: WikilinksAutocomplete,
	templates: TemplatesAutocomplete,
	tags: TagsAutocomplete,
}

const eventNamespace = '.cdAutocomplete'

/**
 * @typedef {Parameters<
 *   Exclude<
 *     import('./tribute/Tribute').TributeCollectionSpecific<import('./BaseAutocomplete').Option>['values'],
 *     import('./BaseAutocomplete').Option[]
 *   >
 * >[1]} ProcessOptions
 */

/**
 * @typedef {object} AutocompleteConfigShared
 * @property {any[]} [default] Default set of entries to search across (may be more narrow than the
 *   list of all potential values, as in the case of user names)
 * @property {(() => any[])} [defaultLazy] Function for lazy loading of the defaults
 * @property {() => import('./autocompleteInsertion').Insertion} [getInsertionFromEntry] Function
 *   that transforms the entry into the insertion data that is actually inserted
 * @property {AnyByKey} [data] Any additional data to be used by methods
 */

/**
 * Autocomplete manager class that coordinates type-specific autocomplete instances. This class
 * replaces the monolithic Autocomplete class with a cleaner architecture that delegates to
 * specialized autocomplete classes for each type.
 */
class AutocompleteManager {
	/**
	 * Maximum number of displayed autocomplete items.
	 */
	itemLimit = 10

	/**
	 * Target elements of the inputs.
	 *
	 * @type {HTMLElement[]}
	 * @private
	 */
	elements = []

	/** @type {WeakSet<HTMLElement>} @private */
	nativeAutocompleteElements = new WeakSet()

	/**
	 * Create an autocomplete manager instance. An instance is a set of settings and inputs to which
	 * these settings apply.
	 *
	 * @param {object} options
	 * @param {AutocompleteType[]} options.types Which values should be autocompleted.
	 * @param {(import('./TextInputWidget').default | HTMLInputElement)[]} options.inputs CD widgets
	 *   (including CodeMirror adapters) or native text inputs.
	 * @param {Partial<Record<AutocompleteType, object>>} [options.typeConfigs] Configuration objects
	 *   for each autocomplete type, passed to the autocomplete factory when creating instances.
	 */
	constructor({ types, inputs, typeConfigs = {} }) {
		/** @type {AutocompleteType[]} @private */
		this.types = cd.settings.get('autocompleteTypes')

		/** @type {boolean} */
		this.useTemplateData = cd.settings.get('useTemplateData')

		types = types.filter((type) => this.types.includes(type))

		/**
		 * Map of autocomplete type to autocomplete instance.
		 *
		 * @type {Map<AutocompleteType, import('./BaseAutocomplete').default>}
		 * @private
		 */
		this.autocompleteInstances = new Map()

		// Create type-specific autocomplete instances
		this.createAutocompleteInstances(types, typeConfigs)

		/**
		 * {@link https://github.com/zurb/tribute Tribute} object.
		 *
		 * @type {Tribute}
		 */
		this.tribute = new Tribute({
			collection: this.getCollections(),
			allowSpaces: true,
			menuItemLimit: this.itemLimit,
			noMatchTemplate: () => null,
			containerClass: 'tribute-container cd-autocompleteContainer',
			direction: cd.g.contentDirection,
		})

		/**
		 * Inputs that have the autocomplete attached.
		 *
		 * @type {(import('./TextInputWidget').default | HTMLInputElement)[]}
		 * @private
		 */
		this.inputs = inputs
	}

	/**
	 * Create autocomplete instances for the specified types.
	 *
	 * @param {AutocompleteType[]} types Types to create instances for
	 * @param {Partial<Record<AutocompleteType, any>>} typeConfigs Configuration objects for each type
	 * @private
	 */
	createAutocompleteInstances(types, typeConfigs) {
		types.forEach((type) => {
			const config = typeConfigs[type] || {}
			const instance = new autocompleteClasses[type](config)
			instance.manager = this
			this.autocompleteInstances.set(type, instance)
		})
	}

	/**
	 * Initialize autocomplete for the inputs.
	 */
	init() {
		this.elements = this.inputs.flatMap((input) => {
			const isInputElement = input instanceof HTMLInputElement
			const $element = isInputElement ? $(input) : input.getEditableElement()
			if (!isInputElement && cd.settings.get('useNativeAutocomplete') && input.isCodeMirrorActive()) {
				if (!this.autocompleteInstances.has('mentions')) return []
				this.nativeAutocompleteElements.add($element[0])
			}

			this.tribute.attach($element[0])
			$element
				.trigger('autocomplete-attached', { autocompleteManager: this })
				.on('tribute-active-true' + eventNamespace, () => {
					AutocompleteManager.activeMenu = this.tribute.menu
				})
				.on('tribute-active-false' + eventNamespace, () => {
					delete AutocompleteManager.activeMenu
				})
			if (!isInputElement && input instanceof OO.ui.MultilineTextInputWidget) {
				input.on('resize', () => {
					this.tribute.menuEvents.windowResizeEvent?.()
				})
			}

			return [$element[0]]
		})
	}

	/**
	 * Remove event handlers.
	 */
	terminate() {
		this.elements.forEach((element) => {
			this.nativeAutocompleteElements.delete(element)
			this.tribute.detach(element)
			$(element)
				.off(eventNamespace)
				.trigger('autocomplete-detached.cd', { autocompleteManager: this })
		})
	}

	/**
	 * Get the list of collections for all configured autocomplete types.
	 *
	 * @returns {import('./tribute/Tribute').TributeCollection[]}
	 * @private
	 */
	getCollections() {
		const collections = []

		for (const [type, instance] of this.autocompleteInstances) {
			collections.push(
				/** @type {import('./tribute/Tribute').TributeCollection<import('./BaseAutocomplete').Option>} */ ({
					lookup: 'label',
					label: instance.getLabel(),
					trigger: instance.getTrigger(),
					isEnabled: (element) =>
						type === 'mentions' || !this.nativeAutocompleteElements.has(element),
					searchOpts: { skip: true },
					selectTemplate: this.onOptionChoose,
					values: async (/** @type {string} */ text, /** @type {ProcessOptions} */ callback) => {
						await instance.getValues(text, callback)
					},

					// Add type-specific properties from the instance
					...instance.getCollectionProperties(),
				}),
			)
		}

		return collections
	}

	/**
	 * Get the triggers enabled on an editable element.
	 *
	 * @param {HTMLElement} element
	 * @returns {string[]}
	 */
	getTriggers(element) {
		return this.tribute.triggers(element)
	}

	/**
	 * Get the Replacements that choosing an option makes in the input.
	 *
	 * @param {import('./tribute/Tribute').TributeSearchResults<import('./BaseAutocomplete').Option<any>> | undefined} option
	 * @param {KeyboardEvent | MouseEvent} event
	 * @param {import('./tribute/Tribute').TriggerContext} context
	 * @returns {import('./TextInputWidgetMixin').TextReplacement[]}
	 */
	onOptionChoose = (option, event, context) => {
		if (!option) {
			return []
		}

		const autocomplete = option.original.autocomplete

		const element = /** @type {HTMLInputElement | HTMLTextAreaElement} */ (
			this.tribute.current.element
		)
		const input = this.inputs.find(
			/**
			 * @param {import('./TextInputWidget').default | HTMLInputElement} candidate
			 * @returns {candidate is import('./TextInputWidget').default}
			 */
			(candidate) =>
				!(candidate instanceof HTMLInputElement) && candidate.getEditableElement()[0] === element,
		)
		const from = element.selectionStart
		const to = element.selectionEnd
		const replacements = getReplacements({
			getInsertion: (keys) => autocomplete.getInsertionFromEntry(option.original.entry, keys),
			event,
			isMac: navigator.platform.includes('Mac'),
			traits: autocomplete,
			context,
			text: element.value,
			selectionRanges:
				input?.getSelectionRanges() ?? (from === null || to === null ? [] : [{ from, to }]),
			savedSelections: input?.getAutocompleteSavedSelection() || [],
		})
		autocomplete.afterOptionChoose(option, event, input)

		return replacements
	}

	// Static properties and methods for backward compatibility

	/** @type {HTMLElement|undefined} */
	static activeMenu

	/**
	 * Get the active autocomplete menu element.
	 *
	 * @returns {Element|undefined}
	 */
	static getActiveMenu() {
		return this.activeMenu
	}
}

export default AutocompleteManager
