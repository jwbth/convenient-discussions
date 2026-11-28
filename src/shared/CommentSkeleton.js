import CdError from './CdError'
import ElementsAndTextTreeWalker from './ElementsAndTextTreeWalker'
import ElementsTreeWalker from './ElementsTreeWalker'
import cd from './cd'
import {
	generateFixedPosTimestamp,
	genericGetOldestOrNewestByDateProp,
	isDomHandlerElement,
	isElement,
	isHeadingNode,
	isInline,
	isMetadataNode,
	isText,
	spacesToUnderlines,
	unique,
} from './utils-general'

/**
 * Class containing the main properties of a comment and building it from a signature (we should
 * probably extract `CommentParser` from it). It is extended by {@link Comment}. This class is the
 * only one used in the worker context for comments.
 *
 * @template {AnyNode} [N=AnyNode]
 */
class CommentSkeleton {
	/** @type {string} */
	static revealIpButtonClass = 'ext-checkuser-tempaccount-reveal-ip-button'

	static userInfoCardButtonClass = 'ext-checkuser-userinfocard-button'

	/**
	 * Comment parts. They are not guaranteed to match the elements after some point (due to
	 * `CommentSkeleton#wrapHighlightables`, `CommentSkeleton#fixEndLevel`) calls.
	 *
	 * @type {CommentPart[]}
	 */
	parts

	/**
	 * Comment elements that are highlightable.
	 *
	 * Keep in mind that elements may be replaced, and property values will need to be updated. See
	 * {@link Comment#replaceElement}.
	 *
	 * @type {ElementFor<N>[]}
	 */
	highlightables

	/**
	 * Comment level. A level is a number representing the number of indentation characters
	 * preceding the comment (no indentation means zeroth level).
	 *
	 * @type {number}
	 */
	level

	/**
	 * {@link Comment#level Comment level} that takes into account `{{outdent}}` templates.
	 *
	 * @type {number}
	 */
	logicalLevel

	/** @type {import('./SectionSkeleton').default<N> | undefined} */
	section

	/**
	 * @type {{
	 *   level?: CommentSkeleton | undefined;
	 *   logicalLevel?: CommentSkeleton | undefined;
	 * }}
	 */
	cachedParent = {}

	/**
	 * Is the heading that was thought to precede the comment actually placed after the first comment
	 * element (due to weird markup).
	 *
	 * @type {boolean}
	 */
	headingAfterFirstElement

	/**
	 * Is the comment preceded by a heading.
	 *
	 * @type {boolean}
	 */
	followsHeading

	/**
	 * _For internal use._ Comment signature element.
	 *
	 * @type {ElementLike}
	 */
	signatureElement

	/**
	 * Comment signature text.
	 *
	 * @type {string}
	 */
	signatureText

	/**
	 * Comment date.
	 *
	 * @type {Date | undefined}
	 */
	date

	/**
	 * Comment author name.
	 *
	 * @type {string}
	 */
	authorName

	/**
	 * Comment timestamp text (for debugging).
	 *
	 * @type {string | undefined}
	 */
	timestampText

	/**
	 * Comment ID.
	 *
	 * @type {string | undefined}
	 */
	id

	/**
	 * Comment index. Same as the index in the array returned by
	 * {@link module:commentManager.getAll}.
	 *
	 * @type {number}
	 */
	index

	/**
	 * Comment timestamp as originally present on the page.
	 *
	 * @type {string|undefined}
	 */
	timestamp

	/**
	 * _For internal use._ Comment timestamp element.
	 *
	 * @type {ElementFor<N> | undefined}
	 */
	timestampElement

	/**
	 * Additional signatures in this comment (that go after the "official" signature).
	 *
	 * @type {import('./Parser.js').SignatureTarget<N>[]}
	 */
	extraSignatures

	/**
	 * _For internal use._ User page (in the "User" namespace) link element.
	 *
	 * @type {ElementFor<N> | undefined}
	 */
	authorLink

	/**
	 * _For internal use._ User talk page (in the "User talk" namespace) link element.
	 *
	 * @type {ElementFor<N> | undefined}
	 */
	authorTalkLink

	/**
	 * _For internal use._ User contributions link element. (This is only for checking the class for
	 * the "indefinitely blocked" state.)
	 *
	 * @type {ElementFor<N> | undefined}
	 */
	contribsNotForeignLink

	/**
	 * Does the comment belong to the current user.
	 *
	 * @type {boolean}
	 * @protected
	 */
	own

	/**
	 * Is the comment unsigned or not properly signed (an unsigned template class is present).
	 *
	 * Not used anywhere in the script yet.
	 *
	 * @type {boolean}
	 * @private
	 */
	unsigned

	/**
	 * _For internal use._ Elements containing all parts of the comment.
	 *
	 * @type {ElementFor<N>[]}
	 */
	elements

	/**
	 * Does the comment open a section (has a heading as the first element and is placed at the
	 * zeroth level).
	 *
	 * @type {boolean}
	 * @protected
	 */
	openingSection

	/**
	 * Is the comment outdented with the `{{outdent}}` template.
	 *
	 * @type {boolean}
	 * @private
	 */
	outdented

	/**
	 * Create a comment skeleton instance.
	 *
	 * @param {import('./Parser').default<N>} parser
	 * @param {import('./Parser').SignatureTarget<N>} signature Signature object returned by
	 *   {@link Parser#findSignatures}.
	 * @param {import('./Parser').Target<N>[]} targets
	 * @throws {CdError}
	 */
	constructor(parser, signature, targets) {
		this.parser = parser

		const signatureIndex = targets.indexOf(signature)

		this.followsHeading = targets[signatureIndex - 1]?.type === 'heading'
		this.signatureElement = signature.element
		this.signatureText = this.getSignatureText()
		this.date = signature.date
		this.authorName = signature.authorName
		this.id = CommentSkeleton.generateId(this.date, this.authorName, parser.existingCommentIds)

		// Identify all comment nodes and save a path to them. The parameter is the heading element
		// preceding the comment.
		const precedingHeadingElement = this.followsHeading
			? targets[signatureIndex - 1].element
			: undefined
		this.collectParts(precedingHeadingElement)

		// Remove parts contained by other parts.
		this.removeNestedParts()

		// <td> content instead of <thead>, <tbody>, <th>, <tr>, <td> where appropriate. This should be
		// above wrapInlineParts() because this step may produce text nodes that need to be wrapped.
		this.replaceTableInternalsWithContent()

		// We may need to enclose sibling sequences in a <div> tag in order for them not to be bare (we
		// can't get a bounding client rectangle for text nodes, can't specify margins for them etc.).
		this.wrapInlineParts()

		// At this point, we can safely remove unnecessary nodes.
		this.filterParts()

		this.parts.reverse()

		// <dd>, <li> instead of <dl>, <ul>, <ol> where appropriate.
		this.replaceListsWithItems()

		// Wrap <ol> into <div> or <dl> & <dd> if the comment starts with numbered list items.
		this.wrapNumberedList()

		this.index = cd.comments.length

		// Double spaces are from removed dir marks.
		this.timestamp = signature.timestampText?.replace(/ {2,}/g, ' ')

		// For debugging
		this.timestampText = signature.timestampText

		this.timestampElement = signature.timestampElement
		this.extraSignatures = signature.extraSignatures
		this.authorLink = signature.authorLink
		this.authorTalkLink = signature.authorTalkLink
		this.contribsNotForeignLink = signature.contribsNotForeignLink
		this.own = this.authorName === cd.g.userName
		this.unsigned = signature.isUnsigned
		this.elements = this.parts.map((part) => /** @type {ElementFor<N>} */ (part.node))

		this.headingAfterFirstElement = Boolean(
			precedingHeadingElement &&
			this.elements[0] &&
			this.parser.context.follows(
				/** @type {NodeFor<N>} */ (precedingHeadingElement),
				/** @type {NodeFor<N>} */ (this.elements[0]),
			),
		)

		this.updateHighlightables()
		this.updateLevels()

		if (this.parts[0].isHeading && this.level !== 0) {
			this.parts.shift()
			this.elements.shift()
		}

		this.openingSection = this.parts[0].isHeading

		this.addAttributes()

		this.section = undefined
		this.outdented = false

		signature.comment = this
	}

	/**
	 * Get signature text without injected controls or additional excluded elements.
	 *
	 * @param {string[]} [excludeClasses]
	 * @returns {string}
	 * @protected
	 */
	getSignatureText(excludeClasses = []) {
		const signatureElement = this.signatureElement
		// Avoid cloning ordinary signatures on every page and worker parse.
		if (
			!excludeClasses.length &&
			!signatureElement.getElementsByClassName(CommentSkeleton.revealIpButtonClass, 1).length
		) {
			return signatureElement.textContent
		}

		const clone = isDomHandlerElement(signatureElement)
			? signatureElement.cloneNode(true)
			: /** @type {Element} */ (signatureElement.cloneNode(true))
		const selector = [CommentSkeleton.revealIpButtonClass, ...excludeClasses]
			.map((className) => `.${className}`)
			.join(', ')
		clone.querySelectorAll(selector).forEach((element) => element.remove())

		return clone.textContent
	}

	/**
	 * Check if a comment (skeleton) or signature has all timestamp-related properties set.
	 *
	 * @template {AnyNode} N
	 * @param {CommentSkeleton<N> | import('./Parser').SignatureTarget<N> | undefined} obj
	 * @returns {obj is (CommentSkeleton<N> & { date: Date; timestampElement: ElementFor<N>; timestamp: string }) | (import('./Parser').SignatureTarget<N> & { date: Date; timestampElement: ElementFor<N>; timestampText: string })}
	 */
	static hasTimestamp(obj) {
		return Boolean(
			(obj?.date && obj.timestampElement && /** @type {CommentSkeleton} */ (obj).timestamp) ||
			/** @type {import('./Parser').SignatureTarget} */ (obj).timestampText,
		)
	}

	/**
	 * Check if the comment has all timestamp-related properties set.
	 *
	 * @returns {this is this & { date: Date; timestampElement: ElementFor<N>; timestamp: string }}
	 */
	hasTimestamp() {
		return CommentSkeleton.hasTimestamp(this)
	}

	/**
	 * Does the comment belong to the current user.
	 *
	 * @returns {boolean}
	 */
	isOwn() {
		return this.own
	}

	/**
	 * Is the comment unsigned or not properly signed (an unsigned template class is present).
	 *
	 * @returns {boolean}
	 */
	isUnsigned() {
		return this.unsigned
	}

	/**
	 * Is the comment outdented with the `{{outdent}}` template.
	 *
	 * @returns {boolean}
	 */
	isOutdented() {
		return this.outdented
	}

	/**
	 * Set whether the comment is outdented.
	 *
	 * @param {boolean} value
	 */
	setOutdented(value) {
		this.outdented = value
	}

	/** @typedef {'start'|'back'|'up'|'dive'|'replaced'} Step */

	/**
	 * @template {AnyNode} [T=AnyNode]
	 * @typedef {object} CommentPart
	 * @property {T} node
	 * @property {boolean} isTextNode
	 * @property {boolean} isHeading
	 * @property {boolean} hasCurrentSignature
	 * @property {boolean} hasForeignComponents
	 * @property {Step} step
	 */

	/**
	 * Get the nodes to start the traversal from.
	 *
	 * @param {ElementsAndTextTreeWalker} treeWalker
	 * @returns {[CommentPart[], ElementLike | undefined]}
	 * @private
	 */
	getStartNodes(treeWalker) {
		while (isInline(/** @type {HTMLElement} */ (treeWalker.currentNode.parentElement))) {
			treeWalker.parentNode()
		}
		const farthestInlineAncestor = treeWalker.currentNode

		/*
			The markup:

				* Smth. [signature]
				** Smth.
				*: Smth. [signature]

			or

				** Smth. [signature]
				** Smth.
				*: Smth. [signature]

			produces a DOM where the second line is not a part of the first comment, but there is only
			the first comment's signature in the DOM subtree related to the second line. We need to
			acknowledge there is a foreign not inline element here to be able to tell comment boundaries
			accurately (inline elements in most cases are continuations of the same comment).
		*/
		let firstForeignComponentAfter
		while (!firstForeignComponentAfter) {
			while (
				(!treeWalker.currentNode.nextSibling ||
					!(
						isElement(treeWalker.currentNode.nextSibling) ||
						isText(treeWalker.currentNode.nextSibling)
					)) &&
				treeWalker.parentNode()
			);
			if (!treeWalker.nextSibling()) break

			if (!isInline(treeWalker.currentNode, true) && !isMetadataNode(treeWalker.currentNode)) {
				firstForeignComponentAfter = /** @type {ElementLike} */ (treeWalker.currentNode)
			}
		}

		// As an optimization, avoid adding every text node of the comment to the array of its parts if
		// possible. Add their common container instead.
		/** @type {CommentPart[]} */
		const parts = []
		const fiaParentElement = /** @type {ElementLike} */ (farthestInlineAncestor.parentElement)
		if (
			(firstForeignComponentAfter &&
				this.parser.constructor.contains(fiaParentElement, firstForeignComponentAfter)) ||
			// Cases when the comment has no wrapper that contains only that comment (for example,
			// https://ru.wikipedia.org/wiki/Project:Форум/Архив/Технический/2020/10#202010140847_AndreiK).
			// The second parameter of .getElementsByClassName() is an optimization for the worker
			// context.
			fiaParentElement.getElementsByClassName('cd-signature', 2).length > 1 ||
			!this.isElementEligible(fiaParentElement, treeWalker, 'start') ||
			// Outdent templates in the same item element. TODO: add a test for this case (e.g.
			// https://ru.wikipedia.org/wiki/Википедия:Голосования/Срочное_включение_нового_Vector#c-Iniquity-20240204205500-AndyVolykhov-20240204201000)
			this.parser
				.getChildElements(fiaParentElement)
				.some((child) => CommentSkeleton.elementHasAnyClass(child, this.parser.rejectClasses))
		) {
			// Collect inline parts after the signature
			treeWalker.currentNode = farthestInlineAncestor
			while (treeWalker.nextSibling()) {
				if (isInline(treeWalker.currentNode, true) || isMetadataNode(treeWalker.currentNode)) {
					parts.push({
						node: treeWalker.currentNode,
						isTextNode: isText(treeWalker.currentNode),
						isHeading: false,
						hasCurrentSignature: false,
						hasForeignComponents: false,
						step: 'start',
					})
				} else {
					break
				}
			}
			parts.reverse()

			treeWalker.currentNode = farthestInlineAncestor
		} else {
			treeWalker.currentNode = /** @type {ElementLike} */ (farthestInlineAncestor.parentElement)
		}
		parts.push({
			node: treeWalker.currentNode,
			isTextNode: false,
			isHeading: false,
			hasCurrentSignature: true,
			hasForeignComponents: false,
			step: 'start',
		})

		return [parts, firstForeignComponentAfter]
	}

	/**
	 * Determine whether the provided element is a cell of a table containing multiple signatures.
	 *
	 * @param {ElementLike} element
	 * @returns {boolean}
	 * @private
	 */
	isCellOfMultiCommentTable(element) {
		if (!['TD', 'TH'].includes(element.tagName)) {
			return false
		}
		let table
		for (
			let /** @type {ElementLike | null} */ n = element;
			!table && n && n !== this.parser.context.rootElement;
			n = n.parentElement
		) {
			if (n.tagName === 'TABLE') {
				table = n
			}
		}

		return !table || table.getElementsByClassName('cd-signature', 2).length > 1
	}

	/**
	 * Check if an element has any of the specified classes.
	 *
	 * @param {ElementLike | undefined} element
	 * @param {string[]} classes
	 * @returns {boolean}
	 * @protected
	 */
	static elementHasAnyClass(element, classes) {
		return classes.some((name) => element?.classList.contains(name))
	}

	/**
	 * Check if an element is eligible to be a comment part.
	 *
	 * @param {ElementLike} element
	 * @param {ElementsAndTextTreeWalker} treeWalker
	 * @param {string} step
	 * @returns {boolean}
	 * @private
	 */
	isElementEligible(element, treeWalker, step) {
		return !(
			element === treeWalker.root ||
			// When the parser "moves out" of a closed discussion, it should halt collecting comment parts
			// at the discussion boundary (e.g. see at
			// https://en.wikipedia.org/wiki/Project:Requests_for_comment/Archive.is_RFC_5). An entire
			// closed discussion can not be a comment part (unless the comment's last part is outside that
			// discussion which means the class is used incorrectly as in
			// https://en.wikipedia.org/wiki/Special:GoToComment/c-Oklopfer-20260504060500-Test). Other
			// elements with reject classes (e.g. `ombox`), however, can be parts of a comment in their
			// entirety.
			((step !== 'up' ||
				CommentSkeleton.elementHasAnyClass(element, cd.g.closedDiscussionClasses)) &&
				((CommentSkeleton.elementHasAnyClass(element, this.parser.rejectClasses) &&
					// Special case with an element that presents itself as a collapsed thread but the
					// comment's signature is not inside that element, e.g.
					// https://en.wikipedia.org/wiki/Special:GoToComment/c-Oklopfer-20260504060500-Test
					!(
						CommentSkeleton.elementHasAnyClass(element, cd.g.closedDiscussionClasses) &&
						!this.parser.constructor.contains(element, this.signatureElement)
					)) ||
					// Talk page message box
					(cd.g.namespaceNumber % 2 === 1 && element.classList.contains('tmbox')))) ||
			(element.tagName === 'META' && element.getAttribute('property') === 'mw:PageProp/toc') ||
			element.getAttribute('id') === 'toc' ||
			// Seems to be the best option given pages like
			// https://commons.wikimedia.org/wiki/Project:Graphic_Lab/Illustration_workshop. DLs with a
			// single DT that are not parts of comments are filtered out in CommentSkeleton#filterParts().
			element.tagName === 'DT' ||
			this.isCellOfMultiCommentTable(element) ||
			// Horizontal lines sometimes separate different section blocks.
			(element.tagName === 'HR' &&
				element.previousElementSibling &&
				this.parser.context.getElementByClassName(
					/** @type {ElementFor<N>} */ (element.previousElementSibling),
					'cd-signature',
				)) ||
			cd.config.rejectNode?.(element, this.parser.context)
		)
	}

	/**
	 * Check whether the element is a different kind of list than a comment thread, like a gallery
	 * created by the `<gallery>` tag.
	 *
	 * @param {ElementLike} element
	 * @returns {boolean}
	 * @private
	 */
	isOtherKindOfList(element) {
		return (
			element.tagName === 'UL' &&
			// Portal boxes of https://en.wikipedia.org/wiki/Template:Portal have role="navigation"
			(element.classList.contains('gallery') || element.getAttribute('role') === 'navigation')
		)
	}

	/**
	 * Check whether the element is a node that contains introductory text (or other foreign entity,
	 * like a gallery) despite being a list element.
	 *
	 * @param {ElementLike} element
	 * @param {boolean} checkNextElement
	 * @param {ElementLike} [lastPartNode]
	 * @returns {boolean}
	 * @private
	 */
	isIntroList(element, checkNextElement, lastPartNode) {
		const tagName = element.tagName
		if (!['DL', 'UL', 'OL'].includes(tagName)) {
			return false
		}

		const previousElement = element.previousElementSibling
		const nextElement = element.nextElementSibling
		let result =
			(tagName === 'DL' && element.firstElementChild?.tagName === 'DT') ||
			// Cases like the first comment at
			// https://ru.wikipedia.org/wiki/Project:Выборы_арбитров/Лето_2021/Форум/Кандидаты#Abiyoyo.
			// But don't affect cases like the first comment at
			// https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#List_inside_a_comment.
			//
			(['DL', 'UL'].includes(tagName) &&
				previousElement &&
				isHeadingNode(previousElement) &&
				nextElement &&
				!['DL', 'OL'].includes(nextElement.tagName) &&
				// Helps at https://ru.wikipedia.org/wiki/Википедия:Форум/Архив/Общий/2019/11#201911201924_Vcohen
				!this.isPartOfList(lastPartNode, true) &&
				// Helps at
				// https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#202110061810_Example
				!this.parser.context.getElementByClassName(
					/** @type {ElementFor<N>} */ (element),
					'cd-signature',
				)) ||
			this.isOtherKindOfList(element)

		// "tagName !== 'OL'" helps in cases like
		// https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#202005161120_Example.
		if (checkNextElement && !result && nextElement && tagName !== 'OL') {
			// Cases like https://en.wikipedia.org/?diff=1042059387 where, due to the use of `::` in reply
			// to a `*` comment, Space4Time3Continuum2x could be interpreted as the author of the
			// SPECIFICO's comment. (Currently, to test this, you will need to remove timestamps from the
			// SPECIFICO's comment.)
			const elementLevelsPassed = this.parser.getTopElementsWithText(element).levelsPassed
			const nextElementLevelsPassed = this.parser.getTopElementsWithText(nextElement).levelsPassed
			result =
				nextElementLevelsPassed > elementLevelsPassed ||
				// https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#Joint_statements
				(elementLevelsPassed === 1 &&
					nextElementLevelsPassed === elementLevelsPassed &&
					this.parser.getChildElements(element).length > 1 &&
					tagName !== nextElement.tagName)
		}

		return result
	}

	/**
	 * Given a comment part (a node), tell if it is a part of a bulleted or unbulleted (but not
	 * numbered) list.
	 *
	 * @param {AnyNode} [node]
	 * @param {boolean} [checkDefinitionListOnly]
	 * @returns {boolean}
	 */
	isPartOfList(node, checkDefinitionListOnly = false) {
		/*
			* The checks for DD help in cases like
				https://ru.wikipedia.org/wiki/Project:Форум/Архив/Общий/2019/11#201911201924_Vcohen
			** A complex case where it messes up things:
				https://commons.wikimedia.org/wiki/Commons:Translators%27_noticeboard/Archive/2020#202011151417_Ameisenigel
			* The check for DL helps in cases like
				https://ru.wikipedia.org/wiki/Project:Форум/Архив/Общий/2020/03#202003090945_Serhio_Magpie
				(see the original HTML source)
		 */
		const tagNames = ['DD', 'DL']
		if (!checkDefinitionListOnly) {
			tagNames.push('LI', 'UL')
		}

		return Boolean(
			isElement(node) &&
			(tagNames.includes(node.tagName) ||
				(node.parentElement && tagNames.includes(node.parentElement.tagName))),
		)
	}

	/**
	 * Identify cases like:
	 *
	 * ```html
	 * === Section title ===
	 * Section introduction. Not a comment.
	 * # Vote. [signature]
	 * ```
	 *
	 * and similar. Without treatment of such cases, the section introduction would be considered a
	 * part of the comment. The same may happen inside a discussion thread (often because one of the
	 * users didn't sign).
	 *
	 * @param {object} options
	 * @param {string} options.step
	 * @param {number} options.stage
	 * @param {AnyNode} options.node
	 * @param {AnyNode} options.nextNode
	 * @param {ElementLike} [options.lastPartNode]
	 * @param {CommentPart} [options.previousPart]
	 * @returns {boolean}
	 * @private
	 */
	isIntro({ step, stage, node, nextNode, lastPartNode, previousPart }) {
		// Only the first `stage` code (in CommentSkeleton#traverseDom()) covers cases when there is
		// only one comment part eventually (a list item, for example), and only the second `stage` code
		// (in CommentSkeleton#filterParts()) fully covers comments indented with `:`).

		let parentElement

		return Boolean(
			step === 'back' &&
			(!previousPart || previousPart.step === 'up') &&
			// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
			(parentElement = /** @type {ElementLike} */ (node.parentElement)) &&
			(!['DD', 'LI'].includes(parentElement.tagName) ||
				// Cases like
				// https://en.wikipedia.org/w/index.php?title=Wikipedia:Arbitration/Requests/Case/SmallCat_dispute/Proposed_decision&oldid=1172525361#c-Wugapodes-20230822205500-Purpose_of_Wikipedia
				(isElement(nextNode) &&
					nextNode.tagName === 'OL' &&
					this.parser.constructor.contains(
						this.parser.getChildElements(nextNode)[0],
						this.signatureElement,
					)) ||
				// Comment split by replies: a text node (e.g. "List item 1") before a list whose
				// first item contains a signature. This means another user inserted a reply in the
				// middle of someone else's list. The parent element must have siblings (to exclude
				// cases like "No signature" where the parent is the only item) and must not have
				// direct <a> children (to exclude cases like "Signature without a date" where the
				// parent has user links preceding the inner list).
				(node.nodeType === Node.TEXT_NODE &&
					(parentElement.previousElementSibling || parentElement.nextElementSibling) &&
					!this.parser.getChildElements(parentElement).some((child) => child.tagName === 'A') &&
					isElement(nextNode) &&
					['UL', 'DL'].includes(nextNode.tagName) &&
					this.parser.context.getElementByClassName(
						/** @type {ElementFor<N>} */ (this.parser.getChildElements(nextNode)[0]),
						'cd-signature',
					))) &&
			((isElement(nextNode) && ['UL', 'OL'].includes(nextNode.tagName)) ||
				/*
					Including DLs at stage 1 is dangerous because comments like this may be broken:

						: Comment beginning.
						<blockquote>Some quote.</blockquote>
						: Comment ending. [signature]

					But it's important that we do it some way because of the issue with discussions like
					https://ru.wikipedia.org/wiki/Обсуждение:Иванов,_Валентин_Дмитриевич#Источники where
					somebody responds in the middle of someone's comment, which is a not so uncommon
					pattern.
				 */
				(isElement(nextNode) &&
					nextNode.tagName === 'DL' &&
					(stage === 2 ||
						(nextNode.parentElement !== this.parser.context.rootElement &&
							/** @type {ElementLike} */ (nextNode.parentElement).parentElement !==
								this.parser.context.rootElement)))) &&
			// Exceptions like https://ru.wikipedia.org/w/index.php?diff=105007602#202002071806_G2ii2g.
			// Supplying `true` as the second parameter to this.isIntroList() at stage 1 is costly so we
			// do it only at stage 2.
			!(
				(isElement(node) &&
					['DL', 'UL', 'OL'].includes(node.tagName) &&
					!this.isIntroList(node, stage === 2, lastPartNode)) ||
				// Note: Text nodes are filtered out as of stage 2.
				(node.nodeType === Node.TEXT_NODE &&
					isElement(node.previousSibling) &&
					// Example for 'DIV':
					// https://ru.wikipedia.org/wiki/Служебная:GoToComment/c-MBH-20260330165900-Siradan-20260330102900
					// (hider template before a text node). However, not sure DIV won't break other cases here.
					['DL', 'UL', 'OL', 'DIV'].includes(node.previousSibling.tagName) &&
					!this.isIntroList(node.previousSibling, false, lastPartNode)) ||
				(lastPartNode && !this.isPartOfList(lastPartNode, false))
			) &&
			// Don't confuse the comment with a list at the end of the comment.
			!(
				['UL', 'OL'].includes(nextNode.tagName) &&
				this.parser.getChildElements(nextNode).length > 1 &&
				!this.parser.constructor.contains(
					this.parser.getChildElements(nextNode)[0],
					this.signatureElement,
				)
			),
		)
	}

	/**
	 * Check whether the element is an unsigned item of a bulleted or numbered list, in cases like
	 * {@link https://de.wikipedia.org/w/index.php?title=Portal:Comic/Treffen_2024&oldid=242740035#Interessierte this}.
	 *
	 * @param {CommentPart<ElementLike>} part
	 * @returns {boolean}
	 * @private
	 */
	isUnsignedItem(part) {
		if (
			part.step !== 'back' ||
			part.node.tagName !== 'LI' ||
			// Here we, in fact, hardcode PHP's wgDiscussionToolsReplyIndentation = 'bullet' for ruwiki.
			cd.g.serverName === 'ru.wikipedia.org'
		) {
			return false
		}

		const link = /** @type {ElementLike | undefined} */ (part.node.querySelectorAll('a')[0])
		if (
			!link ||
			// False positives like the first part in
			// https://en.wikipedia.org/w/index.php?title=Project:Village_pump_(policy)&diff=prev&oldid=1226668615
			part.node.querySelectorAll('ul, ol, dl').length
		) {
			return false
		}

		return Boolean(this.parser.constructor.processLink(link)?.userName)
	}

	/**
	 * Identify more deeply indented text before a numbered comment.
	 *
	 * @param {ElementLike} element
	 * @returns {boolean}
	 * @private
	 */
	isBeforeNumberedComment(element) {
		const next = element.nextElementSibling
		const sameList = element.tagName === 'LI' && element.parentElement?.tagName === 'OL'
		const numberedItem = sameList ? next : next?.tagName === 'OL' ? next.firstElementChild : undefined
		if (
			numberedItem?.tagName !== 'LI' ||
			(sameList ? element.lastElementChild?.tagName : element.tagName) !== 'DL' ||
			!this.parser.constructor.contains(numberedItem, this.signatureElement)
		) {
			return false
		}

		// After a signed item, check the nested text that the traversal would otherwise dive into.
		const precedingText =
			sameList && element.getElementsByClassName('cd-signature', 1).length
				? /** @type {ElementLike} */ (element.lastElementChild)
				: element

		return (
			this.parser.getTopElementsWithText(precedingText).levelsPassed >
				(sameList ? 0 : 1) + this.parser.getTopElementsWithText(numberedItem).levelsPassed &&
			// A numbered item can put the signature for the preceding text on a line of its own.
			!numberedItem.textContent.trimStart().startsWith(this.signatureElement.textContent.trimStart())
		)
	}

	/**
	 * Traverse the DOM, collecting comment parts.
	 *
	 * @param {CommentPart[]} parts
	 * @param {ElementsAndTextTreeWalker} treeWalker
	 * @param {ElementLike} [firstForeignComponentAfter]
	 * @param {ElementLike} [precedingHeadingElement]
	 * @returns {CommentPart[]}
	 * @throws {CdError}
	 * @private
	 */
	traverseDom(parts, treeWalker, firstForeignComponentAfter, precedingHeadingElement) {
		const hasOutdents = (/** @type {AnyNode} */ node) =>
			this.parser.context.areThereOutdents() &&
			isElement(node) &&
			this.parser.context.getElementByClassName(
				/** @type {ElementFor<N>} */ (node),
				cd.config.outdentClass,
			)

		// 500 seems to be a safe enough value in case of any weird reasons for an infinite loop.
		for (let i = 0; i < 500; i++) {
			if (i === 499) {
				const id = this.id || `by ${this.authorName}`
				cd.debug.logWarn(`Infinite or a very long loop when parsing a comment ${id}`, {
					parts,
					treeWalker,
					firstForeignComponentAfter,
					precedingHeadingElement,
				})
			}

			/*
				`step` may be:
					* "start" (parts added at the beginning)
					* "back" (go to the previous sibling)
					* "up" (go to the parent element)
					* "dive" (recursively go to the last not inline/text child)
					* "replaced" (obtained as a result of manipulations after node traversal)
			*/
			/** @type {Step | undefined} */
			let step
			const previousPart = parts[parts.length - 1]

			if (!previousPart.hasCurrentSignature && previousPart.hasForeignComponents) {
				/*
					Here we dive to the bottom of the element subtree to find parts of the _current_ comment
					that may be present. This happens with markup like this:

						:* Smth. [signature]
						:* Smth. <!-- The comment part that we need to grab while it's in the same element as
						              the signature above. -->
						:: Smth. [signature] <!-- The comment part we are at. -->
				*/

				// Workaround for cases like
				// https://en.wikipedia.org/w/index.php?title=User_talk:MBHbot&oldid=1228999533#c-1AmNobody24-20240614071000-June_2024
				// where we shouldn't step into an element with background set as it's clearly a
				// different block. It'll be filtered out later.
				if (
					/** @type {ElementLike} */ (previousPart.node)
						.getAttribute('style')
						?.includes('background-')
				) {
					break
				}

				// Get the last not inline child of the current node.
				let parentNode
				// eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
				while ((parentNode = treeWalker.currentNode) && treeWalker.lastChild()) {
					while (
						isText(treeWalker.currentNode) &&
						!treeWalker.currentNode.textContent.trim() &&
						treeWalker.previousSibling()
					);
					if (
						// Look at outdents in comments with more than one indented block, e.g.
						// https://en.wikipedia.org/wiki/Wikipedia_talk:Notability/Archive_85#c-SmokeyJoe-20251225232200-WhatamIdoing-20251221002400
						isInline(treeWalker.currentNode, true) &&
						!hasOutdents(parentNode)
					) {
						treeWalker.currentNode = parentNode
						break
					}
					step = 'dive'
					if (
						isElement(treeWalker.currentNode) &&
						CommentSkeleton.elementHasAnyClass(treeWalker.currentNode, cd.g.closedDiscussionClasses)
					)
						break
				}
				if (step !== 'dive') {
					break
				}
			} else if (treeWalker.previousSibling()) {
				step = 'back'
			} else {
				if (!treeWalker.parentNode()) {
					break
				}
				step = 'up'

				// We might have dived in an element and then get back to the element from which we started.
				// So, rather than a step "up", it will actually be a step "back" in that case. TODO: But
				// need to check for issues in cases where the previous part is expected to contain the
				// node we stepped back from.
				if (
					parts.some((part) => part.node === treeWalker.currentNode) &&
					treeWalker.previousSibling()
				) {
					step = 'back'
				}
			}

			const node = treeWalker.currentNode

			if (
				this.isIntro({
					step,
					stage: 1,
					node,
					nextNode: previousPart.node,
					previousPart,
				})
			) {
				break
			}

			const isTextNode = isText(node)
			let isHeading
			let hasCurrentSignature
			let hasForeignComponents
			if (!isTextNode) {
				if (
					!this.isElementEligible(node, treeWalker, step) ||
					(step === 'back' && this.isBeforeNumberedComment(node))
				) {
					break
				}

				// Weird cases with multiple signatures on different nesting levels. E.g.:
				// - https://he.wikipedia.org/w/index.php?title=Template:%D7%9C%D7%90_%D7%97%D7%AA%D7%9D&oldid=36579655
				//   creates a class="autosigned" element and a hidden element with a signature after. Halt
				//   the search completely.
				// - https://en.wikipedia.org/wiki/Wikipedia:Administrators'_noticeboard/Archive357#c-64andtim-20231216032000-156.205.220.126-20231216031000
				if (step === 'up' && node.classList.contains('cd-comment-part')) {
					throw new CdError()
				}

				isHeading = isHeadingNode(node)
				hasCurrentSignature = this.parser.constructor.contains(node, this.signatureElement)
				hasForeignComponents = Boolean(
					// Without checking for blockness, the beginning of the comment at
					// https://ru.wikipedia.org/w/index.php?title=Википедия:Форум/Новости&oldid=125481598#c-Oleg_Yunakov-20220830173400-Iniquity-20220830171400
					// will be left out of the comment.
					!isInline(node) &&
					// Signature count. The second parameter of .getElementsByClassName() is an
					// optimization for the worker context.
					(node.getElementsByClassName('cd-signature', Number(hasCurrentSignature) + 1).length -
						Number(hasCurrentSignature) >
						0 ||
						(firstForeignComponentAfter &&
							this.parser.constructor.contains(node, firstForeignComponentAfter) &&
							!(
								// Cases like the table added at https://ru.wikipedia.org/?diff=115822931
								(
									node.tagName === 'TABLE' ||
									// Cases like the welcome template at https://en.wikipedia.org/wiki/User_talk:Carver1889
									node.getAttribute('style')?.includes('background-')
								)
							)) ||
						// A heading can be wrapped into an element, like at
						// https://meta.wikimedia.org/wiki/Community_Wishlist_Survey_2015/Editing/chy.
						(precedingHeadingElement &&
							node !== precedingHeadingElement &&
							this.parser.constructor.contains(node, precedingHeadingElement) &&
							// Special case: heading in an element classified as a collapsed thread,
							// e.g.
							// https://en.wikipedia.org/wiki/Special:GoToComment/c-Oklopfer-20260504060500-Test
							!CommentSkeleton.elementHasAnyClass(node, cd.g.closedDiscussionClasses)) ||
						hasOutdents(node)),
				)

				// A trace from ~~~ at the end of a line most likely means an incorrectly signed comment.
				// This is a pretty weak mechanism, effective in a very narrow range of cases, so we might
				// drop it.
				if (
					!hasCurrentSignature &&
					!isInline(node) &&
					cd.g.signatureEndingRegexp?.test(node.textContent) &&
					!this.parser.noSignatureElements.some((el) => this.parser.constructor.contains(el, node))
				) {
					break
				}
			}

			// We save all data related to nodes on the traversing path to reuse it.
			parts.push({
				node,
				isTextNode,
				isHeading: isHeading ?? false,
				hasCurrentSignature: hasCurrentSignature ?? false,
				hasForeignComponents: hasForeignComponents ?? false,
				step,
			})

			if (isHeading) {
				break
			}
		}

		return parts
	}

	/**
	 * Collect the parts of the comment given a signature element.
	 *
	 * @param {ElementLike} [precedingHeadingElement]
	 * @private
	 */
	collectParts(precedingHeadingElement) {
		const treeWalker = new ElementsAndTextTreeWalker(
			this.parser.context.rootElement,
			this.signatureElement,
		)
		let [parts, firstForeignComponentAfter] = this.getStartNodes(treeWalker)
		parts = this.traverseDom(parts, treeWalker, firstForeignComponentAfter, precedingHeadingElement)

		this.parts = parts
	}

	/**
	 * Remove comment parts that are inside of other parts.
	 *
	 * @private
	 */
	removeNestedParts() {
		for (let i = this.parts.length - 1; i >= 0; i--) {
			const part = this.parts[i]
			if (part.step === 'up' && !part.hasForeignComponents) {
				let nextDiveElementIndex = 0
				for (let j = i - 1; j > 0; j--) {
					if (this.parts[j].step === 'dive') {
						nextDiveElementIndex = j
						break
					}
				}
				this.parts.splice(nextDiveElementIndex, i - nextDiveElementIndex)
				i = nextDiveElementIndex
			}
		}
	}

	/**
	 * Replace table elements with the child nodes of their `<td>` cells where appropriate.
	 *
	 * @private
	 */
	replaceTableInternalsWithContent() {
		for (let i = this.parts.length - 1; i >= 0; i--) {
			const part = /** @type {CommentPart<ElementLike>} */ (this.parts[i])
			const { tagName } = part.node
			if (!['THEAD', 'TBODY', 'TR', 'TH', 'TD'].includes(tagName)) continue

			let cells
			if (tagName === 'TD' || tagName === 'TH') {
				cells = [part.node]
			} else if (tagName === 'TR') {
				cells = this.parser.getChildElements(part.node).filter((el) => el.tagName === 'TD')
			} else {
				cells = this.parser
					.getChildElements(part.node)
					.flatMap((tr) => this.parser.getChildElements(tr))
					.filter((el) => el.tagName === 'TD')
			}

			const childNodes = cells.flatMap((cell) => [...cell.childNodes])
			if (!childNodes.length) continue

			this.parts.splice(
				i,
				1,
				...childNodes.map(
					(node) =>
						/** @type {CommentPart} */ ({
							node,
							isTextNode: isText(node),
							isHeading: false,
							hasCurrentSignature:
								isElement(node) &&
								this.parser.constructor.contains(
									/** @type {ElementLike} */ (node),
									this.signatureElement,
								),
							// Using the part's original value is a shortcut. Do we need to do better?
							hasForeignComponents: part.hasForeignComponents,
							step: 'replaced',
						}),
				),
			)
		}
	}

	/**
	 * Wrap text and inline nodes into block elements.
	 *
	 * @returns {CommentPart[]}
	 * @private
	 */
	wrapInlineParts() {
		const sequencesToBeEnclosed = []
		let startIndex
		let enclosingPending = false
		for (let i = 0; i <= this.parts.length; i++) {
			const part = this.parts.at(i)
			if (
				part &&
				(startIndex === undefined || ['back', 'start'].includes(part.step)) &&
				!part.hasForeignComponents &&
				!part.isHeading
			) {
				if (startIndex === undefined) {
					// Don't enclose nodes whose parent is an inline element.
					if (isInline(/** @type {ElementLike} */ (part.node.parentElement))) {
						for (let j = i + 1; j < this.parts.length; j++) {
							if (this.parts[j].step === 'up') {
								i = j - 1
								continue
							}
						}
						break
					} else {
						startIndex = i
					}
				}

				// We should only enclose if there is a need: there is at least one inline or non-empty text
				// node in the sequence. Trimming is needed for cases like
				// https://en.wikipedia.org/w/index.php?title=Project:Village_pump_(WMF)&oldid=1256060662#c-Tazerdadog-20241102185300-Ratnahastin-20241102181500
				// where the parser leaves <s> </s> (<span> </span> for Parsoid) between <dd> tags.
				if (
					!enclosingPending &&
					isInline(part.node, true) &&
					!isMetadataNode(part.node) &&
					/** @type {TextFor<N> | ElementFor<N>} */ (part.node).textContent.trim()
				) {
					enclosingPending = true
				}
			} else if (startIndex !== undefined) {
				if (enclosingPending) {
					sequencesToBeEnclosed.push({ startIndex, endIndex: i - 1 })
				}
				startIndex = undefined
				enclosingPending = false
			}
		}

		for (let i = sequencesToBeEnclosed.length - 1; i >= 0; i--) {
			const sequence = sequencesToBeEnclosed[i]
			const wrapper = this.parser.constructor.createElement('div')
			// eslint-disable-next-line no-one-time-vars/no-one-time-vars
			const nextSibling = this.parts[sequence.startIndex].node.nextSibling
			// eslint-disable-next-line no-one-time-vars/no-one-time-vars
			const parent = /** @type {ElementLike} */ (this.parts[sequence.startIndex].node.parentElement)
			for (let j = sequence.endIndex; j >= sequence.startIndex; j--) {
				this.parser.constructor.appendChild(wrapper, this.parts[j].node)
			}
			this.parser.constructor.insertBefore(parent, wrapper, nextSibling)
			this.parts.splice(sequence.startIndex, sequence.endIndex - sequence.startIndex + 1, {
				node: wrapper,
				isTextNode: false,
				isHeading: false,
				hasCurrentSignature: this.parser.constructor.contains(wrapper, this.signatureElement),
				hasForeignComponents: false,
				step: 'replaced',
			})
		}

		return this.parts
	}

	/**
	 * Remove unnecessary and incorrect parts from the collection.
	 *
	 * @private
	 */
	filterParts() {
		this.parts = this.parts.filter((part) => !part.hasForeignComponents && !part.isTextNode)

		// <style>, <link>, and <hr> tags at the beginning. Also <references> tags and {{reflist-talk}}
		// templates (will need to generalize this, possibly via wiki configuration, if other wikis
		// employ a differently named class).
		for (let i = this.parts.length - 1; i >= 1; i--) {
			const node = /** @type {ElementLike} */ (this.parts[i].node)
			if (
				(node.tagName === 'P' &&
					!node.textContent.trim() &&
					this.parser.getChildElements(node).every((child) => child.tagName === 'BR')) ||
				node.tagName === 'HR' ||
				isMetadataNode(node) ||
				Array.from(node.classList).some((name) => ['references', 'reflist-talk'].includes(name)) ||
				// Ad hoc for cases like
				// https://ru.wikipedia.org/w/index.php?title=Википедия:Форум_администраторов&oldid=129874608#c-Lesless-20230416204100-Pessimist2006-20230416203500
				(node.tagName === 'DL' &&
					this.parts[i - 1] &&
					node.nextElementSibling?.firstElementChild?.firstElementChild ===
						this.parts[i - 1].node) ||
				// E.g. `mw-notalk` elements at the beginning of the comment (example:
				// https://ru.wikipedia.org/wiki/Википедия:Заявки_на_статус_администратора/Wikisaurus#c-Khidistavi-20240209164000-Против)
				this.parser.nonCommentElements.some((el) => this.parser.constructor.contains(el, node)) ||
				// Such elements wrapped into a list item, e.g. `* {{Moved to|...}}` between replies
				(this.parser
					.getChildElements(node)
					.some((child) => this.parser.nonCommentElements.includes(child)) &&
					[...node.childNodes].every((child) =>
						isText(child)
							? !child.textContent.trim()
							: isMetadataNode(child) ||
								this.parser.nonCommentElements.includes(/** @type {AnyElement} */ (child)),
					))
			) {
				this.parts.splice(i, 1)
			} else {
				break
			}
		}

		// When the first comment part starts with <br>
		const firstNode = /** @type {ElementLike} */ (this.parts[this.parts.length - 1].node)
		if (
			firstNode.tagName === 'P' &&
			isElement(firstNode.firstChild) &&
			firstNode.firstChild.tagName === 'BR'
		) {
			this.parser.constructor.insertBefore(
				/** @type {ElementLike} */ (firstNode.parentElement),
				/** @type {AnyNode} */ (firstNode.firstChild),
				firstNode,
			)
		}

		for (let i = this.parts.length - 1, startNode; i >= 1; i--) {
			const part = /** @type {CommentPart<ElementLike>} */ (this.parts[i])
			if (part.isHeading) continue

			if (this.isUnsignedItem(part)) {
				this.parts.splice(i)
				continue
			}

			if (!startNode) {
				startNode = part.node
				if (
					['DL', 'UL', 'OL', 'DD', 'LI'].includes(startNode.tagName) &&
					!this.isIntroList(startNode, true, /** @type {ElementLike} */ (this.parts[0].node))
				) {
					break
				}
			}

			const nextElement = part.node.nextElementSibling
			if (!nextElement) continue

			if (
				this.isIntro({
					step: part.step,
					stage: 2,
					node: part.node,
					nextNode: nextElement,
					lastPartNode: /** @type {ElementLike} */ (this.parts[0].node),
				})
			) {
				this.parts.splice(i)
			}
		}
	}

	/**
	 * Check whether a node is a comment level node and not some foreign node like an internal list or
	 * a gallery.
	 *
	 * @param {number} i Current part index.
	 * @param {ElementLike} lastPartNode Node of the last part.
	 * @returns {boolean}
	 * @private
	 */
	isCommentLevel(i, lastPartNode) {
		const part = /** @type {CommentPart<ElementLike>} */ (this.parts[i])
		const ret =
			// 'DD', 'LI' are in this list too for this kind of structures:
			// https://ru.wikipedia.org/w/index.php?diff=103584477.
			['DL', 'UL', 'OL', 'DD', 'LI'].includes(part.node.tagName) &&
			!this.isOtherKindOfList(part.node) &&
			// Exclude lists that are parts of the comment, like at
			// https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#Comments_starting_with_a_list
			// (this has an effect on 18:20 and 18:30 comments).
			!(
				part.step === 'up' &&
				this.parts[i + 1] &&
				/*
					Watch these cases that are similar in DOM but should behave differently ("→" means the
					next part; the string is part.step; the boolean is the expected value of the condition
					below):

					- https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#c-Example-2021-10-13T18:20:00.000Z-Example-2021-10-13T18:00:00.000Z
						- ol "up" → div "replaced"
						- true
					- https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#c-Example-2021-10-13T18:40:00.000Z-Example-2021-10-13T18:00:00.000Z
						- dl "up" → dd "back"
						- true
					- https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#c-Example-2020-09-22T20:10:00.000Z-Example-2020-09-22T20:00:00.000Z
						- ul "up" → ol "back"
						- false
					- https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#c-Example-2021-10-14T19:10:00.000Z-Example-2021-10-14T19:00:00.000Z
						- ul "up" → div "replaced"
						- false
					- https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#c-Example-2019-01-15T12:00:00.000Z-Example-2019-01-15T11:50:00.000Z
						- ul "up" → dd "replaced"
						- false
					- https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#c-Example-2021-10-14T20:10:00.000Z-Example-2021-10-14T20:00:00.000Z
						- ul "up" → dd "back"
						- false
					- https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#c-Example-2019-10-07T08:10:00.000Z-List_inside_a_comment
						- ul "up" → div "replaced"
						- true
					- https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#c-Example-2019-10-07T08:40:00.000Z-List_inside_a_comment
						- ul "up" → dd "start"
						- true
					- https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#c-Example-2020-09-22T20:05:00.000Z-Example-2020-09-22T20:04:00.000Z
						- dl "up" → blockquote "back"
						- false
					- https://en.wikipedia.org/wiki/Wikipedia:Village_pump_(technical)/Archive_191#c-Snævar-2021-07-15T16:19:00.000Z-Klein_Muçi-2021-07-15T12:15:00.000Z
						- dl "up" → li "replaced"
						- false
					- https://en.wikipedia.org/wiki/Special:GoToComment/c-Andrei_MYCRANE-20260504182400-Mathglot-20260504180800
						- dl "up" → link "back"
						- false
				*/
				((part.node.tagName !== 'UL' &&
					this.isPartOfList(this.parts[i + 1].node, false) &&
					this.parts[i + 1].step !== 'replaced') ||
					(this.parser.getChildElements(part.node).length > 1 &&
						!(
							part.node.tagName === 'DL' &&
							this.parser.getChildElements(part.node).every((child) => child.tagName === 'DD') &&
							this.parser.getNestingLevel(part.node) <
								this.parser.getNestingLevel(/** @type {AnyElement} */ (this.parts[i + 1].node))
						))) &&
				this.isPartOfList(lastPartNode, true) &&
				// For https://en.wikipedia.org/wiki/Special:GoToComment/c-Andrei_MYCRANE-20260504182400-Mathglot-20260504180800
				this.parser.getNestingLevel(/** @type {ElementLike} */ (this.parts[i].node)) >=
					this.parser.getNestingLevel(lastPartNode) - 1
			) &&
			// Exclude lists that are parts of the comment.
			((part.step === 'up' && this.parts[i - 1]?.step !== 'back') ||
				(this.isPartOfList(lastPartNode, true) &&
					// Cases like
					// https://ru.wikipedia.org/wiki/Обсуждение_шаблона:Графема#Навигация_со_стрелочками
					// (the whole thread).
					!(part.step === 'back' && ['LI', 'DD'].includes(part.node.tagName)) &&
					// Cases like
					// https://commons.wikimedia.org/wiki/Commons:Translators%27_noticeboard/Archive/2020#202011151417_Ameisenigel,
					//
					!(
						i !== 0 &&
						['UL', 'OL'].includes(part.node.tagName) &&
						part.node.previousElementSibling &&
						['DL', 'UL'].includes(part.node.previousElementSibling.tagName)
					)) ||
				// Cases like
				// https://commons.wikimedia.org/wiki/User_talk:Jack_who_built_the_house/CD_test_cases#202110061830_Example
				(part.node.tagName === 'UL' &&
					this.parser.getChildElements(part.node).length === 1 &&
					this.isPartOfList(lastPartNode, false)))

		return ret
	}

	/**
	 * Replace list elements with collections of their items if appropriate.
	 *
	 * @private
	 */
	replaceListsWithItems() {
		// eslint-disable-next-line no-one-time-vars/no-one-time-vars
		const lastPartNode = /** @type {CommentPart<ElementLike>} */ (this.parts[this.parts.length - 1])
			.node
		for (let i = this.parts.length - 1; i >= 0; i--) {
			const part = /** @type {CommentPart<ElementLike>} */ (this.parts[i])
			if (this.isCommentLevel(i, lastPartNode)) {
				const commentElements = this.parser.getTopElementsWithText(part.node).nodes
				if (commentElements.length > 1) {
					this.parts.splice(
						i,
						1,
						...commentElements.map(
							(el) =>
								/** @type {CommentPart} */ ({
									node: el,
									isTextNode: false,
									isHeading: false,
									hasCurrentSignature: this.parser.constructor.contains(el, this.signatureElement),
									hasForeignComponents: false,
									step: 'replaced',
								}),
						),
					)
				} else if (commentElements[0] !== part.node) {
					Object.assign(part, {
						node: commentElements[0],
						step: 'replaced',
					})
				}
			}
		}
	}

	/**
	 * Wrap numbered list into a `<div>` or `<dl>` & `<dd>` if the comment starts with numbered list
	 * items.
	 *
	 * @private
	 */
	wrapNumberedList() {
		if (this.parts.length > 1) {
			const firstNodeParent = /** @type {ElementLike} */ (this.parts[0].node.parentElement)

			if (
				firstNodeParent.tagName === 'OL' &&
				// A foreign signature can be found with just .cd-signature search; example:
				// https://commons.wikimedia.org/?diff=566673258.
				firstNodeParent.getElementsByClassName('cd-signature').length -
					// Current signature count, 0 or 1
					Number(this.parser.constructor.contains(firstNodeParent, this.signatureElement)) ===
					0
			) {
				// eslint-disable-next-line no-one-time-vars/no-one-time-vars
				const listItems = this.parts.filter((part) => part.node.parentElement === firstNodeParent)

				let outerWrapper
				let innerWrapper
				// eslint-disable-next-line no-one-time-vars/no-one-time-vars
				const nextSibling = firstNodeParent.nextSibling
				// eslint-disable-next-line no-one-time-vars/no-one-time-vars
				const parentParent = /** @type {ElementLike} */ (firstNodeParent.parentElement)

				// Is `#` used as an indentation character instead of `:` or `*`, or is the comments just
				// starts with a list and ends on a correct level (without `#`)?
				if (
					this.parts.some(
						(part) =>
							part.node.parentElement !== firstNodeParent &&
							this.parser.constructor.contains(
								/** @type {ElementLike} */ (part.node.parentElement),
								firstNodeParent,
							),
					)
				) {
					innerWrapper = this.parser.constructor.createElement('div')
					outerWrapper = innerWrapper
				} else {
					innerWrapper = this.parser.constructor.createElement('dd')
					outerWrapper = this.parser.constructor.createElement('dl')
					this.parser.constructor.appendChild(outerWrapper, innerWrapper)
				}
				this.parser.constructor.appendChild(innerWrapper, firstNodeParent)
				this.parser.constructor.insertBefore(parentParent, outerWrapper, nextSibling)

				this.parts.splice(0, listItems.length, {
					node: innerWrapper,
					isTextNode: false,
					isHeading: false,
					hasCurrentSignature: true,
					hasForeignComponents: false,
					step: /** @type {const} */ ('replaced'),
				})
			}
		}
	}

	/**
	 * Set the {@link CommentSkeleton#highlightables} property.
	 * {@link CommentSkeleton#wrapHighlightables Wrap highlightables if required}.
	 *
	 * @private
	 */
	updateHighlightables() {
		const isHighlightable = (/** @type {ElementLike} */ el) =>
			!isHeadingNode(el) &&
			!isMetadataNode(el) &&
			!cd.g.noHighlightClasses.some((name) => el.classList.contains(name)) &&
			!(
				el.tagName === 'FIGURE' &&
				/\b(mw:File\/(Thumb|Frame))/.test(el.getAttribute('typeof') || '')
			) &&
			// Can't access stylesheets from the worker context, so we do it only in
			// Comment#reviewHighlightables, and here we look at the style attribute only.
			!/float: *(?:left|right)|display: *none/.test(el.getAttribute('style') || '')

		this.highlightables = this.elements.filter(isHighlightable)

		// There shouldn't be comments without highlightables.
		if (!this.highlightables.length) {
			throw new CdError()
		}

		this.wrapHighlightables()
	}

	/**
	 * Prevent an inappropriate element from being the first or last highlightable (this is used for
	 * when comments are reformatted, but we do it always to have a uniform parsing result). In the
	 * worker context, this will allow to correctly update edited comments (unless
	 * {@link Comment#reviewHighlightables} alters the highlightables afterwards).
	 *
	 * @private
	 */
	wrapHighlightables() {
		;[this.highlightables[0], this.highlightables[this.highlightables.length - 1]]
			.filter(unique)
			.filter(
				(el) =>
					cd.g.badHighlightableElements.includes(el.tagName) ||
					// Cases such as https://en.wikipedia.org/?diff=998431486. TODO: Do something with the
					// semantic correctness of the markup.
					(this.highlightables.length > 1 &&
						el.tagName === 'LI' &&
						el.parentElement?.tagName === 'OL') ||
					// This can run a second time from .updateLevels() → .reviewDives() →
					// .updateHighlightables(), so the might have added the wrapper already.
					(el.className && el.className !== 'cd-comment-replacedPart') ||
					(el.getAttribute('style') && el.tagName !== 'LI'),
			)
			.forEach((el) => {
				const wrapper = this.parser.constructor.createElement('div')
				wrapper.className = 'cd-comment-replacedPart'
				this.parser.constructor.insertBefore(
					/** @type {ElementLike} */ (el.parentElement),
					wrapper,
					el,
				)
				this.elements.splice(this.elements.indexOf(el), 1, /** @type {ElementFor<N>} */ (wrapper))
				this.highlightables.splice(
					this.highlightables.indexOf(el),
					1,
					/** @type {ElementFor<N>} */ (wrapper),
				)
				this.parser.constructor.appendChild(wrapper, el)
			})
	}

	/**
	 * Add the necessary attributes to the comment's elements.
	 *
	 * @protected
	 */
	addAttributes() {
		this.elements.forEach((el) => {
			el.classList.add('cd-comment-part')
			el.setAttribute('data-cd-comment-index', String(this.index))
		})
		this.highlightables[0].classList.add('cd-comment-part-first')
		this.highlightables[this.highlightables.length - 1].classList.add('cd-comment-part-last')
	}

	/**
	 * Get list elements up the DOM tree. They will then be assigned the class `cd-commentLevel`.
	 *
	 * @param {ElementLike} initialElement
	 * @param {boolean} [includeFirstMatch]
	 * @returns {ElementLike[]}
	 * @private
	 */
	getListsUpTree = (initialElement, includeFirstMatch = false) => {
		const listElements = []
		const treeWalker = new ElementsTreeWalker(this.parser.context.rootElement, initialElement)
		while (treeWalker.parentNode()) {
			const el = treeWalker.currentNode
			if (['DL', 'UL', 'OL'].includes(el.tagName)) {
				if (el.classList.contains('cd-commentLevel')) {
					const match = /** @type {string} */ (el.getAttribute('class')).match(
						/cd-commentLevel-(\d+)/,
					)
					if (match) {
						const elementsToAdd = Array.from({ length: Number(match[1]) })
						if (includeFirstMatch) {
							elementsToAdd[elementsToAdd.length - 1] = el
						}
						listElements.unshift(...elementsToAdd)
					}

					return listElements
				}
				listElements.unshift(el)
			}
		}

		return /** @type {ElementLike[]} */ (listElements)
	}

	/**
	 * Finally review comment parts to make sure all "dives" (cases when the tree walker goes as deep
	 * as possible down a DOM tree after going to the previous node) are for actual comment parts and
	 * not for parts of other comments.
	 *
	 * @returns {boolean} Are elements changed.
	 * @private
	 */
	reviewDives() {
		let areElementsChanged = false

		// Parts can be dissynchronized with elements at this stage, so we just use this.parts for
		// reference.
		if (this.elements.length > 1 && this.parts.some((part) => part.step === 'dive')) {
			// Get level elements based on this.elements, not this.highlightables.
			const allLevelElements = this.elements.map((el) => this.getListsUpTree(el))

			const lastAncestors = allLevelElements[allLevelElements.length - 1]
			if (allLevelElements[0].length > lastAncestors.length) {
				const firstWrongElementIndex = allLevelElements
					.slice(0, -1)

					// Can't be -1 - will return at least 0 since `allLevelElements[0].length >
					// lastAncestors.length`
					.findLastIndex((ancestors) => ancestors.length > lastAncestors.length)

				/*
					Situation like this:

						:::: Comment ended with a bare timestamp. 00:00, 1 January 2020 (UTC)
						Other comment. [signature]

					or this:

						:::: Comment ended with no timestamp. But still clearly a comment.
						:: Other comment. [signature]

					But! not this:

						:::: Comment start.
						Comment end. [signature]

					as in such cases it is most likely one comment, not two.
				*/
				if (
					lastAncestors.length > 0 ||
					// Check the last lower level element
					this.elements[firstWrongElementIndex].lastElementChild?.classList.contains('cd-timestamp')
				) {
					this.elements.splice(0, firstWrongElementIndex + 1)
					this.updateHighlightables()
					areElementsChanged = true
				}
			}
		}

		return areElementsChanged
	}

	/**
	 * Fix indentation holes by leveraging comment parts in them to the level of the comment.
	 *
	 * "Holes" here mean comment parts that are placed outside of list elements while the beginning
	 * and ending of the comment are inside list elements. For example:
	 *
	 * \`\`\`html
	 * ::: Comment start.
	 * <blockquote>Some quote.</blockquote>
	 * ::: Comment end. [signature]
	 * \`\`\`
	 *
	 * @private
	 */
	fixIndentationHoles() {
		if (!this.level || this.elements.length <= 2) return

		// Get level elements based on this.elements, not this.highlightables.
		const allLevelElements = this.elements.map((el) => this.getListsUpTree(el, true))

		allLevelElements
			.slice(1, -1)

			// Group indexes
			.reduce((acc, ancestors, i) => {
				if (!ancestors.length) {
					const lastGroup = acc.at(-1)
					if (lastGroup?.at(-1) !== i) {
						acc.push([])
					}
					acc[acc.length - 1].push(i + 1)
				}

				return acc
			}, /** @type {number[][]} */ ([]))

			.forEach((indexes) => {
				const levelElement = allLevelElements
					.slice(0, indexes[0])
					.reverse()
					.find((ancestors) => ancestors.length)
					?.at(-1)
				if (levelElement) {
					const itemElement = this.parser.constructor.createElement(
						levelElement.tagName === 'DL' ? 'dd' : 'li',
					)
					indexes.forEach((index) => {
						this.parser.constructor.appendChild(itemElement, this.elements[index])
					})
					this.parser.constructor.appendChild(levelElement, itemElement)
				}
			})
	}

	/**
	 * Fix the situation where a comment signature is placed inside the last item of the comment, like
	 * this:
	 *
	 * ```html
	 * List:
	 * Item 1.
	 * Item 2.
	 * Item 3. [signature]
	 * ```
	 *
	 * @param {AtLeastOne<ElementFor<N>[]>} levelElements
	 * @private
	 */
	fixEndLevel(levelElements) {
		// Safety measure in case the element would turn out not to be a highlightable in
		// Comment#reviewHighlightables.
		if (this.highlightables[0].className) return

		const lastAncestors = levelElements[levelElements.length - 1]
		if (levelElements[0].length === lastAncestors.length - 1) {
			const closestLevelElement = lastAncestors[lastAncestors.length - 1]

			// Split parent elements until we reach the level element.
			let parent = /** @type {ElementLike} */ (this.highlightables[this.highlightables.length - 1])
			while (parent !== closestLevelElement) {
				parent = this.parser.splitParentAfterNode(parent).parent
			}

			let firstItemIndex = this.elements.length - 1
			for (let i = this.elements.length - 2; i > 0; i--) {
				if (this.parser.constructor.contains(closestLevelElement, this.elements[i])) {
					firstItemIndex = i
				} else {
					break
				}
			}
			this.elements.splice(
				firstItemIndex,
				this.elements.length - firstItemIndex,
				closestLevelElement,
			)
			this.updateHighlightables()
		}
	}

	/**
	 * Set the necessary classes to parent elements of the comment's elements to make a visible tree
	 * structure. While doing that, fix some markup.
	 *
	 * @param {boolean} [fixMarkup]
	 * @protected
	 */
	updateLevels(fixMarkup = true) {
		// Make sure the level on the top and on the bottom of the comment are the same and add
		// appropriate classes.
		let levelElements = this.highlightables.map((el) => this.getListsUpTree(el))

		// Use the first and last elements, not all elements, to determine the level to deal with cases
		// like
		// https://ru.wikipedia.org/wiki/Википедия:К_удалению/17_марта_2021#Анжуйские_короли_Англии.

		this.level = Math.min(levelElements[0].length, levelElements[levelElements.length - 1].length)
		this.logicalLevel = this.level

		if (fixMarkup) {
			// Are elements changed?
			if (this.reviewDives()) {
				levelElements = this.highlightables.map((el) => this.getListsUpTree(el))
			}
			this.fixIndentationHoles()
			this.fixEndLevel(/** @type {AtLeastOne<ElementFor<N>[]>} */ (levelElements))
		}

		for (let i = 0; i < this.level; i++) {
			levelElements.forEach((ancestors) => {
				ancestors[i]?.classList.add('cd-commentLevel', `cd-commentLevel-${i + 1}`)
			})
		}
	}

	/**
	 * Get the parent comment of the comment. This shouldn't run before sections are set on comments
	 * which is done in the {@link SectionSkeleton SectionSkeleton} constructor.
	 *
	 * @param {boolean} [visual] Get the visual parent (according to the
	 *   {@link Comment#level level} property, not {@link Comment#logicalLevel logicalLevel}).
	 * @returns {this | undefined}
	 */
	getParent(visual = false) {
		// Note: this.cachedParent.logicalLevel can be overriden in .processOutdents().

		const prop = visual ? 'level' : 'logicalLevel'
		if (!(prop in this.cachedParent)) {
			// This can run many times during page load, so we better optimize.
			this.cachedParent[prop] = undefined
			if (this[prop] !== 0) {
				for (let i = this.index - 1; i >= 0; i--) {
					const comment = cd.comments[i]
					if (comment.section !== this.section) break
					if (comment[prop] === this[prop] && comment.cachedParent[prop]) {
						this.cachedParent[prop] = comment.cachedParent[prop]
						break
					}
					if (comment[prop] < this[prop]) {
						this.cachedParent[prop] = comment
						break
					}
				}
			}
		}

		return /** @type {this | undefined} */ (this.cachedParent[prop])
	}

	/**
	 * Get all replies to the comment.
	 *
	 * @param {boolean} [indirect] Whether to include children of children and so on (return
	 *   descendants, in a word).
	 * @param {boolean} [visual] Whether to use visual levels instead of logical.
	 * @param {boolean} [allowSiblings] When `visual` is `true`, allow comments of the same
	 *   level to be considered children (if they are outdented).
	 * @returns {this[]}
	 */
	getChildren(indirect = false, visual = false, allowSiblings = true) {
		/** @type {this[]} */
		const children = []
		const prop = visual ? 'level' : 'logicalLevel'
		const comments = /** @type {this[]} */ (/** @type {unknown} */ (cd.comments))
		comments.slice(this.index + 1).some((comment) => {
			if (
				comment.section === this.section &&
				(comment[prop] > this[prop] ||
					// This comment is visually a child, although it's of the same level as the parent.
					(prop === 'level' &&
						allowSiblings &&
						comment[prop] === this[prop] &&
						comment.isOutdented()))
			) {
				// `comment.getParent() === this` to allow comments mistakenly indented with more than one
				// level.
				if (comment[prop] === this[prop] + 1 || indirect || comment.getParent() === this) {
					children.push(comment)
				}

				return false
			}
			if (prop === 'logicalLevel' && this.parser.context.areThereOutdents()) {
				// Outdented comments that are separated from their parents by interjected comments of
				// higher level than the parent.
				comments.slice(comment.index + 1).some((c) => {
					if (/** @type {CommentSkeleton<N> | null} */ (c.cachedParent.logicalLevel) === this) {
						children.push(c)

						return true
					}

					return c.section !== this.section
				})
			}

			return true
		})

		return children
	}

	/**
	 * Check if a string is a comment ID in the CD format.
	 *
	 * @param {any} [value]
	 * @returns {boolean}
	 */
	static isId(value) {
		return Boolean(value && /^\d{12}_.+$/.test(value))
	}

	/**
	 * Check whether a string is a comment ID in the DiscussionTools format.
	 *
	 * @param {any} [value]
	 * @returns {boolean}
	 */
	static isDtId(value) {
		return Boolean(value?.startsWith('c-'))
	}

	/**
	 * Check whether a string is a comment ID in the CD or DiscussionTools format.
	 *
	 * @param {any} [value]
	 * @returns {boolean}
	 */
	static isAnyId(value) {
		return this.isId(value) || this.isDtId(value)
	}

	/**
	 * @overload
	 * @param {undefined} date
	 * @param {string} author
	 * @param {string[]} [existingIds]
	 * @returns {undefined}
	 *
	 * @overload
	 * @param {Date} date
	 * @param {undefined} [author]
	 * @param {string[]} [existingIds]
	 * @returns {undefined}
	 *
	 * @overload
	 * @param {Date} date
	 * @param {string} author
	 * @param {string[]} [existingIds]
	 * @returns {string}
	 *
	 * @overload
	 * @param {Date | undefined} date
	 * @param {string | undefined} author
	 * @param {string[]} [existingIds]
	 * @returns {string | undefined}
	 */

	/**
	 * Generate a comment ID from a date and author.
	 *
	 * @param {Date} [date]
	 * @param {string} [author]
	 * @param {string[]} [existingIds] IDs that collide with IDs in the array will get a `_<number>`
	 *   postfix. The array will be appended to in that case.
	 * @returns {string | undefined}
	 */
	static generateId(date, author, existingIds) {
		if (!date || !author) return

		let id = generateFixedPosTimestamp(date) + '_' + spacesToUnderlines(author)
		if (existingIds?.includes(id)) {
			let index = 2
			const base = id
			do {
				id = `${base}_${index}`
				index++
			} while (existingIds.includes(id))
		}
		existingIds?.push(id)

		return id
	}

	/**
	 * Update the width and border color of the outdent template to match our thread style changes.
	 * Doesn't run in the worker.
	 *
	 * @param {ElementLike} element
	 * @param {import('./Parser').default} parser
	 */
	static updateOutdentStyle(element, parser) {
		if (cd.isWorker()) return
		;[...element.childNodes].forEach((child) => {
			if (!(child instanceof HTMLElement)) return

			const width = child.style.width
			if (width) {
				const match = width.match(/^([\d.]+)(.+)$/)
				if (match) {
					const number = Number(match[1])
					const unit = match[2]

					// 1.25 = 2em / 1.6em, where 2em is our margin and 1.6em is the default margin.
					child.style.width = `calc(${number * 1.25}${unit} + ${(number * 1.25) / 2}px)`

					child.style.borderColor = `var(--border-color-subtle, #c8ccd1)`
				}
			} else if (!parser.getChildElements(child).length && child.textContent.includes('─')) {
				child.textContent = child.textContent.replace(/─+/, (s) =>
					'─'.repeat(Math.round(s.length * 1.25)),
				)
			}
		})
	}

	/**
	 * _For internal use._ Set {@link CommentSkeleton#logicalLevel logical levels} to the comments
	 * taking into account `{{outdent}}` templates.
	 *
	 * @param {import('./Parser').default} parser
	 */
	static processOutdents(parser) {
		if (!parser.context.areThereOutdents()) return
		;[...parser.context.rootElement.getElementsByClassName(cd.config.outdentClass)]
			.reverse()
			.forEach((element) => {
				/** @type {CommentSkeleton | undefined} */
				let childComment
				/** @type {CommentSkeleton | undefined} */
				let parentComment
				const treeWalker = new ElementsTreeWalker(parser.context.rootElement, element)
				while (treeWalker.nextNode() && !childComment) {
					const commentIndexAttr = treeWalker.currentNode.getAttribute('data-cd-comment-index')
					if (commentIndexAttr === '0') break
					if (commentIndexAttr === null) continue

					const commentIndex = Number(commentIndexAttr)
					childComment = cd.comments[commentIndex]

					// Find an _actual_ parent of the comment in case the previous one is newer than the
					// child. Example:
					// https://en.wikipedia.org/w/index.php?title=Wikipedia:Village_pump_(technical)&oldid=1044759311#202108282226_Cryptic.
					for (let i = commentIndex - 1; i >= 0; i--) {
						const comment = cd.comments[i]
						if (comment.section !== childComment.section) break
						if (childComment.date && comment.date && childComment.date >= comment.date) {
							parentComment = comment
							break
						}
					}
					if (!parentComment) break

					if (parentComment.index !== commentIndex - 1) {
						// Explicitly set the parent.
						childComment.cachedParent.logicalLevel = parentComment
					}

					this.updateOutdentStyle(element, parser)

					childComment.setOutdented(true)
					childComment.elements[0].classList.add('cd-comment-outdented')

					const narrowedParrentComment = parentComment
					const narrowedChildComment = childComment

					// Update levels for comments that follow.
					cd.comments.slice(commentIndex).some((comment) => {
						// Since we traverse templates from the last to the first, childComment.level at
						// this stage is the same as childComment.logicalLevel before we traverse the child
						// comments. The same for parentComment.
						if (
							comment.section !== narrowedParrentComment.section ||
							comment.logicalLevel < narrowedChildComment.level ||
							(comment !== narrowedChildComment &&
								comment.logicalLevel === narrowedChildComment.level) ||
							(comment.date && comment.date < /** @type {Date} */ (narrowedChildComment.date))
						) {
							return true
						}

						comment.logicalLevel =
							narrowedParrentComment.level + 1 + (comment.logicalLevel - narrowedChildComment.level)

						return false
					})
				}
			})
	}

	/**
	 * Get the oldest comment in a list.
	 *
	 * @template {CommentSkeleton} T
	 * @template {boolean} AD
	 * @param {T[]} comments
	 * @param {AD} allowDateless
	 * @returns {(T & (AD extends false ? { date: Date } : {})) | undefined}
	 */
	static getOldest(comments, allowDateless) {
		return genericGetOldestOrNewestByDateProp(comments, 'oldest', allowDateless)
	}

	/**
	 * Get the oldest comment in a list.
	 *
	 * @template {CommentSkeleton} T
	 * @template {boolean} AD
	 * @param {T[]} comments
	 * @param {AD} allowDateless
	 * @returns {(T & (AD extends false ? { date: Date } : {})) | undefined}
	 */
	static getNewest(comments, allowDateless) {
		return genericGetOldestOrNewestByDateProp(comments, 'newest', allowDateless)
	}
}

/**
 * Parallel to {@link import('../updateChecker').CommentWorkerCropped}.
 *
 * @typedef {Omit<
 *   RemoveMethods<CommentSkeleton>,
 *   'children' | 'previousComments' | 'parent'
 * >} CommentBase
 */

export default CommentSkeleton
