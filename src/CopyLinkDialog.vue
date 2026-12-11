<template>
	<cdx-dialog
		:open="open"
		class="cd-dialog-copyLink"
		:class="comment ? 'cd-dialog-larger' : 'cd-dialog-large'"
		:title="cd.s(comment ? 'cld-title-comment' : 'cld-title-section')"
		:close-button-label="cd.s('cld-close')"
		use-close-button
		@update:open="close"
	>
		<cdx-tabs
			v-if="comment"
			v-model:active="activeTab"
			:tabindex="tabsTabIndex"
			@focus.self.once="tabsTabIndex = -1"
		>
			<cdx-tab name="anchor" :label="cd.s('cld-select-anchor')">
				<cdx-field
					v-for="group in anchorGroups"
					:key="group.heading"
					is-fieldset
					class="cd-dialog-copyLink-group"
				>
					<template #label>
						{{ group.heading }}
					</template>
					<copy-text-field
						v-for="row in group.rows"
						:key="row.label"
						v-bind="row"
						@copy="copy"
					/>
				</cdx-field>
			</cdx-tab>
			<!--
				Not disabled while loading: Codex 2.8 loses the tab IDs when a tab's "disabled" prop
				changes.
			-->
			<cdx-tab name="diff" :label="cd.s('cld-select-diff')">
				<template v-if="diffRows">
					<copy-text-field
						v-for="row in diffRows"
						:key="row.label"
						v-bind="row"
						@copy="copy"
					/>
					<div ref="diffViewContainer" />
				</template>
				<cdx-message v-else-if="diffErrorText" type="warning" inline>
					{{ diffErrorText }}
				</cdx-message>
				<cdx-progress-bar
					v-else
					inline
					:aria-label="cd.s('loading-ellipsis')"
				/>
			</cdx-tab>
		</cdx-tabs>
		<template v-else>
			<cdx-field
				v-for="group in anchorGroups"
				:key="group.heading"
				is-fieldset
				class="cd-dialog-copyLink-group"
			>
				<template #label>
					{{ group.heading }}
				</template>
				<copy-text-field
					v-for="row in group.rows"
					:key="row.label"
					v-bind="row"
					@copy="copy"
				/>
			</cdx-field>
		</template>
	</cdx-dialog>
</template>

<script setup>
import {
	CdxDialog,
	CdxField,
	CdxMessage,
	CdxProgressBar,
	CdxTab,
	CdxTabs,
} from '@wikimedia/codex'
import { nextTick, onMounted, ref } from 'vue'

import Comment from './Comment'
import CopyTextField from './CopyTextField.vue'
import { getAnchorGroups, loadDiffPanelContent } from './copyLinkDialogContent'
import cd from './loader/cd'
import { copyText, fireContentHooks } from './utils-window'

const props = defineProps({
	object: {
		type: /** @type {import('vue').PropType<import('./Comment').default | import('./Section').default>} */ (
			Object
		),
		required: true,
	},
	content: {
		type: /** @type {import('vue').PropType<import('./copyLinkDialogContent').CopyLinkDialogContent>} */ (
			Object
		),
		required: true,
	},
})

const emit = defineEmits(['closed'])

const comment = props.object instanceof Comment ? props.object : undefined
const anchorGroups = getAnchorGroups(props.object, props.content)

const open = ref(true)
const activeTab = ref('anchor')

// Give Codex a stable initial focus target before the tab scroll buttons, which can disappear
// after layout. Once focused, the container can drop out of the tab order.
const tabsTabIndex = ref(0)

/** @type {import('vue').Ref<import('./copyLinkDialogContent').CopyLinkRow[] | undefined>} */
const diffRows = ref()

const diffErrorText = ref('')

/** @type {import('vue').Ref<HTMLElement | undefined>} */
const diffViewContainer = ref()

/**
 * Close the dialog and report it to the app's owner.
 */
function close() {
	open.value = false
	emit('closed')
}

/**
 * @param {string} value
 */
function copy(value) {
	copyText(value, props.content.copyMessages)
	close()
}

onMounted(async () => {
	if (!comment) return

	const diffPanelContent = await loadDiffPanelContent(comment)
	if (!open.value) return

	if ('errorText' in diffPanelContent) {
		diffErrorText.value = diffPanelContent.errorText
		mw.notify(diffPanelContent.errorText, { type: 'warn' })

		return
	}

	diffRows.value = diffPanelContent.rows
	await nextTick()
	diffViewContainer.value?.append(...diffPanelContent.$diffView.get())
	fireContentHooks(diffPanelContent.$diffView)
})
</script>
