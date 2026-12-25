<script setup>
import { FolderOpen } from '@lucide/vue';
import { computed, ref } from 'vue';
import AdmitDefeatButton from '../components/AdmitDefeatButton.vue';
import ClaimCard from '../components/ClaimCard.vue';
import EvidenceItem from '../components/EvidenceItem.vue';
import PlayerCard from '../components/PlayerCard.vue';
import { twoDigits } from '../format.js';
import { call, isArchive, needsMe, refresh, store, toast, toneOf } from '../store.js';

const reason = ref('');
const picked = ref(null);
const busy = ref(false);

const ranking = computed(() => [...store.game.players].sort((a, b) => a.rank - b.rank || a.id - b.id));
const scoring = computed(() => ranking.value.filter((player) => player.score > 0));
const rivals = computed(() => store.game.players.filter((player) => player.isActive && player.id !== store.user.id));
const rival = computed(() => (rivals.value.length === 1 ? rivals.value[0] : rivals.value.find((player) => player.id === picked.value)));
const recent = computed(() => store.game.points.slice(0, 5));

async function report(winner, loser) {
  busy.value = true;
  try {
    const { status } = await call('POST', '/points', { winnerId: winner.id, loserId: loser.id, reason: reason.value });
    reason.value = '';
    picked.value = null;
    if (status === 'pending') toast(`Claim submitted. Now ${loser.displayName} has to swallow their pride.`);
    else toast(`${winner.displayName} was right. Your ego has suffered damage.`);
  } catch (error) {
    toast(error.message, { kind: 'error' });
  }
  await refresh().catch(() => {});
  busy.value = false;
}
</script>

<template>
  <h1>THE ARENA</h1>
  <div class="players">
    <PlayerCard v-for="player in ranking.slice(0, 2)" :key="player.id" :player="player" />
  </div>
  <ol v-if="ranking.length > 2" class="ranking" start="3">
    <li v-for="player in ranking.slice(2)" :key="player.id">
      <span class="muted rank">{{ player.rank }}</span>
      <div class="who">
        <strong class="break" :class="toneOf(player.id)">{{ player.displayName }}</strong>
        <span class="muted small break">{{ player.salty ? 'Unreliable Source' : player.title }}</span>
      </div>
      <span v-if="!player.isActive" class="tag">LEFT</span>
      <span v-else-if="player.salty" class="tag amber">SALTY MODE</span>
      <span class="points" :class="toneOf(player.id)">{{ twoDigits(player.score) }}</span>
    </li>
  </ol>
  <div class="balance" aria-hidden="true"><span v-for="player in scoring" :key="player.id" :class="toneOf(player.id)" :style="{ flexGrow: player.score }" /></div>
  <p class="muted center break" aria-live="polite">{{ store.game.summary }}</p>
  <hr>

  <template v-if="needsMe.length">
    <h2 class="section-title">YOUR RESPONSE IS REQUIRED</h2>
    <div class="stack"><ClaimCard v-for="point in needsMe.slice(0, 2)" :key="point.id" :point="point" /></div>
    <p v-if="needsMe.length > 2" class="center more"><RouterLink to="/disputes" class="muted">{{ needsMe.length - 2 }} more waiting for you in Disputes</RouterLink></p>
    <hr>
  </template>

  <template v-if="!isArchive">
    <section v-if="rivals.length">
      <h2 class="section-title">REPORT AN INCIDENT</h2>
      <div class="stack">
        <div v-if="rivals.length > 1">
          <label for="rival">YOU VERSUS</label>
          <select id="rival" v-model="picked">
            <option :value="null" disabled>Pick your opponent</option>
            <option v-for="player in rivals" :key="player.id" :value="player.id">{{ player.displayName }}</option>
          </select>
        </div>
        <div>
          <label for="reason">WHAT HAPPENED THIS TIME?</label>
          <textarea id="reason" v-model="reason" rows="2" maxlength="500" placeholder="Describe the intellectual damage..." />
        </div>
      </div>
      <div class="actions">
        <button type="button" class="button" :disabled="busy || !rival" @click="report(store.user, rival)">
          <span class="break">I WAS RIGHT<small class="break">{{ rival ? `+1 you, if ${rival.displayName} agrees` : 'Pick your opponent first' }}</small></span>
        </button>
        <AdmitDefeatButton :rival="rival?.displayName ?? ''" :disabled="busy || !rival" @admit="report(rival, store.user)" />
      </div>
    </section>
    <section v-else class="card center stack">
      <p class="muted">The arena needs at least two players before anyone can be wrong.</p>
      <RouterLink v-if="store.user.isAdmin" to="/admin" class="button">RECRUIT AN OPPONENT</RouterLink>
    </section>
    <hr>
  </template>

  <section>
    <h2 class="section-label">EVIDENCE ARCHIVE</h2>
    <ul v-if="recent.length"><EvidenceItem v-for="point in recent" :key="point.id" :point="point" /></ul>
    <div v-else class="empty"><FolderOpen :size="24" />No casualties reported.</div>
    <p v-if="store.game.points.length > recent.length" class="center"><RouterLink to="/history" class="muted">View all evidence</RouterLink></p>
  </section>
</template>

<style scoped>
h1 { font-size: 20px; font-weight: 600; text-align: center; margin-bottom: 12px; }
.players { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.more { margin-top: 12px; }
.ranking { margin-top: 8px; }
.ranking li { display: flex; align-items: center; gap: 12px; padding: 10px 6px; border-bottom: 1px solid var(--line); }
.rank { min-width: 18px; text-align: right; font-variant-numeric: tabular-nums; }
.who { flex: 1; min-width: 0; display: grid; }
.who strong { font-weight: 600; }
.points { font-size: 22px; font-weight: 600; font-variant-numeric: tabular-nums; }
.balance { display: flex; gap: 2px; height: 3px; margin: 16px 0; background: var(--line); }
.balance span { flex: 0 1 0; background: currentColor; transition: flex-grow .6s; }
.actions { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 16px; }
.actions .button { min-height: 56px; min-width: 0; }
.actions small { display: block; font-size: 11px; font-weight: 500; letter-spacing: 0; opacity: .85; }
</style>
