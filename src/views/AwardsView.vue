<script setup>
import { BrainCircuit, Bug, Cpu, Droplet, FileWarning, Rocket, ServerCrash, Skull, TriangleAlert, VenetianMask, Wrench } from '@lucide/vue';
import { formatDate } from '../format.js';
import { nameOf, store, toneOf } from '../store.js';

const icons = {
  'first-blood': Droplet, 'know-it-all': BrainCircuit, 'technical-supremacy': Cpu, 'trust-me': Wrench,
  'unreliable-source': TriangleAlert, 'ego-exe': ServerCrash, 'skill-issue': Bug, gaslighter: VenetianMask,
  'delusional-engineer': Rocket, 'hr-incident': FileWarning
};
const progressOf = (player, id) => player.achievements.find((entry) => entry.id === id);
</script>

<template>
  <section>
    <h1 class="section-title">ACHIEVEMENTS</h1>
    <ul class="stack">
      <li v-for="award in store.game.achievements" :key="award.id" class="card award">
        <component :is="icons[award.id]" :size="24" />
        <div class="info">
          <h2>{{ award.name }}</h2>
          <p class="muted">{{ award.rule }}</p>
          <ul class="progress">
            <li v-for="player in store.game.players" :key="player.id" class="tag break" :class="progressOf(player, award.id).unlockedAt ? ['earned', toneOf(player.id)] : ''">
              {{ player.displayName }}:
              {{ progressOf(player, award.id).unlockedAt ? formatDate(progressOf(player, award.id).unlockedAt) : `${progressOf(player, award.id).progress}/${award.goal}` }}
            </li>
          </ul>
        </div>
      </li>
    </ul>
  </section>

  <hr>
  <section>
    <h2 class="section-title">HALL OF SHAME</h2>
    <ol v-if="store.game.hallOfShame.length">
      <li v-for="(defeat, index) in store.game.hallOfShame" :key="defeat.pointId" class="defeat">
        <span class="rank">{{ index + 1 }}</span>
        <div class="info">
          <p class="break"><strong :class="toneOf(defeat.loserId)">{{ nameOf(defeat.loserId) }}</strong> <span class="muted">against {{ nameOf(defeat.winnerId) }}</span></p>
          <p class="break">{{ defeat.reason }}</p>
          <p class="muted small">{{ defeat.verdict }} {{ formatDate(defeat.at) }}</p>
        </div>
      </li>
    </ol>
    <div v-else class="empty"><Skull :size="24" />Nobody has embarrassed themselves. Yet.</div>
  </section>
</template>

<style scoped>
.stack { gap: 10px; }
.award, .defeat { display: grid; grid-template-columns: auto 1fr; gap: 14px; }
.award > svg { color: var(--purple); margin-top: 2px; }
.info { min-width: 0; }
h2 { font-size: 15px; font-weight: 600; }
.progress { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.progress .tag { white-space: normal; border-radius: 12px; }
.progress .earned { border-color: color-mix(in srgb, currentColor 50%, var(--bg)); }
.defeat { padding: 12px 0; border-bottom: 1px solid var(--line); }
.rank { font-size: 24px; font-weight: 600; color: var(--red); line-height: 1.2; min-width: 20px; }
</style>
