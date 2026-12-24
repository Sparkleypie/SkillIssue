import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../server/db.js';
import { seedLocalAdmin } from '../server/seed.js';
import { PASSWORD, createClient, startArena } from './helpers.js';

test('changing your password signs out your other devices', async (t) => {
  const { url, rival } = await startArena(t);
  const phone = createClient(url);
  await phone.post('/api/login', { username: 'bob', password: PASSWORD });
  assert.equal((await rival.post('/api/me/password', { currentPassword: 'wrong', newPassword: 'another-password' })).status, 403);
  assert.equal((await rival.post('/api/me/password', { currentPassword: PASSWORD, newPassword: 'another-password' })).status, 204);
  assert.equal((await rival.get('/api/state')).status, 200);
  assert.equal((await phone.get('/api/state')).status, 401);
});

test('signing out ends the session on the server', async (t) => {
  const { url, rival } = await startArena(t);
  const stolen = rival.cookie;
  assert.equal((await rival.post('/api/logout')).status, 204);
  assert.equal((await createClient(url).get('/api/state', { Cookie: stolen })).status, 401);
});

test('password guessing is slowed down, also when done in parallel', async (t) => {
  const { url } = await startArena(t);
  const attempts = await Promise.all(Array.from({ length: 14 }, () =>
    createClient(url).post('/api/login', { username: 'bob', password: 'guess' })));
  assert.equal(attempts.filter((a) => a.status === 401).length, 10);
  assert.equal(attempts.filter((a) => a.status === 429).length, 4);
  assert.equal((await createClient(url).post('/api/login', { username: 'carol', password: PASSWORD })).status, 200);
});

test('cookies are protected and cross-site requests are refused', async (t) => {
  const { url, admin } = await startArena(t);
  const login = (headers) => createClient(url).post('/api/login', { username: 'bob', password: PASSWORD }, headers);
  const plain = (await login()).headers.get('set-cookie');
  assert.match(plain, /HttpOnly/);
  assert.match(plain, /SameSite=Lax/);
  assert.doesNotMatch(plain, /Secure/);
  assert.match((await login({ 'X-Forwarded-Proto': 'https' })).headers.get('set-cookie'), /Secure/);
  assert.equal((await admin.post('/api/points', { winnerId: 1 }, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
});

test('evidence survives a restart', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'skillissue-'));
  try {
    const file = join(directory, 'nested', 'test.db');
    const first = openDatabase(file);
    await seedLocalAdmin(first, { username: 'keeper', password: PASSWORD });
    first.close();
    const second = openDatabase(file);
    assert.equal(second.prepare('SELECT username FROM users').get().username, 'keeper');
    assert.equal(second.prepare('SELECT count(*) AS n FROM seasons').get().n, 1);
    second.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
