import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seedLocalAdmin } from '../server/seed.js';
import { PASSWORD, createClient, startArena, startServer } from './helpers.js';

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
    assert.equal((await client.delete(`/api/admin/users/${ids.spectator}`)).status, status);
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

test('accounts with history are kept, others can be deleted', async (t) => {
  const { admin, ids } = await startArena(t);
  assert.equal((await admin.delete(`/api/admin/users/${ids.spectator}`)).status, 204);
  await admin.post('/api/points', { winnerId: ids.rival });
  assert.equal((await admin.delete(`/api/admin/users/${ids.rival}`)).status, 409);
});

test('deleting a contender without history frees the slot for the next operator', async (t) => {
  const { admin, ids } = await startArena(t);
  assert.equal((await admin.delete(`/api/admin/users/${ids.rival}`)).status, 204);
  assert.equal((await admin.get('/api/state')).data.players[1], null);
  assert.equal((await admin.post('/api/points', { winnerId: ids.admin })).status, 409);
  const { data } = await admin.post('/api/admin/users', { username: 'erin', password: PASSWORD });
  assert.equal((await admin.get('/api/state')).data.players[1].id, data.user.id);
  assert.equal(data.user.title, 'The Counterargument');
});
