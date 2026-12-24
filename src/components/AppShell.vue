<script setup>
import { History, LayoutDashboard, Settings, Swords, Trophy } from '@lucide/vue';
import { twoDigits } from '../format.js';
import { isArchive, needsMe, showSeason, store, toast } from '../store.js';

const tabs = [
  { to: '/', label: 'Arena', icon: LayoutDashboard },
  { to: '/history', label: 'History', icon: History },
  { to: '/disputes', label: 'Disputes', icon: Swords },
  { to: '/awards', label: 'Awards', icon: Trophy }
];

function selectSeason(number) {
  showSeason(number === store.game.seasons[0] ? null : number).catch((error) => toast(error.message, { kind: 'error' }));
}
</script>

<template>
  <div class="shell">
    <header>
      <div class="bar">
        <RouterLink to="/" class="brand"><span aria-hidden="true">◈</span> SKILL ISSUE</RouterLink>
        <span class="status" :class="{ offline: store.online === false, connecting: store.online === null }" role="status">● {{ store.online === null ? 'CONNECTING' : store.online ? 'ONLINE' : 'OFFLINE' }}</span>
        <RouterLink to="/settings" class="icon-button" aria-label="Settings"><Settings :size="20" /></RouterLink>
      </div>
      <div v-if="store.game" class="season">
        <template v-if="store.game.seasons.length > 1">
          <label class="sr-only" for="season">Season</label>
          <select id="season" :value="store.game.season.number" @change="selectSeason(Number($event.target.value))">
            <option v-for="number in store.game.seasons" :key="number" :value="number">SEASON {{ twoDigits(number) }}</option>
          </select>
        </template>
        <template v-else>SEASON {{ twoDigits(store.game.season.number) }}</template>
        // THE EGO WARS
      </div>
    </header>

    <main>
      <div v-if="isArchive" class="archive">
        <span>This season is over. The evidence remains.</span>
        <button class="button ghost compact" @click="selectSeason(store.game.seasons[0])">BACK TO THE PRESENT</button>
      </div>
      <RouterView v-if="store.game" />
      <p v-else class="empty">Loading evidence...</p>
    </main>

    <nav aria-label="Main">
      <RouterLink v-for="tab in tabs" :key="tab.to" :to="tab.to">
        <span class="tab-icon">
          <component :is="tab.icon" :size="20" />
          <span v-if="tab.to === '/disputes' && needsMe.length" class="badge">
            {{ needsMe.length }}<span class="sr-only"> waiting for your verdict</span>
          </span>
        </span>
        {{ tab.label }}
      </RouterLink>
    </nav>
  </div>
</template>

<style scoped>
.shell {
  width: 100%; max-width: 640px; min-height: 100dvh; margin: 0 auto; padding: 0 16px;
  padding-top: env(safe-area-inset-top); display: flex; flex-direction: column; background: var(--bg);
}
header { padding-top: 16px; }
.bar { display: flex; align-items: center; gap: 16px; }
.brand { font-weight: 600; color: var(--purple); text-decoration: none; margin-right: auto; }
.status { color: var(--cyan); font-size: 12px; }
.status.offline { color: var(--red); }
.status.connecting { color: var(--muted); }
.season { color: #afafaf; font-size: 14px; margin-top: 8px; }
.season select {
  width: auto; padding: 2px 4px; font-size: 14px; color: inherit; background: var(--bg);
  border-color: var(--field-border); border-radius: 6px; margin-right: 4px;
}
main { flex: 1; padding: 20px 0 28px; }
.archive {
  display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between;
  padding: 10px 14px; margin-bottom: 20px; border: 1px dashed #75592c; border-radius: 10px; color: var(--amber); font-size: 14px;
}
nav {
  position: sticky; bottom: 0; z-index: 10; display: grid; grid-template-columns: repeat(4, 1fr);
  margin: 0 -16px; padding: 10px 8px calc(10px + env(safe-area-inset-bottom));
  background: #0a0a12f2; border-top: 1px solid var(--line); backdrop-filter: blur(8px);
}
nav a { display: grid; justify-items: center; gap: 4px; padding: 4px; color: #afafaf; font-size: 13px; text-decoration: none; border-radius: 8px; }
nav a:hover { color: #fff; }
nav a.router-link-exact-active { color: #fff; }
nav a.router-link-exact-active :deep(svg) { color: var(--purple); }
.tab-icon { position: relative; display: grid; }
.badge {
  position: absolute; top: -7px; left: 13px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px;
  background: var(--red); color: #1c0710; font-size: 11px; font-weight: 800; line-height: 18px; text-align: center;
}
@media (min-width: 700px) {
  .shell { min-height: calc(100dvh - 48px); margin: 24px auto; padding: 0 24px; border: 1px solid #1f1f2d; border-radius: 16px; box-shadow: 0 0 60px #b78aff14; }
  nav { margin: 0 -24px; border-radius: 0 0 16px 16px; }
}
</style>
