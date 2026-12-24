// Opens the board on the user's own phone through Tailscale, a private network between their devices.
// The server keeps listening on this computer only. Tailscale passes requests on and says which account they came from.
import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { promisify } from 'node:util';
import { HOME } from './db.js';

const FILE = join(HOME, 'phone.json');
const exec = promisify(execFile);

function find() {
  const win = process.platform === 'win32';
  const places = (process.env.PATH || '').split(delimiter).filter(Boolean).map((dir) => join(dir.replace(/^"|"$/g, ''), win ? 'tailscale.exe' : 'tailscale'));
  if (win) places.push(join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe'));
  if (process.platform === 'darwin') places.push('/Applications/Tailscale.app/Contents/MacOS/Tailscale');
  const file = places.find((p) => existsSync(p));
  if (!file) throw new Error('Tailscale is not installed. Get it from https://tailscale.com/download, sign in on this computer and on your phone, then run this command again.');
  return file;
}

// An object, so the tests can replace it.
export const tailscale = {
  read: async (...args) => JSON.parse((await exec(find(), args, { windowsHide: true, maxBuffer: 20_000_000 })).stdout || '{}'),
  // Tailscale may print a link to turn on HTTPS, so its output goes straight to the terminal.
  run: (...args) => new Promise((ok, fail) => {
    spawn(find(), args, { stdio: 'inherit' }).on('error', fail)
      .on('exit', (code) => (code ? fail(new Error('Tailscale could not finish. Its message is above.')) : ok()));
  }),
};

export function settings() {
  try {
    const s = JSON.parse(readFileSync(FILE, 'utf8'));
    return s.host && s.login ? s : null;
  } catch { return null; }
}

// Only the account that connected the phone gets in. Tailscale removes these headers from incoming
// requests and sets them itself. Requests from the public internet carry no account.
export function allows(headers) {
  const s = settings();
  return Boolean(s) && headers.host === s.host && headers['tailscale-user-login'] === s.login
    && !headers['tailscale-funnel-request'] && (!headers.origin || headers.origin === `https://${s.host}`);
}

const proxied = (config, host) => config.Web?.[`${host}:443`]?.Handlers?.['/']?.Proxy;

export async function connect(port) {
  const status = await tailscale.read('status', '--json').catch((e) => {
    if (/not installed/.test(e.message)) throw e;
    throw new Error('Tailscale is not running. Open it, sign in, then run this command again.');
  });
  const host = status.Self?.DNSName?.replace(/\.$/, '').toLowerCase();
  const login = status.User?.[status.Self?.UserID]?.LoginName;
  if (status.BackendState !== 'Running' || !host) throw new Error('Tailscale is not connected. Open it, sign in, then run this command again.');
  if (!login || status.Self.Tags?.length) throw new Error('This computer has no personal Tailscale account. Sign in to Tailscale with your own account first.');
  const target = `http://127.0.0.1:${port}`;
  const config = await tailscale.read('serve', 'status', '--json');
  const current = proxied(config, host);
  if (config.TCP?.['443'] && current !== target && current !== settings()?.target) {
    throw new Error('Tailscale already shares something else at this address. Turn that off first: tailscale serve --https=443 off');
  }
  await tailscale.run('serve', '--bg', target);
  writeFileSync(FILE, JSON.stringify({ host, login, target }), { mode: 0o600 });
  return { url: `https://${host}`, login };
}

export async function disconnect() {
  const s = settings();
  if (!s) return false;
  rmSync(FILE, { force: true }); // the board refuses the phone from here on, whatever Tailscale does
  const config = await tailscale.read('serve', 'status', '--json');
  if (proxied(config, s.host) === s.target) await tailscale.run('serve', '--https=443', 'off');
  return true;
}
