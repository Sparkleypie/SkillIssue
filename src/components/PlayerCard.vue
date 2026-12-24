<script setup>
import { Crown, Shield, Skull } from '@lucide/vue';
import { computed } from 'vue';
import { twoDigits } from '../format.js';

const props = defineProps({ player: { type: Object, default: null }, side: { type: Number, required: true } });

const icon = computed(() => {
  if (!props.player || props.player.salty) return Skull;
  return props.side === 0 ? Crown : Shield;
});
</script>

<template>
  <section class="player" :class="[side === 0 ? 'one' : 'two', { salty: player?.salty }]">
    <div v-if="player?.salty" class="salt" aria-hidden="true"><i v-for="n in 14" :key="n" /></div>
    <component :is="icon" :size="22" />
    <h2 class="break">{{ player?.displayName ?? `Player 0${side + 1}` }}</h2>
    <p class="muted break title">{{ player ? (player.salty ? 'Unreliable Source' : player.title) : 'Potential Skill Issue' }}</p>
    <p class="score">{{ twoDigits(player?.score ?? 0) }}</p>
    <p class="muted">{{ player?.line ?? 'Awaiting challenger' }}</p>
    <span v-if="player?.salty" class="tag amber">SALTY MODE</span>
  </section>
</template>

<style scoped>
.player {
  position: relative; overflow: hidden; display: grid; align-content: start; justify-items: center; gap: 6px;
  padding: 14px 10px 16px; border: 1px solid; border-radius: 12px; text-align: center; min-width: 0;
}
.one { color: var(--purple); background: var(--purple-bg); border-color: var(--purple-border); }
.two { color: var(--cyan); background: var(--cyan-bg); border-color: var(--cyan-border); }
.salty { border-color: var(--amber); }
h2 { font-size: 16px; font-weight: 600; text-transform: uppercase; max-width: 100%; }
.title { max-width: 100%; min-height: 21px; }
.score { font-size: 48px; font-weight: 600; line-height: 1.2; font-variant-numeric: tabular-nums; }
.salt { position: absolute; inset: 0; pointer-events: none; }
.salt i {
  position: absolute; top: -8px; width: 4px; height: 4px; background: #fff; border-radius: 1px; opacity: .55;
  animation: salt 3.2s linear infinite;
}
.salt i:nth-child(1) { left: 6%; animation-delay: -.4s } .salt i:nth-child(2) { left: 14%; animation-delay: -2.1s }
.salt i:nth-child(3) { left: 21%; animation-delay: -1.2s } .salt i:nth-child(4) { left: 28%; animation-delay: -2.9s }
.salt i:nth-child(5) { left: 36%; animation-delay: -.9s } .salt i:nth-child(6) { left: 43%; animation-delay: -1.8s }
.salt i:nth-child(7) { left: 50%; animation-delay: -2.6s } .salt i:nth-child(8) { left: 57%; animation-delay: -.2s }
.salt i:nth-child(9) { left: 64%; animation-delay: -1.5s } .salt i:nth-child(10) { left: 71%; animation-delay: -2.3s }
.salt i:nth-child(11) { left: 78%; animation-delay: -.7s } .salt i:nth-child(12) { left: 85%; animation-delay: -1.9s }
.salt i:nth-child(13) { left: 91%; animation-delay: -3.1s } .salt i:nth-child(14) { left: 96%; animation-delay: -1.1s }
@keyframes salt { to { transform: translateY(300px) rotate(260deg); opacity: .1; } }
@media (prefers-reduced-motion: reduce) { .salt { display: none; } }
</style>
