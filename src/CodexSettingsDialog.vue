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
		@click.capture="highlightedSetting = undefined"
	>
		<template v-if="panel === 'settings' && values && abilities">
			<div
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
					clearable
				/>
			</div>
			<cdx-tabs :active="activePage" @update:active="selectPage" @click="endSearchOnTabClick">
				<cdx-tab v-for="page in pages" :key="page.name" :name="page.name" :label="page.label">
					<div v-if="!query && activePage === page.name" ref="activePanel" class="cd-settings-page">
						<codex-setting-field
							v-for="field in page.controls"
							:key="field.name"
							:field="field"
							:value="field.type === 'button' ? undefined : values[field.name]"
							:disabled="abilities.disabled.has(field.name)"
							:fallback-label="getFallbackLabel(field)"
							:class="{ 'cd-setting-highlight': highlightedSetting === field.name }"
							@change="setValue(field, $event)"
							@activate="deleteData"
						/>
					</div>
				</cdx-tab>
			</cdx-tabs>
			<div v-if="query" class="cd-settings-searchResults">
				<template v-for="page in results" :key="page.name">
					<h3>
						<settings-dialog-text :content="page.label" :query="query" />
					</h3>
					<codex-setting-field
						v-for="field in page.controls"
						:key="field.name"
						:field="field"
						:value="field.type === 'button' ? undefined : values[field.name]"
						:disabled="abilities.disabled.has(field.name)"
						:fallback-label="getFallbackLabel(field)"
						:query="query"
						@change="setValue(field, $event)"
						@jump="goToSetting(page.name, `[data-cd-setting='${field.name}']`)"
						@activate="deleteData"
					/>
				</template>
				<p v-if="!results.length" role="status">{{ cd.s('sd-search-noresults') }}</p>
			</div>
		</template>
		<p v-else-if="panel === 'reboot'">
			{{ cd.s('sd-saved', commentFormManager.maybeGetFormDataWontBeLostString()) }}
		</p>
		<p v-else-if="panel === 'dataRemoved'">{{ cd.s('sd-dataremoved') }}</p>
		<template v-else>{{ cd.s('loading-ellipsis') }}</template>
	</codex-process-dialog>
</template>

<script setup>
import { CdxTab, CdxTabs, CdxTextInput } from '@wikimedia/codex'
import { cdxIconSearch } from '@wikimedia/codex-icons'
import { computed, nextTick, onMounted, ref, shallowRef, useTemplateRef } from 'vue'

import CodexProcessDialog from './CodexProcessDialog.vue'
import CodexSettingField from './CodexSettingField.vue'
import SettingsDialogText from './SettingsDialogText.vue'
import commentFormManager from './commentFormManager'
import cd from './loader/cd'
import {
	describeSettingsDialogError,
	getSettingsDialogAbilities,
	getSettingsDialogResetValues,
	getSettingsDialogValues,
	getSettingsText,
	loadSettingsDialog,
	rebootAfterSettingsSave,
	removeSettingsDialogData,
	requestSettingsDesktopNotifications,
	saveSettingsDialog,
} from './settingsDialogContent'
import { matchesHighlightText } from './textHighlighting'
import { useProcessDialog } from './useProcessDialog'

/** @typedef {import('./settings').UiControlData} UiControlData */
/** @typedef {ReturnType<typeof getSettingsDialogValues>} DialogValues */

const props = defineProps({
	initialPageName: { type: String, default: undefined },
	focusSelector: { type: String, default: undefined },
})

const emit = defineEmits(['ready', 'closed'])
const panel = ref('loading')
const activePage = ref('')
const searchInput = ref('')
const query = computed(() => searchInput.value.trim())
const activePanel = /** @type {Readonly<import('vue').ShallowRef<HTMLElement[] | null>>} */ (
	useTemplateRef('activePanel')
)

/** @type {import('vue').Ref<string | undefined>} */
const highlightedSetting = ref()
let initialFocusPending = Boolean(props.focusSelector)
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
	discardMessage: cd.s('sd-close-confirm'),
})

const actions = computed(() => /** @type {import('./CodexProcessDialog.vue').ProcessDialogAction[]} */ ([
	{
		id: 'reset',
		panels: ['settings'],
		label: cd.s('sd-reset'),
		action: 'destructive',
		disabled: !abilities.value?.reset,
		onClick: reset,
	},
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
	} else if (field.type === 'radio' || field.type === 'multicheckbox') {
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

/**
 * Codex reports a changed tab through update:active. The current tab also ends a search.
 *
 * @param {MouseEvent} event
 */
function endSearchOnTabClick(event) {
	if (event.target instanceof Element && event.target.closest('[role="tab"]')) {
		searchInput.value = ''
	}
}

/**
 * @param {KeyboardEvent} event
 */
function clearSearchOnEscape(event) {
	if (searchInput.value) {
		searchHandledEscape = true
		event.preventDefault()
		event.stopPropagation()
		searchInput.value = ''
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
 * @param {string | undefined} selector
 * @returns {HTMLElement | undefined}
 */
function getSettingFocus(content, selector) {
	if (!selector) return

	const target = content?.querySelector(selector)
	if (!(target instanceof HTMLElement)) return

	const field = /** @type {HTMLElement | null} */ (target.closest('[data-cd-setting]'))
	if (!field) return target

	highlightedSetting.value = field.dataset.cdSetting
	field.scrollIntoView({ block: 'nearest' })

	if (target.matches(focusable)) return target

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

	const target = getSettingFocus(content.querySelector('.cd-settings-page') ?? undefined, props.focusSelector)
	if (target) {
		initialFocusPending = false
	}

	return target
}

/**
 * @param {string} pageName
 * @param {string} selector
 */
async function goToSetting(pageName, selector) {
	selectPage(pageName)
	await nextTick()
	getSettingFocus(activePanel.value?.[0], selector)?.focus()
}

/**
 * @param {UiControlData} field
 * @param {import('./CodexSettingField.vue').FieldValue} value
 */
function setValue(field, value) {
	if (!values.value || field.name === 'removeData') return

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

/**
 * Reset all the settings in the draft.
 */
async function reset() {
	if (await dialog.confirm(cd.s('sd-reset-confirm'))) {
		values.value = getSettingsDialogResetValues()
	}
}

/**
 * Confirm deletion before running it as a pending operation.
 */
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
		activePage.value = pages.value.some((page) => page.name === props.initialPageName)
			? props.initialPageName || ''
			: pages.value[0].name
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

	.cd-settings-search {
		margin: 0 0 8px;
	}

	.cd-settings-field:first-child {
		margin-block-start: 12px;
	}
}
</style>
