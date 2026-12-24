<script setup>
import { FolderOpen } from '@lucide/vue';
import { computed } from 'vue';
import EvidenceItem from '../components/EvidenceItem.vue';
import { formatMonth } from '../format.js';
import { store } from '../store.js';

const players = computed(() => store.game.players);
const streak = (p) => (p.winStreak ? `${p.winStreak} won` : p.losingStreak ? `${p.losingStreak} lost` : '-');

const rows = [
  ['Win rate', (p) => (p.winRate === null ? '-' : `${p.winRate}%`)],
  ['Current streak', streak],
  ['Longest winning streak', (p) => p.longestWinStreak],
  ['Longest losing streak', (p) => p.longestLosingStreak],
  ['Biggest lead', (p) => p.biggestLead],
  ['Claims approved', (p) => p.claimsApproved],
  ['Claims rejected', (p) => p.claimsRejected],
  ['Confessions', (p) => p.confessions],
  ['Disputes filed', (p) => p.disputesFiled],
  ['Disputes won', (p) => p.disputesWon]
];

const months = computed(() => store.game.months.map(({ month, scores }) => {
  const [one, two] = players.value.map((player) => scores[player?.id] ?? 0);
  return { month, one, two, champion: one === two ? null : one > two ? 0 : 1 };
}));
</script>

<template>
  <section>
    <h1 class="section-title">STATISTICS</h1>
    <table>
      <thead>
        <tr>
          <th scope="col"><span class="sr-only">Statistic</span></th>
          <th v-for="(player, side) in players" :key="side" scope="col" class="break" :class="side === 0 ? 'purple' : 'cyan'">{{ player?.displayName ?? '-' }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="[label, value] in rows" :key="label">
          <th scope="row">{{ label }}</th>
          <td v-for="(player, side) in players" :key="side">{{ player ? value(player) : '-' }}</td>
        </tr>
      </tbody>
    </table>
  </section>

  <section v-if="months.length">
    <hr>
    <h2 class="section-title">MONTHLY CHAMPIONS</h2>
    <ul>
      <li v-for="entry in months" :key="entry.month" class="month">
        <span>{{ formatMonth(entry.month) }}</span>
        <span class="muted"><span class="purple">{{ entry.one }}</span> - <span class="cyan">{{ entry.two }}</span></span>
        <strong class="break" :class="{ purple: entry.champion === 0, cyan: entry.champion === 1 }">
          {{ entry.champion === null ? 'Nobody' : players[entry.champion].displayName }}
        </strong>
      </li>
    </ul>
  </section>

  <hr>
  <section>
    <h2 class="section-label">EVIDENCE ARCHIVE</h2>
    <ul v-if="store.game.points.length"><EvidenceItem v-for="point in store.game.points" :key="point.id" :point="point" /></ul>
    <div v-else class="empty"><FolderOpen :size="24" />No casualties reported.</div>
  </section>
  <p class="muted center small motto">Friendship is temporary. Evidence is permanent.</p>
</template>

<style scoped>
table { width: 100%; border-collapse: collapse; font-size: 14px; table-layout: fixed; }
th, td { padding: 9px 4px; border-bottom: 1px solid var(--line); text-align: right; font-weight: 400; font-variant-numeric: tabular-nums; }
th:first-child { text-align: left; color: var(--muted); width: 46%; }
thead th { font-weight: 600; text-transform: uppercase; }
.month { display: grid; grid-template-columns: 1.4fr auto 1fr; gap: 12px; padding: 9px 4px; border-bottom: 1px solid var(--line); font-size: 14px; }
.month strong { text-align: right; font-weight: 600; }
.motto { margin-top: 24px; }
</style>
