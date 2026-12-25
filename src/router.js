import { watch } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import { ensureSession, store } from './store.js';
import ArenaView from './views/ArenaView.vue';
import AwardsView from './views/AwardsView.vue';
import DisputesView from './views/DisputesView.vue';
import HistoryView from './views/HistoryView.vue';
import LoginView from './views/LoginView.vue';
import NewCodeView from './views/NewCodeView.vue';
import SettingsView from './views/SettingsView.vue';
import SetupView from './views/SetupView.vue';

export const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    { path: '/', name: 'arena', component: ArenaView },
    { path: '/history', name: 'history', component: HistoryView },
    { path: '/disputes', name: 'disputes', component: DisputesView },
    { path: '/awards', name: 'awards', component: AwardsView },
    { path: '/settings', name: 'settings', component: SettingsView },
    { path: '/admin', name: 'admin', component: () => import('./views/AdminView.vue'), meta: { admin: true } },
    { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
    { path: '/new-code', name: 'new-code', component: NewCodeView, meta: { public: true } },
    { path: '/setup', name: 'setup', component: SetupView, meta: { public: true } },
    { path: '/:path(.*)*', redirect: '/' }
  ]
});

// These checks only pick the right screen. The server enforces the actual permissions.
router.beforeEach(async (to) => {
  try {
    await ensureSession();
  } catch {
    // Offline: show the login screen for now. The watchers below move on once the server answers.
  }
  if (store.setupRequired) return to.name === 'setup' ? true : { name: 'setup' };
  if (!store.user) return to.name === 'login' ? true : { name: 'login' };
  if (store.user.mustChangePassword) return to.name === 'new-code' ? true : { name: 'new-code' };
  if (to.meta.public || (to.meta.admin && !store.user.isAdmin)) return { name: 'arena' };
  return true;
});

const stage = () => (!store.user ? 'login' : store.user.mustChangePassword ? 'new-code' : 'arena');
watch(stage, (name) => {
  if (name !== 'arena' || router.currentRoute.value.meta.public) router.push({ name });
});
watch(() => store.setupRequired, (required) => { if (required) router.push('/setup'); });
