<script setup>
import { Archive, Gavel, Swords, ThumbsDown, Trophy } from '@lucide/vue';
import { computed } from 'vue';
import CaseFile from './CaseFile.vue';
import { formatDateTime, openTag } from '../format.js';
import { nameOf, toneOf } from '../store.js';

const props = defineProps({ point: { type: Object, required: true } });

const winner = computed(() => nameOf(props.point.winnerId));
const loser = computed(() => nameOf(props.point.loserId));

const view = computed(() => ({
  approved: { icon: Trophy, title: `${winner.value} was right, ${loser.value} was not.` },
  pending: { icon: Gavel, title: `${winner.value} claims ${loser.value} was wrong.`, tag: 'PENDING', tone: 'amber' },
  disputed: { icon: Swords, title: `${winner.value} and ${loser.value} disagree.`, tag: openTag(props.point), tone: 'red' },
  rejected: { icon: ThumbsDown, title: `${winner.value} was wrong about ${loser.value}.`, tag: 'REJECTED', tone: 'red' },
  withdrawn: { icon: Archive, title: `${winner.value} took it back.`, tag: 'WITHDRAWN' },
  expired: { icon: Archive, title: `${winner.value} and ${loser.value} ran out of season.`, tag: 'EXPIRED' }
})[props.point.status]);

const ending = computed(() => {
  const { point } = props;
  if (point.byJury) {
    const votes = point.votes.filter((vote) => vote.sideId === (point.status === 'approved' ? point.winnerId : point.loserId)).length;
    return `decided by second opinion, ${votes}-${point.votes.length - votes}`;
  }
  if (point.status === 'approved') {
    if (point.createdBy === point.loserId) return `confessed by ${loser.value}`;
    if (point.byClock) return `${loser.value} ran out of time`;
    return point.disputedAt ? `${loser.value} gave in` : `accepted by ${loser.value}`;
  }
  if (point.status === 'rejected') {
    if (!point.dispute && !point.answers.length) return `rejected by ${loser.value}`;
    return point.byClock ? `${winner.value} ran out of time` : `${winner.value} backed down`;
  }
  return '';
});
const hasCaseFile = computed(() => Boolean(props.point.dispute || props.point.answers.length || props.point.juryAt));
</script>

<template>
  <li class="evidence" :class="point.status">
    <component :is="view.icon" :size="18" :class="point.status === 'approved' ? toneOf(point.winnerId) : 'muted'" />
    <div class="body">
      <strong class="break">{{ view.title }}</strong>
      <p class="muted break reason">{{ point.reason }}</p>
      <p class="muted small break">
        <time :datetime="point.createdAt">{{ formatDateTime(point.createdAt) }}</time>
        <template v-if="ending"> · {{ ending }}</template>
      </p>
      <details v-if="hasCaseFile">
        <summary class="small">Read the case file</summary>
        <div class="file"><CaseFile :point="point" /></div>
      </details>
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
summary { width: fit-content; padding: 6px 0; color: var(--purple); cursor: pointer; }
.file { display: grid; gap: 12px; padding: 6px 0; }
</style>
