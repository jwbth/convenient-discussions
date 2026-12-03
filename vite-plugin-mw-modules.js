/**
 * The npm packages that the wiki's ResourceLoader ships as modules of the same name. CD imports them
 * like any package, but they are not bundled: the wiki provides them, in the versions its MediaWiki
 * release ships.
 */
const mwModuleNames = ['vue', '@wikimedia/codex']

const standInPrefix = '\0mw-module:'
const loaderId = 'virtual:mw-modules'

/**
 * Generate the stand-in for a module: a binding for each export of the npm package, filled by
 * `setModule()` once the wiki's module is loaded. Compiled Vue templates read these bindings only
 * when rendering, so the bundle can import the module before the wiki has loaded it.
 *
 * @param {string} name
 * @returns {Promise<string>}
 */
async function generateStandIn(name) {
	/** @type {Record<string, unknown>} */
	const npmModule = await import(name)
	const exportNames = Object.keys(npmModule).filter(
		(key) => /^[A-Za-z_$][\w$]*$/.test(key) && !key.startsWith('__') && key !== 'default',
	)

	return (
		`export let ${exportNames.join(', ')}\n` +
		`export function setModule(module) {\n\t({ ${exportNames.join(', ')} } = module)\n}\n`
	)
}

/**
 * Resolve `vue` and `@wikimedia/codex` imports to stand-ins filled from the wiki's ResourceLoader
 * modules, and provide `loadMwModules()` from `virtual:mw-modules`, which loads those modules and
 * fills the stand-ins. Code that renders Vue components must await `loadMwModules()` first.
 *
 * @returns {import('vite').Plugin}
 */
export function mwModulesPlugin() {
	return {
		name: 'mw-modules',
		enforce: 'pre',
		resolveId(id) {
			if (mwModuleNames.includes(id)) {
				return standInPrefix + id
			}
			if (id === loaderId) {
				return '\0' + loaderId
			}
		},
		load(id) {
			if (id.startsWith(standInPrefix)) {
				return generateStandIn(id.slice(standInPrefix.length))
			}
			if (id === '\0' + loaderId) {
				return (
					mwModuleNames
						.map((name, i) => `import { setModule as setModule${i} } from '${name}'\n`)
						.join('') +
					`
let promise

export function loadMwModules() {
	promise ??= Promise.resolve(mw.loader.using(${JSON.stringify(mwModuleNames)})).then(
		() => {
${mwModuleNames.map((name, i) => `\t\t\tsetModule${i}(mw.loader.require('${name}'))`).join('\n')}
		},
		(error) => {
			promise = undefined
			throw error
		},
	)

	return promise
}
`
				)
			}
		},
	}
}
