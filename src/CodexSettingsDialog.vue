<template>
	<codex-process-dialog
		:dialog="dialog"
		:title="cd.s('sd-title')"
		:panel="panel"
		:actions="actions"
		:can-close="panel !== 'loading'"
		:get-panel-focus="getPanelFocus"
		size="larger"
		class="cd-dialog-settings"
		@pointerdown.capture="highlightedSetting = undefined"
		@keydown.enter.capture="highlightedSetting = undefined"
		@keydown.space.capture="highlightedSetting = undefined"
	>
		<template v-if="panel === 'settings' && values && abilities">
			<div
				ref="searchRegion"
				class="cd-settings-search"
				@keydown.esc="clearSearchOnEscape"
				@keyup.esc="keepEscapeInSearch"
			>
				<cdx-text-input
					v-model="searchInput"
					input-type="search"
					:start-icon="cdxIconSearch"
					:aria-label="cd.s('sd-search-placeholder')"
					:placeholder="cd.s('sd-search-placeholder')"
				/>
				<cdx-button
					v-if="searchInput"
					class="cd-settings-search-clear"
					type="button"
					weight="quiet"
					:aria-label="cd.s('sd-search-clear')"
					@click="clearSearch"
				>
					<cdx-icon :icon="cdxIconClear" />
				</cdx-button>
			</div>
			<component
				:is="query ? 'div' : CdxTabs"
				v-bind="query ? { class: 'cd-settings-searchResults' } : { active: activePage }"
				@update:active="selectPage"
			>
				<component
					:is="query ? 'section' : CdxTab"
					v-for="page in query ? results : pages"
					:key="page.name"
					v-bind="query ? {} : { name: page.name, label: page.label }"
				>
					<h3 v-if="query">
						<settings-dialog-text :content="page.label" :query="query" />
					</h3>
					<div v-if="query || activePage === page.name" ref="activePanel" class="cd-settings-page">
						<codex-setting-field
							v-for="field in page.controls"
							:key="field.name"
							:field="field"
							:value="getControlValue(field)"
							:disabled="abilities.disabled.has(field.name)"
							:fallback-label="getFallbackLabel(field)"
							:query="query"
							:class="{ 'cd-setting-highlight': highlightedSetting === field.name }"
							@change="setValue(field, $event)"
							@jump="goToSetting(field.name)"
							@activate="deleteData"
						/>
					</div>
				</component>
				<p v-if="query && !results.length" role="status">{{ cd.s('sd-search-noresults') }}</p>
			</component>
		</template>
		<p v-else-if="panel === 'reboot'">
			{{ cd.s('sd-saved', commentFormManager.maybeGetFormDataWontBeLostString()) }}
		</p>
		<p v-else-if="panel === 'dataRemoved'">{{ cd.s('sd-dataremoved') }}</p>
		<template v-else>{{ cd.s('loading-ellipsis') }}</template>
		<template v-if="panel === 'settings' && !dialog.error.value" #footer>
			<cdx-button
				type="button"
				action="destructive"
				:disabled="dialog.pending.value || !abilities?.reset"
				@click="reset"
			>
				{{ cd.s('sd-reset') }}
			</cdx-button>
		</template>
	</codex-process-dialog>
</template>

<script setup>
import { CdxButton, CdxIcon, CdxTab, CdxTabs, CdxTextInput } from '@wikimedia/codex'
import { cdxIconClear, cdxIconSearch } from '@wikimedia/codex-icons'
import { computed, nextTick, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'

import CodexProcessDialog from './CodexProcessDialog.vue'
import CodexSettingField from './CodexSettingField.vue'
import SettingsDialogText from './SettingsDialogText.vue'
import commentFormManager from './commentFormManager'
import cd from './loader/cd'
import {
	describeSettingsDialogError,
	getInsertButtonTags,
	getSettingsDialogAbilities,
	getSettingsDialogPage,
	getSettingsDialogResetValues,
	getSettingsDialogValues,
	getSettingsText,
	hasSettingsOptions,
	loadSettingsDialog,
	rebootAfterSettingsSave,
	removeSettingsDialogData,
	requestSettingsDesktopNotifications,
	saveSettingsDialog,
	updateSettingsInsertButtons,
} from './settingsDialogContent'
import { matchesHighlightText } from './textHighlighting'
import { useProcessDialog } from './useProcessDialog'

/** @typedef {import('./settings').UiControlData} UiControlData */
/** @typedef {ReturnType<typeof getSettingsDialogValues>} DialogValues */

const props = defineProps({
	settingName: {
		type: /** @type {import('vue').PropType<UiControlData['name']>} */ (String),
		default: undefined,
	},
})

const emit = defineEmits(['ready', 'closed'])
const panel = ref('loading')
const activePage = ref('')
const searchInput = ref('')
const query = computed(() => searchInput.value.trim())
/** @type {Readonly<import('vue').ShallowRef<HTMLElement | null>>} */
const searchRegion = useTemplateRef('searchRegion')
const activePanel = /** @type {Readonly<import('vue').ShallowRef<HTMLElement[] | null>>} */ (
	useTemplateRef('activePanel')
)

/** @type {import('vue').Ref<string | undefined>} */
const highlightedSetting = ref()
let initialFocusPending = Boolean(props.settingName)
let searchHandledEscape = false

/** @type {import('vue').ShallowRef<import('./settings').UiPageData[]>} */
const pages = shallowRef([])
/** @type {import('vue').ShallowRef<Awaited<ReturnType<typeof loadSettingsDialog>> | undefined>} */
const loaded = shallowRef()
/** @type {import('vue').ShallowRef<DialogValues | undefined>} */
const values = shallowRef()
const abilities = computed(() =>
	values.value && loaded.value ? getSettingsDialogAbilities(values.value, loaded.value) : undefined,
)

const dialog = useProcessDialog({
	onClose: () => emit('closed'),
	isUnsaved: () => panel.value === 'settings' && (abilities.value?.unsaved || dialog.pending.value),
})

const actions = computed(() => /** @type {import('./CodexProcessDialog.vue').ProcessDialogAction[]} */ ([
	{
		id: 'save',
		panels: ['settings'],
		label: cd.s('sd-save'),
		action: 'progressive',
		weight: 'primary',
		disabled: !abilities.value?.save,
		onClick: save,
	},
	{
		id: 'reboot',
		panels: ['reboot'],
		label: cd.s('sd-reload'),
		action: 'progressive',
		weight: 'primary',
		onClick: () => {
			dialog.close()
			rebootAfterSettingsSave()
		},
	},
]))

const results = computed(() =>
	pages.value
		.map((page) => ({
			...page,
			controls: matchesHighlightText(page.label, query.value)
				? page.controls
				: page.controls.filter(fieldMatches),
		}))
		.filter((page) => page.controls.length),
)

const fieldsByName = computed(() => new Map(
	pages.value.flatMap(({ controls }) => controls.map((field) => [field.name, field])),
))

/**
 * @param {UiControlData} field
 * @returns {string | undefined}
 */
function getFallbackLabel(field) {
	if (field.type === 'number' && field.labelledBy) {
		return getSettingsText(fieldsByName.value.get(field.labelledBy)?.label)
	}
}

/**
 * @param {UiControlData} field
 * @returns {boolean}
 */
function fieldMatches(field) {
	const labels = [field.label, field.help]
	if (field.type === 'button') {
		labels.push(field.buttonLabel)
	} else if (hasSettingsOptions(field)) {
		labels.push(...field.options.flatMap(({ label, help }) => [label, help]))
	}

	return labels.some((label) => matchesHighlightText(getSettingsText(label), query.value))
}

/**
 * @param {string} pageName
 */
function selectPage(pageName) {
	activePage.value = pageName
	searchInput.value = ''
	highlightedSetting.value = undefined
}

/** Return focus to the input because the clear button disappears with the query. */
function clearSearch() {
	searchInput.value = ''
	searchRegion.value?.querySelector('input')?.focus()
}

watch([searchRegion, searchInput], () => {
	// Codex rewrites the input's classes as its value changes. ULS checks the input itself.
	searchRegion.value?.querySelector('input')?.classList.add('noime')
}, { flush: 'post' })

/**
 * @param {KeyboardEvent} event
 */
function clearSearchOnEscape(event) {
	if (searchInput.value) {
		searchHandledEscape = true
		event.preventDefault()
		event.stopPropagation()
		clearSearch()
	}
}

/**
 * Codex closes dialogs on keyup.
 *
 * @param {KeyboardEvent} event
 */
function keepEscapeInSearch(event) {
	if (searchHandledEscape) {
		event.stopPropagation()
		searchHandledEscape = false
	}
}

const focusable = 'input:not(:disabled), button:not(:disabled), a[href], select:not(:disabled), textarea:not(:disabled)'

/**
 * @param {Element | undefined} content
 * @param {UiControlData['name'] | undefined} name
 * @returns {HTMLElement | undefined}
 */
function getSettingFocus(content, name) {
	if (!name) return

	const field = content?.querySelector(`[data-cd-setting="${CSS.escape(name)}"]`)
	if (!(field instanceof HTMLElement)) return

	highlightedSetting.value = name
	field.scrollIntoView({ block: 'nearest' })

	const input = field.querySelector('input:checked:not(:disabled)') ||
		field.querySelector('input:not(:disabled)') ||
		field.querySelector(focusable)

	return input instanceof HTMLElement ? input : field
}

/**
 * @param {HTMLElement} content
 * @returns {HTMLElement | undefined}
 */
function getPanelFocus(content) {
	if (panel.value !== 'settings' || !initialFocusPending) return

	const target = getSettingFocus(content.querySelector('.cd-settings-page') ?? undefined, props.settingName)
	if (target) {
		initialFocusPending = false
	}

	return target
}

/**
 * @param {UiControlData['name']} name
 */
async function goToSetting(name) {
	selectPage(getSettingsDialogPage(name).name)
	await nextTick()
	getSettingFocus(activePanel.value?.[0], name)?.focus()
}

/**
 * @param {UiControlData} field
 * @returns {import('./CodexSettingField.vue').FieldValue | undefined}
 */
function getControlValue(field) {
	if (field.type === 'button') return

	return field.type === 'multitag'
		? getInsertButtonTags(values.value?.insertButtons ?? [])
		: values.value?.[field.name]
}

/**
 * @param {UiControlData} field
 * @param {import('./CodexSettingField.vue').FieldValue} value
 */
function setValue(field, value) {
	if (!values.value || field.name === 'removeData') return

	if (field.type === 'multitag' && Array.isArray(value)) {
		const insertButtons = updateSettingsInsertButtons(
			values.value.insertButtons ?? [],
			value.map(String),
		)
		values.value = { ...values.value, insertButtons }

		return
	}

	values.value = { ...values.value, [field.name]: value }
	if (field.name === 'desktopNotifications') {
		const setting = /** @type {import('./settings').SettingsValues['desktopNotifications']} */ (value)
		requestSettingsDesktopNotifications(setting, () => {
			if (values.value?.desktopNotifications === value) {
				values.value = { ...values.value, desktopNotifications: 'none' }
			}
		})
	}
}

/**
 * Save the values shown when Save was requested, including any retry.
 */
function save() {
	const submitted = values.value
	const initial = loaded.value
	if (!submitted || !initial || !abilities.value?.save) return

	dialog.run(async () => {
		if (await saveSettingsDialog(submitted, initial)) {
			panel.value = 'reboot'
		} else {
			dialog.close()
		}
	}, (error) => describeSettingsDialogError(error, 'save'))
}

/** @returns {Promise<void>} */
async function reset() {
	if (await dialog.confirm(cd.s('sd-reset-confirm'))) {
		values.value = getSettingsDialogResetValues()
	}
}

/** @returns {Promise<void>} */
async function deleteData() {
	if (await dialog.confirm(cd.s('sd-removedata-confirm'))) {
		dialog.run(async () => {
			await removeSettingsDialogData()
			panel.value = 'dataRemoved'
		}, (error) => describeSettingsDialogError(error, 'remove'))
	}
}

onMounted(async () => {
	await dialog.run(async () => {
		loaded.value = await loadSettingsDialog()
		values.value = getSettingsDialogValues(loaded.value)
		pages.value = cd.settings.scheme.ui
		activePage.value = getSettingsDialogPage(props.settingName).name
		panel.value = 'settings'
	}, (error) => describeSettingsDialogError(error, 'load'))
	emit('ready')
})
</script>

<style lang="less">
.cdx-dialog.cd-dialog-settings {
	&:has(.cd-settings-search) {
		block-size: 42rem;
	}

	&:not(.cdx-dialog--dividers) > .cdx-dialog__header {
		border-bottom: 1px solid transparent;
	}

	> .cdx-dialog__footer {
		text-align: end;
	}

	.cd-settings-search {
		position: relative;
		margin: 0 0 8px;

		&:has(.cd-settings-search-clear) .cdx-text-input__input {
			padding-inline-end: 2.5rem;
		}
	}

	.cd-settings-search-clear {
		position: absolute;
		inset-block: 1px;
		inset-inline-end: 1px;
		min-block-size: 0;
	}

	.cdx-tab > .cd-settings-page {
		padding-block: 12px 8px;
	}

	.cd-settings-searchResults > section + section {
		margin-block-start: 12px;
	}

	.cd-settings-field + .cd-settings-field {
		margin-block-start: 12px;
	}

	.cd-settings-field + .cd-settings-field--labelless {
		margin-block-start: 6px;
	}
}
</style>
