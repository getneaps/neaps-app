import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const win = process.platform === 'win32';
const demoScript = fileURLToPath(new URL('./demo-agent.js', import.meta.url));

// Agents installed with NEAPS come first, then those on PATH.
// The second location applies when npm places dependencies next to this package.
const bundled = ['../node_modules/.bin', '../../.bin'].map((p) => fileURLToPath(new URL(p, import.meta.url)));

export function find(command) {
  for (const dir of [...bundled, ...(process.env.PATH || '').split(delimiter)]) {
    if (!dir) continue;
    for (const ext of win ? ['.exe', '.cmd'] : ['']) {
      const file = join(dir.replace(/^"|"$/g, ''), command + ext);
      if (existsSync(file)) return file;
    }
  }
  return null;
}

// Turn one line of Claude Code stream-json into readable log lines.
export function parseClaude(line) {
  let m;
  try { m = JSON.parse(line); } catch { return [line]; }
  if (m.type === 'assistant') {
    return (m.message?.content ?? []).flatMap((c) => {
      if (c.type === 'text') return [c.text];
      if (c.type === 'tool_use') {
        const target = c.input?.file_path ?? c.input?.command ?? c.input?.pattern ?? '';
        return [`→ ${c.name} ${target}`.trim()];
      }
      return [];
    });
  }
  if (m.type === 'result' && m.is_error) {
    const reason = String(m.result ?? m.subtype);
    return [/not logged in|\/login/i.test(reason) ? 'Failed: you are not signed in to Claude. Run "neaps login" in a terminal, then try again.' : `Failed: ${reason}`];
  }
  return [];
}

// What Claude Code reports about usage: the tokens of a finished run, or how full the plan's limits are.
export function claudeUsage(line) {
  let m;
  try { m = JSON.parse(line); } catch { return null; }
  if (m?.type === 'result' && m.usage) {
    const { input_tokens: a, cache_creation_input_tokens: b, cache_read_input_tokens: c, output_tokens: d } = m.usage;
    return { tokens: [a, b, c, d].reduce((sum, n) => sum + (Number(n) || 0), 0), cost: Number(m.total_cost_usd) || 0 };
  }
  const windows = m?.type === 'rate_limit_event' && m.rate_limit_info?.unifiedWindows;
  if (!windows) return null;
  const limits = [['five_hour', '5 hours'], ['seven_day', '7 days']].flatMap(([key, name]) => {
    const { utilization, resetsAt } = windows[key] ?? {};
    return Number.isFinite(utilization) && Number.isFinite(resetsAt) ? [{ name, used: Math.round(utilization * 100), resetsAt: resetsAt * 1000 }] : [];
  });
  return limits.length ? { limits } : null;
}

// Read-only mode: the agent gets no tools for editing files or running commands.
const claudeRead = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'dontAsk', '--strict-mcp-config', '--tools', 'Read,Grep,Glob'];
const codexRead = ['exec', '--sandbox', 'read-only', '-'];

// read: used to check another agent's work, for chat, and for planning objectives.
// Prompts always go through stdin, never through the command line.
const AGENTS = [
  {
    id: 'claude', name: 'Claude Code', command: 'claude',
    args: ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', '--disallowedTools', 'AskUserQuestion'],
    // Commands that need permission are sent to the user on the board.
    askArgs: (config) => ['--mcp-config', config, '--permission-prompt-tool', 'mcp__neaps__approve'],
    read: claudeRead,
    // Fixed names only, because they end up on the command line. An agent with a model has the id "claude:haiku".
    models: { haiku: 'Haiku (fast)', sonnet: 'Sonnet (balanced)', opus: 'Opus (most capable)' },
    parse: parseClaude, usage: claudeUsage, install: 'npm install -g getneaps',
  },
  {
    id: 'codex', name: 'Codex', command: 'codex',
    args: ['exec', '--sandbox', 'workspace-write', '-'],
    read: codexRead,
    install: 'npm install -g @openai/codex',
  },
  { id: 'demo', name: 'Demo (simulation, not AI)', file: process.execPath, args: [demoScript], read: [demoScript, '--review'], chat: [demoScript, '--chat'], plan: [demoScript, '--plan'] },
];

export const listAgents = () => AGENTS.flatMap((a) => {
  const agent = { id: a.id, name: a.name, install: a.install, ready: Boolean(a.file || find(a.command)) };
  const models = agent.ready ? Object.entries(a.models ?? {}) : [];
  return [agent, ...models.map(([model, label]) => ({ ...agent, id: `${a.id}:${model}`, name: `${a.name} · ${label}`, model }))];
});

const quote = (arg) => (/[^\w-]/.test(arg) ? `"${arg}"` : arg);

export function resolveAgent(id, { mode = 'work', askConfig } = {}) {
  const [agentId, model] = String(id).split(':');
  const a = AGENTS.find((x) => x.id === agentId);
  if (!a || (model !== undefined && !Object.hasOwn(a.models ?? {}, model))) throw new Error('Unknown agent.');
  const file = a.file || find(a.command);
  if (!file) throw new Error(`${a.name} is not installed. Install it with: ${a.install}`);
  const args = [
    ...(mode === 'work' ? [...a.args, ...(askConfig && a.askArgs ? a.askArgs(askConfig) : [])] : a[mode] ?? a.read),
    ...(model ? ['--model', model] : []),
  ];
  const name = model ? `${a.name} · ${a.models[model]}` : a.name;
  const parse = a.parse ?? ((line) => [line]);
  // On Windows, .cmd files must go through a shell; all arguments are fixed.
  if (file.endsWith('.cmd')) return { name, usage: a.usage, file: `"${file}" ${args.map(quote).join(' ')}`, args: [], shell: true, parse };
  return { name, usage: a.usage, file, args, shell: false, parse };
}
