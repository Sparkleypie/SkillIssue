import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { seedLocalAdmin } from '../server/seed.js';
import { HANDED_OUT, PASSWORD, createClient, startArena, startServer } from './helpers.js';

test('the first boot asks for an admin, exactly once', async (t) => {
  const { url } = await startServer(t);
  const visitor = createClient(url);
  assert.deepEqual((await visitor.get('/api/session')).data, { setupRequired: true, user: null, version: 'test' });
  assert.equal((await visitor.post('/api/login', { username: 'Blackstar', password: 'superanus123' })).status, 401);
  assert.equal((await visitor.post('/api/setup', { username: 'boss', password: 'short' })).status, 400);
  assert.equal((await visitor.post('/api/setup', { username: 'the boss', password: PASSWORD })).status, 400);

  // Two people racing for the crown: only one gets it.
  const results = await Promise.all(['boss', 'intruder'].map((username) =>
    createClient(url).post('/api/setup', { username, password: PASSWORD })));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(results.find((r) => r.status === 201).data.user.isAdmin, true);
  assert.equal((await visitor.get('/api/session')).data.setupRequired, false);
});

test('the local admin is only seeded into an empty database', async (t) => {
  const { url, db } = await startServer(t);
  const account = { username: 'Blackstar', password: 'superanus123' };
  assert.equal(await seedLocalAdmin(db, account), true);
  assert.equal(await seedLocalAdmin(db, account), false);
  const client = createClient(url);
  const { status, data } = await client.post('/api/login', { username: 'blackstar', password: 'superanus123' });
  assert.equal(status, 200);
  assert.equal(data.user.isAdmin, true);
  assert.equal((await client.get('/api/state')).data.players[0].displayName, 'Blackstar');
});

test('only an admin can manage accounts', async (t) => {
  const { url, admin, rival, ids } = await startArena(t);
  const anonymous = createClient(url);
  const account = { username: 'dave', password: PASSWORD };
  for (const [client, status] of [[anonymous, 401], [rival, 403]]) {
    assert.equal((await client.get('/api/admin')).status, status);
    assert.equal((await client.post('/api/admin/users', account)).status, status);
    assert.equal((await client.patch(`/api/admin/users/${ids.rival}`, { isAdmin: true })).status, status);
    assert.equal((await client.post(`/api/admin/users/${ids.admin}/password`, { password: PASSWORD })).status, status);
    assert.equal((await client.delete(`/api/admin/users/${ids.witness}`)).status, status);
  }
  assert.equal((await anonymous.get('/api/state')).status, 401);
  assert.equal((await admin.post('/api/admin/users', account)).status, 201);
  assert.equal((await admin.post('/api/admin/users', { ...account, username: 'DAVE' })).status, 409);
  const { data } = await admin.get('/api/admin');
  assert.equal(data.users.length, 4);
  assert.ok(!JSON.stringify(data).includes('scrypt'), 'password hashes stay on the server');
});

test('admins cannot lock themselves out', async (t) => {
  const { admin, ids } = await startArena(t);
  assert.equal((await admin.patch(`/api/admin/users/${ids.admin}`, { isAdmin: false })).status, 409);
  assert.equal((await admin.patch(`/api/admin/users/${ids.admin}`, { isActive: false })).status, 409);
  assert.equal((await admin.delete(`/api/admin/users/${ids.admin}`)).status, 409);
  assert.equal((await admin.patch(`/api/admin/users/${ids.admin}`, { displayName: 'Al' })).data.user.isAdmin, true);
});

test('deactivating or resetting an account ends its sessions', async (t) => {
  const { admin, rival, ids } = await startArena(t);
  await admin.post(`/api/admin/users/${ids.rival}/password`, { password: 'brand-new-password' });
  assert.equal((await rival.get('/api/state')).status, 401);
  assert.equal((await rival.post('/api/login', { username: 'bob', password: PASSWORD })).status, 401);
  assert.equal((await rival.post('/api/login', { username: 'bob', password: 'brand-new-password' })).status, 200);
  await admin.patch(`/api/admin/users/${ids.rival}`, { isActive: false });
  assert.equal((await rival.get('/api/state')).status, 401);
  assert.equal((await rival.post('/api/login', { username: 'bob', password: 'brand-new-password' })).status, 401);
});

test('a handed out password has to be replaced before anything else', async (t) => {
  const { url, admin, ids } = await startArena(t);
  const newcomer = createClient(url);
  await admin.post('/api/admin/users', { username: 'dave', password: HANDED_OUT, isAdmin: true });
  assert.equal((await newcomer.post('/api/login', { username: 'dave', password: HANDED_OUT })).data.user.mustChangePassword, true);
  for (const path of ['/api/state', '/api/events', '/api/push', '/api/admin']) {
    assert.equal((await newcomer.get(path)).status, 403, path);
  }
  assert.equal((await newcomer.post('/api/points', { winnerId: ids.admin, loserId: ids.rival })).status, 403);

  const change = (newPassword) => newcomer.post('/api/me/password', { currentPassword: HANDED_OUT, newPassword });
  assert.equal((await change(HANDED_OUT)).status, 400, 'keeping the same one does not count');
  assert.equal((await newcomer.get('/api/state')).status, 403);
  assert.equal((await change(PASSWORD)).status, 204);
  assert.equal((await newcomer.get('/api/state')).data.me.mustChangePassword, false);
  assert.equal((await newcomer.get('/api/admin')).status, 200);

  // A reset is a handed out password too. The admin who did the setup picked their own.
  await admin.post(`/api/admin/users/${ids.rival}/password`, { password: HANDED_OUT });
  const { users } = (await admin.get('/api/admin')).data;
  assert.deepEqual(users.filter((user) => user.mustChangePassword).map((user) => user.username), ['bob']);
});

test('accounts with history are kept, others can be deleted', async (t) => {
  const { url, admin, rival, witness, ids } = await startArena(t);
  await admin.post('/api/admin/users', { username: 'dave', password: PASSWORD });
  const { users } = (await admin.get('/api/admin')).data;
  assert.equal(users.at(-1).title, "The Devil's Advocate");
  assert.equal((await admin.delete(`/api/admin/users/${users.at(-1).id}`)).status, 204);
  assert.equal((await admin.get('/api/state')).data.players.length, 3);

  // Judging someone else is history too.
  const { id } = (await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival })).data;
  await rival.post(`/api/points/${id}/dispute`, { argument: 'No' });
  assert.equal((await admin.delete(`/api/admin/users/${ids.witness}`)).status, 204);
  await admin.post('/api/admin/users', { username: 'erin', password: PASSWORD });
  const erin = createClient(url);
  await erin.post('/api/login', { username: 'erin', password: PASSWORD });
  await erin.post('/api/me/password', { currentPassword: PASSWORD, newPassword: 'my-own-password' });
  await admin.post(`/api/points/${id}/summon`);
  assert.equal((await erin.post(`/api/points/${id}/vote`, { sideId: ids.admin })).data.status, 'approved');
  const { id: judge } = (await erin.get('/api/state')).data.me;
  assert.equal((await admin.delete(`/api/admin/users/${judge}`)).status, 409);
  assert.equal((await admin.delete(`/api/admin/users/${ids.rival}`)).status, 409);
  assert.equal((await witness.get('/api/state')).status, 401);
});

test('an admin can download the whole game, and it still works', async (t) => {
  const { url, admin, rival, ids } = await startArena(t);
  await rival.post('/api/points', { winnerId: ids.admin, loserId: ids.rival, reason: 'Worth keeping' });
  assert.equal((await rival.get('/api/admin/backup')).status, 403);
  assert.equal((await createClient(url).get('/api/admin/backup')).status, 401);

  const response = await fetch(`${url}/api/admin/backup`, { headers: { Cookie: admin.cookie } });
  assert.match(response.headers.get('content-disposition'), /^attachment; filename="?skillissue-\d{4}-\d\d-\d\d\.db"?$/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const directory = mkdtempSync(join(tmpdir(), 'skillissue-'));
  const file = join(directory, 'skillissue.db');
  writeFileSync(file, Buffer.from(await response.arrayBuffer()));

  const copy = await startServer(t, { file });
  t.after(() => rmSync(directory, { recursive: true, force: true })); // once the copy is closed
  const restored = createClient(copy.url);
  assert.equal((await restored.post('/api/login', { username: 'bob', password: PASSWORD })).status, 200);
  const { players, points } = (await restored.get('/api/state')).data;
  assert.deepEqual([players.length, players[0].score, points[0].reason], [3, 1, 'Worth keeping']);
});
