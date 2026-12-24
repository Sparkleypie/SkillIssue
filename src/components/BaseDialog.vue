<script setup>
import { X } from '@lucide/vue';
import { onMounted, ref } from 'vue';

defineProps({ heading: { type: String, required: true } });
const emit = defineEmits(['close']);
const dialog = ref(null);

onMounted(() => {
  dialog.value.showModal();
  // Browsers focus the close button by default. Start at the first field instead.
  dialog.value.querySelector('form input, form select, form button')?.focus();
});
</script>

<template>
  <dialog ref="dialog" :aria-label="heading" @close="emit('close')">
    <header>
      <h2 class="section-title break">{{ heading }}</h2>
      <button type="button" class="icon-button" aria-label="Close" @click="dialog.close()"><X :size="20" /></button>
    </header>
    <slot />
  </dialog>
</template>

<style scoped>
dialog {
  width: min(92vw, 440px); max-height: 88dvh; overflow: auto; padding: 20px; color: inherit;
  background: #14141f; border: 1px solid #55406e; border-radius: 12px; box-shadow: 0 0 60px #000c;
}
dialog::backdrop { background: #05050bcc; backdrop-filter: blur(3px); }
header { display: flex; justify-content: space-between; align-items: start; gap: 16px; }
</style>
