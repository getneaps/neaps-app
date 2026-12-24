# NEAPS

A ticket board for Claude Code and Codex that runs on your own computer. Each ticket is worked on in its own git branch, and nothing is merged until you approve it.

[Website](https://getneaps.com) · [Docs](https://getneaps.com/docs) · [X](https://x.com/getneaps)

![The NEAPS board with tickets in four columns: To do, Agent working, Needs review and Done](https://getneaps.com/assets/board.webp)

Free and open source. You need Node.js 22.13 or newer, and git. Claude Code is installed along with NEAPS. The buttons in the app use the word **agent** for the tool you pick for a ticket: Claude Code, Codex or Demo.

## Install

    npm install -g getneaps
    neaps login
    neaps start --open

The last command opens the board in your browser at http://localhost:4620. That address works only on your own computer, while NEAPS is running. See all commands with `neaps help`.

## Use your phone

The board also opens on an iPhone or Android phone. NEAPS keeps running on your computer, which must be on.

1. Install [Tailscale](https://tailscale.com/download) on your computer and phone, and sign in with the same account on both. It links your own devices in a private network, and its Personal plan is free.
2. Start NEAPS, then run `neaps phone` in a second terminal. The first time, Tailscale may show a link where you turn on HTTPS.
3. Open the address it shows on your phone.

Only your own Tailscale account can open the board this way, and the address is not open to the public internet. Anyone who can use your phone can run commands on your computer through the board, so keep it locked. `neaps phone off` closes it again.

## Run from source

On Windows, download the repo and double-click `Open NEAPS.cmd`. It installs what is missing, asks you to sign in to Claude if needed, and opens the board.

From a terminal:

    git clone https://github.com/getneaps/neaps-app.git
    cd neaps-app
    npm install
    node bin/neaps.js login
    npm start

To use the `neaps` command from any folder, run `npm link` once in this folder.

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

## Permissions

Claude Code may edit files in its working folder, but other commands, such as installing packages or running tests, wait for your permission on the board. The ticket's card shows **Needs your permission**.

- **Allow** applies once. **Allow, and do not ask again for this command** applies to that exact command until the run ends.
- Commands you allow run with your account's permissions, so read them before you click.
- Commands already allowed in your own Claude Code settings are not asked about again.
- Codex does not use these buttons yet; it is limited by its own sandbox.

To see this without an account, write "try permission" in a ticket and run Demo.

## Notes on trying the result

- The command runs with your account's permissions and can do anything on your computer, just like in a terminal.
- The working copy has no `node_modules`, so run `npm install` first if your project uses packages.
- Files created while trying are not merged. They are cleaned up when you request changes, except those ignored by `.gitignore`.
- Stop the command before you approve or discard the result.

## Schedules

**Schedules** creates a ticket and runs it every hour, day or week. Schedules only run while NEAPS is on. A missed run happens once when NEAPS starts again. If the previous ticket from the same schedule is not finished, that run is skipped.

## How it works

- Each ticket has a branch named `neaps/ticket-<id>-<code>` in its own working folder (a git worktree). Your main repo only changes when you click Approve.
- The working folder is not a full sandbox. Claude Code and Codex run as programs under your account, so use them in repos you trust.
- Data is stored in `~/.neaps` (change it with the `NEAPS_HOME` variable). The board can only be opened from this computer, and from your own phone after `neaps phone`. The app sends us no usage data. Code leaves your computer in two cases: Claude Code sends what it reads to Anthropic, and Codex to OpenAI, and a pull request sends the branch to GitHub.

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
- `npm test`: full flow tests

## License

[MIT](LICENSE). The bundled fonts, Space Grotesk and JetBrains Mono, use the SIL Open Font License; see `public/fonts/`.
