<template>
	<layered-dialog
		:open="open"
		class="cd-dialog-message"
		:class="[sizeClass, { 'cd-dialog-message--titleless': !title }]"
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
		:base-z-index="baseZIndex"
		@primary="close(primaryAction?.action)"
		@default="close(defaultAction?.action)"
		@request-close="close()"
		@closed="emit('closed', result)"
	>
		<div
			:id="messageId"
			ref="messageRef"
			class="cd-dialog-message-content"
			:tabindex="messageTabIndex"
			@focus.once="messageTabIndex = -1"
		>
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
	</layered-dialog>
</template>

<script setup>
import { CdxTextArea } from '@wikimedia/codex'
import { ref, useId, watch } from 'vue'

import LayeredDialog from './LayeredDialog.vue'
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
	baseZIndex: {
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
/** @type {string | undefined} */
let result

const messageId = useId()
const textAreaValue = ref(props.textArea)

// Codex focuses the first focusable element in the body. Start at the message itself, then let
// Tab reach its links and other controls without adding a tab stop.
const messageTabIndex = ref(typeof props.message === 'string' ? undefined : 0)

/** @type {import('vue').Ref<HTMLElement | undefined>} */
const messageRef = ref()

const sizeClass = ['large', 'larger'].includes(props.size)
	? `cd-dialog-${props.size}`
	: undefined

/**
 * @param {string} [action]
 */
function close(action) {
	result = action
	open.value = false
}

watch(messageRef, (element) => {
	if (!element || typeof props.message === 'string') return

	element.append(...props.message.get())
	fireContentHooks(props.message)
}, { flush: 'post' })
</script>

<style lang="less">
.cd-dialog-message-content:focus {
	outline: none;
}
</style>
