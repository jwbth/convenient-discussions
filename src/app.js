/**
 * Main application entry point. This file is loaded by the loader via loadPreferablyFromDiskCache()
 * and initializes the main app.
 *
 * @module app
 */

import Comment from './Comment'
import CompactComment from './CompactComment'
import SpaciousComment from './SpaciousComment'
import addCommentLinks from './addCommentLinks'
import commentFormManager from './commentFormManager'
import commentManager from './commentManager'
import controller from './controller'
import { initGlobals, initTimestampTools } from './init'
import cd from './loader/cd'
import { showMessageDialog } from './messageDialog'
import pageRegistry from './pageRegistry'
import readStatus from './readStatus'
import sectionManager from './sectionManager'
import settings from './settings'
import { parseWikiUrl } from './shared/utils-general'
import updateChecker from './updateChecker'
import { buildEditSummary, wrapDiffBody, wrapHtml } from './utils-window'
import visits from './visits'

// Assign to cd.loader so loader can call these functions
cd.loader.app = app
cd.loader.addCommentLinks = addCommentLinks

/**
 * Main app function for talk pages. Called by {@link convenientDiscussions.loader} after modules
 * are loaded.
 */
async function app() {
	initGlobals()
	initTimestampTools()

	commentManager.setCommentClasses({ CompactComment, SpaciousComment })

	await controller.bootTalkPage()
}

// Set up API after initialization
cd.commentForms = commentFormManager.getAll()

cd.tests.controller = controller
cd.tests.processPageInBackground = updateChecker.processPage.bind(updateChecker)
/**
 * Set the last visit to a date or a number of days before the current date, and forget the read
 * status stored in the tab, so that the next boot or reload highlights the comments since then.
 *
 * @param {Date | number} [dateOrDays]
 */
cd.tests.rollBack = (dateOrDays) => {
	visits.rollBack(dateOrDays)
	readStatus.forgetStored()
}
cd.tests.showSettingsDialog = settings.showDialog.bind(cd.settings)
cd.tests.parseWikiUrl = parseWikiUrl
cd.tests.showMessageDialog = showMessageDialog

/**
 * Script's publicly available API. Here there are some utilities that we believe should be
 * accessible for external use.
 *
 * If you need some internal method to be available publicly, contact the script's maintainer (or
 * just make a relevant pull request).
 */
cd.api = {
	pageRegistry,
	buildEditSummary,
	wrapHtml,
	// TODO: Remove after wiki configurations are updated.
	wrap: wrapHtml,
	wrapDiffBody,

	generateCommentId: Comment.generateId.bind(Comment),
	parseCommentId: Comment.parseId.bind(Comment),
	getCommentById: commentManager.getById.bind(commentManager),
	getCommentByDtId: commentManager.getByDtId.bind(commentManager),
	getSectionById: sectionManager.getById.bind(sectionManager),
	getSectionsByHeadline: sectionManager.getByHeadline.bind(sectionManager),
	getLastActiveCommentForm: commentFormManager.getLastActive.bind(commentFormManager),
	getLastActiveAlteredCommentForm: commentFormManager.getLastActiveAltered.bind(commentFormManager),
	reloadPage: controller.rebootPage.bind(controller), // Legacy alias for rebootPage
	rebootPage: controller.rebootPage.bind(controller),
	getRootElement: controller.getRootElement.bind(controller),
}
