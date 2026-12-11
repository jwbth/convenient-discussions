import { afterEach, expect, test, vi } from 'vitest'

import Comment from '../src/Comment'
import * as utilsWindow from '../src/utils-window'

/** @param {boolean} collapsed */
function makeComment(collapsed) {
	const element = { cdScrollIntoView: vi.fn(), get: () => [] }
	const comment = /** @type {Comment} */ (
		Object.assign(Object.create(Comment.prototype), {
			collapsed,
			$elements: element,
			getVisibleExpandNote: () => element,
			getAndOrSaveOffset: () => undefined,
			isOpeningSection: () => false,
			isRead: () => false,
		})
	)
	const isCollapsed = vi.spyOn(comment, 'isCollapsed')
	vi.spyOn(comment, 'expandAllThreadsDownTo').mockImplementation(() => {
		isCollapsed.mockReturnValue(false)
	})

	return comment
}

afterEach(() => {
	vi.restoreAllMocks()
	vi.unstubAllGlobals()
})

test.each([false, true])(
	'only expands on consecutive attempts with an intervening comment (collapsed: %s)',
	(interveningCollapsed) => {
		vi.spyOn(utilsWindow, 'wrapHtml').mockReturnValue(/** @type {JQuery} */ ({}))
		const notify = vi.fn(() => ({ close: vi.fn() }))
		vi.stubGlobal('mw', { ...mw, notification: { notify } })
		const target = makeComment(true)
		const intervening = makeComment(interveningCollapsed)
		const options = { flash: false }

		target.scrollTo(options)
		expect(notify).toHaveBeenCalledOnce()
		expect(target.isCollapsed()).toBe(true)
		intervening.scrollTo(options)
		notify.mockClear()

		target.scrollTo(options)
		expect(notify).toHaveBeenCalledOnce()
		expect(target.isCollapsed()).toBe(true)

		target.scrollTo(options)
		expect(target.isCollapsed()).toBe(false)
	},
)
