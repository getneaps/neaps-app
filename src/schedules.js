import { addTicket, all, get, run } from './db.js';
import { resolveAgent } from './agents.js';
import * as runner from './runner.js';

const INTERVALS = [60, 1440, 10080]; // minutes: hourly, daily, weekly

function load(id) {
  const s = get('SELECT * FROM schedules WHERE id = ?', id);
  if (!s) throw new Error('Schedule not found.');
  return s;
}

export function add({ projectId, title, body, agent, every }) {
  title = String(title ?? '').trim();
  every = Number(every);
  if (!title) throw new Error('The schedule title cannot be empty.');
  if (!INTERVALS.includes(every)) throw new Error('Unknown interval.');
  if (!get('SELECT id FROM projects WHERE id = ?', Number(projectId))) throw new Error('Project not found.');
  resolveAgent(agent);
  const r = run('INSERT INTO schedules (project_id, title, body, agent, every, next_at) VALUES (?, ?, ?, ?, ?, ?)',
    Number(projectId), title, String(body ?? '').trim(), agent, every, Date.now() + every * 60_000);
  return load(Number(r.lastInsertRowid));
}

export function toggle(id) {
  const s = load(id);
  run('UPDATE schedules SET enabled = ?, next_at = ? WHERE id = ?', s.enabled ? 0 : 1, Date.now() + s.every * 60_000, id);
}

export function remove(id) {
  load(id);
  run('DELETE FROM schedules WHERE id = ?', id);
}

// No new ticket is created while the previous one is unfinished, so they do not pile up.
export async function fire(id) {
  const s = load(id);
  run('UPDATE schedules SET next_at = ? WHERE id = ?', Date.now() + s.every * 60_000, id);
  const open = get("SELECT id FROM tickets WHERE schedule_id = ? AND status != 'done'", id);
  if (open) throw new Error(`Ticket #${open.id} from this schedule is not finished yet.`);
  const ticket = addTicket(s.project_id, s.title, s.body);
  run('UPDATE tickets SET schedule_id = ? WHERE id = ?', id, ticket.id);
  try {
    await runner.start(ticket.id, s.agent);
  } catch (e) {
    runner.fail(ticket.id, e.message);
  }
}

export async function tick() {
  for (const s of all('SELECT id FROM schedules WHERE enabled = 1 AND next_at <= ?', Date.now())) {
    await fire(s.id).catch(() => {}); // previous ticket not finished: try again next time
  }
}
