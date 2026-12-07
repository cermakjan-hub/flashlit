// @ts-check
// A provider's CLI's steps, by its recipe's ID, in the setup once the person chose to connect it (ADR
// 0088), and on their own as `install` and `login`: whether it is installed and signed in, its own
// sign-in in the browser, waited for in the same run in the setup (round 6), or, for one that gives a
// code to enter, its address and code at once (round 11), or the command that signs it in for a CLI
// that asks its questions in a terminal, and the account to read. It asks the CLI only
// who it is signed in as and which accounts it sees, and sends nothing. Reading the account is
// `read.mjs`.

import { spawn } from 'node:child_process';
import { closeSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import * as local from './local.mjs';
import { list, plain, shown } from './quote.mjs';
import { accounts, alive, Failure, findCli, follow } from './read.mjs';
import { installOf, recipe, runOptions, words } from './recipe.mjs';
import { step } from './setup.mjs';
import { covered, firstYes, stepsCovered, wanted } from './yes.mjs';

/** The accounts the CLI sees, as the person chooses among them. @param {{ id: string, name: string }[]} seen */
export const plainAccounts = (seen) => seen.map((each) => ({ id: each.id, name: plain(each.name) }));

/** What to say when the provider's CLI isn't here, and how to install it. @param {any} found @param {string} problem */
const toInstall = (found, problem) => {
  const { command, page } = installOf(found);
  return { say: problem, next: 'install_cli', provider: String(found.id), install: command, page };
};

/** The question about which account to read, when the CLI sees several. @param {any} found @param {{ id: string, name: string }[]} seen */
const whichAccount = (found, seen) => ({
  say: `Your ${String(found.name)} CLI sees several ${words(found).account}s.`,
  next: 'account',
  provider: String(found.id),
  accounts: plainAccounts(seen),
});

/**
 * How far the provider's CLI here is, without setting anything up: a signed-out CLI's own sign-in is
 * stopped before it opens a window (`cli.mjs`).
 * @param {string} data @param {any} found
 */
async function cliHere(data, found) {
  const cli = await findCli(found, data);
  if ('problem' in cli) return { state: 'not_set_up', problem: cli.problem, seen: null };
  try {
    return { state: 'signed_in', problem: null, seen: await accounts(cli) };
  } catch (error) {
    return {
      state: error instanceof Failure && error.status === 401 ? 'signed_out' : 'unchecked',
      problem: null,
      seen: null,
    };
  }
}

/**
 * The CLI's next step for this repo, or `send` once the provider can be read, with the account's name
 * and ID. A provider counts only when the scan found it in the repo, or the person said the app runs
 * on it, and they chose to connect it.
 * @param {{ data: string, config: import('./local.mjs').Config | null, key: string, connected: string, id: string }} at
 *   `connected`: what the answer says once nothing is left to do, as "Connected to “Kancl”."
 */
export async function cliStep({ data, config, key, connected, id }) {
  const done = { say: connected, next: 'send', provider: id, account: null, accountId: null };
  if (!local.panelFile(data).scanned[key]?.connect?.[id]) return done;
  const found = recipe(id);
  const here = await cliHere(data, found);
  if (here.state === 'not_set_up') return toInstall(found, here.problem ?? '');
  if (here.state === 'signed_out')
    return { say: `Your ${String(found.name)} CLI here is signed out.`, next: 'login', provider: id };
  const kept = Object.keys(config?.accounts[id] ?? {});
  const seen = here.seen ?? [];
  if (kept.length === 0 && seen.length > 1) return whichAccount(found, seen);
  // A scope the person said yes to when they chose to connect it, as gh's `user`, is added now (round 11).
  const scope = await scopeStep(data, id, wanted(data, found));
  if (scope) return scope;
  const account = seen.find((each) => each.id === kept[0]) ?? (kept.length === 0 ? seen[0] : undefined);
  return { ...done, account: account ? shown(account.name) : null, accountId: account?.id ?? null };
}

/** Whether the provider's CLI here is ready, or how to install it. @param {string} data @param {string} id */
export async function installStep(data, id) {
  const found = recipe(id);
  const cli = await findCli(found, data);
  if (!('problem' in cli)) return { say: `Your ${String(found.name)} CLI ${cli.version} is ready.`, next: 'status' };
  const install = toInstall(found, cli.problem);
  const offer = install.install ? ", or say yes and I'll run that for you" : '';
  return { ...install, say: `${cli.problem} Tell me once it's installed${offer}.` };
}

/**
 * The sign-in's command: the recipe's, with what adds a later yes's scope (`scope.atSignIn`) once the
 * person's yes covers it, or they chose it when connecting the provider, as gh's `--scopes user`. A new
 * login holds the default scopes only, so this is one approval where a sign-in and the scope's own
 * would be two (round 11).
 * @param {string} data @param {any} found
 */
export function signInArgs(data, found) {
  const agreed = Math.max(covered(data, String(found.id)), wanted(data, found));
  const adds = Object.entries(found.more ?? {}).flatMap(([needs, each]) =>
    Number(needs) <= agreed && Array.isArray(each.scope?.atSignIn) ? each.scope.atSignIn.map(String) : [],
  );
  return [...found.signIn.args, ...adds];
}

/** @typedef {{ url: string | null, code: string | null, copied?: boolean, terminal?: string }} Started */

/**
 * What to do for a sign-in that gives a code to enter at an address and opens nothing itself
 * (`signIn.device`), as gh's when it has no terminal: the address and code, said at once, and that the
 * code is in the clipboard when the CLI says it copied it there, as gh on Windows does (round 11).
 * @param {Started} started
 */
const enterCode = (started) => {
  const code = started.copied
    ? `paste the code ${String(started.code)}, already in your clipboard`
    : `enter the code ${String(started.code)}`;
  return `open ${String(started.url)}${started.code ? ` and ${code}` : ''}`;
};

/**
 * What to say once that sign-in started: its address and code, or that they come next, when the CLI
 * printed none in time (`signedIn`). @param {string} name @param {Started} started
 */
const toEnter = (name, started) =>
  started.url
    ? `To sign your ${name} CLI in, ${enterCode(started)}.`
    : `Your ${name} CLI's sign-in started; its address and code come next.`;

/** Where the CLI's sign-in, or its scope's command, prints. @param {import('./read.mjs').Cli} cli */
const signInLog = (cli) => join(cli.folder, `${local.readingFiles(cli.recipe.id).login}.log`);
/** Where that command's process is kept, and the scope it adds, if it is a scope's. @param {import('./read.mjs').Cli} cli */
const signInFile = (cli) => join(cli.folder, `${local.readingFiles(cli.recipe.id).login}.json`);

/**
 * Whether a code `signIn` found no time to say (`untold`) is printed now, so a wait ends to say it.
 * @param {import('./read.mjs').Cli} cli
 */
function codeCame(cli) {
  const started = local.readJson(signInFile(cli));
  if (!started?.untold || !approvalIn(signInLog(cli), cli.recipe.signIn.host).url) return false;
  local.writeJson(signInFile(cli), { ...started, untold: false });
  return true;
}

/**
 * Opens the CLI's own sign-in, which opens the browser, and says so in the panel, with the page for
 * when the browser didn't open; or, for a CLI that signs in in a terminal, the command to run there.
 * @param {string} data @param {import('./read.mjs').Cli} cli
 */
async function startSignIn(data, cli) {
  const { name } = cli.recipe;
  const started = await signIn(cli, signInArgs(data, cli.recipe));
  if (started.terminal) {
    step(data, 'providers', 'now', `Sign the ${String(name)} CLI in: run ${started.terminal} in a terminal`);
    return { ...started, checking: '', device: false };
  }
  const code = started.code ? `, checking the code is ${started.code}` : '';
  const device = cli.recipe.signIn.device === true;
  const at = started.url ? ` at ${started.url}${started.code ? ` with the code ${started.code}` : ''}` : '';
  const text = device
    ? `Sign the ${String(name)} CLI in${at}`
    : `Approve the ${String(name)} CLI's sign-in in your browser${code}`;
  step(data, 'providers', 'now', text, { url: started.url });
  return { ...started, checking: code, device };
}

/**
 * The answer while a sign-in runs, saying `say`, or, for one the person runs in a terminal, its command,
 * after `say`. `login <id> wait` waits for that one too (`signedIn`), so nobody has to say it's done.
 * @param {any} found @param {Started} started @param {string} say
 */
function waitFor(found, started, say) {
  const name = String(found.name);
  if (started.terminal)
    return {
      say: `${say}Your ${name} CLI signs in in a terminal on this computer: run \`${started.terminal}\` there and follow its steps. I go on once it's signed in. Away from this computer, skip it for now: "Connect my ${name} to Flashlit" connects it later.`,
      next: 'login_terminal',
      provider: String(found.id),
      command: started.terminal,
    };
  return { say, next: 'login_wait', provider: String(found.id), url: started.url, code: started.code };
}

/**
 * Whether the CLI's login holds the scope already, as one a yes added before: the recipe's read that
 * the scope's `held.read` names, kept as far as the yes that needs it, gives `held.at` only then, as
 * GitHub's `/user` gives `plan` only to a login with `user`. One read, and nothing opens. Undefined
 * when it fails: no approval starts, and the reading answers the failure by its class.
 * @param {import('./read.mjs').Cli} cli @param {any} scope @param {number} needs the yes that needs it
 */
export async function holdsScope(cli, scope, needs) {
  const step = stepsCovered(cli.recipe, needs).find((each) => each.name === scope.held?.read);
  if (!step) return false;
  const [answer] = await follow(cli, step, {}).catch(() => []);
  if (answer?.status !== 200) return undefined;
  return local.isObject(answer.body) && answer.body[String(scope.held.at)] !== undefined;
}

/**
 * Once the person's yes goes as far as reads that need a scope the CLI's login lacks (`scope` in the
 * recipe's `more`), as GitHub's `user`: in the setup, the yes they gave when they chose to connect the
 * provider (round 11), or a later one (`read --more yes`). Starts the CLI's own command that adds it,
 * and says the address and code it printed, where the person approves it; `login <id> wait` waits for
 * that (`scopeAnswer`). Null for a yes short of it, a CLI that isn't here, or a login that holds the
 * scope already, or can't be asked, whose reading goes on at once (round 10).
 * @param {string} data @param {string} id @param {number} yes how far the person's yes goes
 */
export async function scopeStep(data, id, yes) {
  const found = recipe(id);
  const [needs, more] = Object.entries(found.more).find(([, each]) => each.scope) ?? [];
  const cli = more && Number(needs) <= yes ? await findCli(found, data) : null;
  if (!cli || 'problem' in cli || (await holdsScope(cli, more.scope, Number(needs))) !== false) return null;
  const started = await signIn(cli, more.scope.args, { scope: Number(needs) });
  const add = `add the ${String(more.scope.name)} scope to your ${String(found.name)} CLI`;
  return waitFor(
    found,
    started,
    started.url
      ? `To ${add}, ${enterCode(started)}.`
      : `The approval to ${add} started; its address and code come next.`,
  );
}

/**
 * Waits for the approval of the scope `scopeStep` started: asks whether the login holds it every 3
 * seconds while the command that adds it runs, as long as a sign-in's wait (`signedIn`). True once it
 * holds it; null once the ask fails, for the next step to answer that by its class; false once the
 * command ended without it; undefined while it still runs, or once a code it printed late can be said.
 * @param {import('./read.mjs').Cli} cli @param {number} needs the yes that needs the scope
 * @param {number} [every] milliseconds between two asks
 */
export async function scopeWait(cli, needs, every = 3000) {
  for (let left = 100; left > 0; left -= 1) {
    // Asked first, so a command that ended on its approval counts as approved.
    const running = alive(local.readJson(signInFile(cli))?.pid);
    const holds = await holdsScope(cli, cli.recipe.more[needs].scope, needs);
    if (holds !== false) return holds ?? null;
    if (!running) return false;
    if (codeCame(cli)) return undefined;
    await new Promise((done) => setTimeout(done, every));
  }
  return undefined;
}

/**
 * `login <id> wait` for a scope's approval (`scopeWait`): once the login holds it, the setup or the
 * reading goes on; if it isn't approved, the yes goes back to what the login allows, and the setup
 * goes on without it.
 * @param {string} data @param {import('./read.mjs').Cli} cli @param {number} needs
 */
async function scopeAnswer(data, cli, needs) {
  const found = cli.recipe;
  const id = String(found.id);
  const more = found.more[needs];
  const scope = `${String(more.scope.name)} scope`;
  const held = await scopeWait(cli, needs);
  if (held === undefined) {
    const again = approvalIn(signInLog(cli), found.signIn.host);
    const add = `Not approved yet: to add the ${scope} to your ${String(found.name)} CLI, ${enterCode(again)}.`;
    return again.url ? waitFor(found, again, add) : { say: 'Not approved yet.', next: 'login_wait', provider: id };
  }
  local.rmQuietly(signInFile(cli));
  local.rmQuietly(signInLog(cli));
  if (held) return { say: `Your ${String(found.name)} CLI holds the ${scope} now.`, next: 'status', provider: id };
  if (held === null)
    return {
      say: `Your ${String(found.name)} CLI couldn't be asked about the ${scope}.`,
      next: 'status',
      provider: id,
    };
  // As a no: it isn't asked again until the person asks for it.
  const first = firstYes(found);
  local.updateRun(data, id, { want: first, no: found.yes, ...(covered(data, id) > first ? { yes: first } : {}) });
  return {
    say: `The ${scope} wasn't approved, so what it opens isn't read. To add it later, say “${String(more.says)}”.`,
    next: 'status',
    provider: id,
  };
}

/**
 * The provider's CLI's sign-in on its own, as "sign in to Vercel" or the panel asks: opened unless the
 * CLI is signed in already, or with `wait`, waited for, up to 90 seconds, or 300 for one the person runs
 * in a terminal (round 10) or gives a code to enter, whose address and code it says again, or first,
 * once printed late (round 11). A scope's command that `scopeStep` started is waited for the same way.
 * @param {string} data @param {string} id @param {boolean} wait
 */
export async function loginStep(data, id, wait) {
  const found = recipe(id);
  const cli = await findCli(found, data);
  if ('problem' in cli) return toInstall(found, cli.problem);
  /** @param {{ name: string }[]} seen */
  const signedInAs = (seen) => {
    step(data, 'providers', 'done', `${String(found.name)} is connected`);
    const names = list(seen.map((each) => shown(each.name)));
    return { say: `Your ${String(found.name)} CLI is signed in (${names}).`, next: 'status', provider: id };
  };
  if (wait) {
    const scope = Number(local.readJson(signInFile(cli))?.scope);
    if (scope) return scopeAnswer(data, cli, scope);
    const seen = await signedIn(cli);
    if (seen) return signedInAs(seen);
    if (found.signIn.terminal) return waitFor(found, await signIn(cli), 'Not signed in yet. ');
    if (seen === null)
      return { say: 'The sign-in ended without signing in. It can be started again.', next: 'login', provider: id };
    const again = found.signIn.device === true ? approvalIn(signInLog(cli), found.signIn.host) : null;
    return again?.url
      ? waitFor(found, again, `Not signed in yet: to sign your ${String(found.name)} CLI in, ${enterCode(again)}.`)
      : { say: 'Not signed in yet.', next: 'login_wait', provider: id };
  }
  // A CLI signed in already isn't signed in again: a new login can drop what the old one was given
  // since, as a new `gh auth login` drops the scopes added to it.
  const already = await accounts(cli).catch((/** @type {unknown} */ error) => {
    if (error instanceof Failure) return null;
    throw error;
  });
  if (already) return signedInAs(already);
  const started = await startSignIn(data, cli);
  const name = String(found.name);
  if (started.device) return waitFor(found, started, toEnter(name, started));
  return waitFor(
    found,
    started,
    started.url
      ? `Your browser opens at ${name}: approve the ${name} CLI's sign-in there${started.checking}. If it doesn't open: ${started.url}`
      : `Your browser opens at ${name}: approve the ${name} CLI's sign-in there.`,
  );
}

/**
 * The provider's CLI's own sign-in, which opens the browser as the question about connecting it said,
 * waited for in the same run, then the CLI's next step: one run where there were four (round 6). One
 * that gives a code to enter opens nothing, so its address and code are said at once, and `login <id>
 * wait` waits: waited for here, they would reach the chat only after it (round 11).
 * @param {Parameters<typeof cliStep>[0]} at
 */
export async function signInHere(at) {
  const found = recipe(at.id);
  const cli = await findCli(found, at.data);
  if ('problem' in cli) return toInstall(found, cli.problem);
  const started = await startSignIn(at.data, cli);
  if (started.terminal) return waitFor(found, started, '');
  if (started.device) return waitFor(found, started, toEnter(String(found.name), started));
  // `signedIn` waits up to 90 seconds a time.
  for (let tries = 0; tries < 3; tries += 1) {
    const seen = await signedIn(cli);
    if (seen) return cliStep(at);
    if (seen === null)
      return { say: 'The sign-in ended without signing in. It can be started again.', next: 'login', provider: at.id };
  }
  const opened = started.url ? ` If it didn't open: ${started.url}` : '';
  return waitFor(
    found,
    started,
    `Not signed in yet: approve the ${String(found.name)} CLI's sign-in in your browser${started.checking}.${opened}`,
  );
}

/**
 * Starts the CLI's own sign-in, which opens the person's browser at the provider, and answers the
 * address and code it printed. The plugin never sees what the CLI keeps. A CLI whose sign-in asks
 * questions of its own in a terminal (`signIn.terminal`) isn't started: the answer names the command
 * for the person to run there. `args`: a scope's, which adds it to the login the same way, kept with
 * the process as `kept`, the scope's yes, so `login <id> wait` waits for the scope.
 * @param {import('./read.mjs').Cli} cli @param {{ scope?: number }} [kept]
 * @returns {Promise<Started>}
 */
export async function signIn(cli, args = cli.recipe.signIn.args, kept = {}) {
  const { signIn: how } = cli.recipe;
  if (how.terminal) return { url: null, code: null, terminal: [cli.recipe.cli, ...args].join(' ') };
  const json = signInFile(cli);
  const log = signInLog(cli);
  const started = local.readJson(json);
  if (!alive(started?.pid)) {
    const out = openSync(log, 'w', 0o600);
    const { clear, set } = runOptions(cli.recipe, cli.folder);
    /** @type {Record<string, string>} */
    const env = { ...set };
    for (const [name, value] of Object.entries(process.env)) {
      const upper = name.toUpperCase();
      if (value !== undefined && !upper.startsWith('CI') && !clear.some((prefix) => upper.startsWith(prefix)))
        env[name] ??= value;
    }
    const child = spawn(cli.program.file, [...cli.program.prefix, ...args], {
      cwd: cli.folder,
      env,
      detached: true,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', out, out],
    });
    closeSync(out);
    child.unref();
    local.writeJson(json, { pid: child.pid, startedAt: new Date().toISOString(), ...kept });
  }
  for (let waited = 0; waited < 20_000; waited += 250) {
    const found = approvalIn(log, cli.recipe.signIn.host);
    if (found.url) return found;
    await new Promise((done) => setTimeout(done, 250));
  }
  const late = approvalIn(log, cli.recipe.signIn.host);
  if (!late.url && how.device === true) local.writeJson(json, { ...local.readJson(json), untold: true });
  return late;
}

/**
 * Waits for the sign-in, asking the CLI who it is signed in as every 3 seconds: the accounts it sees
 * once it's done, null if the sign-in this plugin started ended without, undefined if it isn't done in
 * time. That is 30 asks, 90 seconds, for a sign-in this plugin started, and 100, 300 seconds, for one
 * the person runs in a terminal (`signIn.terminal`, as `supabase login`), whose process it doesn't
 * know, wherever they run it: a terminal tab beside the chat, VS Code's terminal, or their own (round 10);
 * and for one whose code they enter at an address (`signIn.device`), as gh's lasts 15 minutes (round 11).
 * It waits only while the CLI says it is signed out, and throws any other failure at once.
 * @param {import('./read.mjs').Cli} cli @param {number} [every] milliseconds between two asks
 */
export async function signedIn(cli, every = 3000) {
  const json = signInFile(cli);
  const terminal = cli.recipe.signIn.terminal === true;
  const long = terminal || cli.recipe.signIn.device === true;
  for (let left = long ? 100 : 30; left >= 0; left -= 1) {
    try {
      const seen = await accounts(cli);
      local.rmQuietly(json);
      local.rmQuietly(signInLog(cli));
      return seen;
    } catch (error) {
      if (!(error instanceof Failure && error.status === 401)) throw error;
    }
    if (codeCame(cli)) return undefined;
    if (!terminal && !alive(local.readJson(json)?.pid)) return null;
    await new Promise((done) => setTimeout(done, every));
  }
  return undefined;
}

/**
 * The approval address the sign-in printed, on the provider's own host, and its code: in the address,
 * after "enter" (Vercel), after "one-time code:" (gh's "! First copy your one-time code: …"), or in
 * brackets after "one-time code", where gh copied it, as on Windows without a terminal: "! One-time
 * code (…) copied to clipboard" (round 11). `copied` says so.
 * @param {string} log @param {string} host @returns {Started}
 */
export function approvalIn(log, host) {
  let printed = '';
  try {
    printed = readFileSync(log, 'utf8');
  } catch {
    // Nothing printed yet.
  }
  for (const candidate of printed.match(/https:\/\/[^\s"'<>]+/g) ?? []) {
    try {
      const url = new URL(candidate);
      if (url.hostname !== host && !url.hostname.endsWith(`.${host}`)) continue;
      const code =
        url.searchParams.get('user_code') ??
        /(?:enter|one-time code:?)\s+\(?([A-Z0-9]{4}-[A-Z0-9]{4})/i.exec(printed)?.[1] ??
        null;
      const copied = /copied to clipboard/i.test(printed) ? { copied: true } : {};
      return { url: url.toString(), code: code && /^[A-Za-z0-9-]{4,20}$/.test(code) ? code : null, ...copied };
    } catch {
      // Not an address.
    }
  }
  return { url: null, code: null };
}
