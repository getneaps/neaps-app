import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { addTicket, all, getTicket } from './db.js';
import { listAgents } from './agents.js';
import * as chats from './chats.js';
import { addProject } from './git.js';
import * as objectives from './objectives.js';
import * as phone from './phone.js';
import * as permissions from './permissions.js';
import * as runner from './runner.js';
import * as schedules from './schedules.js';

const FILES = {
  '/': ['index.html', 'text/html'],
  '/app.css': ['app.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/logo.svg': ['logo.svg', 'image/svg+xml'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
  '/touch-icon.png': ['touch-icon.png', 'image/png'],
  '/board.webmanifest': ['board.webmanifest', 'application/manifest+json'],
  '/contours.svg': ['contours.svg', 'image/svg+xml'],
  '/fonts/space-grotesk.woff2': ['fonts/space-grotesk.woff2', 'font/woff2'],
  '/fonts/jetbrains-mono.woff2': ['fonts/jetbrains-mono.woff2', 'font/woff2'],
};

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1_000_000) throw new Error('Too much data.');
  }
  return raw ? JSON.parse(raw) : {};
}

async function api(req, path) {
  if (req.method === 'GET' && path === '/api/state') {
    return {
      projects: all('SELECT * FROM projects ORDER BY name'),
      tickets: all('SELECT * FROM tickets ORDER BY id DESC'),
      agents: listAgents(),
      waiting: permissions.waiting(),
      chats: chats.list(),
      objectives: objectives.list(),
      schedules: all('SELECT * FROM schedules ORDER BY id DESC'),
      limits: all('SELECT * FROM plan_limits WHERE resets_at > ? ORDER BY resets_at', Date.now()),
    };
  }
  const m = path.match(/^\/api\/tickets\/(\d+)(?:\/([\w-]+))?$/);
  const id = m && Number(m[1]);
  if (req.method === 'GET' && m && !m[2]) {
    const ticket = getTicket(id);
    if (!ticket) throw new Error('Ticket not found.');
    return {
      ticket,
      asks: permissions.pending(id),
      ...runner.trialInfo(id),
      events: all('SELECT * FROM (SELECT * FROM events WHERE ticket_id = ? ORDER BY id DESC LIMIT 500) ORDER BY id', id),
      diff: await runner.diff(id).catch((e) => `The diff could not be read: ${e.message}`),
    };
  }
  const c = path.match(/^\/api\/chats\/(\d+)(?:\/(send|stop|remove))?$/);
  const o = path.match(/^\/api\/objectives\/(\d+)(?:\/(plan|accept|stop|toggle|remove))?$/);
  if (req.method === 'GET' && o && !o[2]) return objectives.read(Number(o[1]));
  if (req.method === 'GET' && c && !c[2]) return chats.read(Number(c[1]));
  if (req.method !== 'POST') return undefined;
  const body = await readJson(req);
  const token = path.match(/^\/api\/ask\/(\w+)$/)?.[1];
  if (token) return { allow: await permissions.ask(token, body.tool, body.input) };
  if (path === '/api/projects') return addProject(body.path);
  if (path === '/api/tickets') {
    const ticket = addTicket(Number(body.projectId), body.title, body.body, Number(body.objectiveId) || null);
    runner.bus.emit('change', { ticket: ticket.id });
    return ticket;
  }
  if (path === '/api/objectives') return objectives.create(body);
  if (o?.[2]) {
    objectives[o[2]](Number(o[1]), body);
    return { ok: true };
  }
  if (path === '/api/chats') return chats.create(body);
  if (c?.[2]) {
    chats[c[2]](Number(c[1]), body.text, body.agent);
    return { ok: true };
  }
  if (path === '/api/schedules') return schedules.add(body);
  const s = path.match(/^\/api\/schedules\/(\d+)\/(fire|toggle|remove)$/);
  if (s) {
    await schedules[s[2]](Number(s[1]));
    return { ok: true };
  }
  const actions = {
    run: () => runner.start(id, body.agent, body.feedback),
    answer: () => permissions.answer(id, body.ask, body.allow, body.always),
    stop: () => runner.stop(id),
    try: () => runner.tryOut(id, body.command),
    'try-stop': () => runner.stopTrial(id),
    review: () => runner.review(id, body.agent),
    pr: () => runner.openPr(id),
    sync: () => runner.syncPr(id),
    approve: () => runner.approve(id),
    reject: () => runner.reject(id),
    delete: () => runner.remove(id),
  };
  if (m && Object.hasOwn(actions, m[2] ?? '')) {
    await actions[m[2]]();
    return { ok: true };
  }
  return undefined;
}

export function serve(port) {
  const server = createServer(async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(data));
    };
    // This server can run agents, so other sites must not be able to call it. The user's own phone can, after "neaps phone".
    const actual = server.address()?.port;
    const hosts = [`localhost:${actual}`, `127.0.0.1:${actual}`];
    const origin = req.headers.origin;
    const local = hosts.includes(req.headers.host) && (!origin || hosts.some((h) => origin === `http://${h}`));
    if (!local && !phone.allows(req.headers)) {
      return send(403, { error: 'Access denied.' });
    }
    if (req.method === 'POST' && !req.headers['content-type']?.startsWith('application/json')) {
      return send(415, { error: 'Use JSON.' });
    }
    const path = req.url.split('?')[0];
    try {
      if (req.method === 'GET' && Object.hasOwn(FILES, path)) {
        const [file, type] = FILES[path];
        const data = await readFile(new URL(`../public/${file}`, import.meta.url));
        res.writeHead(200, {
          'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-cache',
          'content-security-policy': "default-src 'self'; frame-ancestors 'none'",
        });
        return res.end(data);
      }
      if (req.method === 'GET' && path === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
        res.write('retry: 1500\n\n');
        const push = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
        runner.bus.on('change', push);
        return req.on('close', () => runner.bus.off('change', push));
      }
      const result = await api(req, path);
      return result === undefined ? send(404, { error: 'Not found.' }) : send(200, result);
    } catch (e) {
      return send(400, { error: e.message });
    }
  });
  runner.bus.setMaxListeners(0);
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => { runner.setOrigin(`http://127.0.0.1:${server.address().port}`); runner.recover();
      // Start the timer only once the port is ours, or a second NEAPS would never exit.
      const timer = setInterval(schedules.tick, 30_000);
      server.on('close', () => clearInterval(timer));
      schedules.tick(); ok(server); });
  });
}
