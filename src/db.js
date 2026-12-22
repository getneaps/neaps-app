import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const HOME = resolve(process.env.NEAPS_HOME || join(homedir(), '.neaps'));
mkdirSync(join(HOME, 'worktrees'), { recursive: true });

const db = new DatabaseSync(join(HOME, 'neaps.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 3000;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS tickets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id),
    title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo',
    agent TEXT, branch TEXT, base TEXT, base_sha TEXT, worktree TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, text TEXT NOT NULL,
    at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS events_ticket ON events(ticket_id);
  CREATE TABLE IF NOT EXISTS objectives (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id),
    title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', agent TEXT,
    note TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', done INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    objective_id INTEGER NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
    title TEXT NOT NULL, body TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id),
    title TEXT NOT NULL, agent TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    role TEXT NOT NULL, text TEXT NOT NULL,
    at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS messages_chat ON messages(chat_id);
  CREATE TABLE IF NOT EXISTS schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL REFERENCES projects(id),
    title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', agent TEXT NOT NULL,
    every INTEGER NOT NULL, next_at INTEGER NOT NULL, enabled INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS plan_limits (
    name TEXT PRIMARY KEY, used INTEGER NOT NULL, resets_at INTEGER NOT NULL
  );
`);
// New columns for databases created by earlier versions.
const columns = db.prepare('PRAGMA table_info(tickets)').all().map((c) => c.name);
if (!columns.includes('pr_url')) db.exec('ALTER TABLE tickets ADD COLUMN pr_url TEXT');
if (!columns.includes('tried')) db.exec('ALTER TABLE tickets ADD COLUMN tried INTEGER NOT NULL DEFAULT 0');
if (!db.prepare('PRAGMA table_info(projects)').all().some((c) => c.name === 'try_command')) db.exec("ALTER TABLE projects ADD COLUMN try_command TEXT NOT NULL DEFAULT ''");
if (!columns.includes('tokens')) db.exec('ALTER TABLE tickets ADD COLUMN tokens INTEGER NOT NULL DEFAULT 0');
if (!columns.includes('cost')) db.exec('ALTER TABLE tickets ADD COLUMN cost REAL NOT NULL DEFAULT 0');
if (!columns.includes('objective_id')) db.exec('ALTER TABLE tickets ADD COLUMN objective_id INTEGER');
if (!columns.includes('schedule_id')) db.exec('ALTER TABLE tickets ADD COLUMN schedule_id INTEGER');

export const all = (sql, ...args) => db.prepare(sql).all(...args);
export const get = (sql, ...args) => db.prepare(sql).get(...args);
export const run = (sql, ...args) => db.prepare(sql).run(...args);

export const getTicket = (id) => get('SELECT * FROM tickets WHERE id = ?', id);

export function addTicket(projectId, title, body = '', objectiveId = null) {
  title = String(title ?? '').trim();
  if (!title) throw new Error('The ticket title cannot be empty.');
  if (!get('SELECT id FROM projects WHERE id = ?', projectId)) throw new Error('Project not found.');
  if (objectiveId && !get('SELECT id FROM objectives WHERE id = ? AND project_id = ?', objectiveId, projectId)) throw new Error('Objective not found in this project.');
  const r = run('INSERT INTO tickets (project_id, title, body, objective_id) VALUES (?, ?, ?, ?)', projectId, title, String(body ?? '').trim(), objectiveId);
  return getTicket(Number(r.lastInsertRowid));
}
