import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// Each entry upgrades the schema by one version. Append only, never edit an old one.
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name  TEXT NOT NULL,
    title         TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    is_admin      INTEGER NOT NULL DEFAULT 0,
    is_active     INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL
  ) STRICT;

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE seasons (
    id         INTEGER PRIMARY KEY,
    number     INTEGER NOT NULL UNIQUE,
    player1_id INTEGER REFERENCES users(id),
    player2_id INTEGER REFERENCES users(id),
    started_at TEXT NOT NULL,
    ended_at   TEXT,
    CHECK (player1_id IS NULL OR player2_id IS NULL OR player1_id <> player2_id)
  ) STRICT;

  CREATE TABLE points (
    id          INTEGER PRIMARY KEY,
    season_id   INTEGER NOT NULL REFERENCES seasons(id),
    winner_id   INTEGER NOT NULL REFERENCES users(id),
    loser_id    INTEGER NOT NULL REFERENCES users(id),
    created_by  INTEGER NOT NULL REFERENCES users(id),
    reason      TEXT NOT NULL,
    status      TEXT NOT NULL CHECK (status IN
                  ('pending', 'disputed', 'approved', 'rejected', 'withdrawn', 'expired')),
    created_at  TEXT NOT NULL,
    dispute     TEXT,
    disputed_at TEXT,
    decided_at  TEXT,
    decided_by  INTEGER REFERENCES users(id),
    CHECK (winner_id <> loser_id)
  ) STRICT;
  CREATE INDEX points_season ON points(season_id);
  `,
  `
  ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;

  -- One row per device. An expired session keeps its row, so a claim still reaches someone who
  -- has to sign in again. Signing out removes it, see createSessions.
  CREATE TABLE push_subscriptions (
    endpoint     TEXT PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_hash TEXT REFERENCES sessions(token_hash) ON DELETE SET NULL,
    p256dh       TEXT NOT NULL,
    auth         TEXT NOT NULL
  ) STRICT;
  CREATE INDEX push_subscriptions_user ON push_subscriptions(user_id);
  CREATE INDEX push_subscriptions_session ON push_subscriptions(session_hash);

  CREATE TABLE push_keys (
    id          INTEGER PRIMARY KEY CHECK (id = 1),
    public_key  TEXT NOT NULL,
    private_key TEXT NOT NULL
  ) STRICT;
  `,
  `
  -- Everyone plays. The two player columns only still say who fought in seasons that ended earlier.
  UPDATE seasons SET player1_id = NULL, player2_id = NULL WHERE ended_at IS NULL;
  UPDATE users SET title = 'The New Challenger' WHERE title = 'Spectator';

  -- What both sides say after the dispute itself, which stays in points.dispute.
  CREATE TABLE answers (
    id         INTEGER PRIMARY KEY,
    point_id   INTEGER NOT NULL REFERENCES points(id),
    user_id    INTEGER NOT NULL REFERENCES users(id),
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX answers_point ON answers(point_id);

  -- Second opinions of the other players, once one side has asked for them.
  ALTER TABLE points ADD COLUMN jury_at TEXT;
  CREATE TABLE votes (
    point_id   INTEGER NOT NULL REFERENCES points(id),
    user_id    INTEGER NOT NULL REFERENCES users(id),
    side_id    INTEGER NOT NULL REFERENCES users(id),
    remark     TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (point_id, user_id)
  ) STRICT;
  `,
  `
  -- When the current deadline of an open claim started, and whether a reminder went out since.
  -- Claims from before there was a deadline get the full time from now on.
  ALTER TABLE points ADD COLUMN turn_at TEXT;
  ALTER TABLE points ADD COLUMN reminded INTEGER NOT NULL DEFAULT 0;
  UPDATE points SET turn_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE status IN ('pending', 'disputed');
  `
];

// Tests pass a lower `target` to get a database as an older version left it behind.
export function openDatabase(file, target = MIGRATIONS.length) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });

  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');

  const current = db.prepare('PRAGMA user_version').get().user_version;
  for (let version = current; version < target; version++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[version]);
      db.exec(`PRAGMA user_version = ${version + 1}`);
    });
  }

  if (!db.prepare('SELECT 1 FROM seasons').get()) {
    db.prepare('INSERT INTO seasons (number, started_at) VALUES (1, ?)').run(new Date().toISOString());
  }
  return db;
}

// `work` must be synchronous: everything on this connection then runs inside the transaction.
export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
