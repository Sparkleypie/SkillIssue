<script setup>
defineProps({ label: { type: String, required: true }, heading: { type: String, required: true }, intro: { type: String, required: true } });
</script>

<template>
  <div class="auth">
    <main class="login-container">
      <div class="system-label">{{ label }}</div>
      <h1>SKILL<span>ISSUE</span></h1>
      <p class="subtitle">THE EGO WARS</p>
      <div class="login-card">
        <slot name="icon" />
        <h2>{{ heading }}</h2>
        <p class="muted">{{ intro }}</p>
        <slot />
      </div>
      <footer>Unauthorized egos will be terminated.</footer>
    </main>
  </div>
</template>

<style scoped>
.auth { min-height: 100dvh; display: grid; place-items: center; padding: 24px; }
.login-container { width: 100%; max-width: 420px; text-align: center; }
.system-label { color: var(--muted); font-family: monospace; font-size: 11px; letter-spacing: 2px; }
h1 {
  font-size: clamp(40px, 14vw, 58px); font-weight: 900; letter-spacing: -3px; line-height: 1.2;
  margin: 24px 0 0; color: var(--purple); text-shadow: 0 0 28px #b78aff55;
}
h1 span { color: var(--cyan); }
.subtitle { color: var(--cyan); font-size: 12px; letter-spacing: 7px; margin: 8px -7px 32px 0; }
.login-card {
  background: #14141fee; border: 1px solid #55406e; border-radius: 12px; padding: 28px;
  box-shadow: 0 0 40px #b78aff12;
}
.login-card :deep(.lucide) { color: var(--purple); margin-bottom: 12px; }
h2 { font-size: 16px; letter-spacing: 2px; color: var(--purple); margin-bottom: 8px; }
.login-card :deep(form) { margin-top: 28px; text-align: left; display: grid; gap: 20px; }
footer { color: #85859a; font-family: monospace; font-size: 11px; margin-top: 28px; }
</style>
