import { includeIgnoreFile } from '@eslint/compat'
import js from '@eslint/js'
import stylistic from '@stylistic/eslint-plugin'
import { defineConfig } from 'eslint/config'
import esX from 'eslint-plugin-es-x'
import importPlugin from 'eslint-plugin-import'
import { jsdoc } from 'eslint-plugin-jsdoc'
import jsonc from 'eslint-plugin-jsonc'
import noOneTimeVars from 'eslint-plugin-no-one-time-vars'
import unicorn from 'eslint-plugin-unicorn'
import unusedImports from 'eslint-plugin-unused-imports'
import pluginVue from 'eslint-plugin-vue'
import tseslint from 'typescript-eslint'
import vueParser from 'vue-eslint-parser'

const codeFiles = ['**/*.js', '**/*.mjs', '**/*.cjs', '**/*.ts', '**/*.mts', '**/*.cts', '**/*.vue']

const config = defineConfig(
	includeIgnoreFile(`${import.meta.dirname}/.gitignore`),
	{
		ignores: ['.agents/**', '.claude/**', 'src/tribute/**', 'i18n/**', 'e2e/**', 'tests/**'],
	},
	{
		settings: {
			'import/resolver': {
				typescript: {
					project: './jsconfig.json',
				},
			},
		},
	},

	js.configs.recommended,
	...tseslint.configs.strictTypeChecked.map((cfg) => ({
		...cfg,
		files: codeFiles,
		ignores: ['e2e/**', 'tests/**'],
	})),
	...tseslint.configs.stylisticTypeChecked.map((cfg) => ({
		...cfg,
		files: codeFiles,
		ignores: ['e2e/**', 'tests/**'],
	})),

	// After the typescript-eslint configs so that vue-eslint-parser stays the parser for .vue files
	...pluginVue.configs['flat/recommended'],
	{
		files: ['**/*.vue'],
		languageOptions: {
			parser: vueParser,
			parserOptions: {
				parser: tseslint.parser,
				extraFileExtensions: ['.vue'],
			},
		},
		rules: {
			// Prettier formats the templates
			'vue/html-indent': 'off',
			'vue/max-attributes-per-line': 'off',
			'vue/first-attribute-linebreak': 'off',
			'vue/html-closing-bracket-newline': 'off',
			'vue/html-closing-bracket-spacing': 'off',
			'vue/html-self-closing': 'off',
			'vue/html-quotes': 'off',
			'vue/singleline-html-element-content-newline': 'off',
			'vue/multiline-html-element-content-newline': 'off',
			'vue/mustache-interpolation-spacing': 'off',
			'vue/no-multi-spaces': 'off',
			'vue/no-spaces-around-equal-signs-in-attribute': 'off',
		},
	},
	{
		...unicorn.configs.recommended,
		ignores: ['e2e/**', 'tests/**'],
	},
	{
		...jsdoc({
			config: 'flat/recommended-typescript-flavor',
			rules: {
				'jsdoc/check-alignment': 'off',
				'jsdoc/check-line-alignment': [
					'warn',
					'never',
					{
						wrapIndent: '  ',
					},
				],
				'jsdoc/check-tag-names': [
					'warn',
					{
						definedTags: ['property'],
					},
				],
				'jsdoc/check-types': 'off',
				'jsdoc/reject-any-type': 'off',
				'jsdoc/require-jsdoc': [
					'warn',
					{
						enableFixer: false,
						exemptEmptyConstructors: true,
						require: {
							ClassDeclaration: true,
							ClassExpression: true,
							FunctionDeclaration: true,
							MethodDefinition: true,
						},
					},
				],
				'jsdoc/require-param-description': 'off',
				'jsdoc/require-property': 'off',
				'jsdoc/require-property-description': 'off',
				'jsdoc/require-returns-description': 'off',
				'jsdoc/tag-lines': [
					'warn',
					'any',
					{
						startLines: 1,
					},
				],

				// VS Code allows Typescript types in JSDoc (e.g.
				// `${number}-${number}-${number}T${number}:${number}:${number}.${number}Z`), so we don't need
				// to enforce traditional JSDoc types. But need to be careful with this, since this disables
				// us to catch invalid types.
				'jsdoc/valid-types': 'off',

				'jsdoc/require-hyphen-before-param-description': ['warn', 'never'],
			},
		}),
		ignores: ['e2e/**', 'tests/**'],
	},
	{
		...importPlugin.flatConfigs.recommended,
		ignores: ['e2e/**', 'tests/**'],
	},
	{
		...importPlugin.flatConfigs.typescript,
		ignores: ['e2e/**', 'tests/**'],
	},
	{
		...stylistic.configs.customize({
			severity: 'warn',
			arrowParens: true,
			semi: false,
			indent: 'tab',
			quotes: 'single',
		}),
		ignores: ['e2e/**', 'tests/**'],
	},

	// Main configuration
	{
		files: codeFiles,
		ignores: ['e2e/**', 'tests/**'],
		languageOptions: {
			sourceType: 'module',
			ecmaVersion: 2022,
			parserOptions: /** @type {import('@typescript-eslint/parser').ParserOptions} */ ({
				project: [
					'./jsconfig.json',
					'./src/jsconfig.json',
					'./src/worker/jsconfig.json',
					'./src/shared/jsconfig.json',
					'./config/jsconfig.json',
				],
				tsconfigRootDir: import.meta.dirname,
			}),
		},
		plugins: {
			'no-one-time-vars': noOneTimeVars,
			'unused-imports': unusedImports,
		},
		linterOptions: {
			reportUnusedDisableDirectives: false,
		},
		rules: {
			'prefer-const': [
				'warn',
				{
					destructuring: 'all',
				},
			],
			'arrow-body-style': 'error',
			'prefer-arrow-callback': 'error',
			'one-var': ['error', 'never'],
			'no-promise-executor-return': 'error',
			'no-constructor-return': 'error',
			'object-shorthand': 'error',
			'no-lonely-if': 'warn',
			'func-style': [
				'error',
				'declaration',
				{
					allowArrowFunctions: true,
				},
			],
			'no-new': 'error',
			'func-names': 'error',
			'no-else-return': 'error',
			'prefer-regex-literals': 'error',
			'eqeqeq': 'error',
			'no-lone-blocks': 'error',
			'prefer-object-spread': 'error',

			// Limits on sizes
			// 'max-params': ['warn', 4],
			// 'max-lines-per-function': ['warn', {
			//   max: 100,
			//   skipBlankLines: true,
			//   skipComments: true,
			// }],
			// 'max-statements': ['warn', 40],
			// 'max-classes-per-file': ['error', {
			//   ignoreExpressions: true,
			// }],
			// 'max-nested-callbacks': ['warn', 5],
			// 'max-depth': ['warn', 5],

			// We use these for text masking
			'no-control-regex': 'off',

			// Those are useful in array destructuring
			'no-sparse-arrays': 'off',

			// Overriden by @typescript-eslint/no-unnecessary-condition
			'no-constant-condition': 'off',

			// Overriden by @typescript-eslint/class-methods-use-this
			'class-methods-use-this': 'off',

			// Handled by TypeScript
			'no-undef': 'off',
			'no-unused-expressions': 'off',

			// Enabled in TypeScript with strictNullChecks
			'no-unsafe-optional-chaining': 'off',

			// Overridden by @typescript-eslint/no-unused-vars
			'no-unused-vars': 'off',

			// Yells when it sees a parameter with `=` before a parameter without `=`, even though the
			// latter can be optional, i.e. `undefined` by default, and we don't use `undefined` as a
			// value for parameters with `=` per rule @typescript-eslint/no-useless-default-assignment.
			'default-param-last': 'off',

			// Impractical strict rules
			'@typescript-eslint/no-explicit-any': 'off',
			'@typescript-eslint/no-non-null-assertion': 'off',
			'@typescript-eslint/restrict-template-expressions': [
				'error',
				{
					allowAny: false,
					allowBoolean: false,
					allowNever: false,
					allowNullish: false,
					allowNumber: true,
					allowRegExp: false,
					// allowUnknown: true,
				},
			],
			'@typescript-eslint/no-dynamic-delete': 'off',

			'@typescript-eslint/no-misused-promises': [
				'error',
				{
					checksConditionals: false,
					checksVoidReturn: false,
				},
			],

			// I (jwbth) prefer types, but there are some uses for interfaces, e.g. to match @types/ooui
			'@typescript-eslint/consistent-type-definitions': 'off',

			// Used when extending OOUI classes, e.g. to match the style of @types/ooui
			'@typescript-eslint/no-namespace': 'off',
			'@typescript-eslint/no-empty-interface': 'off',
			'@typescript-eslint/no-empty-function': 'off',
			'@typescript-eslint/no-unsafe-enum-comparison': 'off',
			'@typescript-eslint/no-unsafe-declaration-merging': 'off',

			// Many legit uses
			'@typescript-eslint/no-floating-promises': 'off',

			// @typescript-eslint doesn't seem to do type narrowing well anyway
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',

			// Temporarily disable until we make sure this doesn't increase file size or affect debugging
			// or users (e.g. somebody wants to use an old browser). This rule is also useful for ternary
			// expressions (e.g. `variable === undefined ? ... : variable`) but they can't be enabled
			// individually.
			'@typescript-eslint/prefer-nullish-coalescing': 'off',

			'@typescript-eslint/array-type': ['error', { default: 'array' }],
			'@typescript-eslint/parameter-properties': 'error',
			'@typescript-eslint/no-shadow': 'warn',
			// '@typescript-eslint/class-methods-use-this': ['error', {
			//   enforceForClassFields: true,
			//   ignoreOverrideMethods: true,
			// }],
			'@typescript-eslint/no-unnecessary-condition': [
				'warn',
				{
					allowConstantLoopConditions: true,
				},
			],
			'@typescript-eslint/prefer-promise-reject-errors': 'off',

			// We use it only when necessary.
			'@typescript-eslint/no-this-alias': 'off',

			// We have a use for empty classes - see mixInObject()
			'@typescript-eslint/no-extraneous-class': [
				'error',
				{
					allowEmpty: true,
				},
			],

			// We use it for Tribute
			'@typescript-eslint/ban-ts-comment': 'off',

			// {} is neat in conditional types with conditional object props, e.g.
			// `AD extends false ? { date: Date } : {}`
			'@typescript-eslint/no-empty-object-type': 'off',

			// I (jwbth) consider .match() to be more readable simply because chaining with
			// c.h.a.i.n.match() is more readable than backwards reading with .exec(c.h.a.i.n), especially
			// if the chain is multiline.
			'@typescript-eslint/prefer-regexp-exec': 'off',

			// Handled by unused-imports/no-unused-vars
			'@typescript-eslint/no-unused-vars': 'off',

			// '@typescript-eslint/no-deprecated': 'warn',

			// Wait until enough browsers support it
			'unicorn/prefer-string-replace-all': 'off',
			'unicorn/prefer-at': 'off',
			'unicorn/no-array-reverse': 'off',
			'unicorn/prefer-structured-clone': 'off',

			// Popular abbreviations like `el` or `i` are simultaneously the ones that don't need to be
			// expanded because they are commonly understood
			'unicorn/prevent-abbreviations': 'off',

			// Not critical/relevant/helpful
			'unicorn/explicit-length-check': 'off',
			'unicorn/filename-case': 'off',
			'unicorn/catch-error-name': 'off',
			'unicorn/no-typeof-undefined': 'off',
			'unicorn/switch-case-braces': 'off',
			'unicorn/prefer-global-this': 'off',
			'unicorn/no-single-promise-in-promise-methods': 'off',

			// .substring() swaps values if start > end
			'unicorn/prefer-string-slice': 'off',

			// Callback references make the code neat (e.g. `.filter(defined)`), but the concern of the
			// rule is legit, so better not use this trick in less obvious places
			'unicorn/no-array-callback-reference': 'off',

			// Less readable for me (jwbth)
			'unicorn/prefer-regexp-test': 'off',
			'unicorn/prefer-spread': 'off',
			'unicorn/no-array-for-each': 'off',
			'unicorn/no-array-reduce': 'off',
			'unicorn/no-await-expression-member': 'off',
			'unicorn/no-nested-ternary': 'off',

			'unicorn/consistent-function-scoping': [
				'error',
				{
					checkArrowFunctions: false,
				},
			],
			'unicorn/no-abusive-eslint-disable': 'off',

			// .innerText has legitimate usages.
			'unicorn/prefer-dom-node-text-content': 'off',

			'unicorn/prefer-ternary': 'warn',

			// I (jwbth) never do that, and the rule gives false positives with any methods named .filter()
			'unicorn/no-array-method-this-argument': 'off',

			'unicorn/no-lonely-if': 'warn',

			// Duplicated @typescript-eslint/no-this-alias
			'unicorn/no-this-assignment': 'off',

			// Turn off for now
			'unicorn/no-null': 'off',

			// Confuses OO.EventEmitter for Node's EventEmitter
			'unicorn/prefer-event-target': 'off',

			// The default kills `undefined`s in .reduce() where they are typed. ...And in default parameters
			// 'unicorn/no-useless-undefined': ['error', {
			//   checkArguments: false,
			// }],
			'unicorn/no-useless-undefined': 'off',

			// We have files with JSDoc types
			'unicorn/no-empty-file': 'off',

			// Import plugin rules
			'import/order': [
				'warn',
				{
					'alphabetize': {
						caseInsensitive: false,
						order: 'asc',
					},
					'newlines-between': 'always',
				},
			],
			'import/no-named-as-default': 'off',
			'import/no-named-as-default-member': 'off',
			'import/namespace': 'off',
			'import/default': 'off',
			'import/named': 'off',
			'import/no-unresolved': 'off',

			// Prettier-managed formatting (disabled to avoid conflicts)
			'@stylistic/semi': 'off',
			'@stylistic/indent': 'off',
			'@stylistic/indent-binary-ops': 'off',
			'@stylistic/comma-dangle': 'off',
			'@stylistic/arrow-parens': 'off',
			'@stylistic/brace-style': 'off',
			'@stylistic/no-multi-spaces': 'off',
			'@stylistic/array-bracket-newline': 'off',
			'@stylistic/array-element-newline': 'off',
			'@stylistic/object-property-newline': 'off',
			'@stylistic/object-curly-newline': 'off',
			'@stylistic/max-len': 'off',
			'@stylistic/operator-linebreak': 'off',
			'@stylistic/newline-per-chained-call': 'off',
			'@stylistic/no-trailing-spaces': 'off',
			'@stylistic/rest-spread-spacing': 'off',
			'@stylistic/space-unary-ops': 'off',
			'@stylistic/array-bracket-spacing': 'off',
			'@stylistic/multiline-ternary': 'off',
			'@stylistic/no-mixed-operators': 'off',

			// Doesn't like empty conditions in for loop
			'@stylistic/space-in-parens': 'off',

			'@stylistic/padding-line-between-statements': [
				'warn',
				// Always require a blank line before any return
				{
					blankLine: 'always',
					prev: '*',
					next: 'return',
				},
			],
			'@stylistic/quotes': [
				'warn',
				'single',
				{
					avoidEscape: true,
					allowTemplateLiterals: 'always',
				},
			],
			'@stylistic/lines-between-class-members': ['warn', 'always'],

			'no-one-time-vars/no-one-time-vars': 'off',
			// No one-time vars plugin rules
			// 'no-one-time-vars/no-one-time-vars': ['warn', {
			//   allowedVariableLength: 9_999_999,  // Allow any length
			//   ignoreObjectDestructuring: true,
			//   ignoreTemplateLiterals: true,
			// }],

			// Slow rules (run `cross-env TIMING=1 eslint --config eslint.config.js --fix-dry-run src/`)
			'unicorn/no-unnecessary-polyfills': 'off',
			'unused-imports/no-unused-imports': 'warn',
			'unused-imports/no-unused-vars': [
				'warn',
				{
					vars: 'all',
					varsIgnorePattern: '^_',
					args: 'after-used',
					argsIgnorePattern: '^_',
				},
			],
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/unbound-method': 'off',
			'@typescript-eslint/no-deprecated': 'off',
			'jsdoc/require-next-type': 'off',
			'jsdoc/require-returns-type': 'off',
			'jsdoc/require-yields-type': 'off',
			'jsdoc/require-throws-type': 'off',
			'jsdoc/check-access': 'off',
		},
	},

	// Overrides for JS
	{
		files: ['**/*.js'],
		languageOptions: {
			globals: {
				// Browser globals
				window: 'readonly',
				document: 'readonly',
			},
		},
	},

	// Overrides for specific files
	{
		files: ['*', 'src/tribute/**', 'jsdoc/**'],
		rules: {
			'jsdoc/require-jsdoc': 'off',
		},
	},

	// Partial ES2023 compatibility: Allows .findLastIndex() (with polyfills) but restricts other
	// ES2023+ features
	{
		files: ['src/**/*'],
		ignores: ['src/tribute/**'],
		plugins: {
			'es-x': esX,
		},
		rules: {
			'es-x/no-array-prototype-toreversed': 'error',
			'es-x/no-array-prototype-tosorted': 'error',
			'es-x/no-array-prototype-tospliced': 'error',
			'es-x/no-array-prototype-with': 'error',
		},
	},

	// ES7 (ES2016) only for config/wikis - no ES8+ syntax
	{
		files: ['config/wikis/**/*'],
		languageOptions: {
			globals: {
				// Browser globals
				window: 'readonly',
				document: 'readonly',
				// MediaWiki globals
				mw: 'readonly',
				$: 'readonly',
				// CD globals
				convenientDiscussions: 'readonly',
				cd: 'writable',
			},
		},
		plugins: {
			'es-x': esX,
		},
		rules: {
			...js.configs.recommended.rules,

			// ES2017 (ES8) features - disallow syntax only, not methods
			'es-x/no-async-functions': 'error',
			'es-x/no-trailing-function-commas': 'off', // Allow trailing commas (ES2017)
			'es-x/no-atomics': 'error',
			'es-x/no-shared-array-buffer': 'error',

			// ES2018 (ES9) features - disallow syntax only
			'es-x/no-rest-spread-properties': 'error',
			'es-x/no-async-iteration': 'error',
			'es-x/no-regexp-lookbehind-assertions': 'error',
			'es-x/no-regexp-named-capture-groups': 'error',
			'es-x/no-regexp-unicode-property-escapes': 'error',
			'es-x/no-regexp-s-flag': 'error',

			// ES2019 (ES10) features - disallow syntax only
			'es-x/no-optional-catch-binding': 'error',
			'es-x/no-json-superset': 'error',

			// ES2020 (ES11) features - disallow syntax only
			'es-x/no-optional-chaining': 'error',
			'es-x/no-nullish-coalescing-operators': 'error',
			'es-x/no-bigint': 'error',
			'es-x/no-dynamic-import': 'error',
			'es-x/no-import-meta': 'error',

			// ES2021 (ES12) features - disallow syntax only
			'es-x/no-logical-assignment-operators': 'error',
			'es-x/no-numeric-separators': 'error',

			// ES2022 (ES13) features - disallow syntax only
			'es-x/no-class-instance-fields': 'error',
			'es-x/no-class-private-fields': 'error',
			'es-x/no-class-private-methods': 'error',
			'es-x/no-class-static-fields': 'error',
			'es-x/no-class-static-block': 'error',
			'es-x/no-private-in': 'error',
			'es-x/no-top-level-await': 'error',
			'es-x/no-regexp-d-flag': 'error',

			// Turn off rules that suggest using syntax we just disabled
			'@typescript-eslint/prefer-optional-chain': 'off',
			'@typescript-eslint/prefer-nullish-coalescing': 'off',

			// Unicorn rules suggesting ES8+ syntax features
			'unicorn/prefer-optional-catch-binding': 'off', // ES2019
			'unicorn/prefer-top-level-await': 'off', // ES2022
			'unicorn/prefer-array-flat': 'off', // ES2019
			'unicorn/prefer-array-flat-map': 'off', // ES2019
			'unicorn/prefer-object-from-entries': 'off', // ES2019
			'unicorn/prefer-string-replace-all': 'off', // ES2021
			'unicorn/prefer-at': 'off', // ES2022
			'unicorn/prefer-structured-clone': 'off', // ES2022+
			'unicorn/no-array-reverse': 'off', // Suggests ES2023
			'unicorn/no-array-sort': 'off', // Suggests ES2023
			'unicorn/prefer-global-this': 'off', // ES2020
			'unicorn/prefer-class-fields': 'off', // ES2022

			// Turn off JSDoc requirement for config files
			'jsdoc/require-jsdoc': 'off',
		},
	},

	{
		files: ['src/shared/**', 'src/worker/**'],
		rules: {
			'unicorn/prefer-query-selector': 'off',
			'unicorn/prefer-dom-node-dataset': 'off',
		},
	},

	{
		files: ['**/*.d.ts'],
		rules: {
			// Disable some rules that are not applicable to declaration files
			// 'no-unused-vars': 'off',
			'jsdoc/require-jsdoc': 'off',
			'unicorn/require-module-specifiers': 'off',
			'@stylistic/operator-linebreak': 'off',

			// Messes with `new <...>(...)`
			'@stylistic/type-generic-spacing': 'off',

			// Prettier adds some, e.g. to src\global.d.ts
			'@stylistic/no-mixed-spaces-and-tabs': 'off',

			// Prettier handles this
			'@stylistic/member-delimiter-style': 'off',

			'@stylistic/lines-between-class-members': 'off',

			'@typescript-eslint/adjacent-overload-signatures': 'error',
			'@typescript-eslint/consistent-type-imports': 'error',
			'@typescript-eslint/no-empty-interface': 'error',
		},
	},

	// e2e and tests – basic recommended rules with type information
	// ...tseslint.configs.recommendedTypeChecked.map((cfg) => ({
	// 	...cfg,
	// 	files: ['e2e/**', 'tests/**'],
	// 	ignores: ['**/*.json', '**/*.jsonc', '**/*.json5'],
	// })),
	// {
	// 	files: ['e2e/**', 'tests/**'],
	// 	ignores: ['**/*.json', '**/*.jsonc', '**/*.json5'],
	// 	languageOptions: {
	// 		sourceType: 'module',
	// 		ecmaVersion: 2022,
	// 		parserOptions: /** @type {import('@typescript-eslint/parser').ParserOptions} */ ({
	// 			project: ['./e2e/jsconfig.json', './tests/jsconfig.json'],
	// 			tsconfigRootDir: import.meta.dirname,
	// 		}),
	// 	},
	// 	linterOptions: {
	// 		reportUnusedDisableDirectives: false,
	// 	},
	// },

	...jsonc.configs['flat/recommended-with-json'],
	{
		files: ['**/*.json', '**/*.jsonc', '**/*.json5'],
		rules: {
			'jsonc/indent': ['warn', 'tab'],
			'jsonc/no-comments': 'off',
			'no-irregular-whitespace': 'off',
		},
	},
)

export default config
