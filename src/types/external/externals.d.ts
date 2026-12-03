declare module '*.less' {
	const resource: string
	export = resource
}

declare module '*.less?inline' {
	const resource: string
	export default resource
}

declare module '*.vue' {
	import type { DefineComponent } from 'vue'
	const component: DefineComponent
	export default component
}

// Provided by mwModulesPlugin() in vite-plugin-mw-modules.js
declare module 'virtual:mw-modules' {
	export function loadMwModules(): Promise<void>
}

declare module '*.svg?raw' {
	const resource: string
	export default resource
}
