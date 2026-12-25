import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';

export const PASSWORD = 'correct-horse';
export const HANDED_OUT = 'from-your-admin';

export async function startServer(t, options = {}) {
  const db = openDatabase(':memory:');
  const { app, close } = createApp({ db, version: 'test', ...options });
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  t.after(() => {
    close();
    server.closeAllConnections();
    server.close();
    db.close();
  });
  return { db, url: `http://127.0.0.1:${server.address().port}` };
}

// A tiny browser: remembers its cookie between requests.
export function createClient(url) {
  let cookie = '';
  async function request(method, path, body, headers = {}) {
    const response = await fetch(url + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const raw = await response.text();
    let data = raw;
    try { data = JSON.parse(raw); } catch { /* not JSON */ }
    return { status: response.status, data, headers: response.headers };
  }
  return {
    get: (path, headers) => request('GET', path, undefined, headers),
    post: (path, body = {}, headers) => request('POST', path, body, headers),
    patch: (path, body) => request('PATCH', path, body),
    put: (path, body) => request('PUT', path, body),
    delete: (path) => request('DELETE', path),
    get cookie() { return cookie; }
  };
}

// Three players, all signed in: the admin, their rival and a witness who can give second opinions.
export async function startArena(t, options) {
  const { url, db } = await startServer(t, options);
  const [admin, rival, witness] = [createClient(url), createClient(url), createClient(url)];
  const ids = {};
  ids.admin = (await admin.post('/api/setup', { username: 'alice', displayName: 'Alice', password: PASSWORD })).data.user.id;
  ids.rival = (await admin.post('/api/admin/users', { username: 'bob', displayName: 'Bob', password: PASSWORD })).data.user.id;
  ids.witness = (await admin.post('/api/admin/users', { username: 'carol', password: PASSWORD })).data.user.id;
  // As if they already picked their own password. Really doing so is slow, and has its own test.
  db.exec('UPDATE users SET must_change_password = 0');
  await Promise.all([
    rival.post('/api/login', { username: 'bob', password: PASSWORD }),
    witness.post('/api/login', { username: 'carol', password: PASSWORD })
  ]);
  return { url, db, admin, rival, witness, ids };
}
