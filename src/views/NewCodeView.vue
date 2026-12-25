<script setup>
import { KeyRound } from '@lucide/vue';
import { ref } from 'vue';
import AuthShell from '../components/AuthShell.vue';
import { call, logout, signedIn, store, toast } from '../store.js';

const current = ref('');
const next = ref('');
const repeat = ref('');
const error = ref('');
const busy = ref(false);

async function submit() {
  error.value = '';
  if (next.value !== repeat.value) {
    error.value = 'The passwords do not match. Off to a great start.';
    return;
  }
  busy.value = true;
  try {
    await call('POST', '/me/password', { currentPassword: current.value, newPassword: next.value });
    signedIn({ ...store.user, mustChangePassword: false });
    toast('Only you know your access code now. Prepare for emotional damage.', { title: 'ACCESS GRANTED' });
  } catch (failure) {
    error.value = failure.message;
    busy.value = false;
  }
}
</script>

<template>
  <AuthShell label="COMPROMISED CREDENTIALS // ACTION REQUIRED" heading="PICK YOUR OWN CODE" intro="Your admin knows the current one. That is a security incident waiting to happen.">
    <template #icon><KeyRound :size="32" /></template>
    <form @submit.prevent="submit">
      <input type="text" :value="store.user?.username" autocomplete="username" class="sr-only" tabindex="-1" aria-hidden="true" readonly>
      <div>
        <label for="current">ACCESS CODE YOU WERE GIVEN</label>
        <input id="current" v-model="current" type="password" autocomplete="current-password" required>
      </div>
      <div>
        <label for="next">NEW ACCESS CODE</label>
        <input id="next" v-model="next" type="password" placeholder="At least 8 characters" autocomplete="new-password" minlength="8" required>
      </div>
      <div>
        <label for="repeat">REPEAT NEW ACCESS CODE</label>
        <input id="repeat" v-model="repeat" type="password" placeholder="Once more, with confidence" autocomplete="new-password" minlength="8" required>
      </div>
      <button class="button block" :disabled="busy">{{ busy ? 'SECURING...' : 'ENTER THE ARENA' }}</button>
      <button type="button" class="button ghost block" @click="logout">DISCONNECT</button>
      <p class="error center" role="alert">{{ error }}</p>
    </form>
  </AuthShell>
</template>
