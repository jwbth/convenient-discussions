import $ from 'jquery'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { utils } from '../src/loader/convenientDiscussions.utils'

vi.mock('../src/loader/cd', () => ({ default: { g: {}, s: (name) => name } }))

beforeEach(() => {
	vi.stubGlobal('$', $)
	document.body.innerHTML = '<div id="p-tb"><ul></ul></div><ul id="footer-places"></ul>'
})

afterEach(() => {
	vi.unstubAllGlobals()
	document.body.replaceChildren()
})

test('adds both Tools links and a single footer notice', () => {
	const addPortletLink = vi.fn(
		(
			/** @type {string} */ portletId,
			/** @type {string} */ href,
			/** @type {string} */ label,
			/** @type {string} */ id,
		) => {
			const $item = $('<li>').attr('id', id).append($('<a>').attr('href', href).text(label))
			$(document.querySelector(`#${portletId} ul`)).append($item)

			return $item[0]
		},
	)
	vi.stubGlobal('mw', { util: { addPortletLink } })

	utils.addToolsLink('cd-page-switcher', '?cdtalkpage=1', 'tools-runcd', 'footer-runcd')
	utils.addToolsLink('cd-settings-link', '#', 'tools-settings', 'footer-settings')

	expect(addPortletLink).toHaveBeenCalledWith(
		'p-tb', '?cdtalkpage=1', 'tools-runcd', 'cd-page-switcher', 'footer-runcd',
	)
	expect($('#p-tb a').toArray().map((link) => link.textContent)).toEqual(['tools-runcd', 'tools-settings'])
	expect($('#footer-places a').toArray().map((link) => link.getAttribute('href'))).toEqual(['#p-tb'])
})

test('keeps the action usable in the footer if the Tools portlet is missing', () => {
	vi.stubGlobal('mw', { util: { addPortletLink: () => null } })
	const showSettings = vi.fn()

	utils.addToolsLink('cd-settings-link', '#', 'tools-settings', 'footer-settings').on('click', showSettings)
	const $link = $('#footer-places a')
	expect($link.text()).toBe('footer-settings')
	$link.trigger('click')
	expect(showSettings).toHaveBeenCalledOnce()
})
