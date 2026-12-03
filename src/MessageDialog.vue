<template>
	<!--
		The layer, set beside OOUI windows in the teleport target, stacks the dialog relative to them.
	-->
	<teleport :to="teleportTarget">
		<div class="cd-dialog-message-layer" :style="{ zIndex }">
			<cdx-dialog
				:open="open"
				class="cd-dialog-message"
				:class="sizeClass"
				:title="title || cd.s('script-name')"
				:hide-title="!title"
				:primary-action="
					primaryAction
						? { label: primaryAction.label, actionType: 'progressive' }
						: undefined
				"
				:default-action="
					defaultAction ? { label: defaultAction.label } : undefined
				"
				use-close-button
				render-in-place
				@primary="close(primaryAction?.action)"
				@default="close(defaultAction?.action)"
				@update:open="close()"
			>
				<div :id="messageId" ref="messageRef">
					<template v-if="typeof message === 'string'">
						{{ message }}
					</template>
				</div>
				<cdx-text-area
					v-if="textArea !== undefined"
					v-model="textAreaValue"
					class="cd-dialog-message-textArea"
					:rows="textAreaRows"
					:aria-labelledby="messageId"
				/>
			</cdx-dialog>
		</div>
	</teleport>
</template>

<script setup>
import { CdxDialog, CdxTextArea } from '@wikimedia/codex'
import { inject, onMounted, ref, useId } from 'vue'

import cd from './loader/cd'
import { fireContentHooks } from './utils-window'

const props = defineProps({
	message: {
		type: /** @type {import('vue').PropType<string | JQuery>} */ ([
			String,
			Object,
		]),
		required: true,
	},
	title: {
		type: String,
		default: undefined,
	},
	size: {
		type: /** @type {import('vue').PropType<import('./messageDialog').MessageDialogSize>} */ (
			String
		),
		required: true,
	},
	primaryAction: {
		type: /** @type {import('vue').PropType<import('./messageDialog').MessageDialogAction>} */ (
			Object
		),
		default: undefined,
	},
	defaultAction: {
		type: /** @type {import('vue').PropType<import('./messageDialog').MessageDialogAction>} */ (
			Object
		),
		default: undefined,
	},
	textArea: {
		type: String,
		default: undefined,
	},
	textAreaRows: {
		type: Number,
		required: true,
	},
	zIndex: {
		type: Number,
		required: true,
	},
})

const emit = defineEmits({
	/**
	 * @param {string | undefined} _action
	 * @returns {boolean}
	 */
	closed: (_action) => true,
})

const open = ref(true)

/** @type {string | HTMLElement} */
const teleportTarget = inject('CdxTeleportTarget', 'body')
const messageId = useId()
const textAreaValue = ref(props.textArea)

/** @type {import('vue').Ref<HTMLElement | undefined>} */
const messageRef = ref()

const sizeClass = ['large', 'larger'].includes(props.size)
	? `cd-dialog-${props.size}`
	: undefined

/**
 * @param {string} [action]
 */
function close(action) {
	open.value = false
	emit('closed', action)
}

onMounted(() => {
	if (typeof props.message === 'string') return

	messageRef.value?.append(...props.message.get())
	fireContentHooks(props.message)
})
</script>
