// @ts-check
// A provider's CLI's steps, by its recipe's ID, in the setup once the person chose to connect it (ADR
// 0088), and on their own as `install` and `login`: whether it is installed and signed in, its own
// sign-in in the browser, waited for in the same run in the setup (round 6), or the command that signs
// it in for a CLI that asks its questions in a terminal, and the account to read. It asks the CLI only
// who it is signed in as and which accounts it sees, and sends nothing. Reading the account is
// `read.mjs`.

import * as local from './local.mjs';
import { list, plain, shown } from './quote.mjs';
import { accounts, Failure, findCli, signedIn, signIn } from './read.mjs';
import { installOf, recipe, words } from './recipe.mjs';
import { step } from './setup.mjs';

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
 * Opens the CLI's own sign-in, which opens the browser, and says so in the panel, with the page for
 * when the browser didn't open; or, for a CLI that signs in in a terminal, the command to run there.
 * @param {string} data @param {import('./read.mjs').Cli} cli
 */
async function startSignIn(data, cli) {
  const { name } = cli.recipe;
  const started = await signIn(cli);
  if (started.terminal) {
    step(data, 'providers', 'now', `Sign the ${String(name)} CLI in: run ${started.terminal} in a terminal`);
    return { ...started, checking: '' };
  }
  const code = started.code ? `, checking the code is ${started.code}` : '';
  step(data, 'providers', 'now', `Approve the ${String(name)} CLI's sign-in in your browser${code}`, {
    url: started.url,
  });
  return { ...started, checking: code };
}

/**
 * The answer while a sign-in runs, saying `say`, or, for one the person runs in a terminal, its command.
 * @param {any} found @param {Awaited<ReturnType<typeof startSignIn>>} started @param {string} say
 */
function waitFor(found, started, say) {
  if (started.terminal)
    return {
      say: `Your ${String(found.name)} CLI signs in in a terminal on this computer: run \`${started.terminal}\` there and follow its steps, then tell me once it's done. Away from this computer, skip it for now: "Connect my ${String(found.name)} to Flashlit" connects it later.`,
      next: 'login_terminal',
      provider: String(found.id),
      command: started.terminal,
    };
  return { say, next: 'login_wait', provider: String(found.id), url: started.url, code: started.code };
}

/**
 * The provider's CLI's sign-in on its own, as "sign in to Vercel" or the panel asks: opened unless the
 * CLI is signed in already, or with `wait`, waited for up to 90 seconds.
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
    const seen = await signedIn(cli);
    if (seen) return signedInAs(seen);
    return seen === null
      ? { say: 'The sign-in ended without signing in. It can be started again.', next: 'login', provider: id }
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
 * waited for in the same run, then the CLI's next step: one run where there were four (round 6).
 * @param {Parameters<typeof cliStep>[0]} at
 */
export async function signInHere(at) {
  const found = recipe(at.id);
  const cli = await findCli(found, at.data);
  if ('problem' in cli) return toInstall(found, cli.problem);
  const started = await startSignIn(at.data, cli);
  if (started.terminal) return waitFor(found, started, '');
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
