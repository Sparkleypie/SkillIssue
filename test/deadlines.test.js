import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PASSWORD, addPlayers, createClient, find, scores, startArena, startDispute } from './helpers.js';

test('an ignored claim goes to the other players, or counts when there are none', async (t) => {
  const { admin, rival, witness, ids, wait } = await startArena(t);
  const claim = async () => (await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival })).data.id;
  const first = await claim();
  assert.equal((await find(rival, first)).timeout, 'jury');
  wait(2.9);
  assert.equal((await find(rival, first)).status, 'pending');
  wait(0.2);
  assert.deepEqual((await find(witness, first)).actions, ['vote']);
  assert.deepEqual((await find(rival, first)).actions, ['answer', 'approve'], 'better late than never');
  assert.deepEqual((await find(admin, first)).actions, ['reject']);
  await witness.post(`/api/points/${first}/vote`, { sideId: ids.admin });
  assert.equal((await find(rival, first)).byJury, true);

  await admin.patch(`/api/admin/users/${ids.witness}`, { isActive: false });
  const second = await claim();
  assert.equal((await find(rival, second)).timeout, 'approved');
  wait(3);
  const point = await find(rival, second);
  assert.deepEqual([point.status, point.byClock, point.byJury], ['approved', true, false]);
  assert.deepEqual((await scores(admin)).slice(0, 2), [2, 0]);
});

test('every turn has its own three days, for the claimant too', async (t) => {
  const { admin, rival, ids, wait, id, act } = await startDispute(t);
  await admin.patch(`/api/admin/users/${ids.witness}`, { isActive: false });
  wait(2);
  await act(admin, 'answer', { argument: 'No' });
  wait(2);
  await act(rival, 'answer', { argument: 'Yes' });
  wait(2);
  const open = await find(admin, id);
  assert.deepEqual([open.status, open.turnId, open.timeout], ['disputed', ids.admin, 'rejected']);
  wait(1);
  assert.equal((await find(admin, id)).status, 'rejected');

  // Not fighting a rejection is accepting it. That is nothing to bother the others with.
  await admin.patch(`/api/admin/users/${ids.witness}`, { isActive: true });
  const next = (await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival })).data.id;
  await rival.post(`/api/points/${next}/reject`);
  wait(3);
  assert.equal((await find(admin, next)).status, 'rejected');
});

test('when second opinions take too long, being ahead is enough', async (t) => {
  const { url, db, admin, rival, witness, ids, wait, id, act } = await startDispute(t);
  const [dave, erin] = await addPlayers(url, db, admin, ['dave', 'erin']);
  await act(admin, 'summon');
  await act(witness, 'vote', { sideId: ids.rival });
  await act(dave, 'vote', { sideId: ids.admin });
  await act(admin, 'answer', { argument: 'Playing for time' });
  wait(3);
  assert.deepEqual([(await find(rival, id)).status, (await find(rival, id)).votesNeeded], ['disputed', 1], 'a draw decides nothing');
  assert.equal((await act(erin, 'vote', { sideId: ids.admin })).data.status, 'approved');

  const next = (await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival })).data.id;
  await rival.post(`/api/points/${next}/reject`);
  await admin.post(`/api/points/${next}/summon`);
  await witness.post(`/api/points/${next}/vote`, { sideId: ids.rival });
  assert.equal((await find(rival, next)).status, 'disputed');
  wait(3);
  assert.equal((await find(rival, next)).status, 'rejected');
});

test('a draw with nobody left to break it goes back to the two of them', async (t) => {
  const { url, db, admin, rival, witness, ids, wait, id, act, actions } = await startDispute(t);
  const [dave] = await addPlayers(url, db, admin, ['dave', 'erin']);
  await act(admin, 'summon');
  await act(witness, 'vote', { sideId: ids.rival });
  await act(dave, 'vote', { sideId: ids.admin });
  const { users } = (await admin.get('/api/admin')).data;
  for (const { id: other } of users.slice(2)) await admin.patch(`/api/admin/users/${other}`, { isActive: false });
  assert.equal((await find(rival, id)).status, 'disputed', 'a draw is not a win for the claimant');
  wait(3);
  assert.deepEqual([(await find(rival, id)).juryAt, (await find(rival, id)).status], [null, 'disputed']);
  assert.deepEqual(await actions(admin), ['answer', 'reject']);
  wait(3);
  assert.equal((await find(rival, id)).status, 'rejected');
});

test('the clock only starts once someone can actually respond', async (t) => {
  const { url, admin, ids, wait } = await startArena(t);
  await admin.patch(`/api/admin/users/${ids.witness}`, { isActive: false });
  await admin.patch(`/api/admin/users/${ids.rival}`, { isActive: false });
  const dave = (await admin.post('/api/admin/users', { username: 'dave', password: PASSWORD })).data.user.id;
  const { id } = (await admin.post('/api/points', { winnerId: ids.admin, loserId: dave })).data;
  wait(30);
  assert.deepEqual([(await find(admin, id)).status, (await find(admin, id)).dueAt], ['pending', null]);

  const newcomer = createClient(url);
  await newcomer.post('/api/login', { username: 'dave', password: PASSWORD });
  await newcomer.post('/api/me/password', { currentPassword: PASSWORD, newPassword: 'my-own-password' });
  wait(2.9);
  assert.deepEqual((await find(newcomer, id)).actions, ['approve', 'dispute', 'reject']);
  wait(0.1);
  assert.equal((await find(newcomer, id)).status, 'approved');
});
