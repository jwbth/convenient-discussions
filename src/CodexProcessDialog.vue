<template>
	<layered-dialog
		:open="open"
		:title="title"
		:base-z-index="102"
		:class="[`cd-dialog-${size}`, 'cd-processDialog']"
		@request-close="requestClose"
		@opened="layerOpened = true"
		@closed="dialog.finishClose()"
	>
		<template #header>
			<div class="cd-processDialog-header">
				<cdx-button
					v-if="showClose"
					:disabled="pending"
					:aria-label="cd.s('cld-close')"
					type="button"
					weight="quiet"
					@click="requestClose"
				>
					<cdx-icon :icon="cdxIconClose" />
				</cdx-button>
				<h2 class="cdx-dialog__header__title">
					{{ title }}
				</h2>
				<div v-if="panelActions.length && !error" class="cd-processDialog-actions">
					<cdx-button
						v-for="action in panelActions"
						:key="action.id"
						:disabled="pending || action.disabled"
						:weight="action.weight"
						:action="action.action"
						type="button"
						@click="action.onClick"
					>
						{{ action.label }}
					</cdx-button>
				</div>
			</div>
		</template>
		<cdx-progress-bar
			v-if="pending"
			class="cd-processDialog-progress"
			:aria-label="cd.s('loading-ellipsis')"
		/>
		<div
			v-show="!error"
			ref="panelContent"
			class="cd-processDialog-panel"
			:aria-busy="pending || undefined"
			tabindex="-1"
		>
			<div :inert="pending || undefined">
				<slot>
					{{ cd.s('loading-ellipsis') }}
				</slot>
			</div>
		</div>
		<div v-if="error" ref="errorPanel" class="cd-processDialog-panel" tabindex="-1">
			<cdx-message type="error" inline>
				<span v-if="typeof error.message === 'string'">{{ error.message }}</span>
				<span v-else ref="errorContent" />
			</cdx-message>
			<div class="cd-processDialog-errorActions">
				<cdx-button type="button" @click="dialog.dismiss()">
					{{ processDismissLabel }}
				</cdx-button>
				<cdx-button
					v-if="error.recoverable"
					type="button"
					weight="primary"
					action="progressive"
					@click="dialog.retry()"
				>
					{{ processRetryLabel }}
				</cdx-button>
			</div>
		</div>
		<template v-if="$slots.footer" #footer>
			<slot name="footer" />
		</template>
	</layered-dialog>
</template>

<script setup>
import { CdxButton, CdxIcon, CdxMessage, CdxProgressBar } from '@wikimedia/codex'
import { cdxIconClose } from '@wikimedia/codex-icons'
import { computed, nextTick, ref, useTemplateRef, watch, watchPostEffect } from 'vue'

import LayeredDialog from './LayeredDialog.vue'
import cd from './loader/cd'
import { fireContentHooks } from './utils-window'

/**
 * @typedef {object} ProcessDialogAction
 * @property {string} id Stable identifier.
 * @property {string} label Visible localized label.
 * @property {string[]} [panels] Panel names that show the action. Omit to show it on every panel.
 * @property {'normal' | 'primary' | 'quiet'} [weight] Codex button weight.
 * @property {'default' | 'progressive' | 'destructive'} [action] Codex action type.
 * @property {boolean} [disabled]
 * @property {() => void} onClick Wrap async operations in `dialog.run()`.
 */

/**
 * Process dialog shell. Pass the state from `useProcessDialog()` and render the current panel in
 * the default slot. The shell keeps the panel mounted while it shows an error, and disables panel
 * controls and header actions during pending work. Mark a control with `data-process-dialog-focus`
 * or provide `getPanelFocus` for a target that depends on where the dialog was opened from.
 *
 * The icon-only safe action, Escape and the backdrop all use the same close request. Set
 * `canClose` per panel. An error always allows dismissal.
 */
const props = defineProps({
	dialog: {
		type: /** @type {import('vue').PropType<import('./useProcessDialog').ProcessDialogState>} */ (Object),
		required: true,
	},
	title: {
		type: String,
		required: true,
	},
	panel: {
		type: String,
		required: true,
	},
	actions: {
		type: /** @type {import('vue').PropType<ProcessDialogAction[]>} */ (Array),
		default: () => [],
	},
	size: {
		type: /** @type {import('vue').PropType<import('./messageDialog').MessageDialogSize>} */ (String),
		default: 'medium',
	},
	canClose: {
		type: Boolean,
		default: true,
	},
	getPanelFocus: {
		type: /** @type {import('vue').PropType<(content: HTMLElement) => HTMLElement | undefined>} */ (Function),
		default: undefined,
	},
})

const { open, pending, error } = props.dialog
const showClose = computed(() => Boolean(error.value) || props.canClose)
const panelActions = computed(() =>
	props.actions.filter((action) => !action.panels || action.panels.includes(props.panel)),
)

/** @type {Readonly<import('vue').ShallowRef<HTMLElement | null>>} */
const panelContent = useTemplateRef('panelContent')

/** @type {Readonly<import('vue').ShallowRef<HTMLElement | null>>} */
const errorPanel = useTemplateRef('errorPanel')

/** @type {Readonly<import('vue').ShallowRef<HTMLElement | null>>} */
const errorContent = useTemplateRef('errorContent')

const processDismissLabel = OO.ui.msg('ooui-dialog-process-dismiss')
const processRetryLabel = OO.ui.msg('ooui-dialog-process-retry')
const layerOpened = ref(false)
let focusRequest = 0

/**
 * Escape and backdrop dismissal follow the same panel rules as the header action.
 */
function requestClose() {
	if (showClose.value) {
		props.dialog.requestClose()
	}
}

/**
 * Focus the current panel or its requested control after its contents are rendered.
 */
function focusPanel() {
	if (!layerOpened.value || !open.value) return

	const content = error.value ? errorPanel.value : panelContent.value
	if (!content || content.closest('[inert]')) return

	const target = pending.value || error.value
		? undefined
		: props.getPanelFocus?.(content) ?? content.querySelector('[data-process-dialog-focus]')
	const focusTarget = target instanceof HTMLElement ? target : content
	focusTarget.focus()
}

watchPostEffect(() => {
	if (errorContent.value && error.value && typeof error.value.message !== 'string') {
		errorContent.value.replaceChildren(...error.value.message.get())
		fireContentHooks(error.value.message)
	}
})

watch([layerOpened, () => props.panel, pending, error], async () => {
	// The panel is rendered through the layered dialog's slot.
	const request = ++focusRequest
	await nextTick()
	if (request === focusRequest) {
		focusPanel()
	}
}, { flush: 'post' })
</script>

<style lang="less">
.cdx-dialog.cd-dialog-small {
	max-width: 24rem;
}

.cdx-dialog.cd-processDialog > .cdx-dialog__header {
	padding: 0;
}

.cd-processDialog-header {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 4px 8px;
	padding: 12px 16px;

	.cdx-dialog__header__title {
		flex: 1;
	}
}

.cd-processDialog-actions,
.cd-processDialog-errorActions {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}

.cd-processDialog-progress {
	margin-block-end: 12px;
}

.cd-processDialog-panel:focus {
	outline: none;
}

.cd-processDialog-errorActions {
	justify-content: end;
	margin-block-start: 12px;
}
</style>
