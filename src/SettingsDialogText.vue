<template>
	<!-- eslint-disable-next-line vue/no-v-html -->
	<span v-if="html !== undefined" v-html="html" />
	<span v-else>{{ content }}</span>
</template>

<script setup>
import { computed } from 'vue'

import { highlightText } from './textHighlighting'

const props = defineProps({
	content: {
		type: /** @type {import('vue').PropType<string | JQuery>} */ ([String, Object]),
		required: true,
	},
	query: { type: String, default: '' },
})

const html = computed(() => {
	const { content, query } = props
	if (!query && typeof content === 'string') return

	// The scheme supplies already-parsed HTML. Clone it so highlighting never mutates the scheme.
	const element = document.createElement('span')
	if (typeof content === 'string') {
		element.textContent = content
	} else {
		element.append(...content.toArray().map((node) => node.cloneNode(true)))
	}
	highlightText(element, query)

	return element.innerHTML
})
</script>
