import { all, get, run } from './db.js';
import { resolveAgent } from './agents.js';
import * as runner from './runner.js';

const HISTORY = 60_000; // maximum characters of history sent to the agent
const key = (id) => `chat-${id}`;
const changed = (id) => runner.bus.emit('change', { chat: id });

function load(id) {
  const chat = get('SELECT * FROM chats WHERE id = ?', id);
  if (!chat) throw new Error('Chat not found.');
  return chat;
}

function add(id, role, text) {
  run('INSERT INTO messages (chat_id, role, text) VALUES (?, ?, ?)', id, role, String(text).slice(0, 100_000));
  changed(id);
}

export const list = () => all('SELECT * FROM chats ORDER BY id DESC').map((c) => ({ ...c, busy: runner.isRunning(key(c.id)) }));

export const read = (id) => ({
  chat: { ...load(id), busy: runner.isRunning(key(id)) },
  messages: all('SELECT * FROM messages WHERE chat_id = ? ORDER BY id', id),
});

// The whole conversation is sent every time, so the agent can be changed midway.
function buildPrompt(id) {
  const lines = all("SELECT role, text FROM messages WHERE chat_id = ? AND role IN ('user', 'agent') ORDER BY id DESC", id);
  const picked = [];
  let size = 0;
  for (const m of lines) {
    size += m.text.length;
    if (picked.length && size > HISTORY) break;
    picked.unshift(`${m.role === 'user' ? 'User' : 'Assistant'}:\n${m.text}`);
  }
  return [
    'You are helping the user understand and plan the project in the current working folder.',
    'You can only read files. You cannot edit files or run commands. If the user wants the code changed, write a short, clear plan. The user can turn your answer into a ticket, and another agent will do the work.',
    'Answer in the language the user writes in, as plain text without markdown.',
    picked.length < lines.length && 'The beginning of the conversation is left out because it is too long.',
    `Conversation so far. Answer the last User message.\n\n${picked.join('\n\n')}`,
  ].filter(Boolean).join('\n\n');
}

export function send(id, text, agentId) {
  const chat = load(id);
  text = String(text ?? '').trim();
  if (!text) throw new Error('Write a message first.');
  if (runner.isRunning(key(id))) throw new Error('Wait for the agent to finish answering, or stop it first.');
  const agent = resolveAgent(agentId, { mode: 'chat' });
  const project = get('SELECT * FROM projects WHERE id = ?', chat.project_id);
  run('UPDATE chats SET agent = ? WHERE id = ?', agentId, id);
  add(id, 'user', text);
  runner.launch(key(id), agent, project.path, buildPrompt(id), {
    write: (line, fromStderr) => add(id, fromStderr || line.startsWith('→ ') ? 'tool' : 'agent', line),
    done: (code, error, wasStopped) => {
      if (wasStopped) add(id, 'error', 'Answer stopped.');
      else if (error || code !== 0) add(id, 'error', error?.message ?? `The agent exited with code ${code}.`);
      else changed(id);
    },
  });
  changed(id);
}

export function create({ projectId, text, agent }) {
  text = String(text ?? '').trim();
  if (!text) throw new Error('Write a message first.');
  if (!get('SELECT id FROM projects WHERE id = ?', Number(projectId))) throw new Error('Project not found.');
  resolveAgent(agent, { mode: 'chat' });
  const title = text.split('\n')[0].slice(0, 80);
  const id = Number(run('INSERT INTO chats (project_id, title, agent) VALUES (?, ?, ?)', Number(projectId), title, agent).lastInsertRowid);
  send(id, text, agent);
  return load(id);
}

export function stop(id) {
  load(id);
  runner.stop(key(id));
}

export function remove(id) {
  load(id);
  if (runner.isRunning(key(id))) throw new Error('Stop the answer first.');
  run('DELETE FROM chats WHERE id = ?', id);
  changed(id);
}
