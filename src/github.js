import { execFile } from 'node:child_process';

// Uses the GitHub CLI (gh) and the user's own login. NEAPS stores no tokens.
export const github = {
  run(cwd, ...args) {
    return new Promise((ok, fail) => {
      const env = { ...process.env, GH_PROMPT_DISABLED: '1' };
      execFile('gh', args, { cwd, env, windowsHide: true, timeout: 60_000 }, (err, stdout, stderr) => {
        if (err?.code === 'ENOENT') fail(new Error('GitHub CLI is not installed. Get it from https://cli.github.com, then run: gh auth login'));
        else if (err) fail(new Error((stderr || err.message).trim()));
        else ok(stdout.trim());
      });
    });
  },
};

export const createPr = (cwd, { branch, base, title, body }) =>
  github.run(cwd, 'pr', 'create', '--head', branch, '--base', base, '--title', title, '--body', body);

export const prState = (cwd, url) => github.run(cwd, 'pr', 'view', url, '--json', 'state', '--jq', '.state');
