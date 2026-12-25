import { ref, watch } from 'vue';
import { call, store } from './store.js';

// The service worker that shows notifications only exists in the built app, see main.js.
const supported = import.meta.env.PROD && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

// Remembers on this device who asked for notifications, so they come back after signing in again.
const OWNER = 'skillissue-notifications';

export const pushState = ref('unsupported'); // 'unsupported' | 'blocked' | 'off' | 'on'

function updateState() {
  if (!supported) pushState.value = 'unsupported';
  else if (Notification.permission === 'denied') pushState.value = 'blocked';
  else if (Notification.permission === 'granted' && localStorage.getItem(OWNER) === String(store.user?.id)) pushState.value = 'on';
  else pushState.value = 'off';
}

async function subscribe() {
  const { pushManager } = await navigator.serviceWorker.ready;
  const { publicKey } = await call('GET', '/push');
  const options = { userVisibleOnly: true, applicationServerKey: publicKey };
  let subscription;
  try {
    subscription = await pushManager.subscribe(options);
  } catch (error) {
    if (error.name !== 'InvalidStateError') throw error;
    // Still registered with the key of an earlier database.
    await (await pushManager.getSubscription())?.unsubscribe();
    subscription = await pushManager.subscribe(options);
  }
  await call('POST', '/push', subscription.toJSON());
}

async function unsubscribe() {
  const registration = await navigator.serviceWorker.getRegistration();
  await (await registration?.pushManager.getSubscription())?.unsubscribe();
}

export async function enablePush() {
  // Safari only shows its question right after a tap, so nothing may be awaited before this.
  const permission = await Notification.requestPermission();
  if (permission === 'granted') {
    await subscribe();
    localStorage.setItem(OWNER, store.user.id);
  }
  updateState();
  return pushState.value === 'on';
}

export async function disablePush() {
  localStorage.removeItem(OWNER);
  updateState();
  await call('DELETE', '/push');
  await unsubscribe();
}

// The server forgets a device when it signs out, and browsers sometimes replace a subscription.
// So a device that wants notifications registers again every time, and any other one lets go of
// what the previous operator left behind.
export async function syncPush() {
  updateState();
  if (pushState.value === 'on') await subscribe();
  else if (pushState.value === 'off') await unsubscribe();
}

watch(() => !store.user?.mustChangePassword && store.user?.id, (id) => {
  if (id) syncPush().catch(() => {});
});
