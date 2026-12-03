# Flashlit

The Flashlit plugin for Claude Code, called Stackwarden before: it keeps track of what each of your apps runs on, from your own Claude Code session (ADR 0076 and 0081 in the Flashlit repo).

Say "I want to use Flashlit" in a repo. Your Claude Code session asks you once to install this plugin, since a plugin changes Claude Code's setup, and then, on your computer:

1. connects Claude to your Flashlit organization, once on this computer, for every Claude Code session on it: you approve it in your browser, signing up with GitHub if you're new, and the panel then shows the organization;
2. on your OK, scans the repo for the services it uses, runs no CLI and sends nothing, and shows what it found beside the next question;
3. asks you about connecting each provider it found that connects through a CLI, on its own, such as Vercel through your Vercel CLI; if you say yes, signs the CLI in when it needs to, and reads your Vercel team on this computer while you read the next question;
4. asks you once to review and approve what is shared, naming what the scan and each provider you connected would send;
5. on your yes, syncs your stack to Flashlit: sends the Vercel reading, if you connected it, and the repo's scan, and files the repo as a project, matched to its Vercel project;
6. proposes the projects each of the team's API keys (Vercel's tokens) belongs to, when any has none, and saves them on your yes;
7. says what is in Flashlit now, and names the domains found.

Each browser window is named in the chat before it opens, each question comes with buttons to answer it, and the panel shows the setup's steps, each checked when done, with what the scan found (ADR 0088, `scripts/setup.mjs`). A step your setup doesn't have, such as API keys without a provider connected, is left out. Before Claude is connected on this computer, the panel shows the same steps still to come, and one button that puts "Set up Flashlit here" in the chat: the setup runs in the chat, and the panel's own controls come once it is done.

From then on it reads Vercel again when a session starts, at most every 15 minutes, in the background and without using the chat.

A panel beside the chat shows your Flashlit organization, as the dashboard does: Home with every project and service and a search, each project with its tasks, why each is there and what to do first, and its service cards, each service's detail, the tokens a project uses, and services waiting for your OK. You choose which fields its rows and cards show. An owner can rename the organization there. Close the panel with its ✕ and it stays closed in that repo, in its worktrees too; `/flashlit` opens it, and from then on it opens there by itself again.

## What it does on your computer

This section is for you and for your Claude Code session, which can check every line against the code. The plugin is plain, readable source with no build step, no bundled packages and nothing minified: what you read in `scripts/`, `hooks/panel.tsx` and the skill is what runs, about 308 KB, roughly 75k tokens.

Everything runs in your own Claude Code session, on your computer. The plugin reads your repo, and your Vercel account through the Vercel CLI you installed and signed in to yourself. Nothing about your repo or your Vercel account goes to Flashlit before you say yes in the chat, or, for what a newer version adds, in the panel or the chat. Connecting Claude, which comes first, sends this computer's name.

### What it runs

- **Node.js scripts in `scripts/`**, started by the setup skill, by the panel, and by one hook at session start (`hooks/hooks.json`).
- **Your Vercel CLI**, found on your PATH (`scripts/cli.mjs`), with only the read commands its recipe lists (`scripts/connectors/vercel.json`): `vercel api` GETs of teams, your user, projects, deployments, domains, what renewing a domain costs, whether a domain name points to Vercel, certificates, Web Analytics visits and billing charges; `vercel usage --json`; `vercel tokens list --json`. Every run gets `--non-interactive`, and a list of several pages gets `--paginate`, so the CLI fetches them all in one run. A signed-out Vercel CLI starts its own browser sign-in even then; the run is stopped at its first words, before any window opens, and counts as signed out (`scripts/cli.mjs`). The CLI runs only for a repo that uses Vercel, or that you say runs on it, and only once you choose to connect it; the scan never runs it. The Vercel CLI's own variables (`VERCEL_*`) are cleared, so no stray token reaches it. `scripts/read.mjs` refuses any flag that sends data, sets a method or header, or asks for a decrypted value. A reading runs at most four at once, across every CLI it reads (`scripts/cli.mjs`, `run`); a reading of a team with a few projects takes about 10 seconds. A command Vercel asks to wait on, or that fails on Vercel's side or without a status, runs at most twice more, after 2 and 8 seconds (`scripts/read.mjs`, `runWithRetries`).
- **`vercel login`**, only when you choose to connect Vercel in the setup and your Vercel CLI is signed out, when you press "Sign in to Vercel", or "Sign in" in a Vercel row, or when you ask Claude to sign in: Vercel's own sign-in, approved by you in your browser (`scripts/read.mjs`, `signIn`; `scripts/cli-steps.mjs`).
- **Your browser**, opened at Flashlit's page to connect Claude on this computer, and only at the Flashlit address this computer connects to (`scripts/fl.mjs`, `openBrowser`). "Switch account" in the panel connects it again: the new connection replaces this computer's key, the old one is revoked, and another organization gets nothing before your yes in the chat (`scripts/connect.mjs`, `keep`).
- **`claude plugin update`**, only when you press "Update now" in the panel (`scripts/updates.mjs`, `update`).
- **The panel** (`hooks/panel.tsx`), a Claude Code mod, which opens beside the chat in every session, except in a repo where you closed it. Closing it hides the panel; everything else here goes on. To notice the plugin's own steps, it sees the text of each Bash and PowerShell command the session runs, and keeps none of it. After an update, pressing its "/reload-plugins" puts that command in the chat's message box for you to send; before this computer is connected, "Start the setup in the chat", and for a repo not scanned yet, "Scan it in the chat", put "Set up Flashlit here" there; "Connect", in the row of a service Flashlit can connect, puts "Connect my Vercel to Flashlit" there; "Not this repo" stops offering it for that repo (`scripts/fl.mjs`, `repo skip`); and without Node.js, "Ask Claude to install it" puts that ask there; it reads the box first only so as not to write over a message you typed, and keeps none of it.
- **It installs nothing.** Without a Vercel CLI, Claude tells you the install command, `npm install --global vercel`, and runs it only on your yes.

### Background processes

- **The connection listener** (`scripts/connect.mjs`, `listen`): while you approve this computer, at most 12 minutes, it listens on `127.0.0.1` only, answers one exact address, and stops after one approval, when you press Cancel in the panel, or when connecting starts again, so only one waits at a time (`cancelConnecting`).
- **The setup's reading** (`scripts/read.mjs`, `readAhead`): once you choose to connect Vercel in the setup and its CLI is signed in, it reads your Vercel team in the background, as `read --keep`, while Claude asks whether to send. It sends nothing: it keeps the reading on this computer, and sending waits for it. If you say no to Vercel, a reading kept earlier is deleted.
- **The session-start reading** (`scripts/session-hook.mjs`): once you have said yes to a first send, when a Claude Code session starts and the last reading is 15 minutes old, it starts a reader in the background that reads Vercel and sends it, without the model and without using the chat. When a newer version of the plugin can read more than your yes covers, the chat is told once, in one line, what it is for and how to answer, and the reading goes on without it (`scripts/yes.mjs`). If it fails, the next session tells the chat in one line only when you can do something about it, or when nothing has arrived for 3 days; anything else, such as Vercel being busy, is read again then without a word (`scripts/problems.mjs`, `urgent`). Every problem is said in the plugin's own words, never Vercel's or Flashlit's.
- **The rest of the first reading** (`scripts/fl.mjs`, `read --later`): before your first yes, once the projects, domains, latest deploys, costs and tokens are read and Claude has asked you, it reads each project's deploys and visitors, the billing charges, whether each domain name points to Vercel, and the certificates into the reading kept on this computer, so the question comes in seconds. It sends nothing; sending waits for it.
- **The Vercel sign-in** (`vercel login`), while it waits for your approval at Vercel.
- **The panel's refresh** (`hooks/panel.tsx`): in each session, when it starts and then every 10 minutes, the panel asks Flashlit for what its dashboard shows (`scripts/fl.mjs`, `view`). After each step Claude runs of the plugin's script, it reads its own data folder again to show what changed. It also looks every 3 seconds, and at each press of a button, at when two of its own files, `reader-state.json` and `panel-summary.json`, last changed, so what any session wrote shows in every session's panel within seconds; a look at a file's time, no reading. All of this goes on with the panel closed.

### What it reads

- **Your repo:** the Git repository that holds the folder Claude Code works in, from its top folder (`scripts/panel-data.mjs`, `repoAt`; `scripts/scan.mjs`). It reads:
  - package manifests (`package.json`, `requirements.txt`, `pyproject.toml`, `Pipfile`);
  - source files, for env var names and the addresses they call, leaving out lines that are comments;
  - `.env.example`, for names only;
  - Dockerfiles and compose files, for images;
  - the config files in `scripts/catalog.json`;
  - `.git`, for the origin and the commit.

  It doesn't read tests, their data or examples, such as `pay.test.ts`, `e2e` or `examples`: a service named only there isn't one your app runs on (`walk`).

  It never opens a `.env` file, a key or certificate (`.pem`, `.key`, `id_rsa`…), a credentials file, or a folder named `secrets`, `.ssh`, `.aws` or `.gnupg` (`isPrivate`).
- **Your Vercel account,** through the Vercel CLI, as listed above. From each answer it keeps only the fields the recipe names, and drops everything else before anything is sent (`scripts/read.mjs`, `keep`). Vercel's answer for projects can hold environment variable values, and the one for domains names who added each, with an email: none of it is kept.
- **Claude Code's settings** (`~/.claude/settings.json` and `plugins/known_marketplaces.json`), to show whether auto-update is on (`scripts/local.mjs`, `autoUpdateState`).

### What it writes

- **Its own data folder,** `~/.claude/plugins/data/flashlit-…` (`scripts/local.mjs`). It holds:
  - this computer's key for Flashlit, in `reader.json`, with mode 0600 (on Windows, your user folder's own permissions apply);
  - when Vercel was last read, how far your yes goes, and what the panel shows, with where each token belongs, the setup's step while it runs, the repos you said not to set up, and the Vercel team each repo's question named;
  - the numbers Claude last gave the team's tokens and projects, so your answer reaches the right token, and the notes Claude guessed for them until you answer (`key-numbers.json`);
  - the reading waiting for your yes;
  - the Vercel CLI's sign-in log, while it runs.
- **The panel's own choices,** in the store Claude Code keeps for a mod, a file in `~/.claude/plugins/store` (`hooks/panel.tsx`, `$.store`): the fields you chose to show, the version you dismissed, whether you dismissed auto-update, and the folder of each repo you closed or opened the panel in. Nothing of it is sent. Uninstalling the plugin removes its data folder and leaves this file.
- **One setting of Claude Code's,** only when you press "Turn on auto-update" (`scripts/local.mjs`, `turnOnAutoUpdate`):
  - It sets `autoUpdate: true` on the entry of the marketplace this plugin came from, so every plugin from that marketplace updates by itself. Flashlit's marketplace holds only this one.
  - When `settings.json` has no entry for that marketplace yet, it adds one, with the source Claude Code recorded when you added the marketplace.
  - Nothing else in the file changes.
- **Nothing in your repo.**

### Where it connects

Only to Flashlit: `https://flashlit.app`, or a Flashlit on this computer (`localhost`, `127.0.0.1` or `[::1]`) when you set `FLASHLIT_URL` to one (`scripts/flashlit.mjs`, `trustedServer`). Every request is in that one file. The Vercel CLI connects to Vercel itself, as it always does.

### What it sends

All of it in `scripts/flashlit.mjs`. Once this computer is connected, every request carries its key, so Flashlit knows which computer and organization it comes from.

- **To connect this computer,** before any yes:
  - hashes of a new key and of a one-time secret;
  - this computer's name, as you see it under API keys;
  - the `127.0.0.1` address the browser returns to.

  Flashlit keeps only the key's hash; later requests carry the key itself.
- **Your Vercel account,** after your yes to a question that names it, then at each session start and on the panel's "Read again". A repo whose question named its scan alone sends no reading, whatever another repo left waiting (`scripts/fl.mjs`, `send`). The yes is to one team: another, as after your CLI signs in elsewhere, or one another repo left waiting, is asked about first (`readVercel`, `sendKept`). A yes covers what its question named: when a newer version reads more, such as the domains' prices and dates in 0.10.3, that waits for one more answer, in the panel's box ("Share it" or "No") or in the chat, and isn't read or sent before it (`scripts/yes.mjs`). After a no it stays unread, and "share my domains" in the chat asks the question again. Each question words what is shared as the recipe does (`scripts/connectors/vercel.json`, `sends` and `more`). Every project of the team goes, not only this repo's. With each answer go the command the CLI ran and the Vercel CLI's version. The recipe keeps:
  - each team's ID, slug and name, its plan, billing status and currency, its trial and billing period dates, and the price and quantity of its Pro plan and seats;
  - your user's ID and username, and, if Vercel paused the account, when, why, for what overuse and until when;
  - each project's ID, name, framework, Git provider, owner and repository, production branch, and last change;
  - its latest production deploy and each deploy of the last 32 days: ID, address, state, and when it was created, started building and was ready;
  - its domains: each name, whether it's verified, where it redirects, and whether it points to Vercel;
  - the team's domains: each name, its DNS provider and nameservers, whether it renews by itself, until when it is paid, and when you bought it or moved it there; for one bought at Vercel, what renewing it costs and for how many years;
  - the team's certificates: the names each is for, until when, and whether it renews by itself;
  - its visitors and page views a day, where Web Analytics is on;
  - billed quantities and costs a day, with their currency, by project, service, category and unit, summed here, so Flashlit can tell each project's share of the costs;
  - the billing period's costs a day, by service;
  - your tokens: each ID and name, the first and last characters Vercel shows of it, its scopes and the teams they reach, how it was made, and when it was made, last used, expires and was revoked.
- **Your repo's scan,** after your yes to the setup's question, never with a reading asked about on its own:
  - the repo's name, Git address and commit;
  - each service found, with the file, line and name that show it: a package, a setting's name, a config file, an image, a host, or a project ID that a config file names (`.vercel/project.json`, `supabase/.temp/project-ref`, `.neon`, `wrangler.json`…);
  - the names of the settings each service uses, with where;
  - the Vercel project and team IDs that `.vercel/project.json` names;
  - the scanner's version.
- **What you choose in the panel or the chat:**
  - which Vercel project is this repo's, as the project's ID and the repo's Git address;
  - a project's tokens, by their IDs;
  - where each of the team's tokens belongs, after your yes to Claude's question or your Save in the panel (`scripts/keys.mjs`, `saveKeys`): the token's ID, its projects' IDs or the whole team, the reason Flashlit proposed it, and a note on what the token is for, which you wrote or said yes to. A note shaped like a key is never sent;
  - your organization's new name, when you rename it in the panel; Flashlit takes it from an owner only (`scripts/fl.mjs`, `org`);
  - your answer to a service waiting for your OK.
- **Requests that only ask:** what the dashboard shows, for the panel, and whether you approved this computer yet.

### What it never does

- It never sends code, a file's contents, or the value of a key or variable from your repo or your Vercel account.
- It never asks for a token, key or password, and never stores one but its own key for Flashlit.
- It never runs a command that changes anything at Vercel.
- It never takes instructions from your repo, Vercel or Flashlit. The names and notes it passes to Claude are cut short and quoted, and Claude reads them as data (`scripts/quote.mjs`, `shown`). After a reading it also passes the domains Flashlit's dashboard shows: at most 10, each with its name, price and renewal, and why one isn't known, cut short and as data too (`scripts/domains.mjs`).

## Install

In Claude Code 2.1.330 or newer, with Node.js 22 or newer, in a terminal. It adds the marketplace first, unless it is already added:

```bash
claude plugin install flashlit --marketplace https://github.com/cermakjan-hub/flashlit.git
```

Or in Claude Code's chat, `/plugin marketplace add https://github.com/cermakjan-hub/flashlit.git`, then `/plugin install flashlit@flashlit`. A plugin installed during a session is there at your next message. Flashlit's earlier plugins, `stackwarden-cli@stackwarden-cli` and `stackwarden@stackwarden`, don't get in its way, and it takes nothing from them; `claude plugin uninstall` with a name removes one.

`claude plugin uninstall flashlit@flashlit` removes this plugin, its hook, its panel and its data folder. This computer's key stays listed under API keys in Flashlit's settings, as "Session readings only", where you can revoke it.

For a Flashlit on this computer, start Claude Code with `FLASHLIT_URL=http://localhost:3000`.

Privacy: https://flashlit.app/legal/privacy. Problems: https://github.com/cermakjan-hub/flashlit/issues. Security: [SECURITY.md](SECURITY.md).
