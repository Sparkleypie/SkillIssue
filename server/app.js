import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  SESSION_COOKIE, createSessions, createThrottle, hashPassword, hashToken, readCookie, verifyDecoy, verifyPassword
} from './auth.js';
import { transaction } from './db.js';
import { ACHIEVEMENTS, SALTY_STREAK, commentary, scoreSeason } from './game.js';
import { MESSAGES, createPush, readSubscription } from './push.js';

const DEFAULT_TITLES = ['The Dark Debugger', 'The Counterargument'];
const DEFAULT_REASON = 'I told you so.';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => { throw new HttpError(status, message); };

function text(value, label, { min = 0, max }) {
  if (value !== undefined && value !== null && typeof value !== 'string') fail(400, `${label} must be text.`);
  const clean = (value ?? '').trim();
  if (clean.length < min) fail(400, min === 1 ? `${label} is required.` : `${label} needs at least ${min} characters.`);
  if (clean.length > max) fail(400, `${label} can be at most ${max} characters.`);
  return clean;
}

function readUsername(value) {
  const username = text(value, 'Username', { min: 2, max: 32 });
  if (!/^[A-Za-z0-9._-]+$/.test(username)) fail(400, 'Username can only contain letters, numbers, dots, dashes and underscores.');
  return username;
}

function readPassword(value) {
  if (typeof value !== 'string' || value.length < 8) fail(400, 'Password needs at least 8 characters.');
  if (value.length > 200) fail(400, 'Password can be at most 200 characters.');
  return value;
}

const readDisplayName = (value) => text(value, 'Display name', { min: 1, max: 24 });
const readTitle = (value) => text(value, 'Title', { max: 40 });

function readFlag(value, label) {
  if (typeof value !== 'boolean') fail(400, `${label} must be true or false.`);
  return value ? 1 : 0;
}

const now = () => new Date().toISOString();

export function createApp({
  db, version = 'dev', staticDir, trustProxy = 'loopback, linklocal, uniquelocal', pushContact, sendPush
}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);

  const sessions = createSessions(db);
  const loginThrottle = createThrottle();
  const sql = prepareStatements(db);
  const live = createLiveUpdates();
  const push = createPush(db, { contact: pushContact, send: sendPush });

  // --- helpers -------------------------------------------------------------

  const hasUsers = () => Boolean(sql.anyUser.get());
  const currentSeason = () => sql.currentSeason.get();

  const publicUser = (user) => ({
    id: user.id, username: user.username, displayName: user.display_name, title: user.title,
    isAdmin: Boolean(user.is_admin), isActive: Boolean(user.is_active), createdAt: user.created_at,
    mustChangePassword: Boolean(user.must_change_password)
  });

  function startSession(req, res, userId) {
    res.cookie(SESSION_COOKIE, sessions.create(userId), {
      httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/', maxAge: sessions.maxAge
    });
  }

  function signOutEverywhere(userId) {
    sessions.destroyAllFor(userId);
    live.disconnect(userId);
  }

  function insertUser({ username, displayName, title, passwordHash, isAdmin, mustChangePassword }) {
    if (sql.userByName.get(username)) fail(409, 'That username is already taken.');
    const season = currentSeason();
    const slot = season.player1_id === null ? 1 : season.player2_id === null ? 2 : null;
    const id = Number(sql.insertUser.run(
      username, displayName, title || (slot ? DEFAULT_TITLES[slot - 1] : 'Spectator'), passwordHash, isAdmin,
      mustChangePassword, now()
    ).lastInsertRowid);
    // The first two operators automatically become the contenders.
    if (slot === 1) sql.setContenders.run(id, season.player2_id, season.id);
    if (slot === 2) sql.setContenders.run(season.player1_id, id, season.id);
    return sql.userById.get(id);
  }

  // What the signed-in user may still do with a claim. Nobody can approve their own genius,
  // and every open claim ends with one side giving in.
  function allowedActions(point, userId, seasonEnded) {
    if (seasonEnded) return [];
    if (point.status === 'pending') {
      if (userId === point.loser_id) return ['approve', 'dispute', 'reject'];
      if (userId === point.winner_id) return ['withdraw'];
    }
    if (point.status === 'disputed') {
      if (userId === point.loser_id) return ['approve'];
      if (userId === point.winner_id) return ['reject'];
    }
    return [];
  }

  const toPoint = (row) => ({
    id: row.id, winnerId: row.winner_id, loserId: row.loser_id, createdBy: row.created_by,
    reason: row.reason, status: row.status, createdAt: row.created_at,
    dispute: row.dispute, disputedAt: row.disputed_at, decidedAt: row.decided_at
  });

  // Tells the other contender what `actor` just did with a claim.
  function notifyOpponent(event, actor, pointId) {
    const point = sql.pointById.get(pointId);
    const opponentId = point.winner_id === actor.id ? point.loser_id : point.winner_id;
    push.notify(opponentId, MESSAGES[event](actor.display_name, point), `point-${point.id}`);
    if (point.status !== 'approved') return;

    const season = currentSeason();
    const { players } = scoreSeason(sql.pointsOfSeason.all(season.id).map(toPoint), [season.player1_id, season.player2_id]);
    if (players.get(point.loser_id)?.losingStreak === SALTY_STREAK) push.notify(point.loser_id, MESSAGES.salty(), 'salty');
  }

  function buildState(user, seasonNumber) {
    const season = seasonNumber === undefined ? currentSeason() : sql.seasonByNumber.get(seasonNumber);
    if (!season) fail(404, 'That season does not exist.');

    const points = sql.pointsOfSeason.all(season.id).map((row) => ({
      ...toPoint(row), actions: allowedActions(row, user.id, season.ended_at !== null)
    }));

    const slots = [season.player1_id, season.player2_id];
    const result = scoreSeason(points, slots);
    const players = slots.map((id) => {
      if (id === null) return null;
      const { displayName, title, isActive } = publicUser(sql.userById.get(id));
      return { id, displayName, title, isActive, ...result.players.get(id) };
    });
    const { lines, summary } = commentary(players);
    players.forEach((player, index) => { if (player) player.line = lines[index]; });

    return {
      me: publicUser(user),
      season: { number: season.number, startedAt: season.started_at, endedAt: season.ended_at },
      seasons: sql.seasons.all().map(({ number }) => number),
      players, summary, points,
      months: result.months,
      hallOfShame: result.hallOfShame,
      achievements: ACHIEVEMENTS.map(({ id, name, rule, goal }) => ({ id, name, rule, goal }))
    };
  }

  // --- middleware ----------------------------------------------------------

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin'
    });
    next();
  });

  const api = express.Router();
  app.use('/api', api);

  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Browsers say where a request comes from. Anything that is not this site may not change data.
    const site = req.get('Sec-Fetch-Site');
    if (req.method !== 'GET' && site && site !== 'same-origin' && site !== 'none') fail(403, 'Cross-site request refused.');
    next();
  });
  api.use(express.json({ limit: '20kb' }));
  api.use((req, res, next) => {
    req.body ??= {};
    req.user = sessions.findUser(readCookie(req, SESSION_COOKIE));
    next();
  });

  // --- public endpoints ----------------------------------------------------

  api.get('/health', (req, res) => {
    sql.anyUser.get();
    res.json({ status: 'ok', version });
  });

  api.get('/session', (req, res) => {
    res.json({ setupRequired: !hasUsers(), user: req.user ? publicUser(req.user) : null, version });
  });

  api.post('/setup', async (req, res) => {
    const alreadyDone = () => hasUsers() && fail(409, 'Setup has already been completed.');
    alreadyDone();
    const username = readUsername(req.body.username);
    const displayName = readDisplayName(req.body.displayName || username);
    const passwordHash = await hashPassword(readPassword(req.body.password));
    const user = transaction(db, () => {
      alreadyDone();
      return insertUser({ username, displayName, title: '', passwordHash, isAdmin: 1, mustChangePassword: 0 });
    });
    startSession(req, res, user.id);
    res.status(201).json({ user: publicUser(user) });
  });

  api.post('/login', async (req, res) => {
    const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const key = `${req.ip}|${username.toLowerCase().slice(0, 64)}`;
    if (loginThrottle.isBlocked(key)) fail(429, 'Too many failed attempts. Reflect on your choices for ten minutes.');

    // Counted up front, so attempts fired in parallel cannot slip past the limit.
    loginThrottle.fail(key);
    const user = sql.userByName.get(username);
    const usable = user && user.is_active && password.length <= 200;
    const valid = usable ? await verifyPassword(password, user.password_hash) : await verifyDecoy(password.slice(0, 200));
    if (!valid) fail(401, 'ACCESS DENIED. Check your credentials.');

    loginThrottle.clear(key);
    startSession(req, res, user.id);
    res.json({ user: publicUser(user) });
  });

  api.post('/logout', (req, res) => {
    sessions.destroy(readCookie(req, SESSION_COOKIE));
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.status(204).end();
  });

  // --- signed-in endpoints -------------------------------------------------

  api.use((req, res, next) => {
    if (!req.user) fail(401, 'Identity verification required.');
    next();
  });

  api.post('/me/password', async (req, res) => {
    const key = `password|${req.user.id}`;
    if (loginThrottle.isBlocked(key)) fail(429, 'Too many failed attempts. Try again in ten minutes.');
    const next = readPassword(req.body.newPassword);
    const current = typeof req.body.currentPassword === 'string' ? req.body.currentPassword.slice(0, 200) : '';
    loginThrottle.fail(key);
    if (!(await verifyPassword(current, req.user.password_hash))) fail(403, 'Your current password is not correct.');
    loginThrottle.clear(key);
    if (await verifyPassword(next, req.user.password_hash)) fail(400, 'That is the password you already have. Pick a new one.');
    sql.updatePassword.run(await hashPassword(next), 0, req.user.id);
    signOutEverywhere(req.user.id);
    startSession(req, res, req.user.id);
    res.status(204).end();
  });

  // An admin knows the password of a new or reset account. Until its owner has picked another
  // one, everything below this line is off limits.
  api.use((req, res, next) => {
    if (req.user.must_change_password) fail(403, 'Choose your own password first.');
    next();
  });

  api.get('/state', (req, res) => {
    const { season } = req.query;
    if (season !== undefined && !/^\d{1,6}$/.test(season)) fail(400, 'Season must be a number.');
    res.json(buildState(req.user, season === undefined ? undefined : Number(season)));
  });

  api.get('/events', (req, res) => live.connect(req, res, req.user.id));

  api.patch('/me', (req, res) => {
    sql.updateProfile.run(readDisplayName(req.body.displayName), readTitle(req.body.title), req.user.id);
    live.broadcast();
    res.json({ user: publicUser(sql.userById.get(req.user.id)) });
  });

  api.get('/push', (req, res) => res.json({ publicKey: push.publicKey }));

  // Also called by devices that are already registered, to stay known after a new sign-in.
  api.post('/push', (req, res) => {
    const subscription = readSubscription(req.body) ?? fail(400, 'This browser uses an unknown notification service.');
    push.save(req.user.id, hashToken(readCookie(req, SESSION_COOKIE)), subscription);
    res.status(204).end();
  });

  api.delete('/push', (req, res) => {
    sessions.silence(readCookie(req, SESSION_COOKIE));
    res.status(204).end();
  });

  api.post('/points', (req, res) => {
    const season = currentSeason();
    const contenders = [season.player1_id, season.player2_id];
    if (contenders.includes(null)) fail(409, 'The arena needs two contenders first.');
    if (!contenders.includes(req.user.id)) fail(403, 'Spectators do not get to hand out points.');
    const { winnerId } = req.body;
    if (!contenders.includes(winnerId)) fail(400, 'That operator is not in the arena.');

    const reason = text(req.body.reason, 'Reason', { max: 500 }) || DEFAULT_REASON;
    const loserId = contenders.find((id) => id !== winnerId);
    const at = now();
    // Claiming your own point needs approval. Giving one away is an official admission of guilt.
    const isClaim = winnerId === req.user.id;
    const { lastInsertRowid } = sql.insertPoint.run(
      season.id, winnerId, loserId, req.user.id, reason,
      isClaim ? 'pending' : 'approved', at, isClaim ? null : at, isClaim ? null : req.user.id
    );
    const id = Number(lastInsertRowid);
    live.broadcast();
    notifyOpponent(isClaim ? 'claimed' : 'confessed', req.user, id);
    res.status(201).json({ id, status: isClaim ? 'pending' : 'approved' });
  });

  const OUTCOMES = { approve: 'approved', reject: 'rejected', withdraw: 'withdrawn', dispute: 'disputed' };

  api.post('/points/:id/:action', (req, res) => {
    const { id, action } = req.params;
    if (!Object.hasOwn(OUTCOMES, action)) fail(404, 'Unknown action.');
    const point = /^\d{1,12}$/.test(id) ? sql.pointById.get(Number(id)) : undefined;
    if (!point) fail(404, 'That claim does not exist.');
    if (!allowedActions(point, req.user.id, point.season_ended_at !== null).includes(action)) {
      fail(409, 'You cannot do that with this claim. It may have been settled already.');
    }
    if (action === 'dispute') {
      sql.disputePoint.run(text(req.body.argument, 'Your counterargument', { min: 1, max: 500 }), now(), point.id);
    } else {
      sql.decidePoint.run(OUTCOMES[action], now(), req.user.id, point.id);
    }
    live.broadcast();
    // Giving in to a dispute works both ways: the loser approves or the claimant rejects.
    const givesIn = point.status === 'disputed';
    if (action !== 'withdraw') notifyOpponent(givesIn ? 'conceded' : OUTCOMES[action], req.user, point.id);
    res.json({ id: point.id, status: OUTCOMES[action] });
  });

  // --- admin endpoints -----------------------------------------------------

  const admin = express.Router();
  api.use('/admin', (req, res, next) => {
    if (!req.user.is_admin) fail(403, 'Administrators only.');
    next();
  }, admin);

  const findUser = (id) =>
    (/^\d{1,12}$/.test(id) && sql.userById.get(Number(id))) || fail(404, 'That operator does not exist.');

  function readContenders({ player1Id, player2Id }) {
    for (const id of [player1Id, player2Id]) {
      if (id === null) continue;
      const user = Number.isInteger(id) ? sql.userById.get(id) : undefined;
      if (!user?.is_active) fail(400, 'Contenders must be active operators.');
    }
    if (player1Id !== null && player1Id === player2Id) fail(400, 'Fighting yourself is a different kind of app.');
    return [player1Id, player2Id];
  }

  admin.get('/', (req, res) => {
    const season = currentSeason();
    res.json({
      users: sql.allUsers.all().map(publicUser),
      season: {
        number: season.number, player1Id: season.player1_id, player2Id: season.player2_id,
        contendersLocked: Boolean(sql.anyPointInSeason.get(season.id))
      }
    });
  });

  admin.post('/users', async (req, res) => {
    const username = readUsername(req.body.username);
    const displayName = readDisplayName(req.body.displayName || username);
    const title = readTitle(req.body.title);
    const isAdmin = readFlag(req.body.isAdmin ?? false, 'Administrator');
    const passwordHash = await hashPassword(readPassword(req.body.password));
    const user = transaction(db, () => insertUser({ username, displayName, title, passwordHash, isAdmin, mustChangePassword: 1 }));
    live.broadcast();
    res.status(201).json({ user: publicUser(user) });
  });

  admin.patch('/users/:id', (req, res) => {
    const user = findUser(req.params.id);
    const { body } = req;
    const isAdmin = body.isAdmin === undefined ? user.is_admin : readFlag(body.isAdmin, 'Administrator');
    const isActive = body.isActive === undefined ? user.is_active : readFlag(body.isActive, 'Active');
    // Because you cannot demote or lock out yourself, there is always at least one admin left.
    if (user.id === req.user.id && (!isAdmin || !isActive)) fail(409, 'You cannot remove your own access.');
    sql.updateUser.run(
      body.displayName === undefined ? user.display_name : readDisplayName(body.displayName),
      body.title === undefined ? user.title : readTitle(body.title),
      isAdmin, isActive, user.id
    );
    if (!isActive) signOutEverywhere(user.id);
    live.broadcast();
    res.json({ user: publicUser(sql.userById.get(user.id)) });
  });

  admin.post('/users/:id/password', async (req, res) => {
    const user = findUser(req.params.id);
    if (user.id === req.user.id) fail(409, 'Change your own password in Settings.');
    sql.updatePassword.run(await hashPassword(readPassword(req.body.password)), 1, user.id);
    signOutEverywhere(user.id);
    res.status(204).end();
  });

  admin.delete('/users/:id', (req, res) => {
    const user = findUser(req.params.id);
    if (user.id === req.user.id) fail(409, 'You cannot delete yourself.');
    if (sql.hasHistory.get({ id: user.id })) {
      fail(409, `${user.display_name} is part of the permanent record. Deactivate the account instead.`);
    }
    transaction(db, () => {
      const season = currentSeason();
      const keep = (id) => (id === user.id ? null : id);
      sql.setContenders.run(keep(season.player1_id), keep(season.player2_id), season.id);
      sql.deleteUser.run(user.id);
    });
    live.disconnect(user.id);
    live.broadcast();
    res.status(204).end();
  });

  admin.put('/contenders', (req, res) => {
    const season = currentSeason();
    const [player1Id, player2Id] = readContenders(req.body);
    const samePair = [player1Id, player2Id].every((id) => [season.player1_id, season.player2_id].includes(id));
    if (!samePair && sql.anyPointInSeason.get(season.id)) {
      fail(409, 'This season already has evidence. Start a new season to change the contenders.');
    }
    sql.setContenders.run(player1Id, player2Id, season.id);
    live.broadcast();
    res.status(204).end();
  });

  admin.post('/seasons', (req, res) => {
    const [player1Id, player2Id] = readContenders(req.body);
    const number = transaction(db, () => {
      const season = currentSeason();
      const at = now();
      sql.expireOpenPoints.run(at, season.id);
      sql.endSeason.run(at, season.id);
      sql.insertSeason.run(season.number + 1, player1Id, player2Id, at);
      return season.number + 1;
    });
    live.broadcast();
    res.status(201).json({ number });
  });

  api.use(() => fail(404, 'Unknown endpoint.'));

  // --- web app -------------------------------------------------------------

  if (staticDir && existsSync(join(staticDir, 'index.html'))) {
    app.use('/assets', express.static(join(staticDir, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
    app.use(express.static(staticDir, { setHeaders: (res) => res.set('Cache-Control', 'no-cache') }));
    app.get('/{*path}', (req, res) => {
      res.set('Cache-Control', 'no-cache').sendFile('index.html', { root: staticDir });
    });
  }

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status ?? error.statusCode ?? 500;
    if (status >= 500) console.error(error);
    const message = error instanceof HttpError ? error.message
      : status >= 500 ? 'Something broke. Technically, that is our skill issue.' : 'That request makes no sense.';
    res.status(status).json({ error: message });
  });

  return { app, close: () => live.close() };
}

// Server-sent events. They only say "something changed"; clients then fetch what they may see.
function createLiveUpdates() {
  const connections = new Map();
  const heartbeat = setInterval(() => {
    for (const res of connections.keys()) res.write(': still here\n\n');
  }, 25_000);
  heartbeat.unref();

  return {
    connect(req, res, userId) {
      res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' });
      res.flushHeaders();
      res.write('retry: 3000\n\n');
      connections.set(res, userId);
      res.on('close', () => connections.delete(res));
    },
    broadcast() {
      for (const res of connections.keys()) res.write('event: changed\ndata: {}\n\n');
    },
    disconnect(userId) {
      for (const [res, id] of connections) {
        if (id !== userId) continue;
        connections.delete(res);
        res.end();
      }
    },
    close() {
      clearInterval(heartbeat);
      for (const res of connections.keys()) res.end();
      connections.clear();
    }
  };
}

function prepareStatements(db) {
  const statements = {
    anyUser: 'SELECT 1 FROM users LIMIT 1',
    allUsers: 'SELECT * FROM users ORDER BY id',
    userById: 'SELECT * FROM users WHERE id = ?',
    userByName: 'SELECT * FROM users WHERE username = ?',
    insertUser: `INSERT INTO users (username, display_name, title, password_hash, is_admin, must_change_password, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
    updateProfile: 'UPDATE users SET display_name = ?, title = ? WHERE id = ?',
    updateUser: 'UPDATE users SET display_name = ?, title = ?, is_admin = ?, is_active = ? WHERE id = ?',
    updatePassword: 'UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?',
    deleteUser: 'DELETE FROM users WHERE id = ?',
    hasHistory: `SELECT 1 WHERE EXISTS (SELECT 1 FROM points WHERE :id IN (winner_id, loser_id, created_by, decided_by))
                 OR EXISTS (SELECT 1 FROM seasons WHERE ended_at IS NOT NULL AND :id IN (player1_id, player2_id))`,

    seasons: 'SELECT number FROM seasons ORDER BY number DESC',
    currentSeason: 'SELECT * FROM seasons WHERE ended_at IS NULL ORDER BY number DESC LIMIT 1',
    seasonByNumber: 'SELECT * FROM seasons WHERE number = ?',
    setContenders: 'UPDATE seasons SET player1_id = ?, player2_id = ? WHERE id = ?',
    endSeason: 'UPDATE seasons SET ended_at = ? WHERE id = ?',
    insertSeason: 'INSERT INTO seasons (number, player1_id, player2_id, started_at) VALUES (?, ?, ?, ?)',

    pointsOfSeason: 'SELECT * FROM points WHERE season_id = ? ORDER BY id DESC',
    anyPointInSeason: 'SELECT 1 FROM points WHERE season_id = ? LIMIT 1',
    pointById: `SELECT points.*, seasons.ended_at AS season_ended_at
                FROM points JOIN seasons ON seasons.id = points.season_id WHERE points.id = ?`,
    insertPoint: `INSERT INTO points (season_id, winner_id, loser_id, created_by, reason, status, created_at, decided_at, decided_by)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    disputePoint: "UPDATE points SET status = 'disputed', dispute = ?, disputed_at = ? WHERE id = ?",
    decidePoint: 'UPDATE points SET status = ?, decided_at = ?, decided_by = ? WHERE id = ?',
    expireOpenPoints: `UPDATE points SET status = 'expired', decided_at = ?
                       WHERE season_id = ? AND status IN ('pending', 'disputed')`
  };
  return Object.fromEntries(Object.entries(statements).map(([name, query]) => [name, db.prepare(query)]));
}
