import $ from 'jquery'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import CommentForm from '../src/CommentForm'
import jqueryExtensions from '../src/jqueryExtensions'
import cd from '../src/loader/cd'
import CdError from '../src/shared/CdError'

vi.mock('../src/CommentFormBuilder', () => ({
	default: class {
		async build() {}
	},
}))

vi.mock('../src/CrossSiteMwTitle', () => ({
	default: class {
		constructor(title) {
			this.title = title
		}
	},
}))

vi.mock('../src/loader/cd', () => ({
	default: {
		g: {
			pageName: 'Test_Page',
			skin: 'vector-2022',
			apiErrorFormatHtml: { errorformat: 'html', errorlang: 'en', errorsuselocal: true },
		},
		s: (key) => key,
		sParse: (key) => key,
		mws: (key) => key,
		config: {
			customCommentFormModules: [],
			substAliases: [],
			tagName: 'convenient-discussions',
		},
		user: { isRegistered: () => true },
		debug: { logWarn: vi.fn() },
		utils: {
			skin$: () => ({ length: 0 }),
			createSvg: () => $('<svg>'),
		},
		settings: { get: vi.fn(), on: vi.fn() },
		loader: { isPageOverlayOn: () => false },
		page: { edit: vi.fn() },
		getApi: vi.fn(),
	},
}))

vi.mock('../src/pageRegistry', () => ({
	default: {
		canonicalCurrentPageName: 'Test_Page',
		get: vi.fn(),
		getCurrent: vi.fn(),
	},
}))

vi.mock('../src/controller', () => ({ default: {} }))
vi.mock('../src/commentManager', () => ({ default: {} }))
vi.mock('../src/sectionManager', () => ({ default: {} }))
vi.mock('../src/userRegistry', () => ({ default: {} }))
vi.mock('../src/notifications', () => ({ default: {} }))

const missingToken = { type: 'hcaptcha', key: 'site-key', error: 'missing-token' }
const token = { captchaid: '', captchaword: 'hcaptcha-token' }
const timestamp = '2026-11-28T16:00:00Z'
const challengeClass = 'test-captcha-challenge'
const challengeSelector = `.${challengeClass}`

/** @type {PromiseWithResolvers<void>} */
let challengeRendered

/** @param {mw.libs.confirmEdit.CaptchaData} [captcha] */
function captchaError(captcha = missingToken) {
	return new CdError({
		type: 'api',
		code: 'captcha',
		apiResponse: { edit: { result: 'Failure', captcha } },
		html: '',
	})
}

class MockCaptchaWidget {
	static static = { captchaNeededForEdit: vi.fn() }

	/** @param {{ container: HTMLElement, type?: string }} config */
	constructor(config) {
		this.config = config
		this.captchaRendered = false
	}

	renderCaptcha = vi.fn(async () => {
		if (!this.config.container.isConnected) {
			throw new Error('The CAPTCHA container must be mounted before rendering')
		}
		if (!this.config.type) {
			throw new Error('The CAPTCHA challenge must be set before rendering')
		}
		const challenge = document.createElement('span')
		challenge.className = challengeClass
		this.config.container.replaceChildren(challenge)
		this.captchaRendered = true
		challengeRendered.resolve()
	})

	updateForFailure = vi.fn(async (/** @type {mw.libs.confirmEdit.CaptchaData} */ captcha) => {
		if (captcha?.type) this.config.type = captcha.type
		return false
	})

	getCaptchaDataForSubmission = vi.fn(async () => {
		if (!this.config.container.querySelector(challengeSelector)?.isConnected) {
			throw new Error('The CAPTCHA challenge was detached')
		}
		return token
	})

	getInputField = () => undefined
}

class MockCaptchaInputWidget {
	$element = $('<input>')
	on = vi.fn()
	focus = () => this.$element.trigger('focus')
	getCaptchaId = () => 'legacy-id'
	getCaptchaWord = () => this.$element.val()
}

/**
 * Stub the widget builder, edit preparation, and page reload so the real submission uses a
 * mounted message area and the fixture's API.
 *
 * @param {'edit'|'discussiontoolsedit'} [api]
 */
async function createForm(api = 'edit') {
	const target = {
		id: 'test-comment',
		getRelevantSection: () => undefined,
		getSourcePage: () => cd.page,
	}
	const form = new CommentForm({
		mode: 'edit',
		target: /** @type {any} */ (target),
		commentFormManager: /** @type {any} */ ({ getAll: () => [form] }),
	})
	const $messageArea = $('<div>').appendTo(document.body)
	const reloaded = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers())
	Object.assign(form, {
		$messageArea,
		adjustLabels() {},
		onboardToMultipleForms() {},
		onboardToUpload() {},
		commentInput: { getValue: () => 'A comment' },
		summaryInput: { getValue: () => 'Reply' },
		addEventListeners() {},
		initAutocomplete() {},
		pushPending() {},
		popPending() {},
		reloadPage() {
			reloaded.resolve()
		},
		async buildEditHandlingErrors() {
			const params =
				api === 'edit'
					? { text: 'A comment' }
					: { paction: 'addcomment', page: 'Test_Page', wikitext: 'A comment' }
			return { api, params }
		},
	})
	await form.buildPromise
	return { form, messages: $messageArea[0], reload: reloaded.promise }
}

describe('CommentForm CAPTCHA handling', () => {
	/** @type {MockCaptchaWidget} */
	let widget
	const edit = vi.mocked(cd.page.edit)

	beforeEach(() => {
		challengeRendered = Promise.withResolvers()
		MockCaptchaWidget.static.captchaNeededForEdit.mockReset()
		vi.stubGlobal('$', $)
		vi.stubGlobal('mw', {
			...mw,
			hook: () => ({ fire() {} }),
			loader: { ...mw.loader, using: vi.fn() },
			libs: {
				confirmEdit: {
					CaptchaWidget: class extends MockCaptchaWidget {
						constructor(config) {
							super(config)
							widget = this
						}
					},
				},
			},
		})
		vi.stubGlobal('OO', {
			...OO,
			ui: {
				Keys: { ENTER: 13 },
				MessageWidget: class {
					constructor({ label, classes = [] }) {
						this.$element = $('<div>').addClass(classes).append(label)
					}
				},
			},
		})
		Object.assign($.fn, {
			cdAddCloseButton: jqueryExtensions.cdAddCloseButton,
			cdRemoveCloseButton: jqueryExtensions.cdRemoveCloseButton,
			cdScrollIntoView() {
				return this
			},
		})
		edit.mockReset()
	})

	afterEach(() => {
		document.body.replaceChildren()
		vi.unstubAllGlobals()
	})

	it('renders hCaptcha when the form opens and includes its token in the first edit', async () => {
		MockCaptchaWidget.static.captchaNeededForEdit.mockReturnValue('hcaptcha')
		edit.mockResolvedValueOnce(timestamp)
		const { form, messages } = await createForm()

		form.setup({ originalComment: '', focus: false })
		await challengeRendered.promise
		expect(messages.querySelector(challengeSelector)?.isConnected).toBe(true)
		await form.submit()

		expect(edit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(token))
	})

	it.each([false, 'fancycaptcha'])('skips initial CAPTCHA when ConfirmEdit returns %s', async (type) => {
		MockCaptchaWidget.static.captchaNeededForEdit.mockReturnValue(type)
		edit.mockResolvedValueOnce(timestamp)
		const { form, messages } = await createForm()

		form.setup({ originalComment: '', focus: false })
		await form.submit()

		expect(messages.querySelector('.cd-message-captcha')).toBeNull()
		expect(edit.mock.lastCall?.[0]).not.toHaveProperty('captchaword')
	})

	it('keeps the hCaptcha challenge mounted while clearing other messages on submit', async () => {
		edit.mockRejectedValueOnce(captchaError()).mockResolvedValueOnce(timestamp)
		const { form, messages } = await createForm()
		await form.submit()
		const challenge = messages.querySelector(challengeSelector)
		expect(challenge?.isConnected).toBe(true)
		form.showMessage('Previous error', { type: 'error' })

		await form.submit()

		expect(messages.querySelector(challengeSelector)).toBe(challenge)
		expect(messages.textContent).not.toContain('Previous error')
		expect(edit).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'A comment', ...token }))
	})

	it('shows a closed challenge error and renders a fresh challenge for the next submission', async () => {
		edit.mockRejectedValueOnce(captchaError())
		const { form, messages } = await createForm()
		await form.submit()
		const originalChallenge = messages.querySelector(challengeSelector)
		expect(originalChallenge).not.toBeNull()
		widget.getCaptchaDataForSubmission.mockRejectedValueOnce(new Error('Challenge closed'))

		await form.submit()

		expect(messages.textContent).toContain('Challenge closed')
		expect(messages.querySelector(challengeSelector)).not.toBe(originalChallenge)
		expect(messages.querySelector(challengeSelector)?.isConnected).toBe(true)
		expect(edit).toHaveBeenCalledTimes(1)
	})

	it('updates the mounted challenge and resubmits when ConfirmEdit recommends it', async () => {
		const strictChallenge = { ...missingToken, key: 'new-key', error: 'forceshowcaptcha' }
		edit
			.mockRejectedValueOnce(captchaError())
			.mockRejectedValueOnce(captchaError(strictChallenge))
			.mockResolvedValueOnce(timestamp)
		const { form, messages, reload } = await createForm()
		await form.submit()
		const challenge = messages.querySelector('.cd-message-captcha')
		const freshToken = { ...token, captchaword: 'fresh-token' }
		widget.updateForFailure.mockImplementationOnce(async () => {
			widget.getCaptchaDataForSubmission.mockResolvedValueOnce(freshToken)
			return true
		})

		await form.submit()
		await reload

		expect(edit).toHaveBeenCalledTimes(3)
		expect(messages.querySelector('.cd-message-captcha')).toBe(challenge)
		expect(widget.updateForFailure).toHaveBeenLastCalledWith(strictChallenge)
		expect(edit).toHaveBeenLastCalledWith(expect.objectContaining(freshToken))
	})

	it('resets hCaptcha before retrying an edit conflict', async () => {
		edit
			.mockRejectedValueOnce(captchaError())
			.mockRejectedValueOnce(
				new CdError({ type: 'api', code: 'editconflict', apiResponse: {}, html: 'Edit conflict' }),
			)
			.mockResolvedValueOnce(timestamp)
		const { form, reload } = await createForm()
		await form.submit()
		const freshToken = { ...token, captchaword: 'fresh-token' }
		widget.updateForFailure.mockImplementationOnce(async () => {
			widget.getCaptchaDataForSubmission.mockResolvedValueOnce(freshToken)
			return false
		})

		await form.submit()
		await reload

		expect(edit).toHaveBeenCalledTimes(3)
		expect(edit).toHaveBeenLastCalledWith(expect.objectContaining(freshToken))
	})

	it('sends the CAPTCHA token with the DiscussionTools edit', async () => {
		const postWithEditToken = vi
			.fn()
			.mockResolvedValueOnce({
				discussiontoolsedit: { result: 'Failure', edit: { captcha: missingToken } },
			})
			.mockResolvedValueOnce({ discussiontoolsedit: { result: 'success' } })
		vi.mocked(cd.getApi).mockReturnValue(
			/** @type {any} */ ({
				assertCurrentUser: (params) => params,
				postWithEditToken,
			}),
		)
		const { form } = await createForm('discussiontoolsedit')

		await form.submit()
		await form.submit()

		expect(postWithEditToken).toHaveBeenLastCalledWith(
			expect.objectContaining({ wikitext: 'A comment', ...token }),
		)
	})

	it('requests a new challenge after the user dismisses the current one', async () => {
		edit.mockRejectedValueOnce(captchaError()).mockRejectedValueOnce(captchaError())
		const { form, messages } = await createForm()
		await form.submit()
		const original = messages.querySelector(challengeSelector)
		$(messages).find('.cd-closeButton').trigger('click')
		expect(original?.isConnected).toBe(false)

		await form.submit()

		expect(edit).toHaveBeenCalledTimes(2)
		expect(edit.mock.lastCall?.[0]).not.toHaveProperty('captchaword')
		expect(messages.querySelector(challengeSelector)?.isConnected).toBe(true)
	})

	it('keeps the active challenge mounted when the user clicks close during submission', async () => {
		edit.mockRejectedValueOnce(captchaError()).mockRejectedValueOnce(captchaError())
		const { form, messages } = await createForm()
		await form.submit()
		const challenge = messages.querySelector(challengeSelector)
		const pending = Promise.withResolvers()
		const tokenRequested = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers())
		widget.getCaptchaDataForSubmission.mockImplementationOnce(() => {
			tokenRequested.resolve()
			return pending.promise
		})
		const submit = form.submit()
		await tokenRequested.promise

		$(messages).find('.cd-closeButton').trigger('click')
		expect(challenge?.isConnected).toBe(true)
		pending.resolve(token)
		await submit

		$(messages).find('.cd-closeButton').trigger('click')
		expect(challenge?.isConnected).toBe(false)
	})

	it('submits the answer from the legacy CAPTCHA input', async () => {
		Object.assign(mw.libs, { confirmEdit: { CaptchaInputWidget: MockCaptchaInputWidget } })
		edit
			.mockRejectedValueOnce(captchaError({ type: 'fancycaptcha', id: 'legacy-id' }))
			.mockResolvedValueOnce(timestamp)
		const { form, messages } = await createForm()
		await form.submit()
		const field = messages.querySelector('input')
		expect(field).toBe(document.activeElement)
		$(field).val('legacy-word')

		await form.submit()

		expect(edit).toHaveBeenLastCalledWith(
			expect.objectContaining({ captchaid: 'legacy-id', captchaword: 'legacy-word' }),
		)
	})

	it('renders and submits when ConfirmEdit only has updateForCaptchaFailure', async () => {
		class LegacyCaptchaWidget extends MockCaptchaWidget {
			constructor(config) {
				super(config)
				this.updateForCaptchaFailure = this.updateForFailure
				this.updateForFailure = undefined
			}
		}
		Object.assign(mw.libs, { confirmEdit: { CaptchaWidget: LegacyCaptchaWidget } })
		edit.mockRejectedValueOnce(captchaError()).mockResolvedValueOnce(timestamp)
		const { form, messages } = await createForm()
		await form.submit()

		await challengeRendered.promise
		expect(messages.querySelector(challengeSelector)?.isConnected).toBe(true)
		await form.submit()

		expect(edit).toHaveBeenLastCalledWith(expect.objectContaining(token))
	})
})
