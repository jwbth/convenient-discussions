<template>
	<cdx-field :disabled="!value">
		<template #label>
			{{ label }}
		</template>
		<div class="cd-copyTextField">
			<cdx-text-input
				:model-value="value"
				readonly
				class="cd-copyTextField-input"
			/>
			<cdx-button :disabled="!value" @click="emit('copy', value)">
				<cdx-icon :icon="cdxIconCopy" />
				{{ cd.s('copy') }}
			</cdx-button>
		</div>
		<template v-if="help || helpHtml" #help-text>
			<!-- eslint-disable-next-line vue/no-v-html -->
			<span v-if="helpHtml" v-html="helpHtml" />
			<template v-else>
				{{ help }}
			</template>
		</template>
	</cdx-field>
</template>

<script setup>
import { CdxButton, CdxField, CdxIcon, CdxTextInput } from '@wikimedia/codex'
import { cdxIconCopy } from '@wikimedia/codex-icons'

import cd from './loader/cd'

defineProps({
	label: { type: String, required: true },

	value: { type: String, required: true },

	help: { type: String, default: undefined },

	helpHtml: { type: String, default: undefined },
})

const emit = defineEmits({
	/**
	 * @param {string} _value
	 * @returns {boolean}
	 */
	copy: (_value) => true,
})
</script>
