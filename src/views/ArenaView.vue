<script setup>
import { FolderOpen } from '@lucide/vue';
import { computed, ref } from 'vue';
import AdmitDefeatButton from '../components/AdmitDefeatButton.vue';
import ClaimCard from '../components/ClaimCard.vue';
import EvidenceItem from '../components/EvidenceItem.vue';
import PlayerCard from '../components/PlayerCard.vue';
import { call, isArchive, isPlayer, needsMe, refresh, store, toast } from '../store.js';

const reason = ref('');
const busy = ref(false);

const players = computed(() => store.game.players);
const complete = computed(() => players.value.every(Boolean));
const recent = computed(() => store.game.points.slice(0, 5));

const balance = computed(() => {
  const [one, two] = players.value.map((player) => player?.score ?? 0);
  return one + two === 0 ? 50 : (one / (one + two)) * 100;
});

async function report(winner) {
  busy.value = true;
  try {
    const { status } = await call('POST', '/points', { winnerId: winner.id, reason: reason.value });
    reason.value = '';
    if (status === 'pending') toast('Claim submitted. Now your opponent has to swallow their pride.');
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
    <PlayerCard v-for="(player, side) in players" :key="side" :player="player" :side="side" />
  </div>
  <div class="balance" aria-hidden="true"><span :style="{ width: `${balance}%` }" /></div>
  <p class="muted center break" aria-live="polite">{{ store.game.summary }}</p>
  <hr>

  <template v-if="needsMe.length">
    <h2 class="section-title">YOUR VERDICT IS REQUIRED</h2>
    <div class="stack"><ClaimCard v-for="point in needsMe" :key="point.id" :point="point" /></div>
    <hr>
  </template>

  <template v-if="!isArchive">
    <section v-if="complete && isPlayer">
      <h2 class="section-title">REPORT AN INCIDENT</h2>
      <label class="sr-only" for="reason">What happened this time?</label>
      <textarea id="reason" v-model="reason" rows="2" maxlength="500" placeholder="Describe the intellectual damage..." />
      <div class="actions">
        <template v-for="(player, side) in players" :key="player.id">
          <button v-if="player.id === store.user.id" type="button" class="button" :class="{ cyan: side === 1 }" :disabled="busy" @click="report(player)">
            <span class="break">+1 {{ player.displayName.toUpperCase() }}<small>Needs approval</small></span>
          </button>
          <AdmitDefeatButton v-else :rival="player.displayName" :color="side === 1 ? 'cyan' : 'purple'" :disabled="busy" @admit="report(player)" />
        </template>
      </div>
    </section>
    <section v-else-if="complete" class="card center muted">SPECTATOR MODE. You may watch, judge and eat popcorn.</section>
    <section v-else class="card center stack">
      <p class="muted">The arena needs two contenders before anyone can be wrong.</p>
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
.balance { height: 2px; margin: 16px 0; background: var(--cyan); }
.balance span { display: block; height: 100%; background: var(--purple); transition: width .6s; }
.actions { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 16px; }
.actions .button { min-height: 56px; min-width: 0; }
.actions small { display: block; font-size: 11px; font-weight: 500; letter-spacing: 0; opacity: .85; }
</style>
