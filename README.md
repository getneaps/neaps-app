<h1 align="center">NEAPS</h1>

<p align="center"><b>Review every change before you merge.</b></p>

<p align="center">
A ticket board for Claude Code and Codex that runs on your own computer.<br>
Each ticket is worked on in its own git branch, and nothing is merged until you approve it.
</p>

<p align="center">
<a href="https://getneaps.com">Website</a> ·
<a href="https://getneaps.com/docs">Docs</a> ·
<a href="https://www.npmjs.com/package/getneaps">npm</a> ·
<a href="https://x.com/getneaps">X</a> ·
<a href="#quick-start">Quick start</a> ·
<a href="#who-can-do-what">Who can do what</a> ·
<a href="#faq">FAQ</a>
</p>

<p align="center">
<a href="https://github.com/getneaps/neaps-app/actions/workflows/tests.yml"><img alt="Tests" src="https://github.com/getneaps/neaps-app/actions/workflows/tests.yml/badge.svg"></a>
<a href="https://www.npmjs.com/package/getneaps"><img alt="npm version" src="https://img.shields.io/npm/v/getneaps?color=5b5bf0"></a>
<a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-1c1c1e"></a>
<img alt="Node.js 22.13 or newer" src="https://img.shields.io/badge/node-%E2%89%A5%2022.13-3c873a">
</p>

<p align="center"><img src="assets/banner.png" alt="NEAPS: review every change before you merge" width="100%"></p>

<p align="center"><img src="https://getneaps.com/assets/demo.webp" alt="A ticket is created on the board, Claude Code edits one file, the changed lines are reviewed, and Approve merges the ticket into main" width="100%"></p>

<p align="center"><sub>A real ticket, recorded in the app. The waiting time is shortened.</sub></p>

<details>
<summary><b>Contents</b></summary>

- [Why NEAPS](#why-neaps)
- [The life of one ticket](#the-life-of-one-ticket)
- [Who can do what](#who-can-do-what)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [Claude Code and Codex](#claude-code-and-codex)
- [Review the result](#review-the-result)
- [Permissions](#permissions)
- [Objectives](#objectives)
- [Chat](#chat)
- [Schedules](#schedules)
- [Use your phone](#use-your-phone)
- [Run from source](#run-from-source)
- [Project layout](#project-layout)
- [FAQ](#faq)
- [Data and security](#data-and-security)
- [License](#license)

</details>

## Why NEAPS

It helps most when you have several tickets and want to read each result before it is merged.

| | **NEAPS** | Claude Code or Codex in a terminal | Coding tools in the cloud |
|---|---|---|---|
| Where the work runs | **On your computer** | On your computer | On the provider's servers |
| Several tasks at once | **A branch and folder is made for every ticket** | One session per task, and you keep them apart | One cloud environment per task |
| Seeing what is going on | **One board with four columns** | One terminal per session | A task list on the provider's website |
| Before it is merged | **You read the diff, then approve or open a pull request** | You check the changes with git or your editor | Usually a pull request |
| Tools | **Claude Code and Codex on one board** | One tool per session | The provider's own tool |
| With your computer off | **Stops** | Stops | Keeps going |

<sub>A general comparison from December 2026. Details differ per product.</sub>

## The life of one ticket

```mermaid
flowchart TD
    A["To do<br>you write a ticket"] --> B["Agent working<br>own branch and folder"]
    B --> C["Needs review<br>you read the diff"]
    C -->|Request changes| B
    C -->|Approve| D["Done<br>merged into your branch"]
    C -->|Create PR| E["Pull request<br>merged on GitHub"]
    E --> D
    C -->|Discard| A
```

- Each ticket has a branch named `neaps/ticket-<id>-<code>` in its own working folder (a git worktree). Your main repo only changes when you click **Approve**.
- If a merge has a conflict, it is undone and you are told why.
- The buttons in the app use the word **agent** for the tool you pick for a ticket: Claude Code, Codex or Demo.

## Who can do what

| Action | You | Claude Code or Codex on a ticket | Chat, Check with AI and Suggest tickets |
|---|:---:|:---:|:---:|
| Read the project | ✅ | ✅ | ✅ |
| Edit files in the ticket's working folder | ✅ | ✅ | ❌ |
| Run commands | ✅ | Claude Code asks you first ¹ · Codex inside its own sandbox | ❌ |
| Merge a ticket into your branch | ✅ | Only when you click **Approve** ² | ❌ |
| Open a pull request | ✅ | Only when you click **Create PR on GitHub** ² | ❌ |

¹ Commands already allowed in your own Claude Code settings are not asked about again.<br>
² This is how NEAPS works, not a lock. The working folder is not a full sandbox: both tools run as programs under your account, so use them in repos you trust.

## Screenshots

| Write a ticket | Read the changes |
|:---:|:---:|
| <img src="assets/create.webp" alt="The Create ticket window with a title and details" width="100%"> | <img src="assets/changes.webp" alt="A ticket with removed lines in red and added lines in green" width="100%"> |
| **Allow or deny a command** | **Use your phone** |
| <img src="assets/permission.webp" alt="A ticket that waits for permission to run npm test, with Allow and Deny buttons" width="100%"> | <img src="assets/phone.webp" alt="The board and a ticket at phone size" width="100%"> |

## Quick start

You need Node.js 22.13 or newer, and git. NEAPS is free and open source, and you don't need a NEAPS account. Claude Code is installed along with it.

```
npm install -g getneaps
neaps login
neaps start --open
```

The last command opens the board in your browser at http://localhost:4620. That address works only on your own computer, while NEAPS is running.

1. Click **Add project** and enter the path to a git repo with at least one commit.
2. Click **Create ticket** and describe one small change.
3. Open the ticket, pick Claude Code, Codex or Demo, and click **Run agent**.
4. Read the changes, then click **Approve and merge**.

Windows PowerShell may answer that running scripts is disabled. Then type `neaps.cmd` instead of `neaps`.

### Commands

| Command | What it does |
|---|---|
| `neaps start [port] [--open]` | Start the board on port 4620, or another one. `--open` opens it in your browser |
| `neaps login` | Sign in to Claude, once |
| `neaps phone [port\|off]` | Open the board on your phone through Tailscale |
| `neaps init [folder]` | Add a git repo to the board as a project |
| `neaps add "title" ["details"]` | Create a ticket for the repo in this folder |
| `neaps list` | List all tickets |
| `neaps agents` | Show whether Claude Code and Codex are ready to use |

## Claude Code and Codex

These are command-line tools from Anthropic and OpenAI that use language models to write code. They can make mistakes, so read the changes before you merge.

- **Claude Code**: included; sign in once with `neaps login`
- **Codex**: `npm install -g @openai/codex`, then run `codex` once to sign in
- **Demo**: a simulation that needs no account. It only writes one file, so you can try the steps

### Models and usage

Pick **Haiku**, **Sonnet** or **Opus** next to Claude Code in the agent list. Plain **Claude Code** uses the default model from your own settings.

A ticket shows the tokens it used and what they would cost at API prices. The board shows how much of your Claude plan was used at the last run, when Claude Code reports it. A run you stop is not counted, and Codex does not report usage to NEAPS.

### Notifications

Click **Notifications off** on the board to turn them on. Your browser then tells you when a ticket finishes, fails or needs your permission. Keep the board open in a tab; it can be in the background.

## Review the result

- **Try the result**: enter a command such as `npm test` or `npm start` and see its output on the ticket. It runs in the ticket's working copy, not in your original repo. If a dev server prints a localhost address, a link appears.
- **Check with AI**: Claude Code or Codex reads the changes and lists bugs and risks, without changing files.
- **Approve**: merge into your local branch. If there is a conflict, the merge is undone and you are told why.
- **Create PR on GitHub**: pushes the branch to `origin` and opens a PR. Needs the [GitHub CLI](https://cli.github.com), signed in with `gh auth login`. After the PR is merged on GitHub, click **Check PR status**.

### Notes on trying the result

- The command runs with your account's permissions and can do anything on your computer, just like in a terminal.
- The working copy has no `node_modules`, so run `npm install` first if your project uses packages.
- Files created while trying are not merged. They are cleaned up when you request changes, except those ignored by `.gitignore`.
- Stop the command before you approve or discard the result.

## Permissions

Claude Code may edit files in its working folder, but other commands, such as installing packages or running tests, wait for your permission on the board. The ticket's card shows **Needs your permission**.

- **Allow** applies once. **Allow, and do not ask again for this command** applies to that exact command until the run ends.
- Commands you allow run with your account's permissions, so read them before you click.
- Commands already allowed in your own Claude Code settings are not asked about again.
- Codex does not use these buttons yet; it is limited by its own sandbox.

To see this without an account, write "try permission" in a ticket and run Demo.

## Objectives

An objective is one big goal made up of several tickets.

1. Click **Objectives**, describe the goal, then click **Suggest tickets**. Claude Code or Codex reads the project without changing it.
2. Tick the suggestions you want. You can edit their titles and details first. Tickets are only created when you click **Create selected tickets**.
3. Run the tickets one by one from the board. The objective shows your progress.
4. Click **Suggest more tickets** at any time. It looks at the existing tickets and suggests what comes next.

An objective's tickets never run on their own. Deleting an objective does not delete its tickets.

## Chat

**Chat** opens a conversation about the selected project. Claude Code or Codex can only read files; it cannot change them or run commands. Click **Turn into ticket** on an answer to create a ticket from it, and edit it before saving.

You can switch between Claude Code and Codex in the middle of a chat, because the history is sent again with every message. Long chats therefore use more of your quota.

## Schedules

**Schedules** creates a ticket and runs it every hour, day or week. Schedules only run while NEAPS is on. A missed run happens once when NEAPS starts again. If the previous ticket from the same schedule is not finished, that run is skipped.

## Use your phone

The board also opens on an iPhone or Android phone. NEAPS keeps running on your computer, which must be on.

1. Install [Tailscale](https://tailscale.com/download) on your computer and phone, and sign in with the same account on both. It links your own devices in a private network, and its Personal plan is free.
2. Start NEAPS, then run `neaps phone` in a second terminal. The first time, Tailscale may show a link where you turn on HTTPS.
3. Open the address it shows on your phone.

Only your own Tailscale account can open the board this way, and the address is not open to the public internet. Anyone who can use your phone can run commands on your computer through the board, so keep it locked. `neaps phone off` closes it again.

## Run from source

On Windows, download the repo and double-click `Open NEAPS.cmd`. It installs what is missing, asks you to sign in to Claude if needed, and opens the board.

From a terminal:

```
git clone https://github.com/getneaps/neaps-app.git
cd neaps-app
npm install
node bin/neaps.js login
npm start
```

To use the `neaps` command from any folder, run `npm link` once in this folder.

## Project layout

- `bin/neaps.js`: CLI commands
- `src/runner.js`: runs agents, approves, rejects
- `src/permissions.js`, `src/permission-mcp.js`: permission requests from agents
- `src/objectives.js`: big goals and ticket suggestions
- `src/chats.js`: conversations with an agent
- `src/schedules.js`: scheduled tasks
- `src/github.js`: creates and checks PRs through `gh`
- `src/agents.js`: the list of agents; add new ones here
- `src/phone.js`: opens the board on your phone through Tailscale
- `src/server.js`, `src/db.js`, `src/git.js`: server, database, git
- `public/`: the board interface
- `test/`: full flow tests; run them with `npm test`

## FAQ

<details><summary><b>What does it cost?</b></summary>

NEAPS is free. Claude Code and Codex need your own account, and their usage costs or limits apply.
</details>

<details><summary><b>Does it work on Windows, macOS and Linux?</b></summary>

NEAPS is built and used on Windows. It is written for Node.js and git, which also run on macOS and Linux, but nobody has used the board there for real work yet. If you try it, [tell us how it went](https://github.com/getneaps/neaps-app/issues).
</details>

<details><summary><b>Can I use it with more than one repository?</b></summary>

Yes. Add each repository as a project and switch between them at the top of the board. One ticket works in one repository.
</details>

<details><summary><b>What happens if a run stops halfway?</b></summary>

The ticket is marked as failed and the log shows why. The edits already made stay in the ticket's folder, so you can run it again later and it continues from there. Nothing reaches your branch.
</details>

<details><summary><b>Can it run offline?</b></summary>

The board, your tickets and the diffs work without internet. Running a ticket with Claude Code or Codex needs a connection.
</details>

## Data and security

- Data is stored in `~/.neaps`. Change it with the `NEAPS_HOME` variable.
- The board can only be opened from this computer, and from your own phone after `neaps phone`.
- The app sends us no usage data. Code leaves your computer in two cases: Claude Code sends what it reads to Anthropic, and Codex to OpenAI, and a pull request sends the branch to GitHub.

Found a security problem? Please report it privately, as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). The bundled fonts, Space Grotesk and JetBrains Mono, use the SIL Open Font License; see `public/fonts/`.
