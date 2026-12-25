import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PASSWORD, createClient, startArena } from './helpers.js';

const scores = async (client) => (await client.get('/api/state')).data.players.map((p) => p.score);
const find = async (client, id) => (await client.get('/api/state')).data.points.find((p) => p.id === id);

test('claiming your own point needs approval from the other side', async (t) => {
  const { admin, rival, witness, ids } = await startArena(t);
  const { data: claim, status } = await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival, reason: 'It was DNS' });
  assert.equal(status, 201);
  assert.equal(claim.status, 'pending');
  assert.deepEqual(await scores(admin), [0, 0, 0]);
  assert.deepEqual((await find(admin, claim.id)).actions, ['withdraw']);
  assert.deepEqual((await find(rival, claim.id)).actions, ['approve', 'dispute', 'reject']);
  assert.deepEqual((await find(witness, claim.id)).actions, []);

  assert.equal((await admin.post(`/api/points/${claim.id}/approve`)).status, 409);
  assert.equal((await witness.post(`/api/points/${claim.id}/approve`)).status, 409);
  assert.equal((await rival.post(`/api/points/${claim.id}/approve`)).status, 200);
  assert.deepEqual(await scores(admin), [1, 0, 0]);
});

test('admitting defeat counts immediately', async (t) => {
  const { admin, rival, ids } = await startArena(t);
  const { data } = await admin.post('/api/points', { winnerId: ids.rival, loserId: ids.admin });
  assert.equal(data.status, 'approved');
  assert.deepEqual(await scores(rival), [0, 1, 0]);
  const point = await find(rival, data.id);
  assert.equal(point.reason, 'I told you so.');
  assert.deepEqual(point.actions, []);
});

test('a settled claim cannot be changed', async (t) => {
  const { admin, rival, ids } = await startArena(t);
  const { data } = await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival });
  await rival.post(`/api/points/${data.id}/approve`);
  for (const action of ['approve', 'reject', 'dispute', 'withdraw']) {
    assert.equal((await rival.post(`/api/points/${data.id}/${action}`, { argument: 'no' })).status, 409);
    assert.equal((await admin.post(`/api/points/${data.id}/${action}`, { argument: 'no' })).status, 409);
  }
  assert.deepEqual(await scores(admin), [1, 0, 0]);
});

test('everyone can play against everyone, but only report their own battles', async (t) => {
  const { admin, rival, witness, ids } = await startArena(t);
  await witness.post('/api/points', { winnerId: ids.rival, loserId: ids.witness });
  const claim = (await witness.post('/api/points', { winnerId: ids.witness, loserId: ids.admin })).data.id;
  await admin.post(`/api/points/${claim}/approve`);
  assert.deepEqual(await scores(rival), [0, 1, 1]);
  assert.equal((await witness.post('/api/points', { winnerId: ids.admin, loserId: ids.rival })).status, 403);

  const { players, summary } = (await rival.get('/api/state')).data;
  assert.deepEqual(players.map((p) => p.rank), [3, 1, 1]);
  assert.equal(summary, 'Bob and carol share the throne. For now.');
});

// A dispute between the admin, who claims, and the rival.
async function startDispute(t) {
  const arena = await startArena(t);
  const { admin, rival, ids } = arena;
  const { id } = (await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival, reason: 'It was DNS' })).data;
  assert.equal((await rival.post(`/api/points/${id}/dispute`, { argument: '  ' })).status, 400);
  assert.equal((await rival.post(`/api/points/${id}/dispute`, { argument: 'It worked on my machine' })).status, 200);
  const act = (client, action, body) => client.post(`/api/points/${id}/${action}`, body);
  const actions = async (client) => (await find(client, id)).actions;
  return { ...arena, id, act, actions };
}

// More players who have signed in before.
async function addPlayers(url, db, admin, names) {
  const clients = [];
  for (const username of names) {
    await admin.post('/api/admin/users', { username, password: PASSWORD });
    db.exec('UPDATE users SET must_change_password = 0');
    const client = createClient(url);
    await client.post('/api/login', { username, password: PASSWORD });
    clients.push(client);
  }
  return clients;
}

test('both sides of a dispute can keep answering, in turns, until one gives in', async (t) => {
  const { admin, rival, witness, id, act, actions } = await startDispute(t);
  assert.deepEqual(await actions(admin), ['answer', 'summon', 'reject']);
  assert.deepEqual(await actions(rival), ['approve'], 'the claimant gets to answer before the others are called in');
  assert.deepEqual(await actions(witness), []);
  assert.equal((await act(rival, 'answer', { argument: 'And another thing' })).status, 409);
  assert.equal((await act(admin, 'answer', { argument: ' ' })).status, 400);

  await act(admin, 'answer', { argument: 'Your machine is not production' });
  assert.deepEqual(await actions(admin), ['summon', 'reject']);
  assert.deepEqual(await actions(rival), ['answer', 'summon', 'approve']);
  await act(rival, 'answer', { argument: 'It should be' });
  await act(admin, 'answer', { argument: 'It is not' });

  // Everyone can read along.
  const { dispute, answers } = await find(witness, id);
  assert.equal(dispute, 'It worked on my machine');
  assert.deepEqual(answers.map((a) => a.text), ['Your machine is not production', 'It should be', 'It is not']);

  assert.equal((await act(rival, 'reject')).status, 409);
  await act(rival, 'approve');
  assert.deepEqual(await scores(admin), [1, 0, 0]);
  assert.equal((await act(admin, 'answer', { argument: 'Ha' })).status, 409);
});

test('the claimant can back down from a dispute', async (t) => {
  const { admin, id, act } = await startDispute(t);
  await act(admin, 'reject');
  const point = await find(admin, id);
  assert.equal(point.status, 'rejected');
  assert.equal(point.byJury, false);
  assert.deepEqual(await scores(admin), [0, 0, 0]);
});

test('with one other player, their second opinion decides', async (t) => {
  const { admin, rival, witness, ids, id, act, actions } = await startDispute(t);
  assert.equal((await act(witness, 'vote', { sideId: ids.rival })).status, 409, 'nobody asked yet');
  assert.equal((await act(admin, 'summon')).status, 200);
  assert.deepEqual(await actions(admin), ['answer', 'reject'], 'arguing and giving in are still possible');
  assert.deepEqual(await actions(witness), ['vote']);
  assert.equal((await act(rival, 'vote', { sideId: ids.rival })).status, 409);
  assert.equal((await act(witness, 'vote', { sideId: ids.witness })).status, 400);
  assert.equal((await act(witness, 'vote', { sideId: ids.rival, remark: 'x'.repeat(301) })).status, 400);
  assert.deepEqual((await find(rival, id)).votes, []);

  assert.equal((await act(witness, 'vote', { sideId: ids.rival, remark: 'Works for me too' })).data.status, 'rejected');
  const point = await find(rival, id);
  assert.equal(point.byJury, true);
  assert.deepEqual(point.votes.map(({ userId, sideId, remark }) => [userId, sideId, remark]), [[ids.witness, ids.rival, 'Works for me too']]);
  const { players } = (await admin.get('/api/state')).data;
  assert.deepEqual(players.map((p) => [p.claimsRejected, p.disputesWon, p.verdictsGiven]), [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
});

test('with three or more others, the first side with two verdicts wins', async (t) => {
  const { url, db, admin, rival, witness, ids, id, act, actions } = await startDispute(t);
  const [dave, erin] = await addPlayers(url, db, admin, ['dave', 'erin']);
  await act(admin, 'answer', { argument: 'No' });
  await act(rival, 'summon');
  assert.equal((await find(dave, id)).votesNeeded, 2);
  assert.equal((await act(witness, 'vote', { sideId: ids.rival })).data.status, 'disputed');
  assert.deepEqual(await actions(witness), []);
  assert.equal((await act(witness, 'vote', { sideId: ids.rival })).status, 409, 'one verdict per person');
  assert.equal((await act(dave, 'vote', { sideId: ids.admin })).data.status, 'disputed');
  assert.equal((await act(erin, 'vote', { sideId: ids.admin })).data.status, 'approved');
  assert.deepEqual((await scores(admin)).slice(0, 2), [1, 0]);
});

test('a dispute does not get stuck when players leave or never showed up', async (t) => {
  const { url, db, admin, rival, witness, ids, id, act } = await startDispute(t);
  // Accounts that nobody has used yet do not count as others.
  for (const username of ['ghost', 'phantom']) await admin.post('/api/admin/users', { username, password: PASSWORD });
  await act(admin, 'summon');
  assert.equal((await find(witness, id)).votesNeeded, 1);

  const [dave, erin] = await addPlayers(url, db, admin, ['dave', 'erin']);
  await act(witness, 'vote', { sideId: ids.admin });
  assert.equal((await find(rival, id)).status, 'disputed');
  const { users } = (await admin.get('/api/admin')).data;
  const leaving = users.filter((user) => !['alice', 'bob', 'carol', 'dave'].includes(user.username));
  for (const user of leaving) await admin.patch(`/api/admin/users/${user.id}`, { isActive: false });
  assert.equal((await find(rival, id)).status, 'approved', 'one verdict is enough for the two who are left');
  assert.equal((await dave.get('/api/state')).status, 200);
  assert.equal((await erin.get('/api/state')).status, 401);
});
