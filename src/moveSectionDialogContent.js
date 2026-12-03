import controller from './controller'
import cd from './loader/cd'
import pageRegistry from './pageRegistry'
import { shouldCloseOnErrorDismiss } from './processDialogError'
import CdError from './shared/CdError'
import { encodeWikilink, endWithTwoNewlines, escapeEqualsInTemplate } from './shared/utils-wikitext'
import { buildEditSummary, findFirstTimestamp, wrapHtml } from './utils-window'

/** @typedef {'move' | 'archive'} MoveSectionAction */

/**
 * @typedef {object} MoveSectionValues
 * @property {string} title Target page title.
 * @property {boolean} keepLink
 * @property {boolean} chronologicalOrder
 * @property {string} summaryEnding
 */

export const MOVE_SUMMARY_MAX_LENGTH = 250

/** @type {import('./AutocompleteManager').AutocompleteType[]} */
export const MOVE_SUMMARY_AUTOCOMPLETE_TYPES = ['mentions', 'wikilinks']

/**
 * @param {MoveSectionValues} values
 * @param {Omit<MoveSectionValues, 'summaryEnding'>} initial
 * @returns {boolean}
 */
export function hasMoveSectionChanges(values, initial) {
	return (
		values.title !== initial.title ||
		values.keepLink !== initial.keepLink ||
		values.chronologicalOrder !== initial.chronologicalOrder ||
		Boolean(values.summaryEnding)
	)
}

/**
 * @param {MoveSectionAction} action
 * @returns {string} Localized dialog heading.
 */
export function getMoveSectionDialogTitle(action) {
	if (action === 'archive') {
		return cd.s(cd.page.isArchive() ? 'msd-title-unarchive' : 'msd-title-archive')
	}

	return cd.s('msd-title')
}

/**
 * @param {string} targetLink Wikilink to the moved section.
 * @param {string} [tagName] Element wrapping the success message.
 * @returns {JQuery}
 */
export function renderMoveSectionSuccess(targetLink, tagName) {
	return wrapHtml(cd.sParse('msd-moved', targetLink), { tagName })
}

/**
 * @param {unknown} error
 * @param {() => void} close Close the dialog before reloading the page.
 * @returns {{ message: JQuery, recoverable: boolean, closeOnDismiss: boolean }}
 */
export function describeMoveSectionError(error, close) {
	if (!(error instanceof CdError)) {
		cd.debug.logWarn(error)
	}
	const details = error instanceof CdError ? error.getDetails() : {}
	const message = (error instanceof CdError && error.getMessage()) || cd.sParse('error-javascript')

	return {
		message: wrapHtml(message, {
			callbacks: {
				'cd-message-reloadPage': () => {
					close()
					controller.rebootPage()
				},
			},
		}),
		recoverable: details.recoverable ?? false,
		closeOnDismiss: shouldCloseOnErrorDismiss(details),
	}
}

/**
 * @param {string} message Parsed message HTML.
 * @param {boolean} recoverable Whether the operation can be retried directly.
 * @param {boolean} [closeOnDismiss] Whether dismissing the error should close the dialog.
 * @returns {CdError}
 */
function moveError(message, recoverable, closeOnDismiss) {
	return new CdError({ message, details: { recoverable, closeOnDismiss } })
}

/** @returns {CdError} */
function invalidTargetError() {
	return moveError(cd.sParse('msd-error-invalidpagename'), false, false)
}

/**
 * @param {unknown} error
 * @param {boolean} recoverable
 * @returns {CdError}
 */
function locateError(error, recoverable) {
	if (error instanceof CdError) {
		return moveError(
			cd.sParse(
				error.getCode() === 'locateSection' ? 'error-locatesection' : 'error-unknown',
				cd.g.server + cd.page.getUrl({ action: 'edit' }),
				cd.page.name,
			),
			recoverable,
		)
	}
	cd.debug.logWarn(error)

	return moveError(cd.sParse('error-javascript'), false)
}

/**
 * Load the source and derive the initial form values and archive suggestions. Throws a CdError
 * with parsed message HTML and recoverable and closeOnDismiss details if the dialog cannot open.
 *
 * @param {import('./Section').default} section
 * @param {MoveSectionAction} action
 * @returns {Promise<{
 *   title: string, keepLink: boolean, showKeepLink: boolean,
 *   chronologicalOrder: boolean, showChronologicalOrder: boolean, suggestions: string[]
 * }>}
 */
export async function loadMoveSectionDialog(section, action) {
	const isArchive = cd.page.isArchive()
	const archiving = action === 'archive'
	const prefix = archiving && cd.page.getArchivePrefix()
	const source = section.getSourcePage()
	const [archiveConfig, searchResponse] = await Promise.all([
		archiving && !isArchive
			? section.manager.loadArchiveConfig(section).catch(() => undefined)
			: undefined,
		prefix
			? cd.getApi().get({
					action: 'query',
					list: 'search',
					srsearch: `prefix:${prefix}`,
					srsort: 'last_edit_desc',
					srlimit: 5,
				})
			: undefined,
		source.loadCode(),
	]).catch((/** @type {unknown} */ error) => {
		cd.debug.logWarn(error)
		throw moveError(cd.sParse('cf-error-getpagecode'), false)
	})
	try {
		section.locateInCode()
	} catch (error) {
		throw locateError(error, false)
	}

	let title = ''
	if (archiving) {
		if (isArchive) {
			const archivedPage = cd.page.getArchivedPage()
			if (archivedPage !== cd.page) {
				title = archivedPage.name
			}
		} else {
			title = archiveConfig?.path || cd.page.getArchivePrefix(true) || ''
		}
	}

	return {
		title,
		keepLink: !archiving && !isArchive,
		showKeepLink: !archiving,
		chronologicalOrder: archiving
			? (archiveConfig?.isSorted ?? cd.config.archivingConfig.areArchivesSorted ?? false)
			: false,
		showChronologicalOrder: archiveConfig?.isSorted === undefined,
		suggestions:
			title || isArchive
				? []
				: (/** @type {{ title: string }[]} */ (searchResponse?.query?.search) || []).map(
						(result) => result.title,
					),
	}
}

/**
 * Resolve a valid target title, excluding the section's current source page.
 *
 * @param {import('./Section').default} section
 * @param {string} title
 * @returns {import('./Page').default | undefined}
 */
export function getMoveTarget(section, title) {
	const page = pageRegistry.get(title)

	return page === section.getSourcePage() ? undefined : page
}

/**
 * Search for existing titles that can be suggested as move targets. Missing titles can still be
 * entered directly to create a destination page.
 *
 * @param {import('./Section').default} section
 * @param {string} query
 * @returns {Promise<string[]>}
 */
export async function getMoveTargetSuggestions(section, query) {
	query = query.trim()
	if (!query) return []

	const response = /** @type {{ query?: { prefixsearch: { title: string }[] } }} */ (
		await cd.getApi().get({ action: 'query', list: 'prefixsearch', pssearch: query, pslimit: 10 })
	)
	const source = section.getSourcePage().name
	const current = cd.page.name

	return (response.query?.prefixsearch || [])
		.map(({ title }) => title)
		.filter((title) => title !== source && title !== current)
}

/**
 * @param {unknown} error
 * @returns {string} Parsed error HTML.
 */
function requestErrorMessage(error) {
	if (error instanceof CdError) {
		if (error.getType() === 'network') {
			return cd.sParse('error-network')
		}

		return error.getMessage() || error.getHtml() || cd.sParse('error-api', error.getCode())
	}
	cd.debug.logWarn(error)

	return cd.sParse('error-javascript')
}

/**
 * @param {unknown} error
 * @param {boolean} isSource
 * @returns {CdError}
 */
function loadError(error, isSource) {
	if (error instanceof CdError) {
		if (isSource && error.getCode() === 'missing') {
			return moveError(cd.sParse('msd-error-sourcepagedeleted'), true)
		}
		if (!isSource && error.getCode() === 'invalid') {
			return invalidTargetError()
		}
	}

	return moveError(requestErrorMessage(error), error instanceof CdError)
}

/**
 * @param {import('./Page').default} page
 * @param {import('types-mediawiki/api_params').ApiEditPageParams} options
 * @param {'source' | 'target'} role
 * @throws {CdError}
 */
async function editPage(page, options, role) {
	try {
		await page.edit(options)
	} catch (error) {
		const context = cd.sParse(`msd-error-editing${role}page`)
		// Retrying after the target was saved could duplicate the topic.
		const retry = role === 'target' && error instanceof CdError
		const advice =
			retry && error.getCode() === 'editconflict'
				? ' ' + cd.sParse('msd-error-editconflict-retry')
				: ''
		throw moveError(`${context} ${requestErrorMessage(error)}${advice}`, retry)
	}
}

/**
 * Move the latest version of the section to the target. A successful target edit is required
 * before editing the source. Throws a CdError with parsed message HTML and recoverable and
 * closeOnDismiss details on request or validation failure.
 *
 * @param {import('./Section').default} section
 * @param {MoveSectionAction} action
 * @param {MoveSectionValues} values
 * @returns {Promise<string>} Wikilink to the moved section.
 */
export async function moveSection(
	section,
	action,
	{ title, keepLink, chronologicalOrder, summaryEnding },
) {
	const source = section.getSourcePage()
	const target = getMoveTarget(section, title)
	if (!target) {
		throw invalidTargetError()
	}

	// Both requests can update shared Page objects. Wait for both before permitting a retry.
	const [sourceResult, targetResult] = await Promise.allSettled([
		source.loadCode(undefined, false),
		target.loadCode(),
	])
	if (sourceResult.status === 'rejected') {
		throw loadError(sourceResult.reason, true)
	}
	if (targetResult.status === 'rejected') {
		throw loadError(targetResult.reason, false)
	}
	const targetName = target.realName || target.name
	if ((source.realName || source.name) === targetName) {
		throw invalidTargetError()
	}

	let sectionSource
	try {
		sectionSource = section.locateInCode()
	} catch (error) {
		throw locateError(error, true)
	}

	const { headline } = section
	const { code, relativeContentStartIndex, startIndex, endIndex } = sectionSource
	const headlineEncoded = encodeWikilink(headline)
	const sourceLink = keepLink ? `${source.name}#${headlineEncoded}` : source.name
	const targetLink = `${targetName}#${headlineEncoded}`
	const signature = escapeEqualsInTemplate(cd.g.userSignature)
	let codeBeginning = ''
	let codeEnding = ''
	let movedTo = ''
	if (keepLink) {
		const movedFrom = cd.config.getMoveTargetPageCode(escapeEqualsInTemplate(sourceLink), signature)
		if (Array.isArray(movedFrom)) {
			codeBeginning = movedFrom[0] + '\n'
			codeEnding = '\n' + movedFrom[1]
		} else {
			codeBeginning = movedFrom
		}
		movedTo =
			cd.config.getMoveSourcePageCode(
				escapeEqualsInTemplate(targetLink),
				signature,
				findFirstTimestamp(code) || cd.g.signCode + '~',
			) + '\n'
	}

	const mode = action === 'archive' && cd.page.isArchive() ? 'unarchive' : action
	const ending = summaryEnding && cd.mws('colon-separator', { language: 'content' }) + summaryEnding
	const makeSummary = (/** @type {'from' | 'to'} */ direction, /** @type {string} */ link) =>
		buildEditSummary({
			text: cd.s(`es-${mode}-${direction}`, link) + ending,
			section: headline,
		})
	const targetCode = target.source.getCode()
	const sourceCode = sourceResult.value.getCode()
	const index = target.source.findProperPlaceForSection(
		chronologicalOrder ? section.oldestComment?.date : undefined,
	)
	const headingCode = code.slice(0, relativeContentStartIndex)
	const targetOptions = {
		text:
			endWithTwoNewlines(targetCode.slice(0, index)) +
			endWithTwoNewlines(
				headingCode + codeBeginning + code.slice(relativeContentStartIndex) + codeEnding,
			) +
			targetCode.slice(index),
		summary: makeSummary('from', sourceLink),
		baserevid: target.revisionId,
		starttimestamp: target.queryTimestamp,
	}
	const sourceOptions = {
		text:
			sourceCode.slice(0, startIndex) +
			(keepLink ? headingCode + movedTo : '') +
			sourceCode.slice(endIndex),
		summary: makeSummary('to', targetLink),
		baserevid: source.revisionId,
		starttimestamp: source.queryTimestamp,
	}

	await editPage(target, targetOptions, 'target')
	await editPage(source, sourceOptions, 'source')
	controller.rebootPage({ sectionId: keepLink ? section.id : undefined })

	return targetLink
}
