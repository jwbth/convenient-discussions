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

import { useAnchoredPopover } from './utils-vue'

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

const { open, contentRef, toggle } = useAnchoredPopover(props.anchor)

defineExpose({ toggle })
</script>
