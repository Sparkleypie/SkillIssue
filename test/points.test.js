import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startArena } from './helpers.js';

const scores = async (client) => (await client.get('/api/state')).data.players.map((p) => p.score);
const find = async (client, id) => (await client.get('/api/state')).data.points.find((p) => p.id === id);

test('claiming your own point needs approval from the other side', async (t) => {
  const { admin, rival, spectator, ids } = await startArena(t);
  const { data: claim, status } = await admin.post('/api/points', { winnerId: ids.admin, reason: 'It was DNS' });
  assert.equal(status, 201);
  assert.equal(claim.status, 'pending');
  assert.deepEqual(await scores(admin), [0, 0]);
  assert.deepEqual((await find(admin, claim.id)).actions, ['withdraw']);
  assert.deepEqual((await find(rival, claim.id)).actions, ['approve', 'dispute', 'reject']);
  assert.deepEqual((await find(spectator, claim.id)).actions, []);

  assert.equal((await admin.post(`/api/points/${claim.id}/approve`)).status, 409);
  assert.equal((await spectator.post(`/api/points/${claim.id}/approve`)).status, 409);
  assert.equal((await rival.post(`/api/points/${claim.id}/approve`)).status, 200);
  assert.deepEqual(await scores(admin), [1, 0]);
});

test('admitting defeat counts immediately', async (t) => {
  const { admin, rival, ids } = await startArena(t);
  const { data } = await admin.post('/api/points', { winnerId: ids.rival });
  assert.equal(data.status, 'approved');
  assert.deepEqual(await scores(rival), [0, 1]);
  const point = await find(rival, data.id);
  assert.equal(point.reason, 'I told you so.');
  assert.deepEqual(point.actions, []);
});

test('a settled claim cannot be changed', async (t) => {
  const { admin, rival, ids } = await startArena(t);
  const { data } = await admin.post('/api/points', { winnerId: ids.admin });
  await rival.post(`/api/points/${data.id}/approve`);
  for (const action of ['approve', 'reject', 'dispute', 'withdraw']) {
    assert.equal((await rival.post(`/api/points/${data.id}/${action}`, { argument: 'no' })).status, 409);
    assert.equal((await admin.post(`/api/points/${data.id}/${action}`, { argument: 'no' })).status, 409);
  }
  assert.deepEqual(await scores(admin), [1, 0]);
});

test('a dispute needs an argument and ends when either side gives in', async (t) => {
  const { admin, rival, ids } = await startArena(t);
  const first = (await admin.post('/api/points', { winnerId: ids.admin })).data.id;
  assert.equal((await rival.post(`/api/points/${first}/dispute`, { argument: '  ' })).status, 400);
  assert.equal((await rival.post(`/api/points/${first}/dispute`, { argument: 'It worked on my machine' })).status, 200);
  assert.deepEqual((await find(rival, first)).actions, ['approve']);
  assert.deepEqual((await find(admin, first)).actions, ['reject']);
  assert.equal((await rival.post(`/api/points/${first}/reject`)).status, 409);
  await rival.post(`/api/points/${first}/approve`);
  assert.deepEqual(await scores(admin), [1, 0]);

  const second = (await admin.post('/api/points', { winnerId: ids.admin })).data.id;
  await rival.post(`/api/points/${second}/dispute`, { argument: 'Absolutely not' });
  await admin.post(`/api/points/${second}/reject`);
  assert.equal((await find(admin, second)).status, 'rejected');
  assert.deepEqual(await scores(admin), [1, 0]);
});
