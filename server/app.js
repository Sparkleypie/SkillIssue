import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  SESSION_COOKIE, createSessions, createThrottle, hashPassword, hashToken, readCookie, verifyDecoy, verifyPassword
} from './auth.js';
import { transaction } from './db.js';
import { ACHIEVEMENTS, SALTY_STREAK, commentary, scoreSeason } from './game.js';
import { MESSAGES, createPush, readSubscription } from './push.js';

const DEFAULT_TITLES = [
  'The Dark Debugger', 'The Counterargument', 'The New Challenger', "The Devil's Advocate",
  'The Edge Case', 'The Unpaid Consultant', 'The Reply Guy', 'The Well Actually'
];
const DEFAULT_REASON = 'I told you so.';

const DAY = 24 * 60 * 60 * 1000;
// Silence is not a defense. Whoever has to respond gets one reminder, and then runs out of time.
const REMIND_AFTER = 1 * DAY;
const TIME_LIMIT = 3 * DAY;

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
    const defaultTitle = DEFAULT_TITLES[sql.allUsers.all().length % DEFAULT_TITLES.length];
    const { lastInsertRowid } = sql.insertUser.run(
      username, displayName, title || defaultTitle, passwordHash, isAdmin, mustChangePassword, now()
    );
    return sql.userById.get(lastInsertRowid);
  }

  // A point with everything that was said about it.
  function caseById(id) {
    const row = sql.pointById.get(id);
    return row && { ...row, answers: sql.answersOfPoint.all(id), votes: sql.votesOfPoint.all(id) };
  }

  function casesOf(season) {
    const byPoint = (rows) => Map.groupBy(rows, (row) => row.point_id);
    const answers = byPoint(sql.answersOfSeason.all(season.id));
    const votes = byPoint(sql.votesOfSeason.all(season.id));
    return sql.pointsOfSeason.all(season.id).map((row) => ({
      ...row, answers: answers.get(row.id) ?? [], votes: votes.get(row.id) ?? []
    }));
  }

  // Everyone who can give a second opinion: not the two who disagree, and not accounts nobody has used yet.
  const jurorsOf = (point) => sql.jurors.all(point.winner_id, point.loser_id).map(({ id }) => id);

  // One verdict is enough while there are few others. From three on it is the first side with two,
  // so the outcome does not depend on who happens to be fastest, and it can never end in a tie.
  // Once the time is up, being ahead is enough.
  const votesNeeded = (point) =>
    (!isOverdue(point) && new Set([...jurorsOf(point), ...point.votes.map((vote) => vote.user_id)]).size >= 3 ? 2 : 1);

  // --- deadlines

  const isOpen = (point) => point.status === 'pending' || point.status === 'disputed';
  const isOverdue = (point) => Date.now() - Date.parse(point.turn_at) >= TIME_LIMIT;
  const opponentOf = (point, id) => (id === point.winner_id ? point.loser_id : point.winner_id);

  // They take turns, and the claim itself was the first word of the claimant.
  const turnOf = (point) => opponentOf(point, point.answers.at(-1)?.user_id ?? (point.disputed_at ? point.loser_id : point.winner_id));

  // The accused said no without saying why, and the claimant has not done anything with that yet.
  const isBareRejection = (point) => point.status === 'disputed' && point.dispute === '' && !point.answers.length && !point.jury_at;

  // What happens when the time is up: the verdicts so far count, the others are called in, or
  // whoever stayed silent loses. Letting a rejection rest is the same as accepting it.
  function timeoutOf(point) {
    if (point.jury_at) return 'verdict';
    if (isBareRejection(point)) return 'rejected';
    if (jurorsOf(point).length) return 'jury';
    return turnOf(point) === point.loser_id ? 'approved' : 'rejected';
  }

  // Nobody loses to a clock they cannot see: it stands still until someone has signed in.
  const isPaused = (point) => !point.jury_at && Boolean(sql.userById.get(turnOf(point)).must_change_password);

  // What the signed-in user may still do with a claim. Nobody can approve their own genius.
  function allowedActions(point, userId, seasonEnded) {
    if (seasonEnded) return [];
    const isClaimant = userId === point.winner_id;
    const isAccused = userId === point.loser_id;
    if (point.status === 'pending') {
      if (isAccused) return ['approve', 'dispute', 'reject'];
      if (isClaimant) return ['withdraw'];
    }
    if (point.status === 'disputed') {
      if (!isClaimant && !isAccused) {
        const canVote = point.jury_at && jurorsOf(point).includes(userId) && !point.votes.some((vote) => vote.user_id === userId);
        return canVote ? ['vote'] : [];
      }
      const actions = [];
      if (turnOf(point) === userId) actions.push('answer');
      // The accused has to let the claimant answer first, or the others only hear one side.
      if (!point.jury_at && (isClaimant || point.answers.length) && jurorsOf(point).length) actions.push('summon');
      return [...actions, isAccused ? 'approve' : 'reject'];
    }
    return [];
  }

  const toPoint = (point) => ({
    id: point.id, winnerId: point.winner_id, loserId: point.loser_id, createdBy: point.created_by,
    reason: point.reason, status: point.status, createdAt: point.created_at,
    dispute: point.dispute, disputedAt: point.disputed_at,
    answers: point.answers.map(({ id, user_id, body, created_at }) => ({ id, userId: user_id, text: body, createdAt: created_at })),
    juryAt: point.jury_at,
    votes: point.votes.map(({ user_id, side_id, remark, created_at }) => ({ userId: user_id, sideId: side_id, remark, createdAt: created_at })),
    votesNeeded: point.status === 'disputed' && point.jury_at ? votesNeeded(point) : null,
    turnId: isOpen(point) ? turnOf(point) : null,
    dueAt: isOpen(point) && !isPaused(point) ? new Date(Date.parse(point.turn_at) + TIME_LIMIT).toISOString() : null,
    timeout: isOpen(point) ? timeoutOf(point) : null,
    decidedAt: point.decided_at, decidedBy: point.decided_by,
    byJury: isDecidedByNobody(point) && point.jury_at !== null,
    byClock: isDecidedByNobody(point) && point.jury_at === null
  });
  const isDecidedByNobody = (point) => point.decided_by === null && ['approved', 'rejected'].includes(point.status);

  // Closes a dispute once enough second opinions agree. Returns whether that happened.
  function settle(point) {
    if (point.status !== 'disputed' || !point.jury_at) return false;
    const forClaimant = point.votes.filter((vote) => vote.side_id === point.winner_id).length;
    const forAccused = point.votes.length - forClaimant;
    if (forClaimant === forAccused || Math.max(forClaimant, forAccused) < votesNeeded(point)) return false;
    sql.decidePoint.run(forClaimant > forAccused ? 'approved' : 'rejected', now(), null, point.id);
    return true;
  }

  // Fewer players can mean that a dispute already has enough second opinions.
  function settleOpenDisputes() {
    for (const { id } of sql.openDisputes.all()) if (settle(caseById(id))) announceVerdict(caseById(id));
  }

  // Runs every minute. One claim that goes wrong may not stop the others, or the server.
  function checkDeadlines() {
    let changed = false;
    for (const { id } of sql.openPoints.all()) {
      try {
        const point = caseById(id);
        if (isPaused(point)) continue;
        if (isOverdue(point)) changed = timeIsUp(point) || changed;
        else if (!point.reminded && Date.now() - Date.parse(point.turn_at) >= REMIND_AFTER) remind(point);
      } catch (error) {
        console.error(error);
      }
    }
    if (changed) live.broadcast();
  }

  // Returns whether anything changed.
  function timeIsUp(point) {
    const outcome = timeoutOf(point);
    if (outcome === 'verdict') {
      if (settle(point)) {
        announceVerdict(caseById(point.id));
        return true;
      }
      // No verdicts, or as many for one as for the other. The next one decides, if there is anyone left to give it.
      if (jurorsOf(point).some((id) => !point.votes.some((vote) => vote.user_id === id))) return false;
      sql.dismissJury.run(now(), point.id);
      return true;
    }
    if (outcome === 'jury') {
      sql.summonJury.run(now(), now(), point.id);
      tell(point.winner_id, 'timeForJury', nameOf(point.loser_id), point);
      tell(point.loser_id, 'timeForJury', nameOf(point.winner_id), point);
      callJurors(point);
      return true;
    }
    sql.decidePoint.run(outcome, now(), null, point.id);
    const [right, wrong] = outcome === 'approved' ? [point.winner_id, point.loser_id] : [point.loser_id, point.winner_id];
    tell(right, 'wonByClock', nameOf(wrong), point);
    tell(wrong, 'lostByClock', nameOf(right), point);
    announceStreak(caseById(point.id));
    return true;
  }

  function remind(point) {
    sql.markReminded.run(point.id);
    if (point.jury_at) {
      const voted = point.votes.map((vote) => vote.user_id);
      for (const id of jurorsOf(point)) if (!voted.includes(id)) tell(id, 'juryReminder', bothNames(point), point);
      return;
    }
    const consequence = isBareRejection(point) ? 'the rejection stands' : timeoutOf(point) === 'jury' ? 'the others decide' : 'you lose this one';
    const silent = turnOf(point);
    push.notify(silent, MESSAGES.reminder(nameOf(opponentOf(point, silent)), point, consequence), `point-${point.id}`);
  }

  // --- notifications -------------------------------------------------------

  const nameOf = (id) => sql.userById.get(id).display_name;
  const bothNames = (point) => `${nameOf(point.winner_id)} or ${nameOf(point.loser_id)}`;
  const tell = (userId, event, name, point) => push.notify(userId, MESSAGES[event](name, point), `point-${point.id}`);

  function callJurors(point) {
    for (const id of jurorsOf(point)) tell(id, 'juryDuty', bothNames(point), point);
  }

  function announceVerdict(point) {
    const [right, wrong] = point.status === 'approved' ? [point.winner_id, point.loser_id] : [point.loser_id, point.winner_id];
    tell(right, 'wonVerdict', nameOf(wrong), point);
    tell(wrong, 'lostVerdict', nameOf(right), point);
    announceStreak(point);
  }

  function announceStreak(point) {
    if (point.status !== 'approved') return;
    const season = currentSeason();
    const { players } = scoreSeason(casesOf(season).map(toPoint), sql.playersOfSeason.all({ season: season.id }).map(({ id }) => id));
    if (players.get(point.loser_id)?.losingStreak === SALTY_STREAK) push.notify(point.loser_id, MESSAGES.salty(), 'salty');
  }

  // Tells the opponent what `actor` just did, and the others when they are needed.
  function announce(event, actor, point) {
    tell(opponentOf(point, actor.id), event, actor.display_name, point);
    if (event === 'summoned') callJurors(point);
    announceStreak(point);
  }

  function buildState(user, seasonNumber) {
    const season = seasonNumber === undefined ? currentSeason() : sql.seasonByNumber.get(seasonNumber);
    if (!season) fail(404, 'That season does not exist.');

    const points = casesOf(season).map((point) => ({
      ...toPoint(point), actions: allowedActions(point, user.id, season.ended_at !== null)
    }));

    const users = sql.playersOfSeason.all({ season: season.id });
    const result = scoreSeason(points, users.map(({ id }) => id));
    const players = users.map((row) => {
      const { id, displayName, title, isActive } = publicUser(row);
      const tally = result.players.get(id);
      const rank = 1 + users.filter((other) => result.players.get(other.id).score > tally.score).length;
      return { id, displayName, title, isActive, rank, ...tally };
    });
    const { lines, summary } = commentary(players);
    players.forEach((player, index) => { player.line = lines[index]; });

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
    // Until now they could not respond to anything, so their time starts here.
    if (req.user.must_change_password) sql.restartClocks.run({ at: now(), id: req.user.id });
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
    const { winnerId, loserId } = req.body;
    for (const id of [winnerId, loserId]) {
      if (!Number.isInteger(id) || !sql.userById.get(id)?.is_active) fail(400, 'Pick an opponent who is in the arena. If you cannot, reload the app.');
    }
    if (winnerId === loserId) fail(400, 'Fighting yourself is a different kind of app.');
    if (![winnerId, loserId].includes(req.user.id)) fail(403, 'You can only report your own battles.');

    const reason = text(req.body.reason, 'Reason', { max: 500 }) || DEFAULT_REASON;
    const at = now();
    // Claiming your own point needs approval. Giving one away is an official admission of guilt.
    const isClaim = winnerId === req.user.id;
    const { lastInsertRowid } = sql.insertPoint.run(
      currentSeason().id, winnerId, loserId, req.user.id, reason,
      isClaim ? 'pending' : 'approved', at, isClaim ? null : at, isClaim ? null : req.user.id, isClaim ? at : null
    );
    const point = caseById(lastInsertRowid);
    live.broadcast();
    announce(isClaim ? 'claimed' : 'confessed', req.user, point);
    res.status(201).json({ id: point.id, status: point.status });
  });

  const decide = (status) => (point, user) => sql.decidePoint.run(status, now(), user.id, point.id);
  const readArgument = (body) => text(body.argument, 'Your counterargument', { min: 1, max: 500 });

  // What each action does, and what the opponent hears about it.
  const MOVES = {
    approve: { event: (point) => (point.status === 'disputed' ? 'conceded' : 'approved'), run: decide('approved') },
    // The accused can say no without a word, but whether that is the end of it is up to the claimant.
    reject: {
      event: (point) => (point.status === 'pending' ? 'rejected' : isBareRejection(point) ? 'dropped' : 'conceded'),
      run: (point, user) => (point.status === 'pending' ? sql.disputePoint.run('', now(), now(), point.id) : decide('rejected')(point, user))
    },
    withdraw: { event: () => null, run: decide('withdrawn') },
    dispute: { event: () => 'disputed', run: (point, user, body) => sql.disputePoint.run(readArgument(body), now(), now(), point.id) },
    answer: {
      event: () => 'answered',
      run(point, user, body) {
        sql.insertAnswer.run(point.id, user.id, readArgument(body), now());
        // The time for a second opinion keeps running, or an answer could stretch it forever.
        if (!point.jury_at) sql.restartClock.run(now(), point.id);
      }
    },
    summon: { event: () => 'summoned', run: (point) => sql.summonJury.run(now(), now(), point.id) },
    vote: {
      event: () => null,
      run(point, user, { sideId, remark }) {
        if (![point.winner_id, point.loser_id].includes(sideId)) fail(400, 'Pick one of the two.');
        sql.insertVote.run(point.id, user.id, sideId, text(remark, 'Your remark', { max: 300 }), now());
      }
    }
  };

  api.post('/points/:id/:action', (req, res) => {
    const { id, action } = req.params;
    if (!Object.hasOwn(MOVES, action)) fail(404, 'Unknown action.');
    const before = /^\d{1,12}$/.test(id) ? caseById(Number(id)) : undefined;
    if (!before) fail(404, 'That claim does not exist.');
    if (!allowedActions(before, req.user.id, before.season_ended_at !== null).includes(action)) {
      fail(409, 'You cannot do that with this claim. Something may have changed already.');
    }
    const byJury = transaction(db, () => {
      MOVES[action].run(before, req.user, req.body);
      return settle(caseById(before.id));
    });
    const after = caseById(before.id);
    live.broadcast();
    const event = MOVES[action].event(before);
    if (event) announce(event, req.user, after);
    if (byJury) announceVerdict(after);
    res.json({ id: after.id, status: after.status });
  });

  // --- admin endpoints -----------------------------------------------------

  const admin = express.Router();
  api.use('/admin', (req, res, next) => {
    if (!req.user.is_admin) fail(403, 'Administrators only.');
    next();
  }, admin);

  const findUser = (id) =>
    (/^\d{1,12}$/.test(id) && sql.userById.get(Number(id))) || fail(404, 'That operator does not exist.');

  admin.get('/', (req, res) => {
    res.json({ users: sql.allUsers.all().map(publicUser), season: { number: currentSeason().number } });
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
    if (!isActive) {
      signOutEverywhere(user.id);
      settleOpenDisputes();
    }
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
    sql.deleteUser.run(user.id);
    live.disconnect(user.id);
    settleOpenDisputes();
    live.broadcast();
    res.status(204).end();
  });

  // The whole game in one file, with everything that has not reached the main database file yet.
  admin.get('/backup', (req, res) => {
    res.attachment(`skillissue-${now().slice(0, 10)}.db`).type('application/vnd.sqlite3').send(Buffer.from(db.serialize()));
  });

  admin.post('/seasons', (req, res) => {
    const number = transaction(db, () => {
      const season = currentSeason();
      const at = now();
      sql.expireOpenPoints.run(at, season.id);
      sql.endSeason.run(at, season.id);
      sql.insertSeason.run(season.number + 1, at);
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

  const clock = setInterval(checkDeadlines, 60_000);
  clock.unref();

  return {
    app,
    checkDeadlines,
    close() {
      clearInterval(clock);
      live.close();
    }
  };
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
                 OR EXISTS (SELECT 1 FROM votes WHERE user_id = :id)
                 OR EXISTS (SELECT 1 FROM seasons WHERE ended_at IS NOT NULL AND :id IN (player1_id, player2_id))`,

    seasons: 'SELECT number FROM seasons ORDER BY number DESC',
    currentSeason: 'SELECT * FROM seasons WHERE ended_at IS NULL ORDER BY number DESC LIMIT 1',
    seasonByNumber: 'SELECT * FROM seasons WHERE number = ?',
    endSeason: 'UPDATE seasons SET ended_at = ? WHERE id = ?',
    insertSeason: 'INSERT INTO seasons (number, started_at) VALUES (?, ?)',
    // Everyone who can play now, and whoever left a trace in this season. An old season only has the latter.
    playersOfSeason: `SELECT * FROM users WHERE id IN (
                        SELECT winner_id FROM points WHERE season_id = :season
                        UNION SELECT loser_id FROM points WHERE season_id = :season
                        UNION SELECT votes.user_id FROM votes JOIN points ON points.id = votes.point_id WHERE season_id = :season
                        UNION SELECT player1_id FROM seasons WHERE id = :season AND player1_id IS NOT NULL
                        UNION SELECT player2_id FROM seasons WHERE id = :season AND player2_id IS NOT NULL
                      ) OR (is_active = 1 AND EXISTS (SELECT 1 FROM seasons WHERE id = :season AND ended_at IS NULL))
                      ORDER BY id`,
    jurors: 'SELECT id FROM users WHERE is_active = 1 AND must_change_password = 0 AND id NOT IN (?, ?)',

    pointsOfSeason: 'SELECT * FROM points WHERE season_id = ? ORDER BY id DESC',
    openDisputes: "SELECT id FROM points WHERE status = 'disputed'",
    openPoints: "SELECT id FROM points WHERE status IN ('pending', 'disputed') ORDER BY id",
    answersOfSeason: 'SELECT answers.* FROM answers JOIN points ON points.id = answers.point_id WHERE season_id = ? ORDER BY answers.id',
    answersOfPoint: 'SELECT * FROM answers WHERE point_id = ? ORDER BY id',
    insertAnswer: 'INSERT INTO answers (point_id, user_id, body, created_at) VALUES (?, ?, ?, ?)',
    votesOfSeason: 'SELECT votes.* FROM votes JOIN points ON points.id = votes.point_id WHERE season_id = ? ORDER BY votes.created_at',
    votesOfPoint: 'SELECT * FROM votes WHERE point_id = ? ORDER BY created_at',
    insertVote: 'INSERT INTO votes (point_id, user_id, side_id, remark, created_at) VALUES (?, ?, ?, ?, ?)',
    summonJury: "UPDATE points SET status = 'disputed', jury_at = ?, turn_at = ?, reminded = 0 WHERE id = ?",
    dismissJury: 'UPDATE points SET jury_at = NULL, turn_at = ?, reminded = 0 WHERE id = ?',
    restartClock: 'UPDATE points SET turn_at = ?, reminded = 0 WHERE id = ?',
    restartClocks: `UPDATE points SET turn_at = :at, reminded = 0
                    WHERE status IN ('pending', 'disputed') AND jury_at IS NULL AND :id IN (winner_id, loser_id)`,
    markReminded: 'UPDATE points SET reminded = 1 WHERE id = ?',
    pointById: `SELECT points.*, seasons.ended_at AS season_ended_at
                FROM points JOIN seasons ON seasons.id = points.season_id WHERE points.id = ?`,
    insertPoint: `INSERT INTO points (season_id, winner_id, loser_id, created_by, reason, status, created_at, decided_at, decided_by, turn_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    disputePoint: "UPDATE points SET status = 'disputed', dispute = ?, disputed_at = ?, turn_at = ?, reminded = 0 WHERE id = ?",
    decidePoint: 'UPDATE points SET status = ?, decided_at = ?, decided_by = ? WHERE id = ?',
    expireOpenPoints: `UPDATE points SET status = 'expired', decided_at = ?
                       WHERE season_id = ? AND status IN ('pending', 'disputed')`
  };
  return Object.fromEntries(Object.entries(statements).map(([name, query]) => [name, db.prepare(query)]));
}
