<script setup>
import { Swords } from '@lucide/vue';
import { computed } from 'vue';
import ClaimCard from '../components/ClaimCard.vue';
import EvidenceItem from '../components/EvidenceItem.vue';
import { store } from '../store.js';

const byStatus = (status) => store.game.points.filter((point) => point.status === status);
const pending = computed(() => byStatus('pending'));
const disputed = computed(() => byStatus('disputed'));
const closed = computed(() => store.game.points.filter((point) => point.disputedAt && point.status !== 'disputed'));
</script>

<template>
  <h1 class="section-title">DISPUTES</h1>
  <div v-if="!pending.length && !disputed.length" class="empty"><Swords :size="24" />Suspiciously peaceful in here.</div>

  <section v-if="pending.length">
    <h2 class="section-label">AWAITING VERDICT</h2>
    <div class="stack"><ClaimCard v-for="point in pending" :key="point.id" :point="point" /></div>
  </section>
  <section v-if="disputed.length">
    <hr v-if="pending.length">
    <h2 class="section-label">OPEN DISPUTES</h2>
    <div class="stack"><ClaimCard v-for="point in disputed" :key="point.id" :point="point" /></div>
  </section>
  <section v-if="closed.length">
    <hr>
    <h2 class="section-label">CLOSED CASES</h2>
    <ul><EvidenceItem v-for="point in closed" :key="point.id" :point="point" /></ul>
  </section>
</template>
