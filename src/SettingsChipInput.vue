<template>
	<div
		ref="container"
		class="cd-settings-chipInput"
		@dragstart="startDrag"
		@dragover="allowDrop"
		@drop="dropChip"
		@dragend="draggedIndex = -1"
		@keydown.capture="handleKeydown"
	>
		<cdx-chip-input
			:id="computedInputId"
			:input-chips="chips"
			:placeholder="placeholder"
			:chip-validator="validateChip"
			separate-input
			@update:input-chips="setChips"
		/>
	</div>
</template>

<script setup>
import { CdxChipInput, useFieldData } from '@wikimedia/codex'
import { computed, nextTick, ref, useTemplateRef, watchPostEffect } from 'vue'

const props = defineProps({
	values: {
		type: /** @type {import('vue').PropType<string[]>} */ (Array),
		required: true,
	},
	placeholder: { type: String, default: undefined },
	tagLimit: { type: Number, default: undefined },
})

const emit = defineEmits({
	/**
	 * @param {string[]} _values
	 * @returns {boolean}
	 */
	change: (_values) => true,
})

/** @type {Readonly<import('vue').ShallowRef<HTMLElement | null>>} */
const container = useTemplateRef('container')
// Codex 1.23 requires the field ID as an explicit ChipInput attribute.
const { computedInputId } = useFieldData(ref(false))
const chips = computed(() => props.values.map((value) => ({ value })))
let draggedIndex = -1

/**
 * @param {string | number} value
 * @returns {boolean}
 */
function validateChip(value) {
	return Boolean(String(value).trim()) && (!props.tagLimit || props.values.length < props.tagLimit)
}

/**
 * @param {import('@wikimedia/codex').ChipInputItem[]} items
 */
function setChips(items) {
	emit('change', items.map(({ value }) => String(value)))
}

/**
 * ChipInput owns keyboard focus, editing, and removal. Its chip options are also the drag targets.
 *
 * @returns {HTMLElement[]}
 */
function getChipElements() {
	const elements = /** @type {NodeListOf<HTMLElement> | undefined} */ (
		container.value?.querySelectorAll('[role="option"]')
	)

	return [...(elements ?? [])]
}

watchPostEffect(() => {
	const canReorder = props.values.length > 1
	getChipElements().forEach((chip) => {
		chip.draggable = canReorder
		chip.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown')
	})
})

/**
 * @param {EventTarget | null} target
 * @returns {number}
 */
function getChipIndex(target) {
	return getChipElements().findIndex((chip) => target instanceof Node && chip.contains(target))
}

/**
 * @param {number} from
 * @param {number} to
 */
function moveChip(from, to) {
	if (from < 0 || to < 0 || from === to || to >= props.values.length) return

	const reordered = [...props.values]
	const [chip] = reordered.splice(from, 1)
	reordered.splice(to, 0, chip)
	emit('change', reordered)
}

/**
 * @param {DragEvent} event
 */
function startDrag(event) {
	const index = getChipIndex(event.target)
	if (index < 0 || !event.dataTransfer) return

	draggedIndex = index
	event.dataTransfer.effectAllowed = 'move'
	event.dataTransfer.setData('text/plain', props.values[index])
}

/**
 * @param {DragEvent} event
 */
function allowDrop(event) {
	if (draggedIndex >= 0 && getChipIndex(event.target) >= 0) {
		event.preventDefault()
	}
}

/**
 * @param {DragEvent} event
 */
function dropChip(event) {
	if (draggedIndex < 0) return

	event.preventDefault()
	moveChip(draggedIndex, getChipIndex(event.target))
	draggedIndex = -1
}

/**
 * @param {KeyboardEvent} event
 */
async function handleKeydown(event) {
	if (event.key === 'Escape') {
		// ChipInput blurs on Escape, which would send the dialog's closing keyup outside the layer.
		event.stopPropagation()

		return
	}
	if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return

	const index = getChipIndex(event.target)
	if (index < 0) return

	event.preventDefault()
	event.stopPropagation()
	const nextIndex = index + (event.key === 'ArrowUp' ? -1 : 1)
	moveChip(index, nextIndex)
	await nextTick()
	getChipElements()[nextIndex]?.focus()
}
</script>

<style lang="less">
.cd-settings-chipInput [draggable='true'] {
	cursor: grab;
}
</style>
