<script setup>
import { ArrowLeft, Download, UserPlus } from '@lucide/vue';
import { computed, onMounted, reactive, ref } from 'vue';
import BaseDialog from '../components/BaseDialog.vue';
import { twoDigits } from '../format.js';
import { call, refresh, showSeason, store, toast, toneOf } from '../store.js';

const users = ref(null);
const season = ref(null);
const dialog = ref(null); // { type: 'create' | 'edit' | 'password' | 'delete' | 'season', user }
const form = reactive({});
const error = ref('');
const pageError = ref('');
const busy = ref(false);

const headings = computed(() => ({
  create: 'RECRUIT AN OPERATOR',
  edit: `EDIT ${dialog.value?.user?.displayName}`,
  password: `NEW ACCESS CODE FOR ${dialog.value?.user?.displayName}`,
  delete: `DELETE ${dialog.value?.user?.displayName}?`,
  season: `START SEASON ${twoDigits((season.value?.number ?? 0) + 1)}?`
})[dialog.value?.type]);

async function load() {
  const data = await call('GET', '/admin');
  users.value = data.users;
  season.value = data.season;
}
onMounted(() => load().catch((failure) => { pageError.value = failure.message; }));

function open(type, user = null) {
  for (const key of Object.keys(form)) delete form[key];
  error.value = '';
  if (type === 'create') Object.assign(form, { username: '', displayName: '', title: '', password: '', isAdmin: false });
  if (type === 'edit') Object.assign(form, { displayName: user.displayName, title: user.title, isAdmin: user.isAdmin, isActive: user.isActive });
  if (type === 'password') Object.assign(form, { password: '' });
  dialog.value = { type, user };
}

const requests = {
  create: () => ['POST', '/admin/users', { ...form }, 'Operator recruited. Hand them their access code. They have to replace it when they sign in.'],
  edit: (user) => ['PATCH', `/admin/users/${user.id}`, { ...form }, 'Operator updated.'],
  password: (user) => ['POST', `/admin/users/${user.id}/password`, { ...form }, 'Access code replaced. They have to pick their own when they sign in.'],
  delete: (user) => ['DELETE', `/admin/users/${user.id}`, undefined, 'Operator deleted. It is like they never argued.'],
  season: () => ['POST', '/admin/seasons', { ...form }, 'A new season begins. All egos have been reset.']
};

async function submit() {
  const { type, user } = dialog.value;
  const [method, path, body, message] = requests[type](user);
  busy.value = true;
  error.value = '';
  try {
    await call(method, path, body);
    dialog.value = null;
    toast(message);
    if (type === 'season') await showSeason(null);
    else await refresh();
    await load();
  } catch (failure) {
    if (dialog.value) error.value = failure.message;
    else toast(failure.message, { kind: 'error' });
  }
  busy.value = false;
}

</script>

<template>
  <RouterLink to="/settings" class="back muted"><ArrowLeft :size="16" />Settings</RouterLink>
  <h1>ADMIN PANEL</h1>
  <p class="muted center">Absolute power. Use it irresponsibly.</p>
  <p v-if="pageError" class="error center" role="alert">{{ pageError }}</p>

  <template v-if="users">
    <hr>
    <section>
      <h2 class="section-title">OPERATORS</h2>
      <ul class="stack">
        <li v-for="user in users" :key="user.id" class="card operator" :class="{ inactive: !user.isActive }">
          <div class="head">
            <div class="who">
              <h3 class="break" :class="toneOf(user.id)">{{ user.displayName }}</h3>
              <p class="muted small break">@{{ user.username }}<template v-if="user.title"> · {{ user.title }}</template></p>
            </div>
            <div class="tags">
              <span v-if="user.isAdmin" class="tag amber">ADMIN</span>
              <span v-if="!user.isActive" class="tag red">DEACTIVATED</span>
              <span v-if="user.isActive && user.mustChangePassword" class="tag">NOT SIGNED IN YET</span>
            </div>
          </div>
          <div class="button-row">
            <button class="button ghost compact" @click="open('edit', user)">EDIT</button>
            <template v-if="user.id !== store.user.id">
              <button class="button ghost compact" @click="open('password', user)">RESET ACCESS CODE</button>
              <button class="button danger compact" @click="open('delete', user)">DELETE</button>
            </template>
          </div>
        </li>
      </ul>
      <button class="button block recruit" @click="open('create')"><UserPlus :size="18" />RECRUIT AN OPERATOR</button>
    </section>

    <hr>
    <section>
      <h2 class="section-title">SEASON {{ twoDigits(season.number) }}</h2>
      <p class="muted season-text">A new season resets the scores and titles. Everything from this season stays in the archive.</p>
      <button class="button ghost block" @click="open('season')">START SEASON {{ twoDigits(season.number + 1) }}</button>
    </section>

    <hr>
    <section>
      <h2 class="section-title">BACKUP</h2>
      <p class="muted season-text">One file with the whole game: accounts, scores, arguments and history. Download one now and then, and keep it to yourself.</p>
      <a class="button ghost block" href="/api/admin/backup" download><Download :size="18" />DOWNLOAD BACKUP</a>
    </section>
  </template>

  <BaseDialog v-if="dialog" :key="dialog.type" :heading="headings" @close="dialog = null">
    <form class="stack" @submit.prevent="submit">
      <template v-if="dialog.type === 'create'">
        <div>
          <label for="new-username">OPERATOR ID</label>
          <input id="new-username" v-model="form.username" placeholder="Used to sign in" autocomplete="off" autocapitalize="none" spellcheck="false" minlength="2" maxlength="32" required>
        </div>
      </template>
      <template v-if="dialog.type === 'create' || dialog.type === 'edit'">
        <div>
          <label for="edit-name">DISPLAY NAME</label>
          <input id="edit-name" v-model="form.displayName" placeholder="Shown on the scoreboard" autocomplete="off" maxlength="24" :required="dialog.type === 'edit'">
        </div>
        <div>
          <label for="edit-title">TITLE</label>
          <input id="edit-title" v-model="form.title" placeholder="The Counterargument" autocomplete="off" maxlength="40">
        </div>
      </template>
      <div v-if="dialog.type === 'create' || dialog.type === 'password'">
        <label for="edit-password">ACCESS CODE</label>
        <input id="edit-password" v-model="form.password" type="password" placeholder="At least 8 characters" autocomplete="new-password" minlength="8" required>
      </div>
      <template v-if="(dialog.type === 'create' || dialog.type === 'edit') && dialog.user?.id !== store.user.id">
        <label class="check"><input v-model="form.isAdmin" type="checkbox">Administrator, can manage accounts and seasons</label>
        <label v-if="dialog.type === 'edit'" class="check"><input v-model="form.isActive" type="checkbox">Active, can sign in</label>
      </template>
      <p v-if="dialog.type === 'delete'" class="muted">This cannot be undone. Operators with a history in the arena cannot be deleted, only deactivated.</p>
      <template v-if="dialog.type === 'season'">
        <p class="muted">Season {{ twoDigits(season.number) }} will be closed for good. Open claims and disputes expire without a point. Everyone starts again at zero.</p>
      </template>
      <p class="error" role="alert">{{ error }}</p>
      <button class="button" :class="{ danger: dialog.type === 'delete' }" :disabled="busy">
        {{ { create: 'RECRUIT', edit: 'SAVE', password: 'REPLACE ACCESS CODE', delete: 'DELETE OPERATOR', season: 'START THE NEW SEASON' }[dialog.type] }}
      </button>
    </form>
  </BaseDialog>
</template>

<style scoped>
.back { display: inline-flex; align-items: center; gap: 6px; text-decoration: none; }
.back:hover { color: #fff; }
h1 { font-size: 20px; font-weight: 600; text-align: center; margin: 8px 0 4px; }
.operator { display: grid; gap: 14px; }
.inactive .head { opacity: .6; }
.head { display: flex; gap: 12px; align-items: start; }
.who { flex: 1; min-width: 0; }
h3 { font-size: 16px; font-weight: 600; line-height: 1.3; }
.tags { display: flex; flex-wrap: wrap; gap: 4px; justify-content: end; }
.recruit { margin-top: 16px; }
.season-text { margin-bottom: 14px; }
</style>
