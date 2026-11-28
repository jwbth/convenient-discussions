import { afterEach, expect, test, vi } from 'vitest'

import { Debug } from '../src/loader/convenientDiscussions.debug'

const cdMock = vi.hoisted(() => ({ g: { debug: false } }))

vi.mock('../src/loader/cd', () => ({ default: cdMock }))

afterEach(() => {
	vi.restoreAllMocks()
})

test.each([true, false])('routes diagnostic output with debug mode set to %s', (enabled) => {
	cdMock.g.debug = enabled
	const log = vi.spyOn(console, 'log').mockImplementation(() => {})
	const debug = vi.spyOn(console, 'debug').mockImplementation(() => {})
	const logger = new Debug()
	logger.init()
	logger.incrementCounter('sample')

	logger.logDebug('message')
	logger.logAndResetEverything()

	const output = enabled ? log : debug
	expect(output.mock.calls).toEqual([['Convenient Discussions: message'], ['counter sample: 1']])
	expect(enabled ? debug : log).not.toHaveBeenCalled()
})
