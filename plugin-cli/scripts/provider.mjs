// @ts-check
// Reading one provider through its CLI, by its recipe's ID, and sending what was read: the account
// chosen here is read, the reading is kept on this computer until the person's yes, sent once they
// said yes, and Flashlit's answer is kept for the panel. The commands that call it are `fl.mjs`'s. It
// sends only through `flashlit.mjs`, and prints nothing.

import { spawn } from 'node:child_process';
import { join } from 'node:path';

import { plainAccounts } from './cli-steps.mjs';
import * as flashlit from './flashlit.mjs';
import * as local from './local.mjs';
import { OTHER_TEAM, Refusal } from './problems.mjs';
import { list, shown } from './quote.mjs';
import { accounts, Failure, findCli, markLater, readAccount, resourceCount, withLater } from './read.mjs';
import { installOf, recipe, words } from './recipe.mjs';
import { askAbout, askedAbout } from './setup.mjs';
import { whoisFor, whoisNames } from './whois.mjs';
import { covered, sharedToo, without } from './yes.mjs';

export const OFFLINE = { say: "Claude isn't connected to Flashlit yet.", next: 'connect' };

/**
 * Where a provider is read and sent from: the data folder, the repo's key and remote, `fl.mjs`'s path for
 * a run in the background, this computer's connection, and how to keep Flashlit's view for the panel.
 * @typedef {{ data: string, key: string, remote: string | null, self: string, config: local.Config | null,
 *   organization: local.Organization | null, base: string, keepView: () => Promise<void> }} Here
 */

/**
 * What the last round of reading a provider did, for the panel.
 * @param {string} data @param {string} id
 * @param {{ outcome: string, signedOut: boolean, message: string, class?: string, reason?: string }} last
 */
export const round = (data, id, last) =>
  local.updatePanelFile(data, (file) => ({
    ...file,
    rounds: { ...file.rounds, [id]: { ...last, at: new Date().toISOString() } },
  }));

/** The answer for a signed-out CLI, kept for the panel too. @param {string} data @param {string} id */
function signedOut(data, id) {
  const { name } = recipe(id);
  round(data, id, { outcome: 'failed', signedOut: true, message: `Your ${name} CLI is signed out.`, class: 'sign_in' });
  return { say: `Your ${name} CLI here is signed out.`, next: 'login', provider: id };
}

/**
 * Reads the provider here; sends only when `send` is set. `only` is the account the yes was to:
 * another, as after the CLI signed in elsewhere, is asked about first, as this repo's `question`, or,
 * read in the background (`stale`), refused. `yes` is how far the yes goes (`yes.mjs`): what it doesn't
 * cover isn't read for it.
 * @param {Here} here @param {string} id
 * @param {{ send: boolean, only: string | null, question: 'setup' | 'read', yes: number, stale?: boolean }} how
 */
export async function readProvider(here, id, { send, only, question, yes, stale = false }) {
  const { data, config, organization } = here;
  const found = recipe(id);
  const name = String(found.name);
  const cli = await findCli(found, data);
  if ('problem' in cli) {
    const { command, page } = installOf(found);
    return { say: cli.problem, next: 'install_cli', provider: id, install: command, page };
  }
  if (!organization) return OFFLINE;
  // With an account chosen, the reading's own answers name it; the CLI is asked for its accounts first
  // only when there is a choice to make.
  const chosen = Object.keys(config?.accounts[id] ?? {})[0];
  /** @type {Awaited<ReturnType<typeof accounts>>} */
  let seen = [];
  /** @type {Awaited<ReturnType<typeof readAccount>> & { yes: number, without: number, remote: string | null }} */
  let reading;
  const skip = without(data, found);
  try {
    if (!chosen) seen = await accounts(cli);
    const account = chosen ?? (seen.length === 1 ? seen[0]?.id : undefined);
    if (!account) {
      const asked = `Your ${name} CLI sees several ${words(found).account}s.`;
      return { say: asked, next: 'account', provider: id, accounts: plainAccounts(seen) };
    }
    if (only !== null && account !== only) {
      if (stale) throw new Refusal(OTHER_TEAM);
      send = false;
    }
    // Without a yes, what is asked about is everything the recipe reads, but a scope's reads the person
    // didn't choose when they connected it.
    if (!send) yes = found.yes;
    // Before the yes, the steps read later go on in the background, so the question comes sooner; what
    // they read of the repo here comes first.
    const read = await readAccount(cli, account, new Date(), send ? undefined : 'first', [], yes, here.remote, skip);
    reading = { ...read, yes, without: skip, remote: here.remote };
    if (chosen) seen = await accounts(cli, reading.answers);
  } catch (error) {
    if (error instanceof Failure && error.status === 401) return signedOut(data, id);
    throw error;
  }
  const account = reading.account;
  local.writeJson(join(data, local.readingFiles(id).kept), reading);
  if (!send) {
    // Marked first, so the run finds its reading waiting; then with the run's process ID.
    markLater(data, id, reading.readAt, null);
    const later = spawn(process.execPath, [here.self, 'read', '--later', '--provider', id, '--data', data], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      cwd: data,
    });
    markLater(data, id, reading.readAt, later.pid ?? null);
    later.unref();
  }
  const own = seen.find((each) => each.id === account);
  const what = `${name} ${own?.kind === 'personal' ? words(found).personal : words(found).account}`;
  const named = shown(own?.name ?? account);
  const count = String(resourceCount(found, reading));
  const { resources } = words(found);
  const read = `Read your ${what} ${named}: ${count} ${resources}.`;
  if (!send) {
    askAbout(data, here.key, question, id, account, yes);
    return {
      say: `${read} Nothing has been sent yet.`,
      next: 'confirm_send',
      provider: id,
      confirm: `Share with Flashlit what I read of the ${what} ${named}: all ${count} of its ${resources}, not only this repo's, ${[found.sends, ...sharedToo(found, yes, skip)].join('; and ')}?`,
    };
  }
  return { say: `${read} ${await sendReading(here, id, { account, yes }, true)}`, next: 'done', provider: id };
}

/**
 * Sends the provider's reading kept here of the account the yes was to, when it holds no more than the
 * yes covers, nor a scope's reads the person has said no to since, and keeps what Flashlit answered for
 * the panel; '' when none such is kept. `said`: the answer already said what was read; else it says
 * it, naming the account Flashlit's answer names.
 * @param {Here} here @param {string} id @param {{ account: string | null, yes: number }} asked
 * @param {boolean} [said]
 */
export async function sendReading(here, id, asked, said = false) {
  const { data, organization, base } = here;
  const files = local.readingFiles(id);
  const kept = local.readJson(join(data, files.kept));
  const skip = without(data, recipe(id));
  const tooMuch = (kept?.yes ?? 1) > asked.yes || (skip > 0 && kept?.without !== skip && (kept?.yes ?? 1) >= skip);
  if (!kept || !organization || kept.account !== asked.account || tooMuch) return '';
  // How far the yes went and the repo read first are this computer's, not the reading's.
  const { yes: _, without: ___, remote: __, ...reading } = kept;
  // With it, what the account's domains with no RDAP have in their registry's WHOIS, where the yes
  // covers the lookup (ADR 0102). It never holds the reading back.
  const whois = await whoisFor(data, whoisNames(recipe(id), kept)).catch(() => []);
  const stored = await flashlit.sendReading(base, organization.key, whois.length > 0 ? { ...reading, whois } : reading);
  local.rmQuietly(join(data, files.kept));
  local.rmQuietly(join(data, files.later));
  const now = new Date().toISOString();
  local.updatePanelFile(data, (file) => ({
    ...file,
    summaries: stored?.summary ? { ...file.summaries, [id]: stored.summary } : file.summaries,
    // Each key's home and Flashlit's proposals, from a Flashlit that keeps them (ADR 0084).
    answers: {
      ...file.answers,
      [id]: { account: reading.account, at: now, resources: stored?.resources ?? [], keys: stored?.keys ?? null },
    },
  }));
  round(data, id, { outcome: 'sent', signedOut: false, message: 'Read and sent.' });
  const yes = Math.max(covered(data, id), asked.yes);
  // What the yes leaves out is kept with it, so a later yes doesn't cover it (`yes.mjs`).
  local.updateRun(data, id, { sentAt: now, triedAt: now, problem: null, yes, without: skip });
  await here.keepView();
  const found = recipe(id);
  const synced = `Synced it to Flashlit${scopeAdded(found, stored?.summary, kept.yes ?? 1, kept.without ?? 0)}.`;
  if (said) return synced;
  const answered = stored?.summary?.account?.name;
  const count = Array.isArray(reading.answers) ? resourceCount(found, reading) : 0;
  const { account, resources } = words(found);
  return `Read your ${String(found.name)} ${account}${answered ? ` ${shown(answered)}` : ''}: ${String(count)} ${resources}. ${synced}`;
}

/**
 * What a reading of reads that need a scope added, as Flashlit's summary of it gives it: the plan, and
 * this billing period's use where it was read, as GitHub's "with its plan “pro” and this month's use:
 * 2,243 “Actions Linux Minutes”", or that it added neither, as the CLI's login lacks the scope; nothing
 * for a reading short of those reads or without them, or without a summary (round 11).
 * @param {any} found @param {any} summary @param {number} yes how far the reading went
 * @param {number} skip the scope's yes it left out (`yes.mjs`)
 */
function scopeAdded(found, summary, yes, skip) {
  const [needs, more] = Object.entries(found.more ?? {}).find(([, each]) => each.scope) ?? [];
  if (!more || Number(needs) > yes || Number(needs) === skip || !summary) return '';
  if (!summary.plan?.name)
    return `, without its plan or billing: your ${String(found.cli)} login lacks the ${String(more.scope.name)} scope`;
  const used = Array.isArray(summary.usage)
    ? summary.usage.map(
        (/** @type {any} */ each) =>
          `${Number(each.quantity).toLocaleString('en-US')} ${shown(`${each.metric} ${each.unit}`)}`,
      )
    : null;
  const use = used ? ` and this month's use: ${used.length > 0 ? list(used) : 'none'}` : '';
  return `, with its plan ${shown(summary.plan.name)}${use}`;
}

/**
 * Sends the provider's kept reading, when it is of the account this repo's question named, with what
 * the background run read since; without that, as it is.
 * @param {Here} here @param {string} id @param {'setup' | 'read'} question
 */
export async function sendKept(here, id, question) {
  const asked = askedAbout(here.data, here.key, question, id);
  const kept = local.readJson(join(here.data, local.readingFiles(id).kept));
  if (asked.account === null || kept?.account !== asked.account) return '';
  const cli = await findCli(recipe(id), here.data);
  if (!('problem' in cli)) await withLater(cli, here.data).catch(() => undefined);
  return sendReading(here, id, asked);
}
