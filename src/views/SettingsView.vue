<script setup>
import { Bell, BellOff, LogOut, ShieldUser } from '@lucide/vue';
import { reactive, ref } from 'vue';
import { disablePush, enablePush, pushState, syncPush } from '../push.js';
import { call, isPlayer, logout, refresh, store, toast } from '../store.js';

const profile = reactive({ displayName: store.user.displayName, title: store.user.title });
const profileError = ref('');
const password = reactive({ current: '', next: '' });
const passwordError = ref('');
const pushError = ref('');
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
  // That included the notifications of this device. If this fails, the next visit tries again.
  await syncPush().catch(() => {});
});

const isApple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);
const pushObstacle = !window.isSecureContext ? 'Notifications only work when this site is opened over HTTPS.'
  : isApple ? 'On an iPhone or iPad, first add the app to your Home Screen as described below. Then open it from there and come back here.'
    : 'This browser does not support notifications.';

const turnOn = () => run(pushError, async () => {
  if (await enablePush()) toast('Notifications are on. Ignorance is no longer an excuse.');
});
const turnOff = () => run(pushError, async () => {
  await disablePush();
  toast('Notifications are off. You can still be wrong in silence.');
});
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
    <h2 class="section-title">NOTIFICATIONS</h2>
    <div class="stack">
      <p v-if="pushState === 'unsupported'" class="muted">{{ pushObstacle }}</p>
      <p v-else-if="pushState === 'blocked'" class="muted">Notifications are blocked. Allow them for this app in the settings of your browser or phone, then reopen it.</p>
      <template v-else>
        <p class="muted">Know right away when your opponent claims a point, admits defeat or fights back. This is set per device.</p>
        <p v-if="!isPlayer" class="muted">You are a spectator, so you will not get any until you are a contender.</p>
        <p class="error" role="alert">{{ pushError }}</p>
        <button v-if="pushState === 'on'" class="button ghost" :disabled="busy" @click="turnOff"><BellOff :size="18" />TURN OFF NOTIFICATIONS</button>
        <button v-else class="button" :disabled="busy" @click="turnOn"><Bell :size="18" />TURN ON NOTIFICATIONS</button>
      </template>
    </div>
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
