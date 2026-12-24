<script setup>
import { store } from '../store.js';
</script>

<template>
  <div class="toasts" role="status" aria-live="polite">
    <TransitionGroup name="toast">
      <div v-for="entry in store.toasts" :key="entry.id" class="toast" :class="entry.kind">
        <strong v-if="entry.title">{{ entry.title }}</strong>
        <span class="break">{{ entry.message }}</span>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toasts {
  position: fixed; z-index: 50; top: calc(12px + env(safe-area-inset-top)); left: 50%;
  transform: translateX(-50%); width: min(92vw, 420px); display: grid; gap: 8px; pointer-events: none;
}
.toast {
  display: grid; gap: 2px; padding: 12px 16px; border-radius: 10px; font-size: 14px;
  background: #171724; border: 1px solid var(--purple-border); box-shadow: 0 8px 30px #000a;
}
.toast strong { font-size: 11px; letter-spacing: 2px; color: var(--amber); }
.toast.error { border-color: #7c3549; color: var(--red); }
.toast.award { border-color: #75592c; }
.toast-enter-active, .toast-leave-active { transition: all .25s; }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translateY(-12px); }
</style>
