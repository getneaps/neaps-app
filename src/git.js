import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, isAbsolute, resolve } from 'node:path';
import { get, run } from './db.js';

export function git(cwd, ...args) {
  return new Promise((ok, fail) => {
    execFile('git', args, { cwd, maxBuffer: 50 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) fail(new Error((stderr || stdout || err.message).trim()));
      else ok(stdout.trimEnd());
    });
  });
}

// Use the user's git identity; if none is set, commit as NEAPS.
export async function identity(cwd) {
  try {
    await git(cwd, 'config', 'user.email');
    await git(cwd, 'config', 'user.name');
    return [];
  } catch {
    return ['-c', 'user.name=NEAPS', '-c', 'user.email=neaps@localhost'];
  }
}

export async function addProject(path) {
  path = String(path ?? '').trim().replace(/^"(.*)"$/, '$1');
  if (!isAbsolute(path)) throw new Error('Enter the full folder path, for example D:\\my-project.');
  if (!existsSync(path)) throw new Error(`Folder ${path} was not found.`);
  let root;
  try {
    root = resolve(await git(path, 'rev-parse', '--show-toplevel'));
  } catch (e) {
    throw new Error(`That folder is not a git repo, or it cannot be opened. (${e.message})`);
  }
  try {
    await git(root, 'rev-parse', '--verify', 'HEAD');
  } catch {
    throw new Error('This repo has no commits yet. Make a first commit.');
  }
  run('INSERT OR IGNORE INTO projects (name, path) VALUES (?, ?)', basename(root) || root, root);
  return get('SELECT * FROM projects WHERE path = ?', root);
}
