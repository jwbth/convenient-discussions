// @vitest-environment node
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { expect, it } from 'vitest'

const viteDir = path.dirname(fileURLToPath(import.meta.resolve('vite/package.json')))
const runBuild = promisify(execFile)

it.concurrent.each([
	['production', 'convenientDiscussions.css'],
	['staging', 'convenientDiscussions.staging.css'],
	['single', 'convenientDiscussions.single.w-en.js'],
])(
	'ships shared and component styles in %s',
	async (mode, asset) => {
		const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-build-styles-'))
		try {
			const isSingle = mode === 'single'
			const args = isSingle
				? [path.join(viteDir, 'bin/vite.js'), 'build', '--mode', mode, `--outDir=${outDir}`]
				: ['build-wrapper.js', `--mode=${mode}`, `--outDir="${outDir}"`]
			await runBuild(process.execPath, args, {
				env: {
					...process.env,
					NODE_ENV: 'production',
					PATH: [path.resolve(viteDir, '../.bin'), process.env.PATH].join(path.delimiter),
				},
				timeout: 110_000,
			})

			const output = fs.readFileSync(path.join(outDir, asset), 'utf8')
			const content = isSingle ? output.split('//# sourceMappingURL=data:')[0] : output
			expect(content.includes('.cd-comment-header{'), 'shared comment styles').toBe(true)
			expect(content.includes('.cd-dialog-message-content:focus{'), 'component styles').toBe(true)
		} finally {
			fs.rmSync(outDir, { recursive: true, force: true })
		}
	},
	120_000,
)
