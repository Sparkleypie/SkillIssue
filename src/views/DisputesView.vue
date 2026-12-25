<script setup>
import { Swords } from '@lucide/vue';
import { computed } from 'vue';
import ClaimCard from '../components/ClaimCard.vue';
import EvidenceItem from '../components/EvidenceItem.vue';
import { needsMe, store } from '../store.js';

// What waits for you is shown once, at the top.
const byStatus = (status) => store.game.points.filter((point) => point.status === status && !needsMe.value.includes(point));
const pending = computed(() => byStatus('pending'));
const disputed = computed(() => byStatus('disputed'));
const closed = computed(() => store.game.points.filter((point) => (point.disputedAt || point.juryAt || point.byClock) && point.status !== 'disputed'));
</script>

<template>
  <h1 class="section-title">DISPUTES</h1>
  <p class="muted intro">Both sides take turns, and every turn lasts three days at most. Either one can give in, or ask the other players for a second opinion.</p>
  <div v-if="!needsMe.length && !pending.length && !disputed.length" class="empty"><Swords :size="24" />Suspiciously peaceful in here.</div>

  <section v-if="needsMe.length">
    <h2 class="section-label">WAITING FOR YOU</h2>
    <div class="stack"><ClaimCard v-for="point in needsMe" :key="point.id" :point="point" /></div>
  </section>
  <section v-if="pending.length">
    <hr v-if="needsMe.length">
    <h2 class="section-label">AWAITING A RESPONSE</h2>
    <div class="stack"><ClaimCard v-for="point in pending" :key="point.id" :point="point" /></div>
  </section>
  <section v-if="disputed.length">
    <hr v-if="needsMe.length || pending.length">
    <h2 class="section-label">OPEN DISPUTES</h2>
    <div class="stack"><ClaimCard v-for="point in disputed" :key="point.id" :point="point" /></div>
  </section>
  <section v-if="closed.length">
    <hr>
    <h2 class="section-label">CLOSED CASES</h2>
    <ul><EvidenceItem v-for="point in closed" :key="point.id" :point="point" /></ul>
  </section>
</template>

<style scoped>
.intro { margin: -8px 0 18px; }
</style>
