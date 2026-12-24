import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startArena } from './helpers.js';

const find = async (client, id) => (await client.get('/api/state')).data.points.find((p) => p.id === id);

test('claims can be withdrawn, and bad input is refused', async (t) => {
  const { admin, spectator, ids } = await startArena(t);
  const { data } = await admin.post('/api/points', { winnerId: ids.admin });
  assert.equal((await admin.post(`/api/points/${data.id}/withdraw`)).status, 200);
  assert.equal((await find(admin, data.id)).status, 'withdrawn');

  assert.equal((await spectator.post('/api/points', { winnerId: ids.admin })).status, 403);
  assert.equal((await admin.post('/api/points', { winnerId: ids.spectator })).status, 400);
  assert.equal((await admin.post('/api/points', { winnerId: String(ids.admin) })).status, 400);
  assert.equal((await admin.post('/api/points', { winnerId: ids.admin, reason: 'x'.repeat(501) })).status, 400);
  assert.equal((await admin.post('/api/points', { winnerId: ids.admin, reason: { a: 1 } })).status, 400);
  assert.equal((await admin.post('/api/points/999/approve')).status, 404);
  assert.equal((await admin.post(`/api/points/${data.id}/constructor`)).status, 404);
});

test('a new season starts clean, closes open claims and keeps the old one readable', async (t) => {
  const { admin, rival, ids } = await startArena(t);
  await rival.post('/api/points', { winnerId: ids.admin });
  const open = (await rival.post('/api/points', { winnerId: ids.rival })).data.id;

  assert.equal((await admin.put('/api/admin/contenders', { player1Id: ids.admin, player2Id: ids.spectator })).status, 409);
  assert.equal((await admin.put('/api/admin/contenders', { player1Id: ids.rival, player2Id: ids.admin })).status, 204);
  assert.equal((await rival.post('/api/admin/seasons', { player1Id: ids.admin, player2Id: ids.rival })).status, 403);
  const started = await admin.post('/api/admin/seasons', { player1Id: ids.admin, player2Id: ids.spectator });
  assert.deepEqual(started.data, { number: 2 });

  const { data: current } = await admin.get('/api/state');
  assert.equal(current.season.number, 2);
  assert.deepEqual(current.seasons, [2, 1]);
  assert.deepEqual(current.players.map((p) => [p.id, p.score]), [[ids.admin, 0], [ids.spectator, 0]]);

  const { data: old } = await admin.get('/api/state?season=1');
  assert.deepEqual(old.players.map((p) => [p.id, p.score]), [[ids.rival, 0], [ids.admin, 1]]);
  assert.equal(old.points.find((p) => p.id === open).status, 'expired');
  assert.equal((await admin.post(`/api/points/${open}/approve`)).status, 409);
  assert.equal((await admin.get('/api/state?season=9')).status, 404);
  assert.equal((await admin.get('/api/state?season=abc')).status, 400);
});

test('everyone hears about changes live', async (t) => {
  const { url, admin, rival, ids } = await startArena(t);
  assert.equal((await fetch(`${url}/api/events`)).status, 401);
  const stream = await fetch(`${url}/api/events`, { headers: { Cookie: rival.cookie } });
  assert.match(stream.headers.get('content-type'), /text\/event-stream/);
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
  await admin.post('/api/points', { winnerId: ids.rival });
  let received = '';
  while (!received.includes('event: changed')) {
    const { value, done } = await reader.read();
    assert.ok(!done, 'stream ended early');
    received += value;
  }
  // Losing access also ends the live connection.
  await admin.patch(`/api/admin/users/${ids.rival}`, { isActive: false });
  while (!(await reader.read()).done);
});
