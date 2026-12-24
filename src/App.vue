<script setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import AppShell from './components/AppShell.vue';
import ToastList from './components/ToastList.vue';
import { store } from './store.js';

const route = useRoute();
const ready = computed(() => route.matched.length > 0);
</script>

<template>
  <template v-if="ready">
    <RouterView v-if="route.meta.public" />
    <AppShell v-else-if="store.user" />
  </template>
  <ToastList />
</template>
