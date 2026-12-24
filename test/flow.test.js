import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = mkdtempSync(join(tmpdir(), 'neaps-test-'));
process.env.NEAPS_HOME = join(root, 'home');
const exec = promisify(execFile);
const ghCalls = []; // GitHub is faked so the tests do not touch the internet
let server, base, count = 0;

async function call(path, body) {
  const r = await fetch(base + path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
}
async function until(id, status) {
  for (let i = 0; i < 200; i++) {
    const { data } = await call(`/api/tickets/${id}`);
    if (data.ticket.status === status) return data;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`ticket ${id} never became ${status}`);
}

// Each test has its own repo so they can all run at the same time.
async function setup() {
  const repo = join(root, `repo-${++count}`);
  const git = async (...a) => (await exec('git', a, { cwd: repo })).stdout.trim();
  const commit = async (message) => {
    await git('add', '.');
    await git('-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-m', message);
  };
  await exec('git', ['init', '-b', 'main', repo]);
  writeFileSync(join(repo, 'a.txt'), 'one\n');
  await commit('initial');
  const project = (await call('/api/projects', { path: repo })).data;
  const ticket = async (title) => (await call('/api/tickets', { projectId: project.id, title })).data.id;
  return { repo, git, commit, ticket, project };
}

before(async () => {
  const { serve } = await import('../src/server.js');
  const { github } = await import('../src/github.js');
  github.run = async (cwd, ...args) => {
    ghCalls.push(args);
    return args[1] === 'create' ? 'https://github.com/example/repo/pull/1' : 'MERGED';
  };
  server = await serve(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
  try { rmSync(root, { recursive: true, force: true }); } catch { /* the database is still open on Windows */ }
});

describe('ticket flow', { concurrency: 11 }, () => {
  test('run, request changes, then approve', async () => {
    const { repo, git, ticket } = await setup();
    const id = await ticket('Title & "odd" $(x)');
    assert.equal((await call(`/api/tickets/${id}/run`, { agent: 'demo' })).status, 200);
    const first = await until(id, 'review');
    assert.match(first.diff, /NEAPS-DEMO\.md/);
    assert.equal(existsSync(join(repo, 'NEAPS-DEMO.md')), false, 'the main repo must not change yet');
    assert.equal((await call(`/api/tickets/${id}/run`, { agent: 'demo' })).status, 400, 'a revision needs a note');
    await call(`/api/tickets/${id}/run`, { agent: 'demo', feedback: 'add more' });
    await until(id, 'review');

    writeFileSync(join(repo, 'a.txt'), 'not committed\n');
    assert.equal((await call(`/api/tickets/${id}/approve`, {})).status, 400, 'a dirty repo must be refused');
    await git('checkout', 'a.txt');
    assert.deepEqual(await call(`/api/tickets/${id}/approve`, {}), { status: 200, data: { ok: true } });
    await until(id, 'done');
    assert.match(readFileSync(join(repo, 'NEAPS-DEMO.md'), 'utf8'), /add more/);
    assert.equal(await git('branch', '--list', 'neaps/*'), '');
  });

  test('rejecting removes the branch without changing the repo', async () => {
    const { git, ticket } = await setup();
    const head = await git('rev-parse', 'HEAD');
    const id = await ticket('Denied');
    await call(`/api/tickets/${id}/run`, { agent: 'demo' });
    await until(id, 'review');
    await call(`/api/tickets/${id}/reject`, {});
    await until(id, 'todo');
    assert.equal(await git('rev-parse', 'HEAD'), head);
    assert.equal(await git('branch', '--list', 'neaps/*'), '');
  });

  test('a merge conflict restores the repo', async () => {
    const { repo, git, commit, ticket } = await setup();
    const id = await ticket('Conflict');
    await call(`/api/tickets/${id}/run`, { agent: 'demo' });
    await until(id, 'review');
    writeFileSync(join(repo, 'NEAPS-DEMO.md'), 'other content\n');
    await commit('change');
    assert.equal((await call(`/api/tickets/${id}/approve`, {})).status, 400);
    assert.equal(await git('status', '--porcelain'), '');
    assert.equal((await call(`/api/tickets/${id}`)).data.ticket.status, 'review');
  });

  test('an AI check leaves notes without changing the result', async () => {
    const { ticket } = await setup();
    const id = await ticket('Check');
    assert.equal((await call(`/api/tickets/${id}/review`, { agent: 'demo' })).status, 400, 'no result yet');
    await call(`/api/tickets/${id}/run`, { agent: 'demo' });
    const before = await until(id, 'review');
    assert.equal((await call(`/api/tickets/${id}/review`, { agent: 'demo' })).status, 200);
    assert.equal((await call(`/api/tickets/${id}/approve`, {})).status, 400, 'cannot be approved while being checked');
    const after = await until(id, 'review');
    assert.equal(after.diff, before.diff);
    assert.ok(after.events.some((e) => e.text.startsWith('Check finished')));
  });

  test('a PR is created, updated, then done after merging', async () => {
    const { repo, git, ticket } = await setup();
    const id = await ticket('Through a PR');
    await call(`/api/tickets/${id}/run`, { agent: 'demo' });
    const { ticket: t } = await until(id, 'review');
    assert.match((await call(`/api/tickets/${id}/pr`, {})).data.error, /origin/);
    await exec('git', ['init', '--bare', `${repo}-remote`]);
    await git('remote', 'add', 'origin', `${repo}-remote`);

    assert.equal((await call(`/api/tickets/${id}/pr`, {})).status, 200);
    const create = ghCalls.find((a) => a.includes(t.branch));
    assert.deepEqual(create.slice(0, 6), ['pr', 'create', '--head', t.branch, '--base', 'main']);
    assert.equal((await call(`/api/tickets/${id}/approve`, {})).status, 400, 'local merge is off when there is a PR');

    await call(`/api/tickets/${id}/run`, { agent: 'demo', feedback: 'revision' });
    await until(id, 'review');
    assert.equal((await call(`/api/tickets/${id}/pr`, {})).status, 200);
    assert.equal(ghCalls.filter((a) => a.includes(t.branch)).length, 1, 'the PR is not created twice');
    assert.equal(await git('ls-remote', 'origin', t.branch).then((s) => s.split('\t')[0]), await git('rev-parse', t.branch));

    assert.equal((await call(`/api/tickets/${id}/sync`, {})).status, 200);
    await until(id, 'done');
    assert.equal(await git('branch', '--list', 'neaps/*'), '');
  });

  test('a schedule creates tickets when due and does not pile up', async () => {
    const { project } = await setup();
    const { run } = await import('../src/db.js');
    const { tick } = await import('../src/schedules.js');
    const data = { projectId: project.id, title: 'Routine', agent: 'demo', every: 60 };
    assert.equal((await call('/api/schedules', { ...data, every: 1 })).status, 400);
    const s = (await call('/api/schedules', data)).data;
    const mine = async () => (await call('/api/state')).data.tickets.filter((t) => t.schedule_id === s.id);
    const due = () => run('UPDATE schedules SET next_at = 0 WHERE id = ?', s.id);

    await tick();
    assert.equal((await mine()).length, 0, 'not due yet');
    due(); await tick();
    const [first] = await mine();
    await until(first.id, 'review');
    due(); await tick();
    assert.equal((await mine()).length, 1, 'the old ticket is not finished');
    await call(`/api/tickets/${first.id}/approve`, {});
    await call(`/api/schedules/${s.id}/toggle`, {});
    due(); await tick();
    assert.equal((await mine()).length, 1, 'the schedule is paused');
    assert.equal((await call(`/api/schedules/${s.id}/fire`, {})).status, 200);
    const second = (await mine()).find((t) => t.id !== first.id);
    assert.ok(second);
    await until(second.id, 'review');
    assert.equal((await call(`/api/schedules/${s.id}/remove`, {})).status, 200);
  });

  test('the agent waits for permission, then is answered or stopped', async () => {
    const { ticket } = await setup();
    const asked = async (id) => {
      for (let i = 0; i < 200; i++) {
        const { asks } = (await call(`/api/tickets/${id}`)).data;
        if (asks.length) return asks[0];
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.fail('the agent never asked for permission');
    };
    const [yes, no, halt] = await Promise.all(['try permission 1', 'try permission 2', 'try permission 3'].map(ticket));
    for (const id of [yes, no, halt]) assert.equal((await call(`/api/tickets/${id}/run`, { agent: 'demo' })).status, 200);
    const [a, b] = [await asked(yes), await asked(no), await asked(halt)];
    assert.equal(a.text, 'npm test');
    assert.ok((await call('/api/state')).data.waiting.includes(yes));
    assert.equal((await call(`/api/tickets/${no}/answer`, { ask: a.id, allow: true })).status, 400, 'the permission belongs to another ticket');
    assert.equal((await call(`/api/tickets/${yes}/answer`, { ask: a.id, allow: true })).status, 200);
    assert.equal((await call(`/api/tickets/${yes}/answer`, { ask: a.id, allow: true })).status, 400, 'cannot be answered twice');
    assert.equal((await call(`/api/tickets/${no}/answer`, { ask: b.id, allow: false })).status, 200);
    assert.equal((await call(`/api/tickets/${halt}/stop`, {})).status, 200);
    assert.ok((await until(yes, 'review')).events.some((e) => e.text === 'Permission granted'));
    assert.ok((await until(no, 'review')).events.some((e) => e.text === 'Permission denied'));
    assert.deepEqual((await until(halt, 'failed')).asks, []);
  });

  test('chat answers, remembers history, and does not change the repo', async () => {
    const { git, project } = await setup();
    const settled = async (id) => {
      for (let i = 0; i < 200; i++) {
        const { data } = await call(`/api/chats/${id}`);
        if (!data.chat.busy) return data;
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.fail('the agent did not finish answering');
    };
    assert.equal((await call('/api/chats', { projectId: project.id, text: '  ', agent: 'demo' })).status, 400);
    const { id } = (await call('/api/chats', { projectId: project.id, text: 'Hello\nline two', agent: 'demo' })).data;
    assert.equal((await call(`/api/chats/${id}/send`, { text: 'too soon', agent: 'demo' })).status, 400);
    assert.equal((await call(`/api/chats/${id}/remove`, {})).status, 400, 'cannot be deleted while answering');
    const first = await settled(id);
    assert.equal(first.chat.title, 'Hello');
    assert.deepEqual(first.messages.map((m) => m.role), ['user', 'tool', 'agent']);
    assert.match(first.messages[2].text, /Hello line two/);

    await call(`/api/chats/${id}/send`, { text: 'second', agent: 'demo' });
    assert.match((await settled(id)).messages.at(-1).text, /Your message: second$/);
    await call(`/api/chats/${id}/send`, { text: 'third', agent: 'demo' });
    assert.equal((await call(`/api/chats/${id}/stop`, {})).status, 200);
    assert.equal((await settled(id)).messages.at(-1).text, 'Answer stopped.');
    assert.equal(await git('status', '--porcelain'), '');
    assert.equal((await call(`/api/chats/${id}/remove`, {})).status, 200);
    assert.equal((await call(`/api/chats/${id}`)).status, 400);
  });

  test('objective: the user picks suggestions, which become tickets', async () => {
    const { git, project } = await setup();
    const other = await setup();
    const url = async (o, action, body = {}) => call(`/api/objectives/${o}/${action}`, body);
    const settled = async (id) => {
      for (let i = 0; i < 200; i++) {
        const { data } = await call(`/api/objectives/${id}`);
        if (!data.objective.busy) return data;
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.fail('the agent did not finish its suggestions');
    };
    const mine = async (id) => (await call('/api/state')).data.tickets.filter((t) => t.objective_id === id);
    assert.equal((await call('/api/objectives', { projectId: project.id, title: ' ' })).status, 400);
    const { id } = (await call('/api/objectives', { projectId: project.id, title: 'Goal' })).data;
    assert.equal((await url(id, 'plan', { agent: 'demo' })).status, 200);
    assert.equal((await url(id, 'plan', { agent: 'demo' })).status, 400, 'cannot run twice at once');
    const { proposals } = await settled(id);
    assert.equal(proposals.length, 2);
    assert.equal((await mine(id)).length, 0, 'no tickets before the user picks');

    assert.equal((await url(id, 'accept', { picks: [{ id: 999999, title: 'x' }] })).status, 400);
    assert.equal((await url(id, 'accept', { picks: [{ id: proposals[0].id, title: ' ' }] })).status, 400);
    assert.equal((await url(id, 'accept', { picks: [{ id: proposals[1].id, title: 'New title', body: 'content' }] })).status, 200);
    assert.deepEqual((await mine(id)).map((t) => [t.title, t.body, t.status]), [['New title', 'content', 'todo']]);
    assert.equal((await settled(id)).proposals.length, 0);

    assert.equal((await call('/api/tickets', { projectId: other.project.id, title: 'x', objectiveId: id })).status, 400, 'objective from another project');
    await url(id, 'plan', { agent: 'demo' });
    assert.equal((await url(id, 'stop')).status, 200);
    assert.match((await settled(id)).objective.error, /stopped/);
    await url(id, 'toggle');
    assert.equal((await url(id, 'plan', { agent: 'demo' })).status, 400, 'the objective is already done');
    const [t] = await mine(id);
    assert.equal((await url(id, 'remove')).status, 200);
    assert.equal((await call(`/api/tickets/${t.id}`)).data.ticket.objective_id, null, 'the ticket stays');
    assert.equal(await git('status', '--porcelain'), '');
  });

  test('a result can be tried without polluting the repo or the revision', async () => {
    const { repo, git, ticket } = await setup();
    const id = await ticket('Try');
    const post = (action, body = {}) => call(`/api/tickets/${id}/${action}`, body);
    const trial = async (check) => {
      for (let i = 0; i < 200; i++) {
        const { data } = await call(`/api/tickets/${id}`);
        if (data.trial && check(data.trial)) return data;
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.fail('the trial never reached the expected state');
    };
    assert.equal((await post('try', { command: 'node -v' })).status, 400, 'no result yet');
    await post('run', { agent: 'demo' });
    await until(id, 'review');
    assert.equal((await post('try', { command: ' ' })).status, 400);

    writeFileSync(join(repo, '..', `try-${id}.js`), "require('fs').writeFileSync('junk.txt', 'x'); console.log('\\x1b[32mexists', require('fs').existsSync('NEAPS-DEMO.md')); process.exit(3);");
    assert.equal((await post('try', { command: `node "${join(repo, '..', `try-${id}.js`)}"` })).status, 200);
    const first = await trial((t) => !t.running);
    assert.equal(first.trial.output, 'exists true\n', 'runs in the working copy, without color codes');
    assert.match(first.trial.result, /3$/);
    assert.equal(existsSync(join(repo, 'junk.txt')), false);

    assert.equal((await post('try', { command: 'node -e "console.log(1);setInterval(()=>{},1000)"' })).status, 200);
    await trial((t) => t.output.includes('1'));
    for (const [action, body] of [['approve'], ['reject'], ['delete'], ['try', { command: 'node -v' }], ['run', { agent: 'demo', feedback: 'x' }]]) {
      assert.equal((await post(action, body)).status, 400, `${action} must wait`);
    }
    assert.equal((await post('try-stop')).status, 200);
    assert.equal((await trial((t) => !t.running)).trial.result, 'Stopped');

    await post('run', { agent: 'demo', feedback: 'revision' });
    const revised = await until(id, 'review');
    assert.match(revised.diff, /revisi/);
    assert.doesNotMatch(revised.diff, /junk/, 'trial files are not part of the revision');
    assert.equal((await post('approve')).status, 200);
    assert.equal(existsSync(join(repo, 'junk.txt')), false);
    assert.equal(await git('status', '--porcelain'), '');
  });

  test('an agent can be stopped', async () => {
    const { ticket } = await setup();
    const id = await ticket('Stop');
    await call(`/api/tickets/${id}/run`, { agent: 'demo' });
    assert.equal((await call(`/api/tickets/${id}/stop`, {})).status, 200);
    await until(id, 'failed');
    assert.equal((await call(`/api/tickets/${id}/delete`, {})).status, 200);
  });
});

test('other sites cannot call the server', async () => {
  const r = await fetch(`${base}/api/tickets`, { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 403);
  const status = await new Promise((ok) => request(`${base}/api/state`, { headers: { host: 'evil.example' } }, (x) => { x.resume(); ok(x.statusCode); }).end());
  assert.equal(status, 403);
});

test('only the connected account can open the board through Tailscale', async () => {
  const { connect, disconnect, tailscale } = await import('../src/phone.js');
  const host = 'laptop.example.ts.net';
  const ran = [];
  let shared = {};
  const status = { BackendState: 'Running', Self: { DNSName: `${host}.`, UserID: 7 }, User: { 7: { LoginName: 'me@example.com' } } };
  tailscale.read = async (...args) => (args[0] === 'status' ? status : shared);
  tailscale.run = async (...args) => { ran.push(args.join(' ')); };
  const get = (headers, path = '/api/state', method = 'GET') => new Promise((ok) => {
    request(base + path, { method, headers: { host, ...headers } }, (r) => { r.resume(); ok(r.statusCode); }).end(method === 'POST' ? '{}' : undefined);
  });
  const me = { 'tailscale-user-login': 'me@example.com' };
  assert.equal(await get(me), 403, 'closed until the phone is connected');

  assert.equal((await connect(4620)).url, `https://${host}`);
  assert.deepEqual(ran, ['serve --bg http://127.0.0.1:4620']);
  assert.equal(await get(me), 200);
  assert.equal(await get(me, '/board.webmanifest'), 200);
  assert.equal(await get({}), 403, 'no account');
  assert.equal(await get({ 'tailscale-user-login': 'other@example.com' }), 403, 'another account');
  assert.equal(await get({ ...me, 'tailscale-funnel-request': '?1' }), 403, 'the public internet');
  assert.equal(await get({ ...me, host: 'evil.example' }), 403, 'another address');
  const post = { ...me, 'content-type': 'application/json' };
  assert.equal(await get({ ...post, origin: 'https://evil.example' }, '/api/projects', 'POST'), 403, 'another site');
  assert.equal(await get({ ...post, origin: `https://${host}` }, '/api/projects', 'POST'), 400, 'allowed, but the path is missing');

  shared = { TCP: { 443: { HTTPS: true } }, Web: { [`${host}:443`]: { Handlers: { '/': { Proxy: 'http://127.0.0.1:4620' } } } } };
  assert.equal(await disconnect(), true);
  assert.equal(ran.at(-1), 'serve --https=443 off');
  assert.equal(await get(me), 403, 'closed again');
  assert.equal(await disconnect(), false);
  shared.Web[`${host}:443`].Handlers['/'].Proxy = 'http://127.0.0.1:3000';
  await assert.rejects(connect(4620), /already shares something else/);
  status.BackendState = 'Stopped';
  await assert.rejects(connect(4620), /not connected/);
});

test('the board serves its own fonts and background', async () => {
  const css = await (await fetch(`${base}/app.css`)).text();
  const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
  assert.equal(urls.length, 3);
  const image = await fetch(new URL(urls.find((u) => u.endsWith('.svg')), `${base}/app.css`));
  assert.equal(image.status, 200);
  assert.match(image.headers.get('content-type'), /^image\/svg\+xml/);
  assert.match(await image.text(), /^<svg /);
  for (const url of urls.filter((u) => !u.endsWith('.svg'))) {
    const r = await fetch(new URL(url, `${base}/app.css`));
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /^font\/woff2/);
    assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0, 4).toString(), 'wOF2');
  }
});

test('the MCP server passes on permissions and remembers identical commands', async () => {
  const permissions = await import('../src/permissions.js');
  const token = permissions.openRun(-1);
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/permission-mcp.js', import.meta.url))], { env: { ...process.env, NEAPS_ASK_URL: `${base}/api/ask/${token}` } });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let id = 0;
  const rpc = async (method, params) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })}\n`);
    return JSON.parse((await lines.next()).value).result;
  };
  const approve = async (command) => JSON.parse((await rpc('tools/call', { name: 'approve', arguments: { tool_name: 'Bash', input: { command } } })).content[0].text);
  const reply = (allow, always) => permissions.changes.once('ask', (a) => setImmediate(() => permissions.answer(-1, a.id, allow, always)));
  permissions.changes.removeAllListeners(); // ticket -1 is not in the database

  assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).serverInfo.name, 'neaps');
  assert.equal((await rpc('tools/list')).tools[0].name, 'approve');
  reply(false);
  assert.equal((await approve('a')).behavior, 'deny');
  reply(true, true);
  assert.deepEqual(await approve('a'), { behavior: 'allow', updatedInput: { command: 'a' } });
  assert.equal((await approve('a')).behavior, 'allow', 'not asked again');
  reply(false);
  assert.equal((await approve('a && b')).behavior, 'deny', 'a different command is still asked');
  permissions.closeRun(token);
  assert.equal((await approve('a')).behavior, 'deny', 'the token is dead after the agent finishes');
  child.stdin.end();
});

test('ticket suggestions are read from the agent answer', async () => {
  const { parsePlan } = await import('../src/objectives.js');
  assert.deepEqual(parsePlan('Here is {the plan}:\n```json\n{"note":"ok","tickets":[{"title":" A ","body":"b {x}"},{"title":""},{"body":"no title"},null]}\n```'), { note: 'ok', tickets: [{ title: 'A', body: 'b {x}' }] });
  assert.deepEqual(parsePlan('{"tickets":[]}'), { note: '', tickets: [] });
  assert.equal(parsePlan('{"tickets":' + JSON.stringify(Array(20).fill({ title: 'x' })) + '}').tickets.length, 8);
  assert.equal(parsePlan('sorry, I cannot'), null);
  assert.equal(parsePlan('{"other":1}'), null);
});

test('a model is part of the agent id, and only known models are accepted', async () => {
  const { listAgents, resolveAgent } = await import('../src/agents.js');
  if (listAgents().find((a) => a.id === 'claude').ready) {
    assert.ok(listAgents().some((a) => a.id === 'claude:haiku'));
    const agent = resolveAgent('claude:haiku', { mode: 'read' });
    assert.match([agent.file, ...agent.args].join(' '), /--model haiku$/);
    assert.equal(agent.name, 'Claude Code · Haiku (fast)');
  }
  for (const id of ['claude:other', 'claude:haiku & calc', 'claude:', 'claude:constructor', 'demo:haiku']) assert.throws(() => resolveAgent(id), /Unknown agent/);
});

test('usage is added up per ticket and plan limits are shown until they reset', async () => {
  const { claudeUsage } = await import('../src/agents.js');
  const { launch } = await import('../src/runner.js');
  const later = Math.floor(Date.now() / 1000) + 3600;
  const result = { type: 'result', total_cost_usd: 0.25, usage: { input_tokens: 1, cache_creation_input_tokens: 2, cache_read_input_tokens: 3, output_tokens: 4 } };
  const event = { type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 0.084, resetsAt: later }, seven_day: { utilization: 0.5, resetsAt: 1 } } } };
  for (const line of ['not json', 'null', '{"type":"rate_limit_event"}', '{"type":"result"}']) assert.equal(claudeUsage(line), null);

  const { ticket } = await setup();
  const id = await ticket('usage');
  const script = `for (const x of ${JSON.stringify([result, event])}) console.log(JSON.stringify(x))`;
  for (let i = 0; i < 2; i++) await new Promise((done) => launch(id, { file: process.execPath, args: ['-e', script], parse: () => [], usage: claudeUsage }, root, '', { done }));
  const { data } = await call('/api/state');
  const t = data.tickets.find((x) => x.id === id);
  assert.deepEqual([t.tokens, t.cost], [20, 0.5]);
  assert.deepEqual(data.limits, [{ name: '5 hours', used: 8, resets_at: later * 1000 }]);
});

test('Claude Code logs are translated', async () => {
  const { parseClaude } = await import('../src/agents.js');
  assert.deepEqual(parseClaude('{"type":"assistant","message":{"content":[{"type":"text","text":"hi"},{"type":"tool_use","name":"Edit","input":{"file_path":"a.js"}}]}}'), ['hi', '→ Edit a.js']);
  assert.match(parseClaude('{"type":"result","is_error":true,"result":"Not logged in · Please run /login"}')[0], /Run "neaps login"/);
  assert.deepEqual(parseClaude('{"type":"result","is_error":true,"result":"Overloaded"}'), ['Failed: Overloaded']);
});

test('a second start says what is going on and exits', async () => {
  const cli = fileURLToPath(new URL('../bin/neaps.js', import.meta.url));
  const start = (port) => exec(process.execPath, [cli, 'start', String(port)], { timeout: 15_000 });
  assert.match((await start(server.address().port)).stdout, /already running/);
  const other = createServer((req, res) => res.end('hello'));
  await new Promise((ok) => other.listen(0, '127.0.0.1', ok));
  try {
    await assert.rejects(start(other.address().port), (e) => e.code === 1 && /used by another program/.test(e.stderr));
  } finally {
    other.close();
  }
});
