import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const SCRYPT = { N: 2 ** 15, r: 8, p: 3, maxmem: 128 * 1024 * 1024 };
const KEY_LENGTH = 32;

export const SESSION_COOKIE = 'skillissue_session';
const SESSION_DAYS = 60;
const DAY = 24 * 60 * 60 * 1000;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password.normalize('NFKC'), salt, KEY_LENGTH, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password, stored) {
  const [, N, r, p, salt, key] = stored.split('$');
  const expected = Buffer.from(key, 'base64');
  const actual = await scryptAsync(password.normalize('NFKC'), Buffer.from(salt, 'base64'), expected.length, {
    N: Number(N), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem
  });
  return timingSafeEqual(actual, expected);
}

// Verified against when a username does not exist, so both cases take equally long.
const decoyHash = hashPassword(randomBytes(16).toString('hex'));
export const verifyDecoy = async (password) => void (await verifyPassword(password, await decoyHash));

export const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export function createSessions(db) {
  const insert = db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)');
  const find = db.prepare(`
    SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE token_hash = ? AND expires_at > ? AND users.is_active = 1`);
  const removeOne = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const removeUser = db.prepare('DELETE FROM sessions WHERE user_id = ?');
  const removeExpired = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  // A device that is signed out on purpose also stops receiving notifications.
  const silenceOne = db.prepare('DELETE FROM push_subscriptions WHERE session_hash = ?');
  const silenceUser = db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?');

  return {
    maxAge: SESSION_DAYS * DAY,
    create(userId) {
      const now = Date.now();
      removeExpired.run(new Date(now).toISOString());
      const token = randomBytes(32).toString('base64url');
      insert.run(hashToken(token), userId, new Date(now).toISOString(), new Date(now + SESSION_DAYS * DAY).toISOString());
      return token;
    },
    findUser: (token) => (token ? find.get(hashToken(token), new Date().toISOString()) : undefined),
    destroy(token) {
      if (!token) return;
      silenceOne.run(hashToken(token));
      removeOne.run(hashToken(token));
    },
    destroyAllFor(userId) {
      silenceUser.run(userId);
      removeUser.run(userId);
    },
    silence: (token) => silenceOne.run(hashToken(token))
  };
}

export function readCookie(req, name) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

// Slows down password guessing: after `limit` failures a key has to wait for the window to pass.
export function createThrottle({ limit = 10, windowMs = 10 * 60 * 1000 } = {}) {
  const failures = new Map();
  return {
    isBlocked(key) {
      const entry = failures.get(key);
      if (entry && entry.until <= Date.now()) failures.delete(key);
      return (failures.get(key)?.count ?? 0) >= limit;
    },
    fail(key) {
      const now = Date.now();
      if (failures.size > 5000) {
        for (const [k, entry] of failures) if (entry.until <= now) failures.delete(k);
      }
      const entry = failures.get(key);
      if (entry && entry.until > now) entry.count++;
      else failures.set(key, { count: 1, until: now + windowMs });
    },
    clear: (key) => failures.delete(key)
  };
}
