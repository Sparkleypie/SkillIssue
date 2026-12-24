<script setup>
import { Archive, Gavel, Swords, ThumbsDown, Trophy } from '@lucide/vue';
import { computed } from 'vue';
import { formatDateTime } from '../format.js';
import { playerById, sideOf } from '../store.js';

const props = defineProps({ point: { type: Object, required: true } });

const winner = computed(() => playerById(props.point.winnerId)?.displayName ?? 'Someone');
const loser = computed(() => playerById(props.point.loserId)?.displayName ?? 'Someone');
const color = computed(() => (sideOf(props.point.winnerId) === 0 ? 'purple' : 'cyan'));

const view = computed(() => ({
  approved: { icon: Trophy, title: `${winner.value} was right.` },
  pending: { icon: Gavel, title: `${winner.value} claims to be right.`, tag: 'PENDING', tone: 'amber' },
  disputed: { icon: Swords, title: `${winner.value} and ${loser.value} disagree.`, tag: 'DISPUTED', tone: 'red' },
  rejected: { icon: ThumbsDown, title: `${winner.value} was not right.`, tag: 'REJECTED', tone: 'red' },
  withdrawn: { icon: Archive, title: `${winner.value} took it back.`, tag: 'WITHDRAWN' },
  expired: { icon: Archive, title: `${winner.value} ran out of season.`, tag: 'EXPIRED' }
})[props.point.status]);
</script>

<template>
  <li class="evidence" :class="point.status">
    <component :is="view.icon" :size="18" :class="point.status === 'approved' ? color : 'muted'" />
    <div class="body">
      <strong class="break">{{ view.title }}</strong>
      <p class="muted break reason">{{ point.reason }}</p>
      <p class="muted small">
        <time :datetime="point.createdAt">{{ formatDateTime(point.createdAt) }}</time>
        <template v-if="point.status === 'approved' && point.createdBy === point.loserId"> · confessed by {{ loser }}</template>
      </p>
    </div>
    <span v-if="point.status === 'approved'" class="plus">+1</span>
    <span v-else class="tag" :class="view.tone">{{ view.tag }}</span>
  </li>
</template>

<style scoped>
.evidence { display: grid; grid-template-columns: auto 1fr auto; gap: 12px; align-items: start; padding: 10px 0; }
.evidence > svg { margin-top: 3px; }
.body { min-width: 0; }
strong { font-weight: 600; }
.rejected .reason, .withdrawn .reason, .expired .reason { text-decoration: line-through; }
.plus { color: var(--green); }
</style>
