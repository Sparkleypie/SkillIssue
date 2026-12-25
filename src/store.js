import { computed, reactive } from 'vue';
import { api } from './api.js';

export const store = reactive({
  setupRequired: false,
  user: null,
  version: '',
  game: null,
  season: null, // null follows the current season, a number shows an old one
  online: null, // null: still connecting
  toasts: []
});

let sessionPromise = null;
let sessionTimer = null;
let events = null;
let reconnectTimer = null;
let latestRequest = 0;

export const isArchive = computed(() => Boolean(store.game?.season.endedAt));
// Claims that wait for the signed-in user: to respond, to answer in a dispute or to judge one.
export const needsMe = computed(() => store.game?.points.filter(({ status, actions }) =>
  (status === 'pending' && actions.includes('approve')) || actions.includes('answer') || actions.includes('vote')) ?? []);
export const nameOf = (id) => store.game?.players.find((player) => player.id === id)?.displayName ?? 'Someone';

// Everyone keeps the same color in every season. The names are always there too, for when colors repeat.
export const toneOf = (id) => `tone-${(id - 1) % 8}`;

export function toast(message, { kind = 'info', title = '' } = {}) {
  const id = Symbol();
  // Two at most, or they cover half of a phone screen.
  store.toasts = [...store.toasts.slice(-1), { id, message, kind, title }];
  setTimeout(() => { store.toasts = store.toasts.filter((entry) => entry.id !== id); }, kind === 'award' ? 7000 : 4500);
}

export function ensureSession() {
  if (store.user) return Promise.resolve();
  sessionPromise ??= api('GET', '/session').then((session) => {
    store.setupRequired = session.setupRequired;
    store.version = session.version;
    if (session.user) signedIn(session.user);
  }).catch((error) => {
    // The server may be restarting or the phone may be offline. Keep trying in the background.
    sessionPromise = null;
    clearTimeout(sessionTimer);
    sessionTimer = setTimeout(() => ensureSession().catch(() => {}), 3000);
    throw error;
  });
  return sessionPromise;
}

export function signedIn(user) {
  store.setupRequired = false;
  store.user = user;
  resume();
}

export function signedOut() {
  latestRequest++;
  pause();
  Object.assign(store, { user: null, game: null, season: null, online: null });
}

export async function logout() {
  try {
    await api('POST', '/logout');
    signedOut();
  } catch (error) {
    toast(error.message, { kind: 'error' });
  }
}

// Runs an API call that needs a session. If that session has ended, the app returns to the login screen.
export async function call(method, path, body) {
  try {
    return await api(method, path, body);
  } catch (error) {
    if (error.status === 401) signedOut();
    throw error;
  }
}

export async function refresh() {
  if (!store.user) return;
  const request = ++latestRequest;
  const game = await call('GET', store.season === null ? '/state' : `/state?season=${store.season}`);
  if (request !== latestRequest) return; // a newer answer is already on its way
  announceAchievements(store.game, game);
  store.game = game;
  store.user = game.me;
}

export async function showSeason(number) {
  store.season = number;
  await refresh();
}

function announceAchievements(before, after) {
  if (!before || before.season.number !== after.season.number) return;
  for (const player of after.players) {
    const previous = before.players.find((entry) => entry.id === player.id);
    if (!previous) continue;
    for (const { id, unlockedAt } of player.achievements) {
      if (!unlockedAt || previous.achievements.find((entry) => entry.id === id)?.unlockedAt) continue;
      const { name } = after.achievements.find((entry) => entry.id === id);
      toast(`${player.displayName} earned "${name}".`, { kind: 'award', title: 'ACHIEVEMENT UNLOCKED' });
    }
  }
}

function connect() {
  pause();
  events = new EventSource('/api/events');
  events.onopen = () => {
    store.online = true;
    refresh().catch(() => {});
  };
  events.addEventListener('changed', () => refresh().catch(() => {}));
  events.onerror = () => {
    store.online = false;
    // The browser retries dropped connections itself, but gives up after a refusal.
    if (events?.readyState === EventSource.CLOSED) reconnectTimer = setTimeout(resume, 3000);
  };
}

function pause() {
  clearTimeout(reconnectTimer);
  events?.close();
  events = null;
}

function resume() {
  // The server keeps everything closed until a handed out password is replaced.
  if (!store.user || store.user.mustChangePassword || document.hidden) return;
  refresh().catch(() => {});
  connect();
}

// Browsers allow only six connections per site, shared by all tabs, and a live connection
// keeps one busy. So only visible pages stay connected; they catch up when they come back.
document.addEventListener('visibilitychange', () => (document.hidden ? pause() : resume()));
window.addEventListener('pagehide', pause);
window.addEventListener('pageshow', (event) => { if (event.persisted) resume(); });
