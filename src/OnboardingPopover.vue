<template>
	<cdx-popover
		:open="true"
		:anchor="anchor"
		:placement="placement"
		:icon="icon"
		:title="title"
		:primary-action="{ label: dismissLabel, actionType: 'progressive' }"
		class="cd-popup-onboarding"
		@primary="emit('close', true)"
	>
		<div ref="contentRef" />
	</cdx-popover>
</template>

<script setup>
import { CdxPopover } from '@wikimedia/codex'
import { computed, onMounted, onUnmounted, provide, ref } from 'vue'

import { useAnchoredPopoverKeyboard } from './utils-vue'

const props = defineProps({
	anchor: {
		type: /** @type {import('vue').PropType<HTMLElement>} */ (Object),
		required: true,
	},
	position: {
		type: /** @type {import('vue').PropType<import('./onboardingPopup').OnboardingPopupPosition>} */ (
			String
		),
		required: true,
	},
	icon: {
		type: /** @type {import('vue').PropType<import('@wikimedia/codex-icons').Icon>} */ (
			[String, Object]
		),
		required: true,
	},
	title: {
		type: String,
		required: true,
	},
	dismissLabel: {
		type: String,
		required: true,
	},

	/** Element with the text, its links' handlers bound, moved into the popover */
	content: {
		type: /** @type {import('vue').PropType<HTMLElement>} */ (Object),
		required: true,
	},

	/** Element to render the popover in instead of the body */
	teleportTarget: {
		type: /** @type {import('vue').PropType<HTMLElement | undefined>} */ (Object),
		default: undefined,
	},
})

const emit = defineEmits({
	/**
	 * @param {boolean} _acknowledged Whether the user closed the popover with the dismiss button
	 * @returns {boolean}
	 */
	close: (_acknowledged) => true,
})

// Vector's default teleport target moves with the bottom of the page. Floating UI tracks the
// anchor, whose position can stay the same as the form changes the page height.
provide('CdxTeleportTarget', props.teleportTarget ?? 'body')

const currentPosition = ref(props.position)

const placement = computed(() => {
	if (currentPosition.value === 'below') {
		return 'bottom'
	}

	const rtl = getComputedStyle(props.anchor).direction === 'rtl'

	return (currentPosition.value === 'before') === rtl ? 'right' : 'left'
})

/** @type {import('vue').Ref<HTMLElement | undefined>} */
const contentRef = ref()

const popoverRef = computed(() => {
	const popover = contentRef.value?.closest('.cdx-popover')

	return popover instanceof HTMLElement ? popover : undefined
})

const focusedElement = document.activeElement

/** @type {number | undefined} */
let contentTimeout

/**
 * @param {EventTarget | null} target
 * @returns {boolean}
 */
function isInPopover(target) {
	return target instanceof Node && Boolean(popoverRef.value?.contains(target))
}

/**
 * Add the text and give back the focus. Newer versions of CdxPopover, when opened, move the focus into
 * the popover, unless it is on the anchor, and scroll to the first focusable element of the text. This
 * popover opens without the user asking, so the text is added only after that, and the focus is
 * returned.
 */
function addContent() {
	contentRef.value?.append(props.content)
	const activeElement = document.activeElement
	if (activeElement instanceof HTMLElement && isInPopover(activeElement)) {
		activeElement.blur()
		if (focusedElement instanceof HTMLElement) {
			focusedElement.focus({ preventScroll: true })
		}
	}
}

// Keep `open` controlled because Codex emits the same close request for outside interactions and Esc.
useAnchoredPopoverKeyboard(props.anchor, popoverRef, ref(true), () => {
	emit('close', false)
})

onMounted(() => {
	// CdxPopover moves the focus in a microtask after mounting.
	contentTimeout = setTimeout(addContent)
})

onUnmounted(() => {
	clearTimeout(contentTimeout)
})

defineExpose({
	/**
	 * @param {import('./onboardingPopup').OnboardingPopupPosition} position
	 */
	setPosition(position) {
		currentPosition.value = position
	},
})
</script>
