<script setup>
import { computed, onUnmounted, ref, watch } from 'vue';

// Being honest should hurt a little: it takes three presses, and the button backs away in between.
const props = defineProps({ rival: { type: String, required: true }, disabled: Boolean });
const emit = defineEmits(['admit']);

const step = ref(0);
let timer;

const texts = computed(() => [
  ['ADMIT DEFEAT', props.rival ? `+1 ${props.rival}` : 'Pick your opponent first'],
  ['ARE YOU SURE?', 'Think of your reputation.'],
  [`FINE. ${props.rival.toUpperCase()} WAS RIGHT.`, 'This will be used against you.']
][step.value]);

function press() {
  clearTimeout(timer);
  if (step.value < 2) {
    step.value++;
    timer = setTimeout(() => { step.value = 0; }, 5000);
    return;
  }
  step.value = 0;
  emit('admit');
}
// Being sure about one opponent says nothing about the next.
watch(() => props.rival, () => { step.value = 0; });
onUnmounted(() => clearTimeout(timer));
</script>

<template>
  <button type="button" class="button cyan admit" :class="`step-${step}`" :disabled="disabled" @click="press">
    <span aria-live="polite" class="break">{{ texts[0] }}<small class="break">{{ texts[1] }}</small></span>
  </button>
</template>

<style scoped>
.admit { min-width: 0; transition: transform .25s cubic-bezier(.3, 1.8, .6, 1), background .2s; }
.admit small { display: block; font-size: 11px; font-weight: 500; letter-spacing: 0; opacity: .85; }
.step-1 { transform: translate(6px, 12px) rotate(-3deg); }
.step-2 { transform: translate(-6px, -8px) rotate(2deg) scale(.94); }
.step-1:active { transform: translate(6px, 12px) rotate(-3deg) scale(.97); }
.step-2:active { transform: translate(-6px, -8px) rotate(2deg) scale(.91); }
</style>
