<script setup>
import { computed, ref } from 'vue';
import { formatDateTime } from '../format.js';
import { call, isArchive, playerById, refresh, sideOf, store, toast } from '../store.js';

const props = defineProps({ point: { type: Object, required: true } });

const busy = ref(false);
const arguing = ref(false);
const argument = ref('');

const winner = computed(() => playerById(props.point.winnerId)?.displayName ?? 'Someone');
const loser = computed(() => playerById(props.point.loserId)?.displayName ?? 'Someone');
const color = computed(() => (sideOf(props.point.winnerId) === 0 ? 'purple' : 'cyan'));

const buttons = computed(() => (props.point.status === 'pending'
  ? { approve: ['ACCEPT DEFEAT', ''], dispute: ['DISPUTE', 'ghost'], reject: ['REJECT', 'danger'], withdraw: ['WITHDRAW CLAIM', 'ghost'] }
  : { approve: ['DROP DISPUTE', 'ghost'], reject: ['BACK DOWN', 'ghost'] }));

const hint = computed(() => {
  if (isArchive.value) return '';
  const mine = props.point.winnerId === store.user.id;
  if (props.point.status === 'disputed') return props.point.actions.length ? 'Whoever gives in first, loses.' : 'Negotiations are ongoing. Bring popcorn.';
  if (mine) return `Waiting for ${loser.value} to face the truth.`;
  return props.point.actions.length ? '' : `Waiting for ${loser.value}. Bring popcorn.`;
});

const messages = {
  approve: 'Defeat accepted. Growth is painful.',
  reject: 'Claim rejected. Reality has been corrected.',
  withdraw: 'Claim withdrawn. We saw nothing.',
  dispute: 'Dispute filed. HR has been notified.'
};

async function act(action) {
  if (action === 'dispute' && !arguing.value) {
    arguing.value = true;
    return;
  }
  busy.value = true;
  try {
    await call('POST', `/points/${props.point.id}/${action}`, action === 'dispute' ? { argument: argument.value } : {});
    arguing.value = false;
    toast(messages[action]);
  } catch (error) {
    toast(error.message, { kind: 'error' });
  }
  await refresh().catch(() => {});
  busy.value = false;
}

const vFocus = { mounted: (element) => element.focus() };
</script>

<template>
  <article class="card claim">
    <header>
      <h3 class="break"><span :class="color">{{ winner }}</span> claims to be right.</h3>
      <span class="tag" :class="point.status === 'disputed' ? 'red' : 'amber'">{{ point.status.toUpperCase() }}</span>
    </header>
    <blockquote class="break">{{ point.reason }}</blockquote>
    <blockquote v-if="point.dispute" class="break objection"><span class="muted small">{{ loser }} objects:</span><br>{{ point.dispute }}</blockquote>
    <p class="muted small"><time :datetime="point.createdAt">{{ formatDateTime(point.createdAt) }}</time><template v-if="hint"> · {{ hint }}</template></p>

    <form v-if="arguing" class="stack" @submit.prevent="act('dispute')">
      <div>
        <label :for="`argument-${point.id}`">YOUR COUNTERARGUMENT</label>
        <textarea :id="`argument-${point.id}`" v-model="argument" v-focus maxlength="500" required placeholder="Technically..." />
      </div>
      <div class="button-row">
        <button class="button compact" :disabled="busy || !argument.trim()">FILE DISPUTE</button>
        <button type="button" class="button ghost compact" @click="arguing = false">NEVER MIND</button>
      </div>
    </form>
    <div v-else-if="point.actions.length" class="button-row">
      <button v-for="action in point.actions" :key="action" class="button compact" :class="buttons[action][1]" :disabled="busy" @click="act(action)">
        {{ buttons[action][0] }}
      </button>
    </div>
  </article>
</template>

<style scoped>
.claim { display: grid; gap: 10px; }
header { display: flex; gap: 10px; align-items: start; justify-content: space-between; }
h3 { font-size: 16px; font-weight: 600; }
blockquote { border-left: 2px solid var(--field-border); padding-left: 12px; font-size: 15px; white-space: pre-line; }
.objection { border-color: #7c3549; }
</style>
