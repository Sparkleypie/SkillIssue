<script setup>
import { LogOut, ShieldUser } from '@lucide/vue';
import { reactive, ref } from 'vue';
import { api } from '../api.js';
import { call, refresh, signedOut, store, toast } from '../store.js';

const profile = reactive({ displayName: store.user.displayName, title: store.user.title });
const profileError = ref('');
const password = reactive({ current: '', next: '' });
const passwordError = ref('');
const busy = ref(false);

async function run(error, action) {
  busy.value = true;
  error.value = '';
  try {
    await action();
  } catch (failure) {
    error.value = failure.message;
  }
  busy.value = false;
}

const saveProfile = () => run(profileError, async () => {
  await call('PATCH', '/me', profile);
  await refresh();
  toast('Identity updated. The ego remains the same.');
});

const savePassword = () => run(passwordError, async () => {
  await call('POST', '/me/password', { currentPassword: password.current, newPassword: password.next });
  Object.assign(password, { current: '', next: '' });
  toast('Access code changed. Your other devices have been signed out.');
});

async function logout() {
  try {
    await api('POST', '/logout');
    signedOut();
  } catch (error) {
    toast(error.message, { kind: 'error' });
  }
}
</script>

<template>
  <section class="card welcome">
    <h1>WELCOME, OPERATOR</h1>
    <p class="muted break">{{ store.user.displayName }} (@{{ store.user.username }})</p>
    <p class="muted">Your opinion is subject to verification.</p>
    <RouterLink v-if="store.user.isAdmin" to="/admin" class="button block"><ShieldUser :size="18" />ADMIN PANEL</RouterLink>
    <button class="button ghost block" @click="logout"><LogOut :size="18" />DISCONNECT</button>
  </section>

  <hr>
  <section>
    <h2 class="section-title">IDENTITY</h2>
    <form class="stack" @submit.prevent="saveProfile">
      <div>
        <label for="display-name">DISPLAY NAME</label>
        <input id="display-name" v-model="profile.displayName" maxlength="24" required>
      </div>
      <div>
        <label for="title">TITLE</label>
        <input id="title" v-model="profile.title" maxlength="40" placeholder="The Dark Debugger">
      </div>
      <p class="error" role="alert">{{ profileError }}</p>
      <button class="button" :disabled="busy">SAVE IDENTITY</button>
    </form>
  </section>

  <hr>
  <section>
    <h2 class="section-title">ACCESS CODE</h2>
    <form class="stack" @submit.prevent="savePassword">
      <input type="text" :value="store.user.username" autocomplete="username" class="sr-only" tabindex="-1" aria-hidden="true" readonly>
      <div>
        <label for="current-password">CURRENT ACCESS CODE</label>
        <input id="current-password" v-model="password.current" type="password" autocomplete="current-password" required>
      </div>
      <div>
        <label for="new-password">NEW ACCESS CODE</label>
        <input id="new-password" v-model="password.next" type="password" autocomplete="new-password" minlength="8" required>
      </div>
      <p class="error" role="alert">{{ passwordError }}</p>
      <button class="button" :disabled="busy">CHANGE ACCESS CODE</button>
    </form>
  </section>

  <hr>
  <section>
    <h2 class="section-title">INSTALL ON YOUR PHONE</h2>
    <p class="muted">iPhone: open this page in Safari, tap Share, then Add to Home Screen.</p>
    <p class="muted">Android: open this page in Chrome, tap the menu, then Add to Home screen.</p>
  </section>
  <p class="muted center small version">SKILL ISSUE {{ store.version }}</p>
</template>

<style scoped>
.welcome { display: grid; gap: 12px; text-align: center; padding: 24px; border-color: #55406e; }
h1 { font-size: 16px; letter-spacing: 2px; color: var(--purple); }
.version { margin-top: 28px; }
</style>
