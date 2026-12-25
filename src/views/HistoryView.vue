<script setup>
import { FolderOpen } from '@lucide/vue';
import { computed, ref } from 'vue';
import EvidenceItem from '../components/EvidenceItem.vue';
import { formatMonth } from '../format.js';
import { nameOf, store, toneOf } from '../store.js';

const players = computed(() => store.game.players);
const streak = (p) => (p.winStreak ? `${p.winStreak} won` : p.losingStreak ? `${p.losingStreak} lost` : '-');

const rows = [
  ['Points', (p) => p.score],
  ['Defeats', (p) => p.losses],
  ['Win rate', (p) => (p.winRate === null ? '-' : `${p.winRate}%`)],
  ['Current streak', streak],
  ['Longest winning streak', (p) => p.longestWinStreak],
  ['Longest losing streak', (p) => p.longestLosingStreak],
  ['Biggest lead', (p) => p.biggestLead],
  ['Claims approved', (p) => p.claimsApproved],
  ['Claims rejected', (p) => p.claimsRejected],
  ['Confessions', (p) => p.confessions],
  ['Disputes filed', (p) => p.disputesFiled],
  ['Disputes won', (p) => p.disputesWon],
  ['Second opinions given', (p) => p.verdictsGiven]
];

const months = computed(() => store.game.months.map(({ month, scores }) => {
  const ranked = players.value.map(({ id }) => ({ id, score: scores[id] ?? 0 })).filter(({ score }) => score).sort((a, b) => b.score - a.score);
  return { month, ranked, champion: ranked[0].score === ranked[1]?.score ? null : ranked[0].id };
}));

const who = ref(null);
const evidence = computed(() => store.game.points.filter((point) =>
  who.value === null || [point.winnerId, point.loserId, ...point.votes.map((vote) => vote.userId)].includes(who.value)));
</script>

<template>
  <section>
    <h1 class="section-title">STATISTICS</h1>
    <p v-if="players.length > 2" class="muted legend swipe">Swipe sideways to see everyone.</p>
    <div class="scroll" tabindex="0" role="region" aria-label="Statistics per player">
      <table>
        <thead>
          <tr>
            <th scope="col"><span class="sr-only">Statistic</span></th>
            <th v-for="player in players" :key="player.id" scope="col" class="name" :class="toneOf(player.id)" :title="player.displayName">{{ player.displayName }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="[label, value] in rows" :key="label">
            <th scope="row">{{ label }}</th>
            <td v-for="player in players" :key="player.id">{{ value(player) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>

  <section v-if="players.length > 2">
    <hr>
    <h2 class="section-title">WHO BEATS WHOM</h2>
    <p class="muted legend">Read a row from left to right: how often that player beat each of the others.</p>
    <div class="scroll" tabindex="0" role="region" aria-label="Points between each pair of players">
      <table>
        <thead>
          <tr>
            <th scope="col"><span class="sr-only">Winner</span></th>
            <th v-for="player in players" :key="player.id" scope="col" class="name" :class="toneOf(player.id)" :title="player.displayName">{{ player.displayName }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="player in players" :key="player.id">
            <th scope="row" class="break"><span :class="toneOf(player.id)">{{ player.displayName }}</span></th>
            <td v-for="other in players" :key="other.id" :class="{ muted: !player.beaten[other.id] }">{{ other.id === player.id ? '' : player.beaten[other.id] ?? 0 }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>

  <section v-if="months.length">
    <hr>
    <h2 class="section-title">MONTHLY CHAMPIONS</h2>
    <ul>
      <li v-for="entry in months" :key="entry.month" class="month">
        <span>{{ formatMonth(entry.month) }}</span>
        <strong class="break" :class="entry.champion && toneOf(entry.champion)">{{ entry.champion ? nameOf(entry.champion) : 'Nobody' }}</strong>
        <span class="muted small break scores"><template v-for="({ id, score }, index) in entry.ranked" :key="id">{{ index ? ', ' : '' }}<span :class="toneOf(id)">{{ nameOf(id) }} {{ score }}</span></template></span>
      </li>
    </ul>
  </section>

  <hr>
  <section>
    <h2 class="section-label">EVIDENCE ARCHIVE</h2>
    <template v-if="store.game.points.length">
      <label for="who">SHOW</label>
      <select id="who" v-model="who">
        <option :value="null">Everyone</option>
        <option v-for="player in players" :key="player.id" :value="player.id">Everything with {{ player.displayName }}</option>
      </select>
    </template>
    <ul v-if="evidence.length" class="evidence"><EvidenceItem v-for="point in evidence" :key="point.id" :point="point" /></ul>
    <div v-else class="empty"><FolderOpen :size="24" />No casualties reported.</div>
  </section>
  <p class="muted center small motto">Friendship is temporary. Evidence is permanent.</p>
</template>

<style scoped>
.scroll { overflow-x: auto; }
table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 14px; }
th, td { min-width: 72px; padding: 9px 6px; border-bottom: 1px solid var(--line); text-align: right; font-weight: 400; font-variant-numeric: tabular-nums; }
/* The labels stay in view while the players scroll by. */
th:first-child { position: sticky; left: 0; width: 124px; min-width: 124px; background: var(--bg); text-align: left; color: var(--muted); }
thead th { font-weight: 600; text-transform: uppercase; }
.name { max-width: 130px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (min-width: 640px) { .swipe { display: none; } }
.legend { margin: -8px 0 8px; }
.month { display: grid; grid-template-columns: 1fr auto; gap: 2px 12px; padding: 9px 4px; border-bottom: 1px solid var(--line); font-size: 14px; }
.month strong { text-align: right; font-weight: 600; }
.scores { grid-column: 1 / -1; }
.evidence { margin-top: 8px; }
.motto { margin-top: 24px; }
</style>
