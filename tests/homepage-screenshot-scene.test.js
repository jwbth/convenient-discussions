import { afterEach, expect, it } from 'vitest'

import {
	homepageCommentIds,
	normalizeHomepageDiscussion,
} from '../e2e/helpers/homepage-screenshot-scene.js'

afterEach(() => {
	document.body.replaceChildren()
})

it('keeps the opposing comment outside the collapsed supporting branch', () => {
	const sectionId = 'Example'
	const commentIds = homepageCommentIds
	document.body.innerHTML = `
		<section>
			<h2 id="${sectionId}">Example</h2>
			<dl><dd id="supporting"><span id="${commentIds.supporting}-${sectionId}"></span>Support.</dd></dl>
			<p id="continuation">I have one reservation. <span data-mw-comment-end></span></p>
			<dl><dd><dl>
				<dd id="nested">Nested reply.</dd>
				<dd id="opposition"><span id="${commentIds.historian}-${sectionId}"></span>I oppose.</dd>
			</dl></dd></dl>
		</section>
	`

	const section = document.querySelector('section')
	normalizeHomepageDiscussion(section, commentIds)
	normalizeHomepageDiscussion(section, commentIds)

	const supporting = document.querySelector('#supporting')
	const opposition = document.querySelector('#opposition')
	expect(supporting.querySelector('[data-mw-comment-end]')).toBeTruthy()
	expect(supporting.querySelector('dl > #nested')).toBeTruthy()
	expect(supporting.nextElementSibling).toBe(opposition)
	expect(document.querySelector('#continuation')).toBeNull()
})
