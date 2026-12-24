# Security

## Report a problem

Please do not open a public issue for a security problem. Use [Report a vulnerability](https://github.com/getneaps/neaps-app/security/advisories/new) instead, so that only the maintainers can read it.

Tell us which version you use (`npm ls -g getneaps`), what you did, and what happened. Remove passwords, tokens and private code from logs and screenshots first.

## Supported version

Only the latest version on npm gets fixes. Update with `npm install -g getneaps`.

## What NEAPS protects

- The board listens on this computer only and refuses requests from other websites and hosts.
- `neaps phone` lets in one Tailscale account: the one that turned it on. It does not open the board to the public internet.
- Claude Code asks on the board before it runs a command that you have not allowed. A permission ends with the run.
- NEAPS merges a ticket or opens a pull request only when you click the button for it.

## What it does not protect

- The working folder of a ticket is not a full sandbox. Claude Code and Codex run under your user account, so use repositories you trust.
- Commands that you allow, and commands you run under **Try the result**, can do anything your account can do.
- Anyone who can use your unlocked computer, or your unlocked phone after `neaps phone`, can use the board.
- Claude Code and Codex are made by Anthropic and OpenAI. Report problems in those tools to them.
