import $ from 'jquery'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'

import PageSource from '../src/PageSource'
import controller from '../src/controller'
import cd from '../src/loader/cd'
import { describeMoveSectionError, loadMoveSectionDialog, moveSection } from '../src/moveSectionDialogContent'
import pageRegistry from '../src/pageRegistry'
import CdError from '../src/shared/CdError'

import { rejection } from './utils-rejection'
import { initCommonsGlobals } from './utils-wikiGlobals'

const headline = 'Topic [example]'
const heading = `== ${headline} ==\n`
const body = 'Text. [[User:Example|Example]] 12:00, 7 October 2026 (UTC)\n'
const topic = heading + body
const intro = 'Intro.\n\n'
const nextTopic = '== Next topic ==\nMore text. [[User:Example|Example]] 12:00, 8 October 2026 (UTC)\n'
const date = new Date('2026-10-07T12:00:00Z')

beforeAll(() => {
	vi.stubGlobal('$', $)
	initCommonsGlobals({
		getMoveSourcePageCode: (link, signature, timestamp) =>
			`{{Moved to|${link}|${signature}|${timestamp}}}`,
		getMoveTargetPageCode: (link, signature) => [`{{Moved from|${link}|${signature}}}`, '{{Moved end}}'],
	})
	cd.g.userSignature = '~~~~'
	cd.g.summaryPostfix = ''
	cd.g.summaryLengthLimit = 250
	cd.sParse = (key) => key
})

afterAll(() => {
	vi.unstubAllGlobals()
})

afterEach(() => {
	vi.restoreAllMocks()
})

/**
 * @param {string} name
 * @param {string} code
 * @param {number} revisionId
 */
function makePage(name, code, revisionId) {
	const source = new PageSource(/** @type {import('../src/Page').default} */ ({
		name,
		namespaceId: 1,
		isArchive: () => false,
	}))
	source.setCode(code)

	return {
		name,
		realName: name,
		revisionId,
		queryTimestamp: '2026-10-08T00:00:00Z',
		source,
		loadCode: vi.fn(async () => source),
		edit: vi.fn(async () => 'nochange'),
	}
}

/**
 * @param {Partial<import('../src/moveSectionDialogContent').MoveSectionValues>} [values]
 */
function setUp(values = {}) {
	const source = makePage('Talk:Source', intro + topic + nextTopic, 10)
	const target = makePage('Talk:Target alias', intro + nextTopic, 20)
	target.realName = 'Talk:Target'

	const section = {
		id: 'Topic_example',
		headline,
		oldestComment: { date },
		getSourcePage: () => source,
		locateInCode: () => ({
			code: topic,
			startIndex: intro.length,
			endIndex: intro.length + topic.length,
			relativeContentStartIndex: heading.length,
		}),
	}
	vi.spyOn(pageRegistry, 'get').mockReturnValue(/** @type {any} */ (target))
	const reboot = vi.spyOn(controller, 'rebootPage').mockResolvedValue(true)

	return {
		source,
		target,
		reboot,
		move: () => moveSection(/** @type {any} */ (section), 'move', {
			title: target.name,
			keepLink: false,
			chronologicalOrder: false,
			summaryEnding: '',
			...values,
		}),
	}
}

test('waits for the target edit before replacing the source topic with a link', async () => {
	const { source, target, reboot, move } = setUp({ keepLink: true, chronologicalOrder: true })
	const { promise, resolve } = /** @type {PromiseWithResolvers<string>} */ (Promise.withResolvers())
	const targetEditStarted = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers())
	target.edit.mockImplementationOnce(() => {
		targetEditStarted.resolve()
		return promise
	})

	const moving = move()
	await targetEditStarted.promise
	expect(source.edit).not.toHaveBeenCalled()
	expect(reboot).not.toHaveBeenCalled()
	resolve('nochange')

	await expect(moving).resolves.toBe('Talk:Target#Topic %5Bexample%5D')
	expect(target.edit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
		text: intro + heading + '{{Moved from|Talk:Source#Topic %5Bexample%5D|~~~~}}\n' + body +
			'\n{{Moved end}}\n\n' + nextTopic,
		baserevid: target.revisionId,
		starttimestamp: target.queryTimestamp,
	}))
	expect(source.edit).toHaveBeenCalledWith(expect.objectContaining({
		text: intro + heading + '{{Moved to|Talk:Target#Topic %5Bexample%5D|~~~~|' +
			'12:00, 7 October 2026 (UTC)}}\n' + nextTopic,
		baserevid: source.revisionId,
		starttimestamp: source.queryTimestamp,
	}))
	expect(reboot).toHaveBeenCalledWith({ sectionId: 'Topic_example' })
})

test('does not allow retry after the target saved and the source edit failed', async () => {
	const { source, target, reboot, move } = setUp()
	source.edit.mockRejectedValueOnce(new CdError({ type: 'network' }))

	const error = await rejection(move())

	expect(target.edit).toHaveBeenCalledOnce()
	expect(source.edit).toHaveBeenCalledOnce()
	expect(error.getMessage()).toBe('msd-error-editingsourcepage error-network')
	expect(describeMoveSectionError(error, () => {})).toMatchObject({
		recoverable: false,
		closeOnDismiss: true,
	})
	expect(reboot).not.toHaveBeenCalled()
})

test('rejects a target which resolves back to the source page before either edit', async () => {
	const { source, target, reboot, move } = setUp()
	target.loadCode.mockImplementationOnce(async () => {
		target.realName = source.name

		return target.source
	})

	const error = await rejection(move())

	expect(error.getMessage()).toBe('msd-error-invalidpagename')
	expect(error.getDetails()).toEqual({ recoverable: false, closeOnDismiss: false })
	expect(source.edit).not.toHaveBeenCalled()
	expect(target.edit).not.toHaveBeenCalled()
	expect(reboot).not.toHaveBeenCalled()
})

test('prefills the original discussion page when unarchiving', async () => {
	const originalPage = makePage('Talk:Discussion', '', 10)
	const archivePage = makePage('Talk:Discussion/Archive 1', topic, 20)
	const previousPage = cd.page
	cd.page = /** @type {typeof cd.page} */ (/** @type {unknown} */ ({
		...archivePage,
		isArchive: () => true,
		getArchivePrefix: () => undefined,
		getArchivedPage: () => originalPage,
	}))
	try {
		const section = /** @type {import('../src/Section').default} */ (/** @type {unknown} */ ({
			getSourcePage: () => archivePage,
			locateInCode: () => {},
		}))

		expect(await loadMoveSectionDialog(section, 'archive')).toMatchObject({
			title: originalPage.name,
			keepLink: false,
			showKeepLink: false,
			suggestions: [],
		})
	} finally {
		cd.page = previousPage
	}
})
