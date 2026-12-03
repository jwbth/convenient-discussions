<template>
	<cdx-popover
		v-model:open="open"
		:anchor="anchor"
		class="cd-helpPopup"
		:style="{ width: `${width}px` }"
	>
		<div ref="contentRef">
			<div
				v-for="section in content.sections"
				:key="section.heading"
				:class="{ 'cd-helpPopup-hideForReformattedComments': section.hideForReformattedComments }"
			>
				<p>
					<strong>{{ section.heading }}</strong>
				</p>
				<ul>
					<!-- eslint-disable-next-line vue/no-v-html -->
					<li v-for="html in section.itemsHtml" :key="html" v-html="html" />
				</ul>
			</div>
			<!-- eslint-disable-next-line vue/no-v-html -->
			<p v-html="content.footerHtml" />
		</div>
	</cdx-popover>
</template>

<script setup>
import { CdxPopover } from '@wikimedia/codex'
import { onUnmounted, ref, watch } from 'vue'

const props = defineProps({
	anchor: {
		type: /** @type {import('vue').PropType<HTMLElement>} */ (Object),
		required: true,
	},
	content: {
		type: /** @type {import('vue').PropType<import('./commentFormHelp').HelpContent>} */ (Object),
		required: true,
	},
	width: {
		type: Number,
		required: true,
	},
})

const emit = defineEmits({
	/**
	 * @param {boolean} _open
	 * @returns {boolean}
	 */
	toggle: (_open) => true,
})

const open = ref(false)

/** @type {import('vue').Ref<HTMLElement | undefined>} */
const contentRef = ref()

/**
 * Close the popover on Esc pressed in it or on its anchor, ahead of the comment form, which cancels
 * itself on Esc, and return focus to the anchor, as it may be on a link in the popover. Esc pressed
 * elsewhere is left to its own handlers; CdxPopover closes the popover on it.
 *
 * @param {KeyboardEvent} event
 */
function onKeydown(event) {
	if (
		event.key !== 'Escape' ||
		!(event.target instanceof Node) ||
		!(props.anchor.contains(event.target) || contentRef.value?.contains(event.target))
	) {
		return
	}

	event.stopPropagation()
	props.anchor.focus()
	open.value = false
}

watch(open, (value) => {
	emit('toggle', value)
	if (value) {
		document.addEventListener('keydown', onKeydown, { capture: true })
	} else {
		document.removeEventListener('keydown', onKeydown, { capture: true })
	}
})

onUnmounted(() => {
	document.removeEventListener('keydown', onKeydown, { capture: true })
})

defineExpose({
	toggle() {
		open.value = !open.value
	},
})
</script>
