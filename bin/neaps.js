#!/usr/bin/env node
const [command = 'help', ...args] = process.argv.slice(2);

const HELP = `NEAPS - local workspace for coding agents

  neaps start [port] [--open]   Start the board (default: 4620); --open opens the browser
  neaps login                   Sign in to Claude (once)
  neaps phone [port|off]        Open the board on your phone through Tailscale
  neaps init [folder]           Register a git repo as a project
  neaps add "title" ["details"] Create a ticket for the repo in this folder
  neaps list                    List all tickets
  neaps agents                  List installed agents`;

const open = args.includes('--open');
const port = Number(args.find((a) => a !== '--open') ?? 4620);

async function openBrowser() {
  const { spawn } = await import('node:child_process');
  const url = `http://localhost:${port}`;
  const [file, params] = process.platform === 'win32' ? ['explorer.exe', [url]]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(file, params, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

// True when the program on this port is NEAPS itself.
const alreadyRunning = () => fetch(`http://localhost:${port}/api/state`, { signal: AbortSignal.timeout(3000) })
  .then((r) => r.json()).then((s) => Array.isArray(s.tickets) && Array.isArray(s.agents)).catch(() => false);

try {
  if (command === 'start') {
    const { serve } = await import('../src/server.js');
    const { stopAll } = await import('../src/runner.js');
    try {
      await serve(port);
    } catch (e) {
      if (e.code !== 'EADDRINUSE' || !(await alreadyRunning())) throw e;
      console.log(`NEAPS is already running at http://localhost:${port}`);
      if (open) await openBrowser();
      process.exit(0);
    }
    console.log(`NEAPS is running at http://localhost:${port}\nPress Ctrl+C to stop.`);
    if (open) await openBrowser();
    process.on('SIGINT', () => { stopAll(); setTimeout(() => process.exit(0), 500); });
  } else if (command === 'login') {
    const { spawnSync } = await import('node:child_process');
    const { find } = await import('../src/agents.js');
    const claude = find('claude');
    if (!claude) throw new Error('Claude Code is not installed. Install it with: npm install -g getneaps');
    // On Windows, .cmd files must go through a shell.
    const r = claude.endsWith('.cmd') ? spawnSync(`"${claude}" auth login`, { stdio: 'inherit', shell: true })
      : spawnSync(claude, ['auth', 'login'], { stdio: 'inherit' });
    process.exitCode = r.status ?? 1;
  } else if (command === 'phone') {
    const { connect, disconnect } = await import('../src/phone.js');
    if (args[0] === 'off') {
      console.log(await disconnect() ? 'Your phone can no longer open the board.' : 'No phone is connected.');
    } else {
      const { url, login } = await connect(port);
      console.log(`Open this address on your phone:\n\n  ${url}\n\nTailscale must be on there, signed in as ${login}. Keep this computer and NEAPS on.\nTo turn this off: neaps phone off`);
    }
  } else if (command === 'init') {
    const { resolve } = await import('node:path');
    const { addProject } = await import('../src/git.js');
    const p = await addProject(resolve(args[0] ?? '.'));
    console.log(`Project "${p.name}" registered (${p.path})`);
  } else if (command === 'add') {
    const { addProject } = await import('../src/git.js');
    const { addTicket } = await import('../src/db.js');
    const p = await addProject(process.cwd());
    const t = addTicket(p.id, args[0], args[1]);
    console.log(`Ticket #${t.id} created in "${p.name}"`);
  } else if (command === 'list') {
    const { all } = await import('../src/db.js');
    const rows = all('SELECT t.*, p.name AS project FROM tickets t JOIN projects p ON p.id = t.project_id ORDER BY t.id');
    console.log(rows.map((t) => `#${t.id}  ${t.status.padEnd(8)} ${t.project}  ${t.title}`).join('\n') || 'No tickets yet.');
  } else if (command === 'agents') {
    const { listAgents } = await import('../src/agents.js');
    for (const a of listAgents().filter((x) => !x.model)) console.log(`${a.ready ? 'ready  ' : 'missing'}  ${a.name}${a.ready ? '' : `  (${a.install})`}`);
  } else {
    console.log(HELP);
    if (command !== 'help' && command !== '--help') process.exitCode = 1;
  }
} catch (e) {
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is used by another program. Try another port: neaps start ${port + 1}` : e.message);
  process.exitCode = 1;
}
