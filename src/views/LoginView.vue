<script setup>
import { ScanFace } from '@lucide/vue';
import { ref } from 'vue';
import { api } from '../api.js';
import AuthShell from '../components/AuthShell.vue';
import { signedIn, toast } from '../store.js';

const username = ref('');
const password = ref('');
const error = ref('');
const busy = ref(false);

async function submit() {
  busy.value = true;
  error.value = '';
  try {
    const { user } = await api('POST', '/login', { username: username.value, password: password.value });
    signedIn(user);
    toast('Authentication successful. Prepare for emotional damage.', { title: 'ACCESS GRANTED' });
  } catch (failure) {
    error.value = failure.message;
    busy.value = false;
  }
}
</script>

<template>
  <AuthShell label="RESTRICTED ACCESS // AUTHORIZED PERSONNEL ONLY" heading="IDENTITY VERIFICATION" intro="Prove you're not the problem.">
    <template #icon><ScanFace :size="32" /></template>
    <form @submit.prevent="submit">
      <div>
        <label for="username">OPERATOR ID</label>
        <input id="username" v-model="username" placeholder="Enter username" autocomplete="username" autocapitalize="none" spellcheck="false" required>
      </div>
      <div>
        <label for="password">ACCESS CODE</label>
        <input id="password" v-model="password" type="password" placeholder="Enter password" autocomplete="current-password" required>
      </div>
      <button class="button block" :disabled="busy">{{ busy ? 'VERIFYING IDENTITY...' : 'ENTER THE ARENA' }}</button>
      <p class="error center" role="alert">{{ error }}</p>
    </form>
  </AuthShell>
</template>
