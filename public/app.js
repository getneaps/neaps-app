const $ = (id) => document.getElementById(id);
const COLUMNS = [
  ['To do', ['todo', 'failed']],
  ['Agent working', ['running', 'reviewing']],
  ['Needs review', ['review']],
  ['Done', ['done']],
];
const LABEL = { todo: 'To do', failed: 'Failed', running: 'In progress', reviewing: 'AI checking', review: 'Needs review', done: 'Done' };
let state = { projects: [], tickets: [], agents: [], schedules: [], waiting: [], chats: [], objectives: [], limits: [] };
let loaded = false;
let projectId = Number(localStorage.getItem('project')) || null;
let openId = null;
let shownDiff = null;
let shownAsks = '';

function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}

async function api(path, body) {
  let r;
  try {
    r = await fetch(path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new Error('NEAPS is not responding. Make sure "neaps start" is still running.');
  }
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data;
}

function renderBoard() {
  document.title = state.waiting.length ? `(${state.waiting.length}) Permission needed · NEAPS` : 'NEAPS Board';
  const { projects } = state;
  if (!projects.some((p) => p.id === projectId)) projectId = projects[0]?.id ?? null;
  $('project').replaceChildren(...projects.map((p) => {
    const o = el('option', p.name);
    o.value = p.id; o.title = p.path; o.selected = p.id === projectId;
    return o;
  }));
  document.querySelector('.project').hidden = !projects.length;
  $('add-ticket').hidden = $('open-schedules').hidden = $('open-chat').hidden = $('open-objectives').hidden = !projects.length;
  renderSchedules();
  renderLimits();

  if (!projects.length) {
    const box = el('div', null, 'empty');
    const b = el('button', 'Add project', 'primary');
    b.onclick = () => openForm('project-dialog');
    box.append(el('h2', 'Start with one repo'), el('p', 'Choose a git repo folder on your computer. Agents work in a separate copy, so your repo only changes after you approve.'), b);
    return $('board').replaceChildren(box);
  }
  const focused = document.activeElement?.dataset?.ticket;
  $('board').replaceChildren(...COLUMNS.map(([name, statuses]) => {
    const tickets = state.tickets.filter((t) => t.project_id === projectId && statuses.includes(t.status));
    const h = el('h2', name);
    h.append(el('span', tickets.length));
    const col = el('section', null, 'column');
    col.append(h, ...tickets.map((t) => {
      const card = el('button', null, 'card');
      card.type = 'button';
      card.dataset.ticket = t.id;
      const waiting = state.waiting.includes(t.id);
      const mark = waiting ? ' · Needs your permission' : t.status === 'failed' ? ' · Failed' : '';
      card.append(el('span', `#${t.id}${mark}`, `mono${waiting ? ' waiting' : mark && ' failed'}`), t.title);
      const objective = state.objectives.find((o) => o.id === t.objective_id);
      if (objective) card.append(el('small', objective.title));
      card.onclick = () => openTicket(t.id);
      return card;
    }));
    return col;
  }));
  if (focused) document.querySelector(`[data-ticket="${focused}"]`)?.focus();
}

const when = (ms) => new Date(ms).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const agentName = (id) => state.agents.find((a) => a.id === id)?.name ?? id;

// Only known after a run, because Claude Code reports it while it works.
function renderLimits() {
  const { limits } = state;
  $('limits').hidden = !limits.length;
  $('limits').className = `mono${limits.some((l) => l.used >= 80) ? ' high' : ''}`;
  $('limits').textContent = `Claude plan at the last run: ${limits.map((l) => `${l.used}% of ${l.name} used, resets ${when(l.resets_at)}`).join(' · ')}`;
}

// Notifications work while the board is open in a browser tab, also in the background.
// Phones offer them only to websites with a service worker, so the button is hidden there.
const canAlert = 'Notification' in window && matchMedia('(hover: hover)').matches;
const alertsOn = () => canAlert && Notification.permission === 'granted' && localStorage.getItem('alerts') === 'on';
function renderAlerts() {
  $('alerts').hidden = !canAlert;
  $('alerts').textContent = alertsOn() ? 'Notifications on' : 'Notifications off';
  $('alerts').setAttribute('aria-pressed', String(alertsOn()));
}
$('alerts').onclick = async () => {
  if (alertsOn()) localStorage.setItem('alerts', 'off');
  else if (await Notification.requestPermission() === 'granted') {
    localStorage.setItem('alerts', 'on');
    new Notification('NEAPS notifications are on', { body: 'You will hear when an agent finishes or needs you.', icon: 'icon.svg' });
  } else notify('Your browser blocks notifications for NEAPS. Allow them in the site settings next to the address bar.');
  renderAlerts();
};
function tell(tag, title, body, open) {
  const n = new Notification(title, { body, tag: `neaps-${tag}`, renotify: true, icon: 'icon.svg' });
  n.onclick = () => { window.focus(); n.close(); open(); };
}
// Compares two states and reports only what needs the user.
function announce(before, now) {
  if (!alertsOn() || document.hasFocus()) return;
  for (const t of now.tickets) {
    const old = before.tickets.find((x) => x.id === t.id);
    const asks = now.waiting.includes(t.id) && !before.waiting.includes(t.id);
    const ended = ['running', 'reviewing'].includes(old?.status) && ['review', 'failed'].includes(t.status);
    if (!asks && !ended) continue;
    const title = asks ? 'Needs your permission' : t.status === 'failed' ? 'The agent failed' : old.status === 'reviewing' ? 'The AI check is finished' : 'Ready for your review';
    tell(`ticket-${t.id}`, title, `#${t.id} ${t.title}`, () => {
      document.querySelectorAll('dialog[open]').forEach((d) => d.close());
      selectProject(t.project_id); renderBoard(); openTicket(t.id);
    });
  }
  const ready = (kind, title) => {
    for (const x of now[kind]) if (!x.busy && before[kind].find((o) => o.id === x.id)?.busy) tell(`${kind}-${x.id}`, title, x.title, () => {});
  };
  ready('chats', 'The agent answered');
  ready('objectives', 'Ticket suggestions are ready');
}

function renderSchedules() {
  const rows = state.schedules.filter((s) => s.project_id === projectId);
  const every = { 60: 'Every hour', 1440: 'Every day', 10080: 'Every week' };
  $('schedules').replaceChildren(...(rows.length ? rows.map((s) => {
    const li = el('li');
    const next = s.enabled ? `next run ${when(s.next_at)}` : 'paused';
    const row = el('div', null, 'row');
    for (const [action, label] of [['fire', 'Run now'], ['toggle', s.enabled ? 'Pause' : 'Resume'], ['remove', 'Delete']]) {
      const b = el('button', label, action === 'remove' ? 'danger' : '');
      b.type = 'button';
      b.setAttribute('aria-label', `${label}: ${s.title}`);
      b.onclick = async () => {
        const error = $('schedule-dialog').querySelector('.error');
        error.textContent = '';
        try { await api(`/api/schedules/${s.id}/${action}`, {}); } catch (e) { error.textContent = e.message; }
        refresh();
      };
      row.append(b);
    }
    li.append(el('strong', s.title), el('span', `${every[s.every]} · ${agentName(s.agent)} · ${next}`, 'mono'), row);
    return li;
  }) : [el('li', 'No schedules yet.')]));
}

function renderAsks(ticket, asks) {
  const key = `${ticket}:${asks.map((a) => a.id)}`;
  if (key === shownAsks) return; // do not redraw buttons that may be mid-click
  shownAsks = key;
  $('d-asks').replaceChildren(...asks.map((a) => {
    const box = el('div', null, 'ask');
    const row = el('div', null, 'row');
    for (const [label, cls, body] of [
      ['Allow', 'primary', { allow: true }],
      ['Allow, and do not ask again for this command', '', { allow: true, always: true }],
      ['Deny', 'danger', { allow: false }],
    ]) {
      const b = el('button', label, cls);
      b.type = 'button';
      b.onclick = () => act('answer', { ask: a.id, ...body });
      row.append(b);
    }
    box.append(el('h3', `The agent wants to use ${a.tool}`), el('pre', a.text));
    if (a.note) box.append(el('p', `Agent note: ${a.note}`));
    box.append(row);
    return box;
  }));
}

function renderTrial(t, { trial, needsInstall }) {
  const running = Boolean(trial?.running);
  $('d-try').hidden = t.status !== 'review';
  $('d-try-hint').hidden = !needsInstall || running;
  $('d-try-run').hidden = running;
  $('d-try-stop').hidden = !running;
  $('d-try-result').textContent = !trial ? '' : running ? `Running: ${trial.command}` : `${trial.result}: ${trial.command}`;
  const out = $('d-try-output');
  out.hidden = !trial?.output;
  if (out.textContent !== (trial?.output ?? '')) {
    const follow = out.scrollHeight - out.scrollTop - out.clientHeight < 40;
    out.textContent = trial?.output ?? '';
    if (follow) out.scrollTop = out.scrollHeight;
  }
  // Dev servers usually print their address; show it as a link while the server is running.
  const url = running && trial.output.match(/https?:\/\/(?:localhost|127\.0\.0\.1):\d+[^\s"'<>)]*/)?.[0];
  $('d-try-link-line').hidden = !url;
  if (url) { $('d-try-link').href = url; $('d-try-link').textContent = `Open ${url}`; }
}

function renderDetail({ ticket: t, events, diff, asks, ...rest }) {
  renderAsks(t.id, asks);
  renderTrial(t, rest);
  const is = (...s) => s.includes(t.status);
  $('d-meta').textContent = `#${t.id} · ${LABEL[t.status]}`;
  $('d-title').textContent = t.title;
  $('d-body').textContent = t.body;
  $('d-usage').textContent = t.tokens ? `Used ${t.tokens.toLocaleString('en-US')} tokens, counting text the agent read again. ${t.cost < 0.01 ? 'Less than $0.01' : `About $${t.cost.toFixed(2)}`} at API prices; with a Claude plan it counts toward your limits instead.` : '';
  const canRun = is('todo', 'failed', 'review');
  $('d-feedback-label').hidden = !is('review');
  $('d-approve').hidden = !is('review') || Boolean(t.pr_url);
  $('d-review').hidden = $('d-pr').hidden = !is('review');
  $('d-pr').textContent = t.pr_url ? 'Update PR' : 'Create PR on GitHub';
  $('d-sync').hidden = !is('review') || !t.pr_url;
  const link = /^https:\/\//.test(t.pr_url ?? '');
  $('d-pr-line').hidden = !link;
  if (link) { $('d-pr-link').href = t.pr_url; $('d-pr-link').textContent = t.pr_url; }
  $('d-approve').textContent = `Approve and merge into ${t.base}`;
  $('d-agent').hidden = $('d-run').hidden = !canRun;
  $('d-run').textContent = is('review') ? 'Request changes' : is('failed') ? 'Run again' : 'Run agent';
  $('d-run').className = is('review') ? '' : 'primary';
  $('d-stop').hidden = !is('running', 'reviewing');
  $('d-reject').hidden = !(is('review') || (is('failed') && t.branch));
  $('d-delete').hidden = is('running', 'reviewing');

  if (shownDiff !== diff) {
    shownDiff = diff;
    const lines = diff.split('\n');
    const nodes = lines.slice(0, 5000).map((line) => el('span', line,
      /^(diff |\+\+\+ |--- |index )/.test(line) ? 'file' : line[0] === '+' ? 'add' : line[0] === '-' ? 'del' : ''));
    if (lines.length > 5000) nodes.push(el('span', `… ${lines.length - 5000} more lines. See everything: git diff ${t.base_sha.slice(0, 8)} ${t.branch}`, 'file'));
    $('d-diff').replaceChildren(...nodes);
  }
  $('d-diff-section').hidden = !diff;
  $('d-log').replaceChildren(...(events.length ? events.map((e) => el('li', e.text, e.kind)) : [el('li', 'No activity yet.')]));
}

function renderAgents(preferred) {
  const pick = preferred || $('d-agent').value || state.agents.find((a) => a.ready)?.id;
  $('d-agent').replaceChildren(...state.agents.map((a) => {
    const o = el('option', a.ready ? a.name : `${a.name} (not installed)`);
    o.value = a.id; o.disabled = !a.ready; o.selected = a.id === pick && a.ready;
    return o;
  }));
  const missing = state.agents.filter((a) => !a.ready);
  $('d-hint').textContent = state.agents.some((a) => a.ready && a.id !== 'demo') ? ''
    : `No AI agent is installed. Install one, then restart NEAPS:\n${missing.map((a) => a.install).join(' or ')}`;
}

async function loadDetail() {
  if (!openId) return;
  const id = openId;
  const data = await api(`/api/tickets/${id}`);
  if (id === openId) renderDetail(data);
}

async function openTicket(id) {
  openId = id;
  $('d-error').textContent = '';
  $('d-feedback').value = '';
  $('d-try-error').textContent = '';
  $('d-try-command').value = state.projects.find((p) => p.id === projectId)?.try_command ?? '';
  resetConfirm();
  renderAgents(state.tickets.find((t) => t.id === id)?.agent);
  try { await loadDetail(); $('detail').showModal(); } catch (e) { openId = null; notify(e.message); }
}

function notify(message) {
  $('notice').textContent = message;
  $('notice').hidden = !message;
}

// Many log lines can arrive at once, so updates are batched.
let timer = null;
function refreshSoon() {
  timer ??= setTimeout(() => { timer = null; refresh(); }, 150);
}
async function refresh() {
  try {
    const before = state;
    state = await api('/api/state');
    if (loaded) announce(before, state);
    loaded = true;
    renderBoard();
    await loadDetail();
    await loadChat();
    await loadObjective();
    notify('');
  } catch (e) { notify(e.message); }
}

async function act(action, body = {}) {
  const buttons = [...document.querySelectorAll('#d-controls button, #d-asks button')];
  $('d-error').textContent = '';
  buttons.forEach((b) => { b.disabled = true; });
  try {
    await api(`/api/tickets/${openId}/${action}`, body);
    if (action === 'run') $('d-feedback').value = '';
    if (action === 'delete') $('detail').close();
  } catch (e) { $('d-error').textContent = e.message; }
  buttons.forEach((b) => { b.disabled = false; });
  refresh();
}

// Actions that throw something away need two clicks.
function resetConfirm() {
  for (const id of ['d-reject', 'd-delete', 'c-delete', 'o-delete']) { $(id).dataset.armed = ''; $(id).textContent = $(id).dataset.label; }
}
const removeChat = () => chatAct(async () => { await api(`/api/chats/${chatId}/remove`, {}); chatId = null; });
for (const [id, confirmed] of [['d-reject', () => act('reject')], ['d-delete', () => act('delete')], ['c-delete', removeChat], ['o-delete', () => objectiveAct('remove')]]) {
  $(id).onclick = () => {
    if ($(id).dataset.armed) { resetConfirm(); return confirmed(); }
    resetConfirm();
    $(id).dataset.armed = '1';
    $(id).textContent = `Are you sure? ${$(id).dataset.label}`;
  };
  $(id).onblur = resetConfirm;
}
$('d-review').onclick = () => act('review', { agent: $('d-agent').value });
$('d-pr').onclick = () => act('pr');
$('d-sync').onclick = () => act('sync');
async function tryAct(action, body = {}) {
  $('d-try-error').textContent = '';
  try { await api(`/api/tickets/${openId}/${action}`, body); } catch (e) { $('d-try-error').textContent = e.message; }
  refresh();
}
$('d-try-form').onsubmit = (e) => { e.preventDefault(); tryAct('try', { command: $('d-try-command').value }); };
$('d-try-stop').onclick = () => tryAct('try-stop');
$('d-approve').onclick = () => act('approve');
$('d-stop').onclick = () => act('stop');
$('d-run').onclick = () => act('run', { agent: $('d-agent').value, feedback: $('d-feedback').value });
$('detail').addEventListener('close', () => { openId = null; });

function fillObjectives(selected) {
  const mine = state.objectives.filter((o) => o.project_id === projectId && !o.done);
  $('t-objective-label').hidden = !mine.length;
  $('t-objective').replaceChildren(...[{ id: '', title: 'None' }, ...mine].map((o) => {
    const n = el('option', o.title);
    n.value = o.id; n.selected = o.id === selected;
    return n;
  }));
}

function openForm(id) {
  if (id === 'ticket-dialog') fillObjectives();
  $(id).querySelector('form').reset();
  $(id).querySelector('.error').textContent = '';
  $(id).showModal();
}
function onSubmit(id, submit) {
  const form = $(id).querySelector('form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = form.querySelector('.primary');
    button.disabled = true;
    try {
      const stay = await submit(Object.fromEntries(new FormData(form)));
      if (stay === true) form.reset(); else $(id).close();
      await refresh();
    } catch (err) { form.querySelector('.error').textContent = err.message; }
    button.disabled = false;
  };
}
onSubmit('project-dialog', async (d) => { selectProject((await api('/api/projects', d)).id); });
onSubmit('ticket-dialog', async (d) => {
  const t = await api('/api/tickets', { ...d, projectId });
  if ($('chat-dialog').open) chatNote = `Ticket #${t.id} created. Close the chat to see it on the board.`;
});

// Objectives: big goals. The agent suggests tickets, the user picks.
let objectiveId = null; // null = create a new one
let shownProposals = '';

function renderObjective(data) {
  const mine = state.objectives.filter((o) => o.project_id === projectId);
  const options = [[0, 'New objective'], ...mine.map((o) => [o.id, o.done ? `${o.title} (done)` : o.title])];
  $('o-list').replaceChildren(...options.map(([id, title]) => {
    const n = el('option', title);
    n.value = id; n.selected = id === (objectiveId ?? 0);
    return n;
  }));
  $('o-new').hidden = Boolean(data);
  $('o-view').hidden = !data;
  if (!data) return;

  const { objective: o, proposals } = data;
  const tickets = state.tickets.filter((t) => t.objective_id === o.id).sort((a, b) => a.id - b.id);
  const done = tickets.filter((t) => t.status === 'done').length;
  $('o-title').textContent = o.title;
  $('o-body').textContent = o.body;
  $('o-progress-label').hidden = !tickets.length;
  $('o-count').textContent = `${done} of ${tickets.length} tickets done`;
  $('o-progress').max = tickets.length || 1;
  $('o-progress').value = done;
  $('o-note').textContent = o.note;
  $('o-tickets').replaceChildren(...tickets.map((t) => {
    const li = el('li');
    const b = el('button', t.title, 'card');
    b.type = 'button';
    b.prepend(el('span', `#${t.id} · ${state.waiting.includes(t.id) ? 'Needs your permission' : LABEL[t.status]}`, 'mono'));
    b.onclick = () => { $('objective-dialog').close(); openTicket(t.id); };
    li.append(b);
    return li;
  }));

  $('o-agent').hidden = $('o-plan').hidden = o.busy || Boolean(o.done);
  $('o-plan').textContent = proposals.length || tickets.length ? 'Suggest more tickets' : 'Suggest tickets';
  $('o-plan').className = proposals.length || tickets.length ? '' : 'primary';
  $('o-stop').hidden = !o.busy;
  $('o-toggle').hidden = $('o-delete').hidden = o.busy;
  $('o-toggle').textContent = o.done ? 'Reopen' : 'Mark as done';
  $('o-status').textContent = o.busy ? 'The agent is reading the project and preparing suggestions…'
    : proposals.length > 1 ? 'If a ticket depends on another one, approve the first before running the next.' : '';
  if (o.error && !o.busy) $('o-status').textContent = o.error;

  $('o-proposals').hidden = !proposals.length || o.busy;
  const key = `${o.id}:${proposals.map((p) => p.id)}`;
  if (key === shownProposals) return; // do not overwrite suggestions the user is editing
  shownProposals = key;
  $('o-items').replaceChildren(...proposals.map((p, i) => {
    const box = el('fieldset', null, 'proposal');
    box.dataset.id = p.id;
    const pick = el('label', null, 'pick');
    const check = el('input');
    check.type = 'checkbox'; check.checked = true;
    pick.append(check, `Ticket ${i + 1}`);
    const title = el('input');
    title.value = p.title; title.setAttribute('aria-label', `Title of ticket ${i + 1}`);
    const body = el('textarea', p.body);
    body.rows = 4; body.setAttribute('aria-label', `Details of ticket ${i + 1}`);
    box.append(pick, title, body);
    return box;
  }));
}

async function loadObjective() {
  if (!$('objective-dialog').open) return;
  const id = objectiveId;
  const data = id && state.objectives.some((o) => o.id === id) ? await api(`/api/objectives/${id}`) : undefined;
  if (id !== objectiveId) return;
  if (!data) objectiveId = null;
  renderObjective(data);
}

function selectObjective(id) {
  objectiveId = id;
  $('o-error').textContent = '';
  resetConfirm();
  const agent = state.objectives.find((o) => o.id === id)?.agent ?? $('o-agent').value;
  $('o-agent').replaceChildren(...state.agents.filter((a) => a.ready).map((a) => {
    const n = el('option', a.name);
    n.value = a.id; n.selected = a.id === agent;
    return n;
  }));
}

async function objectiveAct(action, body = {}) {
  $('o-error').textContent = '';
  const buttons = [...$('o-view').querySelectorAll('button')];
  buttons.forEach((b) => { b.disabled = true; });
  try { await api(`/api/objectives/${objectiveId}/${action}`, body); } catch (e) { $('o-error').textContent = e.message; }
  buttons.forEach((b) => { b.disabled = false; });
  await refresh();
}

$('open-objectives').onclick = () => {
  const mine = state.objectives.filter((o) => o.project_id === projectId);
  selectObjective(mine.some((o) => o.id === objectiveId) ? objectiveId : mine[0]?.id ?? null);
  $('objective-dialog').showModal();
  refresh();
};
$('o-list').onchange = (e) => { selectObjective(Number(e.target.value) || null); refresh(); };
$('o-new').onsubmit = async (e) => {
  e.preventDefault();
  const button = $('o-new').querySelector('.primary');
  button.disabled = true;
  $('o-error').textContent = '';
  try {
    selectObjective((await api('/api/objectives', { ...Object.fromEntries(new FormData($('o-new'))), projectId })).id);
    $('o-new').reset();
  } catch (err) { $('o-error').textContent = err.message; }
  button.disabled = false;
  refresh();
};
$('o-plan').onclick = () => objectiveAct('plan', { agent: $('o-agent').value });
$('o-stop').onclick = () => objectiveAct('stop');
$('o-toggle').onclick = () => objectiveAct('toggle');
$('o-dismiss').onclick = () => objectiveAct('accept', { picks: [] });
$('o-proposals').onsubmit = (e) => {
  e.preventDefault();
  const picks = [...$('o-items').children].filter((box) => box.querySelector('[type=checkbox]').checked).map((box) => ({
    id: Number(box.dataset.id), title: box.querySelector('input:not([type=checkbox])').value, body: box.querySelector('textarea').value,
  }));
  if (!picks.length) { $('o-error').textContent = 'Pick at least one ticket, or click Dismiss suggestions.'; return; }
  objectiveAct('accept', { picks });
};

// Chat: the agent only reads the project. Code changes go through tickets.
let chatId = null; // null = new chat
let chatNote = '';
let shownMessages = '';
let sending = false;

function renderChat({ chat, messages } = { chat: null, messages: [] }) {
  const mine = state.chats.filter((c) => c.project_id === projectId);
  const options = [[0, 'New chat'], ...mine.map((c) => [c.id, c.title])];
  $('c-list').replaceChildren(...options.map(([id, title]) => {
    const o = el('option', title);
    o.value = id; o.selected = id === (chatId ?? 0);
    return o;
  }));
  const busy = Boolean(chat?.busy);
  $('c-delete').hidden = !chat || busy;
  $('c-send').hidden = busy;
  $('c-send').disabled = sending;
  $('c-stop').hidden = !busy;
  $('c-status').textContent = busy ? 'The agent is answering…' : chatNote;

  const key = `${chatId}:${messages.at(-1)?.id}`;
  if (key === shownMessages) return;
  const box = $('c-messages');
  const follow = box.scrollHeight - box.scrollTop - box.clientHeight < 80 || !shownMessages.startsWith(`${chatId}:`);
  shownMessages = key;
  box.replaceChildren(...(messages.length ? messages.map((m) => {
    const item = el('div', null, `msg ${m.role}`);
    if (m.role === 'user' || m.role === 'agent') item.append(el('strong', m.role === 'user' ? 'You' : 'Agent'));
    item.append(el('p', m.text));
    if (m.role === 'agent') {
      const b = el('button', 'Turn into ticket');
      b.type = 'button';
      b.onclick = () => ticketFrom(messages, m);
      item.append(b);
    }
    return item;
  }) : [el('p', 'Ask anything about this project. The agent only reads files. If something should change, turn the answer into a ticket.', 'note')]));
  if (follow) box.scrollTop = box.scrollHeight;
}

function ticketFrom(messages, answer) {
  const question = messages.filter((m) => m.role === 'user' && m.id < answer.id).at(-1);
  openForm('ticket-dialog');
  const { elements } = $('ticket-dialog').querySelector('form');
  elements.title.value = (question?.text ?? answer.text).split('\n')[0].slice(0, 100);
  elements.body.value = answer.text;
}

async function loadChat() {
  if (!$('chat-dialog').open) return;
  const id = chatId;
  const data = id && state.chats.some((c) => c.id === id) ? await api(`/api/chats/${id}`) : undefined;
  if (id !== chatId) return;
  if (!data) chatId = null;
  renderChat(data);
}

async function chatAct(fn) {
  $('c-error').textContent = '';
  try { await fn(); } catch (e) { $('c-error').textContent = e.message; }
  await refresh();
}

function selectChat(id) {
  chatId = id;
  chatNote = '';
  resetConfirm();
  const agent = state.chats.find((c) => c.id === id)?.agent ?? $('c-agent').value;
  $('c-agent').replaceChildren(...state.agents.filter((a) => a.ready).map((a) => {
    const o = el('option', a.name);
    o.value = a.id; o.selected = a.id === agent;
    return o;
  }));
}

$('open-chat').onclick = () => {
  if (!state.chats.some((c) => c.id === chatId && c.project_id === projectId)) chatId = null;
  selectChat(chatId ?? state.chats.find((c) => c.project_id === projectId)?.id ?? null);
  $('c-error').textContent = '';
  shownMessages = '';
  $('chat-dialog').showModal();
  $('c-text').focus();
  refresh();
};
$('c-list').onchange = (e) => { selectChat(Number(e.target.value) || null); refresh(); };
$('c-stop').onclick = () => chatAct(() => api(`/api/chats/${chatId}/stop`, {}));
$('c-form').onsubmit = (e) => {
  e.preventDefault();
  const text = $('c-text').value;
  if (!text.trim() || sending || !$('c-stop').hidden) return;
  sending = true;
  chatNote = '';
  chatAct(async () => {
    const body = { text, agent: $('c-agent').value };
    try {
      if (chatId) await api(`/api/chats/${chatId}/send`, body);
      else chatId = (await api('/api/chats', { ...body, projectId })).id;
      $('c-text').value = '';
    } finally { sending = false; }
  });
};
$('c-text').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('c-form').requestSubmit(); }
};

onSubmit('schedule-dialog', async (d) => { await api('/api/schedules', { ...d, projectId }); return true; });

function selectProject(id) { projectId = id; localStorage.setItem('project', id); }
$('project').onchange = (e) => { selectProject(Number(e.target.value)); renderBoard(); };
$('add-project').onclick = () => openForm('project-dialog');
$('open-schedules').onclick = () => {
  $('s-agent').replaceChildren(...state.agents.filter((a) => a.ready).map((a) => { const o = el('option', a.name); o.value = a.id; return o; }));
  openForm('schedule-dialog');
};
$('add-ticket').onclick = () => openForm('ticket-dialog');
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });

const events = new EventSource('/api/events');
renderAlerts();
events.onopen = refresh;
events.onmessage = refreshSoon;
events.onerror = () => notify('Disconnected from NEAPS. Trying to reconnect…');
refresh();
