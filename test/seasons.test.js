import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startArena } from './helpers.js';

const find = async (client, id) => (await client.get('/api/state')).data.points.find((p) => p.id === id);

test('claims can be withdrawn, and bad input is refused', async (t) => {
  const { admin, witness, ids } = await startArena(t);
  const { data } = await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival });
  assert.equal((await admin.post(`/api/points/${data.id}/withdraw`)).status, 200);
  assert.equal((await find(admin, data.id)).status, 'withdrawn');

  const battle = { winnerId: ids.admin, loserId: ids.rival };
  assert.equal((await witness.post('/api/points', battle)).status, 403);
  for (const wrong of [{ winnerId: ids.admin }, { ...battle, loserId: ids.admin }, { ...battle, loserId: 999 }, { ...battle, winnerId: String(ids.admin) },
    { ...battle, reason: 'x'.repeat(501) }, { ...battle, reason: { a: 1 } }]) {
    assert.equal((await admin.post('/api/points', wrong)).status, 400, JSON.stringify(wrong).slice(0, 60));
  }
  await admin.patch(`/api/admin/users/${ids.witness}`, { isActive: false });
  assert.equal((await admin.post('/api/points', { ...battle, loserId: ids.witness })).status, 400);
  assert.equal((await admin.post('/api/points/999/approve')).status, 404);
  assert.equal((await admin.post(`/api/points/${data.id}/constructor`)).status, 404);
});

test('a new season starts clean, closes open claims and keeps the old one readable', async (t) => {
  const { admin, rival, ids } = await startArena(t);
  await rival.post('/api/points', { winnerId: ids.admin, loserId: ids.rival });
  const open = (await rival.post('/api/points', { winnerId: ids.rival, loserId: ids.admin })).data.id;
  assert.equal((await rival.post('/api/admin/seasons')).status, 403);
  assert.deepEqual((await admin.post('/api/admin/seasons')).data, { number: 2 });

  const { data: current } = await admin.get('/api/state');
  assert.equal(current.season.number, 2);
  assert.deepEqual(current.seasons, [2, 1]);
  assert.deepEqual(current.players.map((p) => [p.id, p.score]), [[ids.admin, 0], [ids.rival, 0], [ids.witness, 0]]);

  // An old season shows who took part in it.
  const { data: old } = await admin.get('/api/state?season=1');
  assert.deepEqual(old.players.map((p) => [p.id, p.score]), [[ids.admin, 1], [ids.rival, 0]]);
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
  await admin.post('/api/points', { winnerId: ids.rival, loserId: ids.admin });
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
