<template>
	<codex-process-dialog
		:dialog="dialog"
		:title="getMoveSectionDialogTitle(action)"
		:panel="panel"
		:actions="actions"
		:can-close="panel !== 'loading'"
		class="cd-dialog-moveSection"
	>
		<template v-if="panel === 'loading'">
			{{ cd.s('loading-ellipsis') }}
		</template>
		<div
			v-else-if="panel === 'move' && initialValues"
			@keydown.esc.capture="rememberOpenMenu"
			@keyup.esc="keepEscapeInField"
		>
			<cdx-field>
				<template #label>{{ cd.s('msd-targetpage') }}</template>
				<div ref="lookupField" @keydown.enter.capture="submitFromTitle">
					<cdx-lookup
						:selected="selectedTitle"
						:input-value="values.title"
						:menu-items="menuItems"
						:menu-config="{ visibleItemLimit: 6 }"
						data-process-dialog-focus
						@update:selected="selectSuggestion"
						@update:input-value="setTitle"
						@input="lookupQuery = String($event ?? '')"
					/>
				</div>
			</cdx-field>
			<div v-if="initialValues.suggestions.length" class="cd-dialog-moveSection-suggestions">
				<cdx-button
					v-for="suggestion in initialValues.suggestions"
					:key="suggestion"
					action="progressive"
					weight="quiet"
					type="button"
					@click="selectArchive(suggestion)"
				>
					{{ suggestion }}
				</cdx-button>
			</div>
			<cdx-checkbox v-if="initialValues.showKeepLink" v-model="values.keepLink">
				{{ cd.s('msd-keeplink') }}
			</cdx-checkbox>
			<cdx-checkbox v-if="initialValues.showChronologicalOrder" v-model="values.chronologicalOrder">
				{{ cd.s('msd-chronologicalorder') }}
			</cdx-checkbox>
			<cdx-field>
				<template #label>{{ cd.s('msd-summaryending') }}</template>
				<div ref="summary">
					<cdx-text-input v-model="values.summaryEnding" :maxlength="MOVE_SUMMARY_MAX_LENGTH" />
				</div>
			</cdx-field>
		</div>
		<p v-else ref="success" />
	</codex-process-dialog>
</template>

<script setup>
import { CdxButton, CdxCheckbox, CdxField, CdxLookup, CdxTextInput } from '@wikimedia/codex'
import { computed, onMounted, ref, shallowReactive, useTemplateRef, watch } from 'vue'

import AutocompleteManager from './AutocompleteManager'
import CodexProcessDialog from './CodexProcessDialog.vue'
import cd from './loader/cd'
import {
	MOVE_SUMMARY_AUTOCOMPLETE_TYPES,
	MOVE_SUMMARY_MAX_LENGTH,
	describeMoveSectionError,
	getMoveSectionDialogTitle,
	getMoveTarget,
	getMoveTargetSuggestions,
	hasMoveSectionChanges,
	loadMoveSectionDialog,
	moveSection,
	renderMoveSectionSuccess,
} from './moveSectionDialogContent'
import { useProcessDialog } from './useProcessDialog'
import { fireContentHooks } from './utils-window'

const props = defineProps({
	section: {
		type: /** @type {import('vue').PropType<import('./Section').default>} */ (Object),
		required: true,
	},
	action: {
		type: /** @type {import('vue').PropType<import('./moveSectionDialogContent').MoveSectionAction>} */ (String),
		required: true,
	},
})

const emit = defineEmits(['closed'])
const panel = ref('loading')

/** @type {import('vue').Ref<Awaited<ReturnType<typeof loadMoveSectionDialog>> | undefined>} */
const initialValues = ref()
const values = shallowReactive({ title: '', keepLink: false, chronologicalOrder: false, summaryEnding: '' })

/** @type {import('./useProcessDialog').ProcessDialogState} */
const dialog = useProcessDialog({
	onClose: () => emit('closed'),
	isUnsaved: () => {
		const initial = initialValues.value

		return panel.value === 'move' && Boolean(initial && (
			dialog.pending.value || hasMoveSectionChanges(values, initial)
		))
	},
})

/** @type {import('vue').Ref<string | number | null>} */
const selectedTitle = ref(null)
const lookupQuery = ref('')

/** @type {import('vue').Ref<{ value: string }[]>} */
const menuItems = ref([])
const rejectedTitle = ref('')
const canMove = computed(() =>
	values.title !== rejectedTitle.value && Boolean(getMoveTarget(props.section, values.title)),
)
const actions = computed(() => /** @type {import('./CodexProcessDialog.vue').ProcessDialogAction[]} */ ([
	{
		id: 'move',
		panels: ['move'],
		label: cd.s('msd-move'),
		weight: 'primary',
		action: 'progressive',
		disabled: !canMove.value,
		onClick: submit,
	},
]))

/** @type {Readonly<import('vue').ShallowRef<HTMLElement | null>>} */
const lookupField = useTemplateRef('lookupField')

/** @type {Readonly<import('vue').ShallowRef<HTMLElement | null>>} */
const summary = useTemplateRef('summary')

/** @type {Readonly<import('vue').ShallowRef<HTMLElement | null>>} */
const success = useTemplateRef('success')
const successLink = ref('')

/** @type {AutocompleteManager | undefined} */
let summaryAutocomplete
let escapeHandledByMenu = false

/**
 * @param {string | number | null} title
 */
function setTitle(title) {
	values.title = String(title ?? '')
	rejectedTitle.value = ''
	lookupQuery.value = ''
}

/**
 * Codex can retain a keyboard highlight after its item leaves the menu.
 *
 * @param {string | number | null} title
 */
function selectSuggestion(title) {
	if (title === null || menuItems.value.some((item) => item.value === title)) {
		selectedTitle.value = title
	}
}

/**
 * @param {string} title
 */
function selectArchive(title) {
	setTitle(title)
	lookupField.value?.querySelector('input')?.focus()
}

/**
 * @param {KeyboardEvent} event
 */
function submitFromTitle(event) {
	if (
		!event.isComposing &&
		event.target instanceof HTMLElement &&
		event.target.getAttribute('aria-expanded') === 'false'
	) {
		event.preventDefault()
		event.stopPropagation()
		submit()
	}
}

/**
 * @param {KeyboardEvent} event
 */
function rememberOpenMenu(event) {
	escapeHandledByMenu ||= (
		(menuItems.value.length > 0 && event.target instanceof HTMLElement &&
			event.target.getAttribute('aria-expanded') === 'true') ||
		Boolean(summaryAutocomplete?.tribute.isActive)
	)
}

/**
 * @param {KeyboardEvent} event
 */
function keepEscapeInField(event) {
	if (escapeHandledByMenu) {
		event.stopPropagation()
		escapeHandledByMenu = false
	}
}

/**
 * @param {unknown} reason
 * @returns {import('./useProcessDialog').ProcessDialogError}
 */
function describeError(reason) {
	const error = describeMoveSectionError(reason, dialog.close)
	if (!error.recoverable && !error.closeOnDismiss) {
		rejectedTitle.value = values.title
	}

	return error
}

/**
 * Take a snapshot so Retry repeats the same requested move.
 */
function submit() {
	if (!canMove.value) return

	const submitted = { ...values }
	dialog.run(async () => {
		successLink.value = await moveSection(props.section, props.action, submitted)
		panel.value = 'success'
	}, describeError)
}

watch(lookupQuery, (query, _oldQuery, onCleanup) => {
	if (!query) {
		menuItems.value = []

		return
	}

	// Codex treats a new array as the completed lookup response.
	menuItems.value.splice(0)

	let current = true
	const timer = setTimeout(async () => {
		const titles = await getMoveTargetSuggestions(props.section, query).catch(() => [])
		if (current && dialog.open.value && query === values.title) {
			menuItems.value = titles.map((value) => ({ value }))
		}
	}, 200)
	onCleanup(() => {
		current = false
		clearTimeout(timer)
	})
})

watch([summary, dialog.open], ([container, open], _oldValues, onCleanup) => {
	const input = container?.querySelector('input')
	if (!input || !open) return

	const manager = new AutocompleteManager({ types: MOVE_SUMMARY_AUTOCOMPLETE_TYPES, inputs: [input] })
	summaryAutocomplete = manager
	manager.init()
	onCleanup(() => {
		manager.terminate()
		summaryAutocomplete = undefined
	})
}, { flush: 'post' })

watch(dialog.pending, (pending) => {
	if (pending) {
		summaryAutocomplete?.tribute.hideMenu()
	}
})

watch(success, (content) => {
	if (!content) return

	const $message = renderMoveSectionSuccess(successLink.value)
	content.append(...$message.get())
	fireContentHooks($message)
}, { flush: 'post' })

onMounted(() => {
	dialog.run(async () => {
		const initial = await loadMoveSectionDialog(props.section, props.action)
		initialValues.value = initial
		values.title = initial.title
		values.keepLink = initial.keepLink
		values.chronologicalOrder = initial.chronologicalOrder
		panel.value = 'move'
	}, describeError)
})
</script>

<style lang="less">
.cd-dialog-moveSection-suggestions {
	display: flex;
	flex-wrap: wrap;
	margin-block: 4px 12px;
}

.cd-dialog-moveSection .cdx-checkbox {
	margin-block: 8px;
}

.cd-autocompleteContainer[inert] {
	visibility: hidden;
}
</style>
