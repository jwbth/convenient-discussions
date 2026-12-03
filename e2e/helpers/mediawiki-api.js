// @ts-check

export const MEDIAWIKI_API = /\/w\/api\.php(?:\?|$)/

/**
 * @param {import('@playwright/test').Request} request
 * @returns {Promise<URLSearchParams>}
 */
export async function getApiRequestParams(request) {
	const url = new URL(request.url())
	const params = url.searchParams
	const body = request.postDataBuffer()
	if (!body) return params

	const contentType = request.headers()['content-type']
	if (contentType?.startsWith('multipart/form-data')) {
		const form = await new Request(url, {
			method: 'POST',
			headers: { 'content-type': contentType },
			body: new Uint8Array(body),
		}).formData()
		for (const [key, value] of form) {
			if (typeof value === 'string') params.set(key, value)
		}
	} else {
		for (const [key, value] of new URLSearchParams(body.toString())) {
			params.set(key, value)
		}
	}

	return params
}

/**
 * Leave the test account's options untouched, including any settings saved at startup.
 *
 * @param {import('@playwright/test').Page} page
 * @param {(action: string, changes: string[]) => object | Promise<object>} [reply]
 * @returns {Promise<string[]>}
 */
export async function interceptUserOptionWrites(
	page,
	reply = (action) => ({ [action]: 'success' }),
) {
	/** @type {string[]} */
	const writes = []
	await page.route(MEDIAWIKI_API, async (route) => {
		const params = await getApiRequestParams(route.request())
		const action = params.get('action')
		if (action !== 'options' && action !== 'globalpreferences') {
			await route.fallback()

			return
		}
		const changes = params.get('change')?.split('\u001f').filter(Boolean) ?? []
		writes.push(...changes)
		await route.fulfill({ json: await reply(action, changes) })
	})

	return writes
}
