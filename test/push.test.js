import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../server/db.js';
import { createPush } from '../server/push.js';
import { PASSWORD, createClient, startArena } from './helpers.js';

const service = 'https://fcm.googleapis.com/fcm/send/';

function subscription(name, endpoint = service + name) {
  const device = createECDH('prime256v1');
  return { endpoint, keys: { p256dh: device.generateKeys('base64url'), auth: randomBytes(16).toString('base64url') } };
}

// An arena where both contenders have a phone, and a push service that writes everything down.
async function startPhones(t) {
  const inbox = [];
  const gone = new Set();
  const sendPush = async ({ endpoint }, payload) => {
    const phone = endpoint.replace(service, '');
    if (gone.has(phone)) throw Object.assign(new Error('Gone'), { statusCode: 410 });
    inbox.push({ phone, ...JSON.parse(payload) });
  };
  const arena = await startArena(t, { sendPush });
  assert.equal((await arena.admin.post('/api/push', subscription('alice'))).status, 204);
  assert.equal((await arena.rival.post('/api/push', subscription('bob'))).status, 204);
  const received = () => inbox.splice(0).map(({ phone, title }) => `${phone}: ${title}`);
  const devices = () => arena.db.prepare('SELECT endpoint FROM push_subscriptions ORDER BY endpoint').all()
    .map(({ endpoint }) => endpoint.replace(service, ''));
  return { ...arena, inbox, gone, received, devices };
}

test('every move in a claim reaches the opponent, and only the opponent', async (t) => {
  const { admin, rival, ids, inbox, received } = await startPhones(t);
  const claim = async (reason) => (await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival, reason })).data.id;

  const first = await claim('Tabs beat spaces');
  assert.deepEqual(inbox, [{
    phone: 'bob', title: 'Alice claims you were wrong', body: '“Tabs beat spaces” Respond.', url: '/disputes', tag: `point-${first}`
  }]);
  received();
  await rival.post(`/api/points/${first}/approve`);
  assert.deepEqual(received(), ['alice: Bob approved your point']);

  const second = await claim();
  await rival.post(`/api/points/${second}/reject`);
  assert.deepEqual(received(), ['bob: Alice claims you were wrong', 'alice: Bob rejected your claim']);
  await admin.post(`/api/points/${second}/reject`);
  assert.deepEqual(received(), ['bob: Alice let it go']);

  const third = await claim();
  await rival.post(`/api/points/${third}/dispute`, { argument: 'Source?' });
  await admin.post(`/api/points/${third}/reject`);
  assert.deepEqual(received(), ['bob: Alice claims you were wrong', 'alice: Bob is contesting your victory', 'bob: Alice lost the dispute']);

  const fourth = await claim();
  await admin.post(`/api/points/${fourth}/withdraw`);
  assert.deepEqual(received(), ['bob: Alice claims you were wrong']);

  await admin.post('/api/points', { winnerId: ids.rival, loserId: ids.admin });
  assert.deepEqual(received(), ['bob: Alice has admitted defeat']);
});

test('the third defeat in a row is announced to the loser, once', async (t) => {
  const { rival, ids, received } = await startPhones(t);
  const confess = () => rival.post('/api/points', { winnerId: ids.admin, loserId: ids.rival });
  await confess();
  await confess();
  assert.equal(received().length, 2);
  await confess();
  assert.deepEqual(received(), ['alice: Bob has admitted defeat', 'bob: You are now an Unreliable Source']);
  await confess();
  assert.deepEqual(received(), ['alice: Bob has admitted defeat']);
});

test('a second opinion reaches the others, and the verdict reaches both sides', async (t) => {
  const { admin, rival, witness, ids, received } = await startPhones(t);
  await witness.post('/api/push', subscription('carol'));
  for (let i = 0; i < 2; i++) await rival.post('/api/points', { winnerId: ids.admin, loserId: ids.rival });
  const { id } = (await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival })).data;
  await rival.post(`/api/points/${id}/dispute`, { argument: 'No' });
  received();
  await admin.post(`/api/points/${id}/answer`, { argument: 'Yes' });
  assert.deepEqual(received(), ['bob: Alice has an answer to that']);
  await rival.post(`/api/points/${id}/summon`);
  assert.deepEqual(received(), ['alice: Bob asked for a second opinion', 'carol: Who is right, Alice or Bob?']);
  await witness.post(`/api/points/${id}/vote`, { sideId: ids.admin });
  assert.deepEqual(received(), ['alice: The verdict is in: Bob was wrong', 'bob: The verdict is in: Alice was right', 'bob: You are now an Unreliable Source']);
});

test('whoever stays silent gets one reminder, and hears it when the time is up', async (t) => {
  const { admin, rival, witness, ids, wait, received } = await startPhones(t);
  await witness.post('/api/push', subscription('carol'));
  const { id } = (await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival })).data;
  received();
  wait(0.9);
  assert.deepEqual(received(), []);
  wait(0.2);
  assert.deepEqual(received(), ['bob: Alice is still waiting for you']);
  wait(0.5);
  assert.deepEqual(received(), []);
  wait(1.5);
  assert.deepEqual(received(), ['alice: Time is up, the others decide', 'bob: Time is up, the others decide', 'carol: Who is right, Alice or Bob?']);
  wait(1.1);
  assert.deepEqual(received(), ['carol: Your verdict is still missing']);
  await witness.post(`/api/points/${id}/vote`, { sideId: ids.admin });
  received();

  // With two players nobody else can decide, so silence loses. A new turn gets a new reminder.
  await admin.patch(`/api/admin/users/${ids.witness}`, { isActive: false });
  const second = (await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival })).data.id;
  wait(1.1);
  await rival.post(`/api/points/${second}/dispute`, { argument: 'No' });
  received();
  wait(1.1);
  assert.deepEqual(received(), ['alice: Bob is still waiting for you']);
  wait(2);
  assert.deepEqual(received(), ['bob: Alice ran out of time', 'alice: You ran out of time']);
});

test('a device goes quiet when it signs out, not when its session runs out', async (t) => {
  const { url, db, admin, rival, ids, devices } = await startPhones(t);
  const tablet = createClient(url);
  await tablet.post('/api/login', { username: 'bob', password: PASSWORD });
  await tablet.post('/api/push', subscription('tablet'));
  assert.deepEqual(devices(), ['alice', 'bob', 'tablet']);
  await tablet.post('/api/logout');
  assert.deepEqual(devices(), ['alice', 'bob']);

  db.prepare("UPDATE sessions SET expires_at = '2000-01-01' WHERE user_id = ?").run(ids.rival);
  await tablet.post('/api/login', { username: 'carol', password: PASSWORD }); // cleans up expired sessions
  assert.equal((await rival.get('/api/state')).status, 401);
  assert.deepEqual(devices(), ['alice', 'bob']);

  await admin.patch(`/api/admin/users/${ids.rival}`, { isActive: false });
  assert.deepEqual(devices(), ['alice']);
  await admin.delete('/api/push');
  assert.deepEqual(devices(), []);
});

test('a phone that changes hands only follows its new operator', async (t) => {
  const { admin, rival, witness, ids, received } = await startPhones(t);
  const phone = subscription('bob');
  await witness.post('/api/push', phone);
  await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival });
  assert.deepEqual(received(), []);
  await rival.post('/api/push', phone);
  await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival });
  assert.deepEqual(received(), ['bob: Alice claims you were wrong']);
});

test('a device that no longer exists is forgotten and does not get in the way', async (t) => {
  const { admin, ids, gone, devices } = await startPhones(t);
  gone.add('bob');
  assert.equal((await admin.post('/api/points', { winnerId: ids.admin, loserId: ids.rival })).status, 201);
  await new Promise(setImmediate);
  assert.deepEqual(devices(), ['alice']);
});

test('the server only calls real push services', async (t) => {
  const { url, rival, devices } = await startPhones(t);
  const refused = [
    'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'https://192.168.1.1/admin', 'https://localhost/x',
    'https://fcm.googleapis.com.evil.example/x', 'https://evilpush.apple.com.example/x', 'https://notpush.apple.com@evil.example/x', 'nonsense', undefined
  ];
  for (const endpoint of refused) {
    assert.equal((await rival.post('/api/push', { ...subscription('x'), endpoint })).status, 400, endpoint);
  }
  assert.equal((await rival.post('/api/push', { endpoint: `${service}x`, keys: { p256dh: 'AAAA', auth: 'AAAA' } })).status, 400);
  assert.equal((await rival.post('/api/push', { endpoint: `${service}x` })).status, 400);
  assert.equal((await rival.post('/api/push', subscription('', 'https://web.push.apple.com/abc'))).status, 204);
  assert.equal((await createClient(url).post('/api/push', subscription('x'))).status, 401);
  assert.deepEqual(devices(), ['alice', 'bob', 'https://web.push.apple.com/abc']);
});

test('a game from before is upgraded without losing anything, and the push keys survive a restart', () => {
  const directory = mkdtempSync(join(tmpdir(), 'skillissue-'));
  try {
    const file = join(directory, 'old.db');
    // How version 2 left it: a finished season, a running one with an open dispute, and a spectator.
    let db = openDatabase(file, 2);
    const { publicKey } = createPush(db);
    db.exec(`
      INSERT INTO users (id, username, display_name, title, password_hash, created_at) VALUES
        (1, 'a', 'A', 'Mine', 'x', '2026-01-01'), (2, 'b', 'B', 'The Counterargument', 'x', '2026-01-01'), (3, 'c', 'C', 'Spectator', 'x', '2026-01-01');
      UPDATE seasons SET player1_id = 1, player2_id = 2, ended_at = '2026-02-01';
      INSERT INTO seasons (id, number, player1_id, player2_id, started_at) VALUES (2, 2, 1, 2, '2026-02-01');
      INSERT INTO points (id, season_id, winner_id, loser_id, created_by, reason, status, created_at, dispute, disputed_at) VALUES
        (1, 2, 1, 2, 1, 'old', 'disputed', '2026-02-02', 'no', '2026-02-03')`);
    db.close();

    db = openDatabase(file);
    assert.deepEqual(db.prepare('SELECT title, must_change_password AS must FROM users ORDER BY id').all().map((row) => [row.title, row.must]),
      [['Mine', 0], ['The Counterargument', 0], ['The New Challenger', 0]]);
    assert.deepEqual(db.prepare('SELECT player1_id AS one, player2_id AS two FROM seasons ORDER BY number').all().map((row) => [row.one, row.two]), [[1, 2], [null, null]]);
    assert.deepEqual({ ...db.prepare('SELECT status, dispute, jury_at FROM points').get() }, { status: 'disputed', dispute: 'no', jury_at: null });
    // The deadline is newer than this dispute, so its time starts now.
    const { turn_at: turnAt } = db.prepare('SELECT turn_at FROM points').get();
    assert.equal(new Date(turnAt).toISOString(), turnAt);
    assert.ok(Math.abs(Date.now() - Date.parse(turnAt)) < 60_000);
    assert.equal(createPush(db).publicKey, publicKey);
    assert.throws(() => createPush(db, { contact: 'not a contact' }));
    db.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
