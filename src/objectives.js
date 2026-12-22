import { addTicket, all, get, run } from './db.js';
import { resolveAgent } from './agents.js';
import * as runner from './runner.js';

const MAX = 8; // ticket suggestions per request
const LABEL = { todo: 'not started', failed: 'failed', running: 'in progress', reviewing: 'being checked', review: 'waiting for approval', done: 'done' };
const key = (id) => `objective-${id}`;
const changed = (id) => runner.bus.emit('change', { objective: id });
const withBusy = (o) => ({ ...o, busy: runner.isRunning(key(o.id)) });

function load(id) {
  const o = get('SELECT * FROM objectives WHERE id = ?', id);
  if (!o) throw new Error('Objective not found.');
  return o;
}

export const list = () => all('SELECT * FROM objectives ORDER BY done, id DESC').map(withBusy);

export const read = (id) => ({
  objective: withBusy(load(id)),
  proposals: all('SELECT id, title, body FROM proposals WHERE objective_id = ? ORDER BY id', id),
});

export function create({ projectId, title, body }) {
  title = String(title ?? '').trim();
  if (!title) throw new Error('Write the goal first.');
  if (!get('SELECT id FROM projects WHERE id = ?', Number(projectId))) throw new Error('Project not found.');
  const r = run('INSERT INTO objectives (project_id, title, body) VALUES (?, ?, ?)', Number(projectId), title, String(body ?? '').trim());
  const id = Number(r.lastInsertRowid);
  changed(id);
  return load(id);
}

// Reads {"note", "tickets"} from the agent's answer, even with other text around it.
export function parsePlan(text) {
  const end = text.lastIndexOf('}') + 1;
  for (let i = text.indexOf('{'); i >= 0 && i < end; i = text.indexOf('{', i + 1)) {
    let data;
    try { data = JSON.parse(text.slice(i, end)); } catch { continue; }
    if (!Array.isArray(data.tickets)) continue;
    return {
      note: typeof data.note === 'string' ? data.note.trim().slice(0, 2000) : '',
      tickets: data.tickets
        .filter((t) => typeof t?.title === 'string' && t.title.trim())
        .slice(0, MAX)
        .map((t) => ({ title: t.title.trim().slice(0, 200), body: typeof t.body === 'string' ? t.body.trim().slice(0, 10_000) : '' })),
    };
  }
  return null;
}

function buildPrompt(o) {
  const tickets = all('SELECT id, title, status FROM tickets WHERE objective_id = ? ORDER BY id', o.id);
  return [
    'You are planning work toward a goal for the project in the current working folder. You can only read files. Read the code as needed before answering.',
    `Goal: ${o.title}`,
    o.body && `Goal details:\n${o.body}`,
    tickets.length ? `Existing tickets:\n${tickets.map((t) => `- #${t.id} [${LABEL[t.status] ?? t.status}] ${t.title}`).join('\n')}` : 'No tickets yet.',
    `Suggest at most ${MAX} next tickets that are not in the list yet, ordered by what should be done first. Each ticket must be small, reviewable on its own, and explain what to change and how to check the result. If the goal is already met, return an empty list.`,
    'Use the same language as the goal. Your final answer must be JSON only, with no other text, in this shape:\n{"note": "the current state of the goal in one or two sentences", "tickets": [{"title": "short title", "body": "details for the agent"}]}',
  ].filter(Boolean).join('\n\n');
}

export function plan(id, { agent: agentId }) {
  const o = load(id);
  if (o.done) throw new Error('This objective is already marked as done.');
  if (runner.isRunning(key(id))) throw new Error('The agent is still preparing suggestions.');
  const agent = resolveAgent(agentId, { mode: 'plan' });
  const project = get('SELECT * FROM projects WHERE id = ?', o.project_id);
  run("UPDATE objectives SET agent = ?, error = '' WHERE id = ?", agentId, id);
  const answer = [];
  const fail = (message) => run('UPDATE objectives SET error = ? WHERE id = ?', message, id);
  runner.launch(key(id), agent, project.path, buildPrompt(o), {
    write: (line, fromStderr) => { if (!fromStderr && !line.startsWith('→ ')) answer.push(line); },
    done: (code, error, wasStopped) => {
      const text = answer.join('\n');
      const result = parsePlan(text);
      if (wasStopped) fail('Suggestions were stopped.');
      else if (error || code !== 0) fail(error?.message ?? `The agent exited with code ${code}. ${text.slice(-500)}`);
      else if (!result) fail('The agent answer could not be read as a list of tickets. Try again.');
      else {
        run('DELETE FROM proposals WHERE objective_id = ?', id);
        for (const t of result.tickets) run('INSERT INTO proposals (objective_id, title, body) VALUES (?, ?, ?)', id, t.title, t.body);
        run('UPDATE objectives SET note = ? WHERE id = ?', result.note || (result.tickets.length ? '' : 'The agent has no new tickets to suggest.'), id);
      }
      changed(id);
    },
  });
  changed(id);
}

// picks: suggestions chosen by the user, possibly edited. The rest are discarded.
export function accept(id, { picks }) {
  const o = load(id);
  if (!Array.isArray(picks)) throw new Error('Unknown ticket selection.');
  if (runner.isRunning(key(id))) throw new Error('Wait for the agent to finish its suggestions.');
  if (picks.some((p) => !String(p?.title ?? '').trim())) throw new Error('The ticket title cannot be empty.');
  const open = new Set(all('SELECT id FROM proposals WHERE objective_id = ?', id).map((p) => p.id));
  if (picks.some((p) => !open.delete(p.id))) throw new Error('This suggestion is no longer valid.');
  for (const p of picks) addTicket(o.project_id, p.title, p.body, id);
  run('DELETE FROM proposals WHERE objective_id = ?', id);
  changed(id);
}

export function stop(id) {
  load(id);
  runner.stop(key(id));
}

export function toggle(id) {
  const o = load(id);
  if (runner.isRunning(key(id))) throw new Error('Wait for the agent to finish its suggestions.');
  run('UPDATE objectives SET done = ? WHERE id = ?', o.done ? 0 : 1, id);
  changed(id);
}

// Its tickets stay; they are only detached from the objective.
export function remove(id) {
  load(id);
  if (runner.isRunning(key(id))) throw new Error('Stop the agent first.');
  run('UPDATE tickets SET objective_id = NULL WHERE objective_id = ?', id);
  run('DELETE FROM objectives WHERE id = ?', id);
  changed(id);
}
