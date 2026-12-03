<template>
	<cdx-popover
		v-model:open="open"
		:anchor="anchor"
		placement="top"
		class="cd-popup-authors"
	>
		<div ref="contentRef">
			<cdx-toggle-button-group
				v-model="sort"
				:buttons="content.sortOptions"
				class="cd-popup-authors-sort"
				@update:model-value="emit('sortChange', $event)"
			/>
			<ul class="cd-hlist">
				<!-- The name is in a <span> rather than a <template>, whose anchor nodes would precede it
				and hide it from e2e tests that read the first node of an item. -->
				<li v-for="(item, index) in items" :key="item.name">
					<span v-if="sort === 'date'">{{ item.name }}</span>
					<a v-else :href="item.link.href" @click="item.link.onClick">{{ item.link.text }}</a>
					<template v-if="sort === 'count'">
						{{ item.countText }}
					</template>
					<template v-if="sort === 'date' && item.newestCommentLink">
						{{ cd.mws('word-separator') + cd.mws('parentheses-start') }}<a
							:href="item.newestCommentLink.href"
							@click="item.newestCommentLink.onClick"
						>{{ item.newestCommentLink.text }}</a>{{ cd.mws('parentheses-end') }}
					</template>
					<cdx-button
						v-if="index === items.length - 1"
						weight="quiet"
						class="cd-popup-authors-copy"
						:aria-label="content.copyLabel"
						:title="content.copyLabel"
						@click="emit('copy', items, contentRef)"
					>
						<cdx-icon :icon="cdxIconFeedback" />
					</cdx-button>
				</li>
			</ul>
		</div>
	</cdx-popover>
</template>

<script setup>
import { CdxButton, CdxIcon, CdxPopover, CdxToggleButtonGroup } from '@wikimedia/codex'
import { cdxIconFeedback } from '@wikimedia/codex-icons'
import { computed, ref } from 'vue'

import cd from './loader/cd'
import { useAnchoredPopover } from './utils-vue'

const props = defineProps({
	anchor: {
		type: /** @type {import('vue').PropType<HTMLElement>} */ (Object),
		required: true,
	},
	content: {
		type: /** @type {import('vue').PropType<import('./sectionAuthors').AuthorsContent>} */ (Object),
		required: true,
	},
})

const emit = defineEmits({
	/**
	 * @param {import('./sectionAuthors').AuthorsSort} _sort
	 * @returns {boolean}
	 */
	sortChange: (_sort) => true,

	/**
	 * @param {import('./sectionAuthors').AuthorsItem[]} _items
	 * @param {HTMLElement | undefined} _container Element inside the popover, for the temporary
	 *   textarea that copying focuses
	 * @returns {boolean}
	 */
	copy: (_items, _container) => true,
})

const { open, contentRef, toggle } = useAnchoredPopover(props.anchor)

const sort = ref(props.content.sort)
const items = computed(() => props.content.itemsBySort[sort.value])

defineExpose({ toggle })
</script>
