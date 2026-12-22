import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';

// Permission requests from running agents. Kept in memory only: when an agent stops, its permissions are gone.
export const changes = new EventEmitter();
const runs = new Map(); // token -> { ticket, always }
const asks = new Map(); // id -> { id, ticket, tool, input, run, reply }
let nextId = 1;

export function openRun(ticket) {
  const token = randomBytes(24).toString('hex');
  runs.set(token, { ticket, always: new Set() });
  return token;
}

export function closeRun(token) {
  const run = runs.get(token);
  runs.delete(token);
  for (const a of asks.values()) if (a.run === run) settle(a, false);
}

function settle(a, allow) {
  asks.delete(a.id);
  a.reply(allow);
}

// Resolves to true or false once the user answers on the board.
export function ask(token, tool, input) {
  const run = runs.get(token);
  if (!run) throw new Error('This agent is no longer running.');
  const key = JSON.stringify([tool, input]);
  if (run.always.has(key)) return Promise.resolve(true);
  return new Promise((reply) => {
    const a = { id: nextId++, ticket: run.ticket, tool: String(tool), input, run, key, reply };
    asks.set(a.id, a);
    changes.emit('ask', a);
  });
}

export function answer(ticket, id, allow, always) {
  const a = asks.get(Number(id));
  if (!a || a.ticket !== ticket) throw new Error('This permission request is no longer valid.');
  if (allow && always) a.run.always.add(a.key);
  settle(a, allow === true);
  changes.emit('answer', a, allow === true);
}

export const describe = ({ tool, input }) => (typeof input?.command === 'string' ? input.command : `${tool} ${JSON.stringify(input, null, 2)}`);

export const pending = (ticket) => [...asks.values()].filter((a) => a.ticket === ticket)
  .map((a) => ({ id: a.id, tool: a.tool, text: describe(a), note: String(a.input?.description ?? '') }));

export const waiting = () => [...new Set([...asks.values()].map((a) => a.ticket))];
