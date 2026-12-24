import { hashPassword } from './auth.js';

// Local development only: gives an empty database a ready-made admin account.
export async function seedLocalAdmin(db, { username, password }) {
  if (db.prepare('SELECT 1 FROM users').get()) return false;
  const passwordHash = await hashPassword(password);
  const { lastInsertRowid } = db.prepare(`
    INSERT INTO users (username, display_name, title, password_hash, is_admin, created_at)
    VALUES (?, ?, 'The Dark Debugger', ?, 1, ?)`).run(username, username, passwordHash, new Date().toISOString());
  db.prepare('UPDATE seasons SET player1_id = ? WHERE ended_at IS NULL').run(lastInsertRowid);
  return true;
}
