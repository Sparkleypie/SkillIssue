<script setup>
import { Crown } from '@lucide/vue';
import { ref } from 'vue';
import { api } from '../api.js';
import AuthShell from '../components/AuthShell.vue';
import { signedIn, toast } from '../store.js';

const username = ref('');
const displayName = ref('');
const password = ref('');
const repeat = ref('');
const error = ref('');
const busy = ref(false);

async function submit() {
  error.value = '';
  if (password.value !== repeat.value) {
    error.value = 'The passwords do not match. Off to a great start.';
    return;
  }
  busy.value = true;
  try {
    const { user } = await api('POST', '/setup', { username: username.value, displayName: displayName.value, password: password.value });
    signedIn(user);
    toast('The arena is yours. Recruit an opponent in the admin panel.', { title: 'SYSTEM INITIALIZED' });
  } catch (failure) {
    error.value = failure.message;
    busy.value = false;
  }
}
</script>

<template>
  <AuthShell label="FIRST BOOT // NO OPERATORS FOUND" heading="CLAIM THE THRONE" intro="Create the administrator account. Only this account can let others in.">
    <template #icon><Crown :size="32" /></template>
    <form @submit.prevent="submit">
      <div>
        <label for="username">OPERATOR ID</label>
        <input id="username" v-model="username" placeholder="Choose a username" autocomplete="username" autocapitalize="none" spellcheck="false" minlength="2" maxlength="32" required>
      </div>
      <div>
        <label for="display-name">DISPLAY NAME</label>
        <input id="display-name" v-model="displayName" placeholder="Shown on the scoreboard" autocomplete="nickname" maxlength="24">
      </div>
      <div>
        <label for="password">ACCESS CODE</label>
        <input id="password" v-model="password" type="password" placeholder="At least 8 characters" autocomplete="new-password" minlength="8" required>
      </div>
      <div>
        <label for="repeat">REPEAT ACCESS CODE</label>
        <input id="repeat" v-model="repeat" type="password" placeholder="Once more, with confidence" autocomplete="new-password" minlength="8" required>
      </div>
      <button class="button block" :disabled="busy">{{ busy ? 'INITIALIZING...' : 'INITIALIZE THE ARENA' }}</button>
      <p class="error center" role="alert">{{ error }}</p>
    </form>
  </AuthShell>
</template>
