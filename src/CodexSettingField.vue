<template>
	<div
		class="cd-settings-field"
		:class="[field.classes, { 'cd-settings-field--labelless': hideLabel }]"
		:data-cd-setting="field.name"
		tabindex="-1"
	>
		<cdx-button
			v-if="query"
			class="cd-settings-search-jump"
			weight="quiet"
			type="button"
			:aria-label="jumpLabel"
			:title="jumpLabel"
			@click="emit('jump')"
		>
			<cdx-icon :icon="cdxIconArrowNext" />
		</cdx-button>
		<cdx-checkbox
			v-if="field.type === 'checkbox'"
			:model-value="Boolean(value)"
			:disabled="disabled"
			@update:model-value="emit('change', $event)"
		>
			<settings-dialog-text v-if="field.label" :content="field.label" :query="query" />
			<template v-if="field.help" #description>
				<settings-dialog-text :content="field.help" :query="query" />
			</template>
		</cdx-checkbox>
		<cdx-field
			v-else
			:hide-label="hideLabel"
			:is-fieldset="hasSettingsOptions(field) || field.type === 'button'"
			:disabled="disabled"
		>
			<template v-if="field.label" #label>
				<settings-dialog-text :content="field.label" :query="query" />
			</template>
			<template v-if="field.help" #help-text>
				<settings-dialog-text :content="field.help" :query="query" />
			</template>
			<template v-if="field.type === 'radio'">
				<cdx-radio
					v-for="option in options"
					:key="option.data"
					:name="radioName"
					:input-value="option.data"
					:model-value="String(value ?? '')"
					@update:model-value="emit('change', $event)"
				>
					<settings-dialog-text :content="option.label" :query="query" />
					<template v-if="option.help" #description>
						<settings-dialog-text :content="option.help" :query="query" />
					</template>
				</cdx-radio>
			</template>
			<template v-else-if="field.type === 'multicheckbox'">
				<cdx-checkbox
					v-for="option in options"
					:key="option.data"
					:input-value="option.data"
					:model-value="arrayValue"
					inline
					@update:model-value="emit('change', $event)"
				>
					<settings-dialog-text :content="option.label" :query="query" />
				</cdx-checkbox>
			</template>
			<cdx-text-input
				v-else-if="field.type === 'text'"
				:model-value="String(value ?? '')"
				:maxlength="field.maxLength"
				@update:model-value="emit('change', $event)"
			/>
			<div v-else-if="field.type === 'number'" class="cd-settings-number">
				<cdx-button
					type="button"
					:aria-label="cd.s('sd-number-decrease')"
					:disabled="disabled"
					@click="adjustNumber(-1)"
				>
					<cdx-icon :icon="cdxIconSubtract" />
				</cdx-button>
				<cdx-text-input
					class="cd-settings-number-input"
					input-type="number"
					:aria-label="field.label ? undefined : fallbackLabel"
					:model-value="Number.isNaN(value) ? '' : String(value ?? '')"
					:status="numberInvalid ? 'error' : 'default'"
					:min="field.min"
					:max="field.max"
					step="1"
					@input="setNumberValue"
					@keydown.up.prevent="adjustNumber(1)"
					@keydown.down.prevent="adjustNumber(-1)"
					@keydown.page-up.prevent="adjustNumber(10)"
					@keydown.page-down.prevent="adjustNumber(-10)"
				/>
				<cdx-button
					type="button"
					:aria-label="cd.s('sd-number-increase')"
					:disabled="disabled"
					@click="adjustNumber(1)"
				>
					<cdx-icon :icon="cdxIconAdd" />
				</cdx-button>
			</div>
			<settings-chip-input
				v-else-if="field.type === 'multitag'"
				:values="arrayValue"
				:placeholder="field.placeholder"
				:tag-limit="field.tagLimit"
				@change="emit('change', $event)"
			/>
			<cdx-button
				v-else-if="field.type === 'button'"
				type="button"
				:action="field.flags?.includes('destructive') ? 'destructive' : 'default'"
				:disabled="disabled"
				@click="emit('activate')"
			>
				<settings-dialog-text v-if="field.buttonLabel" :content="field.buttonLabel" :query="query" />
			</cdx-button>
		</cdx-field>
	</div>
</template>

<script setup>
import { CdxButton, CdxCheckbox, CdxField, CdxIcon, CdxRadio, CdxTextInput } from '@wikimedia/codex'
import { cdxIconAdd, cdxIconArrowNext, cdxIconSubtract } from '@wikimedia/codex-icons'
import { computed, useId } from 'vue'

import SettingsChipInput from './SettingsChipInput.vue'
import SettingsDialogText from './SettingsDialogText.vue'
import cd from './loader/cd'
import {
	getSettingsJumpLabel,
	getSettingsText,
	hasSettingsOptions,
	isSettingsNumberValid,
} from './settingsDialogContent'

/** @typedef {boolean | number | string | (string | number)[] | null} FieldValue */

const props = defineProps({
	field: {
		type: /** @type {import('vue').PropType<import('./settings').UiControlData>} */ (Object),
		required: true,
	},
	value: {
		type: /** @type {import('vue').PropType<FieldValue>} */ ([Boolean, Number, String, Array, null]),
		default: undefined,
	},
	disabled: { type: Boolean, default: false },
	query: { type: String, default: '' },
	fallbackLabel: { type: String, default: undefined },
})

const emit = defineEmits({
	/**
	 * @param {FieldValue} _value
	 * @returns {boolean}
	 */
	change: (_value) => true,
	jump: () => true,
	activate: () => true,
})

const radioName = useId()
const hideLabel = computed(() => !props.field.label)
const arrayValue = computed(() => Array.isArray(props.value) ? props.value.map(String) : [])
const options = computed(() => {
	const { field } = props

	return hasSettingsOptions(field) ? field.options : []
})
const jumpLabel = computed(() => getSettingsJumpLabel(getSettingsText(props.field.label)))
const numberInvalid = computed(() => {
	const { field, value } = props

	return field.type === 'number' &&
		(typeof value === 'number' || typeof value === 'string') && !isSettingsNumberValid(field, value)
})

/** @param {Event} event */
function setNumberValue(event) {
	const input = /** @type {HTMLInputElement} */ (event.target)
	// A partial number also has an empty DOM value, but must not be saved as zero.
	emit('change', input.validity.badInput ? Number.NaN : input.value)
}

/**
 * @param {number} direction
 */
function adjustNumber(direction) {
	const { field } = props
	if (field.type !== 'number') return

	const { min, max, buttonStep = 1 } = field
	const value = (Number(props.value) || 0) + direction * buttonStep
	emit('change', Math.round(Math.max(min, Math.min(value, max))))
}
</script>

<style lang="less">
.cd-settings-field {
	display: flow-root;

	.cdx-field {
		margin-block-start: 0;
		min-inline-size: 0;
	}

	.cd-settings-search-jump {
		float: inline-end;
		margin-inline-start: 4px;
	}

	&:not(.cd-settings-field--labelless) .cd-settings-search-jump {
		// Center the button on the first line of the Codex label (1.375em).
		translate: 0 calc(0.6875em - 50%);
	}
}

.cd-settings-number {
	display: flex;
	gap: 4px;
	inline-size: min(14em, 100%);
}

.cd-settings-number-input {
	min-inline-size: 0;
	flex: 1;

	input {
		appearance: textfield;

		&::-webkit-inner-spin-button,
		&::-webkit-outer-spin-button {
			appearance: none;
		}
	}
}
</style>
