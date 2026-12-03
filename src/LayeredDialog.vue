<template>
	<teleport :to="teleportTarget">
		<div
			v-if="zIndex"
			ref="layerElement"
			class="cd-dialog-layer"
			:class="{ 'cd-dialog-layer-open': visible }"
			:style="{ zIndex }"
		>
			<cdx-dialog
				v-bind="$attrs"
				:open="visible"
				:title="title"
				tabindex="-1"
				render-in-place
				@update:open="requestClose"
			>
				<template v-if="$slots.header" #header>
					<slot name="header" />
				</template>
				<template v-if="$slots.footer" #footer>
					<slot name="footer" />
				</template>
				<slot />
			</cdx-dialog>
		</div>
	</teleport>
</template>

<script>
/** @type {{ closeIfRequested: () => Promise<boolean>, dialogElement: Element | undefined }[]} */
const openLayers = []

let transition = Promise.resolve()
</script>

<script setup>
import { CdxDialog } from '@wikimedia/codex'
import { inject, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

import cd from './loader/cd'
import { getDialogZIndex } from './utils-vue'

defineOptions({ inheritAttrs: false })

const props = defineProps({
	open: {
		type: Boolean,
		required: true,
	},
	title: {
		type: String,
		required: true,
	},
	baseZIndex: {
		type: Number,
		required: true,
	},
})

const emit = defineEmits(['request-close', 'opened', 'closed'])

/** @type {string | HTMLElement} */
const teleportTarget = inject('CdxTeleportTarget', 'body')
const visible = ref(false)
const zIndex = ref(0)

/** @type {import('vue').Ref<HTMLElement | undefined>} */
const layerElement = ref()

/** @type {HTMLElement | undefined} */
let returnFocus
let scrollMargin = ''
let unmounted = false

const layer = {
	closeIfRequested,
	get dialogElement() {
		return layerElement.value?.querySelector('[role="dialog"]') ?? undefined
	},
}

/**
 * Native Codex manages inertness and restored focus for each dialog independently. Open one at a
 * time and close from the top so that each dialog restores the state it found when it opened.
 *
 * @param {() => Promise<void>} operation
 */
function queueTransition(operation) {
	transition = transition.then(async () => {
		try {
			await operation()
		} catch (error) {
			cd.debug.logWarn(error)
		}
	})
}

/**
 * @returns {Promise<boolean>} Whether the layer closed.
 */
async function closeIfRequested() {
	if (props.open) return false

	visible.value = false
	await nextTick()

	if (openLayers.length > 1) {
		// Codex releases the body scroll lock when the upper dialog closes.
		document.body.classList.add('cdx-dialog-open')
		document.documentElement.style.marginRight = scrollMargin
	}
	if (returnFocus?.isConnected) {
		returnFocus.focus()
	}
	// Work can replace or hide the saved focus target while its dialog is covered.
	const exposedDialog = openLayers.at(-2)?.dialogElement
	if (exposedDialog instanceof HTMLElement && !exposedDialog.contains(document.activeElement)) {
		exposedDialog.focus()
	}
	emit('closed')

	return true
}

/**
 * A covered dialog can finish before the dialog above it closes.
 */
async function closeTopLayers() {
	while (await openLayers.at(-1)?.closeIfRequested()) {
		openLayers.pop()
	}
}

/**
 * Keep the closing layer in charge of dismissal until Codex finishes restoring focus.
 */
function requestClose() {
	if (props.open && openLayers.at(-1) === layer) {
		emit('request-close')
	}
}

onMounted(() => {
	queueTransition(async () => {
		if (unmounted) return
		if (!props.open) {
			emit('closed')

			return
		}

		zIndex.value = getDialogZIndex(props.baseZIndex)
		const activeElement = document.activeElement
		returnFocus = activeElement instanceof HTMLElement ? activeElement : undefined
		scrollMargin = document.documentElement.style.marginRight
		openLayers.push(layer)
		visible.value = true
		await nextTick()
		// Codex waits for a tick after mounting to set inertness and focus.
		await nextTick()
		emit('opened')
	})
})
watch(() => props.open, (open) => {
	if (!open) {
		queueTransition(closeTopLayers)
	}
})
onUnmounted(() => {
	unmounted = true
	const index = openLayers.indexOf(layer)
	if (index !== -1) {
		openLayers.splice(index, 1)
		queueTransition(closeTopLayers)
	}
})
</script>
