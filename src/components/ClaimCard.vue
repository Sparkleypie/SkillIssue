<script setup>
import { Timer } from '@lucide/vue';
import { computed, ref } from 'vue';
import CaseFile from './CaseFile.vue';
import { formatDateTime, isBareRejection, openTag } from '../format.js';
import { call, isArchive, nameOf, refresh, store, toast, toneOf } from '../store.js';

const props = defineProps({ point: { type: Object, required: true } });

const busy = ref(false);
const writing = ref(''); // the action that needs words first: 'dispute' | 'answer' | 'vote'
const words = ref('');

const winner = computed(() => nameOf(props.point.winnerId));
const loser = computed(() => nameOf(props.point.loserId));
const can = (action) => props.point.actions.includes(action);
const bare = computed(() => isBareRejection(props.point));
const myTurn = computed(() => props.point.turnId === store.user.id && !props.point.juryAt);

const buttons = computed(() => (props.point.status === 'pending'
  ? { approve: ['ACCEPT DEFEAT', ''], dispute: ['DISPUTE', 'ghost'], reject: ['REJECT', 'danger'], withdraw: ['WITHDRAW CLAIM', 'ghost'] }
  : {
    answer: [bare.value ? 'FIGHT IT' : 'ANSWER', ''], vote: ['GIVE YOUR VERDICT', ''], summon: ['ASK FOR A SECOND OPINION', 'ghost'],
    approve: ['ACCEPT DEFEAT', 'danger'], reject: [bare.value ? 'LET IT GO' : 'BACK DOWN', 'danger']
  }));

const hint = computed(() => {
  const { point } = props;
  if (isArchive.value) return '';
  const mine = point.winnerId === store.user.id;
  const involved = mine || point.loserId === store.user.id;
  if (point.status === 'pending') {
    if (mine) return `Waiting for ${loser.value} to face the truth.`;
    return can('approve') ? '' : `Waiting for ${loser.value}. Bring popcorn.`;
  }
  if (point.juryAt) {
    if (can('vote')) return point.votesNeeded === 1 ? 'Your verdict decides this. No pressure.' : 'The first side with two verdicts wins.';
    return point.votesNeeded === 1 ? 'The next verdict decides this.' : 'The first side with two verdicts wins.';
  }
  if (!involved) return 'Negotiations are ongoing. Bring popcorn.';
  if (bare.value) return mine ? `${loser.value} says no. Is that the end of it?` : `Waiting for ${winner.value} to fight it or let it go.`;
  const turn = can('answer') ? 'Your turn.' : `Waiting for ${mine ? loser.value : winner.value} to answer.`;
  if (can('summon')) return turn;
  return `${turn} ${point.timeout === 'jury' ? `You can ask for a second opinion once ${winner.value} has answered.` : 'A second opinion needs a third player.'}`;
});

const deadline = computed(() => {
  const { turnId, dueAt, timeout, votesNeeded } = props.point;
  if (isArchive.value || !turnId) return '';
  if (!dueAt) return `The clock starts once ${nameOf(turnId)} has signed in.`;
  const due = formatDateTime(dueAt);
  if (timeout === 'verdict') return votesNeeded > 1 ? `After ${due}, the side with the most verdicts wins.` : '';
  const loses = myTurn.value ? 'you lose this one' : `${nameOf(turnId)} loses this one`;
  const consequence = bare.value ? 'the rejection stands' : timeout === 'jury' ? 'the other players decide' : loses;
  return myTurn.value ? `Respond before ${due}, or ${consequence}.` : `If ${nameOf(turnId)} stays silent until ${due}, ${consequence}.`;
});

const forms = {
  dispute: { label: 'YOUR COUNTERARGUMENT', placeholder: 'Technically...', send: 'FILE DISPUTE' },
  answer: { label: 'YOUR ANSWER', placeholder: 'As I already explained...', send: 'SEND ANSWER' }
};
const messages = {
  approve: 'Defeat accepted. Growth is painful.',
  reject: 'Settled. Reality has been corrected.',
  withdraw: 'Claim withdrawn. We saw nothing.',
  dispute: 'Dispute filed. HR has been notified.',
  answer: 'Answer sent. Your move, opponent.',
  summon: 'The others have been called in to judge you both.',
  vote: 'Verdict recorded. You just made an enemy.'
};

function press(action) {
  if (['dispute', 'answer', 'vote'].includes(action)) writing.value = action;
  else act(action);
}

async function act(action, body = {}) {
  busy.value = true;
  const rejecting = props.point.status === 'pending';
  try {
    await call('POST', `/points/${props.point.id}/${action}`, body);
    writing.value = '';
    words.value = '';
    toast(action === 'reject' && rejecting ? 'Rejected. Now they can fight it or let it go.' : messages[action]);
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
      <h3 class="break"><span :class="toneOf(point.winnerId)">{{ winner }}</span> claims <span :class="toneOf(point.loserId)">{{ loser }}</span> was wrong.</h3>
      <span class="tag" :class="point.status === 'disputed' ? 'red' : 'amber'">{{ openTag(point) }}</span>
    </header>
    <blockquote class="break">{{ point.reason }}</blockquote>
    <CaseFile :point="point" />
    <p class="muted small"><time :datetime="point.createdAt">{{ formatDateTime(point.createdAt) }}</time><template v-if="hint"> · {{ hint }}</template></p>
    <p v-if="deadline" class="small deadline" :class="myTurn ? 'mine' : 'muted'"><Timer :size="14" />{{ deadline }}</p>

    <form v-if="writing === 'vote' && can('vote')" class="stack" @submit.prevent>
      <div>
        <label :for="`words-${point.id}`">WHY? (OPTIONAL)</label>
        <textarea :id="`words-${point.id}`" v-model="words" v-focus maxlength="300" placeholder="After careful consideration..." />
      </div>
      <p class="muted small">Everyone can see your verdict, and you cannot change it.</p>
      <div class="button-row">
        <button v-for="id in [point.winnerId, point.loserId]" :key="id" type="button" class="button compact break" :disabled="busy" @click="act('vote', { sideId: id, remark: words })">{{ nameOf(id).toUpperCase() }} IS RIGHT</button>
        <button type="button" class="button ghost compact" @click="writing = ''">NEVER MIND</button>
      </div>
    </form>
    <form v-else-if="forms[writing] && can(writing)" class="stack" @submit.prevent="act(writing, { argument: words })">
      <div>
        <label :for="`words-${point.id}`">{{ forms[writing].label }}</label>
        <textarea :id="`words-${point.id}`" v-model="words" v-focus maxlength="500" required :placeholder="forms[writing].placeholder" />
      </div>
      <div class="button-row">
        <button class="button compact" :disabled="busy || !words.trim()">{{ forms[writing].send }}</button>
        <button type="button" class="button ghost compact" @click="writing = ''">NEVER MIND</button>
      </div>
    </form>
    <div v-else-if="point.actions.length" class="button-row">
      <button v-for="action in point.actions" :key="action" class="button compact" :class="buttons[action][1]" :disabled="busy" @click="press(action)">
        {{ buttons[action][0] }}
      </button>
    </div>
  </article>
</template>

<style scoped>
.claim { display: grid; gap: 12px; }
header { display: flex; gap: 10px; align-items: start; justify-content: space-between; }
h3 { font-size: 16px; font-weight: 600; min-width: 0; }
.deadline { display: flex; gap: 6px; align-items: start; }
.deadline svg { margin-top: 2px; }
.mine { color: var(--amber); }
blockquote { border-left: 2px solid var(--field-border); padding-left: 12px; font-size: 15px; white-space: pre-line; }
</style>
