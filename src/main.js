import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router.js';
import './push.js';
import { showSeason } from './store.js';
import './style.css';

createApp(App).use(router).mount('#app');

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  // Someone tapped a notification while the app was already open.
  navigator.serviceWorker.addEventListener('message', ({ data }) => {
    if (!data?.open) return;
    showSeason(null).catch(() => {});
    router.push(data.open);
  });
}
