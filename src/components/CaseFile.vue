<script setup>
import { Scale } from '@lucide/vue';
import { computed } from 'vue';
import { formatDateTime } from '../format.js';
import { nameOf, toneOf } from '../store.js';

// Everything that was said about a claim, in order. Everyone can read it.
const props = defineProps({ point: { type: Object, required: true } });

const messages = computed(() => [
  ...(props.point.dispute === null ? [] : [{ id: 'dispute', userId: props.point.loserId, text: props.point.dispute, createdAt: props.point.disputedAt }]),
  ...props.point.answers
]);
const count = (id) => props.point.votes.filter((vote) => vote.sideId === id).length;
</script>

<template>
  <p v-if="point.juryAt && !point.disputedAt" class="muted small">{{ nameOf(point.loserId) }} stayed silent for three days, so the others were called in.</p>
  <ol v-if="messages.length" class="thread" aria-label="Arguments">
    <li v-for="message in messages" :key="message.id" :class="toneOf(message.userId)">
      <strong class="break">{{ nameOf(message.userId) }}</strong>
      <time class="muted small" :datetime="message.createdAt">{{ formatDateTime(message.createdAt) }}</time>
      <p v-if="message.text" class="break">{{ message.text }}</p>
      <p v-else class="wordless">Rejected it without a word.</p>
    </li>
  </ol>
  <section v-if="point.juryAt" class="jury">
    <h4><Scale :size="16" />SECOND OPINION
      <span class="tally"><b :class="toneOf(point.winnerId)">{{ nameOf(point.winnerId) }} {{ count(point.winnerId) }}</b> - <b :class="toneOf(point.loserId)">{{ count(point.loserId) }} {{ nameOf(point.loserId) }}</b></span>
    </h4>
    <ul v-if="point.votes.length">
      <li v-for="vote in point.votes" :key="vote.userId" class="break">
        <span :class="toneOf(vote.userId)">{{ nameOf(vote.userId) }}</span> sides with <span :class="toneOf(vote.sideId)">{{ nameOf(vote.sideId) }}</span><template v-if="vote.remark">: “{{ vote.remark }}”</template>
      </li>
    </ul>
    <p v-else class="muted">No verdicts yet.</p>
  </section>
</template>

<style scoped>
.thread { display: grid; gap: 10px; }
.thread li { border-left: 2px solid currentColor; padding-left: 12px; }
.thread strong { font-size: 14px; font-weight: 600; margin-right: 8px; }
.thread p { color: #eeeaf7; font-size: 15px; white-space: pre-line; }
.thread .wordless { color: var(--muted); font-style: italic; }
.jury { display: grid; gap: 6px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--field); font-size: 14px; }
h4 { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 0; font-size: 11px; font-weight: 500; letter-spacing: 1.5px; color: var(--muted); }
.tally { margin-left: auto; font-size: 13px; letter-spacing: 0; }
.tally b { font-weight: 600; }
.jury ul { display: grid; gap: 4px; }
</style>
