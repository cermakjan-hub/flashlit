// @ts-check
// Follows a connector's recipe (`connectors/<id>.json`): runs the read commands it lists with the
// person's own CLI, pages as it says, and keeps only the fields it names from each answer. Every
// other field is dropped here, on this computer, before anything is sent. Flashlit turns the
// answers into a reading with its own connector code.
// It runs no command a recipe doesn't list, adds the recipe's `always` flags to each, and pins every
// passthrough run to GET itself; `recipe.mjs` refuses the rest. What it sends of a command leaves out
// the `always` flags, which can name this computer's folders.

import { spawn } from 'node:child_process';
import { join } from 'node:path';

import { atLeast, findOnPath, run, statusOf, versionOf } from './cli.mjs';
import { dailyRuns } from './daily.mjs';
import { isObject, readingFiles, readJson, rmQuietly, writeJson } from './local.mjs';
import { checked, installOf, pinnedGet, PLAIN, runOptions } from './recipe.mjs';
import { stepsCovered } from './yes.mjs';

const MAX_PAGES = 50;
/** A key `{ "*": true }` keeps, of an object keyed by names nobody knows ahead. */
const ANY_KEY = /^[A-Za-z0-9 +#._-]{1,60}$/;

/**
 * One command's answer as it is sent: the command, its status, and the fields the recipe keeps.
 * @typedef {{ args: string[], status: number, body?: unknown, lines?: true }} Answer
 */

/**
 * A CLI ready to read with. `runner` stands in for the real program in the repo's tests; `daily` is
 * the data folder's `daily.json` (`daily.mjs`).
 * @typedef {{ program: import('./cli.mjs').Program, version: string, folder: string, recipe: any,
 *   daily?: string, runner?: (args: string[]) => Promise<import('./cli.mjs').Result>,
 *   retryWaits?: number[] }} Cli
 */

/**
 * The provider's CLI on this computer, new enough to read with, or what the person can do about it.
 * @param {any} recipe @param {string} folder
 * @returns {Promise<Cli | { problem: string, onPath: boolean }>}
 */
export async function findCli(recipe, folder, env = process.env) {
  const program = findOnPath(recipe.cli, env);
  const { command, page } = installOf(recipe);
  const install = command ? `Install it with: ${command}` : `Install it as ${String(page)} says.`;
  if (!program) return { problem: `There's no ${String(recipe.name)} CLI on this computer. ${install}`, onPath: false };
  const version = versionOf(await run(program, ['--version'], runOptions(recipe, folder)));
  if (!version || !atLeast(version, recipe.minimumVersion)) {
    return {
      problem: `The ${String(recipe.name)} CLI here is older than ${String(recipe.minimumVersion)}. ${install}`,
      onPath: true,
    };
  }
  return { program, version, folder, recipe, daily: join(folder, 'daily.json') };
}

/** A read the CLI answered with a failure status: 401 means it is signed out. */
export class Failure extends Error {
  /** @param {number} status */
  constructor(status) {
    super(`The CLI answered ${String(status)}.`);
    this.status = status;
  }
}

/**
 * Keeps only the fields a recipe names: `true` keeps a plain value, `"address"` a web address cut to
 * its origin and path, without the sign-in, query or fragment that could hold a token, `{…}` the named
 * fields of an object, `[…]` each item of a list, and `{ "*": … }` every key of an object keyed by
 * names nobody knows ahead, up to 100 of them, each a plain name. Anything not named, and any object
 * where a plain value is expected, is dropped.
 * @param {unknown} value @param {unknown} shape
 * @returns {unknown}
 */
export function keep(value, shape) {
  if (shape === true)
    return value === null || ['string', 'number', 'boolean'].includes(typeof value) ? value : undefined;
  if (shape === 'address') {
    const url = typeof value === 'string' && URL.canParse(value) ? new URL(value) : null;
    return url && ['https:', 'http:'].includes(url.protocol) ? `${url.origin}${url.pathname}` : undefined;
  }
  if (Array.isArray(shape))
    return Array.isArray(value)
      ? value.map((item) => keep(item, shape[0])).filter((item) => item !== undefined)
      : undefined;
  if (!isObject(shape) || !isObject(value)) return undefined;
  const names = Object.hasOwn(shape, '*')
    ? Object.keys(value)
        .filter((name) => ANY_KEY.test(name) && !['__proto__', 'constructor', 'prototype'].includes(name))
        .slice(0, 100)
    : Object.keys(shape);
  /** @type {Record<string, unknown>} */
  const kept = {};
  for (const name of names) {
    if (!Object.hasOwn(value, name)) continue;
    const each = keep(value[name], Object.hasOwn(shape, '*') ? shape['*'] : shape[name]);
    if (each !== undefined) kept[name] = each;
  }
  return kept;
}

/** @param {unknown} value @param {string | undefined} path */
const at = (value, path) =>
  path === undefined
    ? undefined
    : path.split('.').reduce((/** @type {any} */ inner, part) => (isObject(inner) ? inner[part] : undefined), value);

/** A recipe's read by its name. @param {any} recipe @param {string | undefined} name */
const readNamed = (recipe, name) => recipe.reads.find((/** @type {any} */ each) => each.name === name);

/**
 * The items a source of the recipe, such as an account source, found in these answers of its `read`:
 * under its `at` or the read's `items`, or the whole answer without either; each of a list's, or the
 * person's own as one.
 * @param {any} recipe @param {any} source @param {Answer[]} answers @returns {any[]}
 */
export function itemsOf(recipe, source, answers) {
  const step = readNamed(recipe, source.read);
  const path = source.at ?? step?.items;
  return answersOf(recipe, step, answers).flatMap((answer) => {
    const value = answer.status !== 200 ? undefined : path === undefined ? answer.body : at(answer.body, path);
    return Array.isArray(value) ? value : isObject(value) ? [value] : [];
  });
}

/**
 * Every account the CLI sees, for choosing: those its `list` read lists, and the person's own when
 * that lists none, or always with `personal.always`. Given a reading's answers, it runs nothing.
 * @param {Cli} cli @param {Answer[]} [read]
 * @returns {Promise<{ id: string, name: string, kind: 'list' | 'personal', slug: string }[]>}
 */
export async function accounts(cli, read) {
  const { list, personal } = cli.recipe.accounts;
  const of = async (/** @type {any} */ source, /** @type {'list' | 'personal'} */ kind) => {
    const step = readNamed(cli.recipe, source.read);
    const answers = read ? answersOf(cli.recipe, step, read) : await follow(cli, step, {});
    // An account is read by its ID, so one that isn't a plain word can't be.
    return itemsOf(cli.recipe, source, answers).flatMap((item) => {
      const id = String(at(item, source.id));
      const name = String(at(item, source.name) ?? at(item, source.slug) ?? id);
      return PLAIN.test(id) ? [{ id, name, kind, slug: slugOf(source, item) }] : [];
    });
  };
  const listed = list ? await of(list, 'list') : [];
  if (!personal || (listed.length > 0 && !personal.always)) return listed;
  return [...(await of(personal, 'personal')), ...listed];
}

/** An account's slug, when it is one plain word. @param {any} source @param {any} item */
const slugOf = (source, item) => {
  const slug = at(item, source.slug);
  return typeof slug === 'string' && PLAIN.test(slug) ? slug : '';
};

/**
 * Which kind of account `id` is, from the answers that list accounts: one from `list`, the person's
 * own, or, when neither names it, one from `list`.
 * @param {any} recipe @param {string} id @param {Answer[]} answers
 * @returns {{ kind: 'list' | 'personal', slug: string }}
 */
function accountIn(recipe, id, answers) {
  const { list, personal } = recipe.accounts;
  for (const [kind, source] of /** @type {const} */ ([
    ['list', list],
    ['personal', personal],
  ])) {
    const item = source && itemsOf(recipe, source, answers).find((each) => String(at(each, source.id)) === id);
    if (item) return { kind, slug: slugOf(source, item) };
  }
  return { kind: 'list', slug: '' };
}

/** A command's own words, before its first flag or placeholder. @param {string[]} command */
const wordsOf = (command) => {
  const words = [];
  for (const part of command) {
    if (part.startsWith('-') || part.includes('{')) break;
    words.push(part);
  }
  return words;
};

/**
 * The answers a step's own command got, among a reading's: a command's, by all of its own words; a
 * passthrough's, by its path, whatever item a step for each item put in it.
 * @param {any} recipe @param {any} step @param {Answer[]} answers
 */
function answersOf(recipe, step, answers) {
  if (!step) return [];
  if (!step.api) {
    const words = wordsOf(step.command);
    return answers.filter((answer) => words.every((word, index) => answer.args[index] === word));
  }
  const head = recipe.api.args;
  const path = String(step.api).split('/');
  return answers.filter((answer) => {
    if (!head.every((/** @type {string} */ arg, /** @type {number} */ index) => answer.args[index] === arg))
      return false;
    const asked = String(answer.args[head.length]).split('?')[0]?.split('/') ?? [];
    return asked.length === path.length && path.every((part, index) => part.startsWith('{') || part === asked[index]);
  });
}

/** The `{item.…}` paths a step fills from each item. @param {any} step */
const itemPaths = (step) =>
  [...JSON.stringify([step.api, step.query, step.command]).matchAll(/\{item\.([\w.]+)\}/g)].map((found) => found[1]);

/** A step's `here`, `github.com/{item.owner.login}/{item.name}`, filled from an item. @param {string} text @param {any} item */
const filled = (text, item) => text.replace(/\{item\.([\w.]+)\}/g, (_, path) => String(at(item, path) ?? ''));

/**
 * Whether a step for each item runs for this one: it has one of the fields `where` names and none of
 * those `not` names, its `recent.by` date is within `recent.days` of the reading, its name is under
 * none of the domains in `notUnder`, and every value it takes from the item is one plain word.
 * @param {any} step @param {any} item @param {Date} now
 */
const runsFor = (step, item, now) =>
  (!step.where || step.where.some((/** @type {string} */ field) => item[field])) &&
  !step.not?.some((/** @type {string} */ field) => item[field]) &&
  (!step.recent || Date.parse(String(item[step.recent.by])) >= now.getTime() - step.recent.days * 86_400_000) &&
  (!step.notUnder || !step.notUnder.some((/** @type {string} */ end) => String(item.name).endsWith(`.${end}`))) &&
  itemPaths(step).every((path) => {
    const value = at(item, path);
    return (typeof value === 'string' || typeof value === 'number') && PLAIN.test(String(value));
  });

/**
 * The items a step for each runs for, and with `newest`, only the `most` of them latest by their `by`
 * field, such as the 30 repositories pushed to last, so a reading costs the same however many there
 * are. Flashlit's connector picks the same ones.
 * @param {any} step @param {any[]} items @param {Date} now
 */
const runFor = (step, items, now) => {
  const runs = items.filter((item) => runsFor(step, item, now));
  if (!step.newest) return runs;
  const latest = (/** @type {any} */ item) => String(item[step.newest.by] ?? '');
  return runs.sort((a, b) => (latest(a) < latest(b) ? 1 : latest(a) > latest(b) ? -1 : 0)).slice(0, step.newest.most);
};

/**
 * An answer with only the account's own items, when its step lists every account's and names the
 * field that says whose each is (`owner`), as Supabase's one list of every organization's projects
 * does. The others never leave the computer, and no step runs for them.
 * @param {any} step @param {string} account @param {Answer} answer @returns {Answer}
 */
const ownItems = (step, account, answer) => {
  const { body } = answer;
  if (step.owner === undefined || !isObject(body) || !Array.isArray(body[step.items])) return answer;
  const own = body[step.items].filter((/** @type {unknown} */ item) => String(at(item, step.owner)) === account);
  return { ...answer, body: { ...body, [step.items]: own } };
};

/**
 * How many of an account's resources a reading holds: the items of the read, or reads, its recipe's
 * `resources` names, such as Vercel's projects.
 * @param {any} recipe @param {{ answers: Answer[] }} reading
 */
export const resourceCount = (recipe, reading) =>
  [recipe.resources ?? []].flat().flatMap((/** @type {string} */ name) => {
    const step = readNamed(recipe, name);
    return answersOf(recipe, step, reading.answers).flatMap((answer) => {
      const items = answer.status === 200 ? at(answer.body, step.items) : undefined;
      return Array.isArray(items) ? items : [];
    });
  }).length;

/** Whether a step needs to know which account it reads: it names the account, or runs for one kind. @param {any} step */
const needsAccount = (step) =>
  step.for !== undefined || JSON.stringify([step.api, step.query, step.command]).includes('{account');

/**
 * Reads one account whole, as the recipe says: every step, once or for each item of an earlier one.
 * Steps run side by side, as many as `run` lets at once; a step for each item waits only for the
 * step that lists the items, and a step that names the account only for the steps that list accounts,
 * which say whether it is one of a list, filled in as `{account}`, or the person's own, where
 * `{account}` is empty. A step that lists every account's items keeps only this account's (`owner`).
 * With `part`, only the steps the recipe reads `later`, or only the others; a
 * later step takes the items and accounts from `known`, the answers the first part got. A step with
 * `here` is read later but for the item that is the repo here, `remote`, such as `github.com/acme/app`,
 * which is read first. `yes` is how far the person's yes goes, and `skip` a scope's yes it leaves out:
 * a step that needs more of one, or that one, doesn't run (`yes.mjs`).
 *
 * A step for each item of several steps (`each` a list) takes the items of all of them. One for each
 * item of a step that itself runs for each item finds the item that one ran for under `of`, and with
 * `first`, takes only so many items of each answer, as a repository's newest deployment.
 * @param {Cli} cli @param {string} account @param {Date} now @param {'first' | 'later'} [part]
 * @param {Answer[]} [known] @param {number} [yes] @param {string | null} [remote] @param {number} [skip]
 */
export async function readAccount(cli, account, now, part, known = [], yes = cli.recipe.yes, remote = null, skip = 0) {
  if (!PLAIN.test(account)) throw new Error('The account to read is not one plain word.');
  const day = (/** @type {number} */ ms) => new Date(ms).toISOString().slice(0, 10);
  // The last 32 days, as Flashlit reads them back: above a month, so the first day of a monthly
  // billing period is always in.
  const since = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 31);
  /** @type {Record<string, string>} */
  const values = {
    since: String(since),
    until: String(now.getTime()),
    sinceIso: new Date(since).toISOString(),
    untilIso: now.toISOString(),
    lastMonthStart: day(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)),
    today: day(now.getTime()),
    year: String(now.getUTCFullYear()),
    month: String(now.getUTCMonth() + 1),
  };
  /** @type {any[]} */
  const recipeReads = cli.recipe.reads;
  /** The earlier steps whose items a step runs for. @param {any} step @returns {any[]} */
  const sourcesOf = (step) =>
    [step.each ?? []].flat().map((name) => recipeReads.find((earlier) => earlier.name === name));
  // A step for each item needs earlier steps that list items, checked before anything runs.
  recipeReads.forEach((step, index) => {
    if (sourcesOf(step).some((source) => !source?.items || recipeReads.indexOf(source) >= index))
      throw new Error(`The recipe's step "${String(step.name)}" lists no items.`);
  });
  const reads = stepsCovered(cli.recipe, yes, skip).filter(
    (step) => part === undefined || step.here !== undefined || Boolean(step.later) === (part === 'later'),
  );
  /** @type {WeakMap<Answer, any>} The item each answer of a step for each item was read for. */
  const readFor = new WeakMap();
  // Once a step fails, the reading fails, so the other steps start no new run.
  const stop = { failed: false };
  const daily = dailyRuns(cli.daily, now);
  const watched = (/** @type {Promise<Answer[]>} */ promise) =>
    promise.catch((/** @type {unknown} */ error) => {
      stop.failed = true;
      throw error;
    });
  // The steps that list accounts start first, and say which kind this account is.
  const { list, personal } = cli.recipe.accounts;
  const lists = new Set([list?.read, personal?.read].filter((name) => name !== undefined));
  /** @type {Map<string, Promise<Answer[]>>} */
  const steps = new Map();
  for (const step of reads) if (lists.has(step.name)) steps.set(step.name, watched(follow(cli, step, values, stop)));
  const listed = Promise.all([...lists].map((name) => steps.get(name) ?? Promise.resolve([]))).then((got) => {
    const whose = accountIn(cli.recipe, account, [...known, ...got.flat()]);
    return {
      ...whose,
      values: { ...values, account: whose.kind === 'personal' ? '' : account, 'account.slug': whose.slug },
    };
  });
  // A failure there fails the reading through its own step.
  listed.catch(() => undefined);
  /** @type {Map<string, Promise<Answer[]>>} */
  const ordered = new Map();
  for (const step of reads) {
    const running = steps.get(step.name);
    if (running) {
      ordered.set(step.name, running);
      continue;
    }
    const sources = sourcesOf(step);
    const items =
      sources.length > 0
        ? Promise.all(
            sources.map((source) => ordered.get(source.name) ?? Promise.resolve(answersOf(cli.recipe, source, known))),
          ).then((got) =>
            got.flatMap((answers, index) =>
              answers.flatMap((answer) => {
                const found = answer.status === 200 ? at(answer.body, sources[index].items) : undefined;
                const parent = readFor.get(answer);
                const list = Array.isArray(found) ? found.slice(0, step.first) : [];
                return parent ? list.map((item) => ({ ...item, of: parent })) : list;
              }),
            ),
          )
        : undefined;
    const reading = (async () => {
      const filledIn = needsAccount(step) ? await listed : { kind: undefined, values };
      if (step.for !== undefined && step.for !== filledIn.kind) return [];
      // A `daily` step that ran for the item within the day doesn't run (`daily.mjs`).
      const run = async (/** @type {any} */ item, /** @type {Record<string, string>} */ filledValues) => {
        const named = itemPaths(step).map((path) => String(at(item, path)));
        const key = [cli.recipe.id, account, step.name, ...named].join(' ');
        if (step.daily && !daily.due(key)) return [];
        const got = await follow(cli, step, filledValues, stop);
        if (step.daily) daily.note(key, got);
        return got;
      };
      if (!items) return run(undefined, filledIn.values);
      // Read first for the repo here, later for the others. GitHub keeps a name's case; a remote has none.
      const here = remote?.toLowerCase();
      const runs = runFor(step, await items, now).filter(
        (item) =>
          step.here === undefined ||
          part === undefined ||
          (filled(step.here, item).toLowerCase() === here) === (part === 'first'),
      );
      const each = await Promise.all(
        runs.map(async (item) => {
          /** @type {Record<string, string>} */
          const own = {};
          for (const path of itemPaths(step)) own[`item.${String(path)}`] = String(at(item, path));
          const got = await run(item, { ...filledIn.values, ...own });
          for (const answer of got) readFor.set(answer, item);
          return got;
        }),
      );
      return each.flat();
    })();
    ordered.set(step.name, watched(reading.then((got) => got.map((answer) => ownItems(step, account, answer)))));
  }
  // In the recipe's order, whichever finished first.
  const answers = (await Promise.all(ordered.values())).flat();
  daily.save();
  return {
    version: 1,
    provider: cli.recipe.id,
    readAt: now.toISOString(),
    cli: { command: cli.recipe.cli, version: cli.version },
    account,
    answers,
  };
}

// Before the person's first yes, the steps the recipe reads `later`, such as a month of billing
// charges, are read in the background after the others, so the first answer comes in seconds. The
// provider's `later` file in the data folder belongs to one kept reading, by its time: the background
// run's process ID, and `done` once its answers are in the reading.
// Once the person connects a provider in the setup, it is read in the background while they read the
// question that sends, so `send` only sends (round 6): `read --keep`, which sends nothing. Its `ahead`
// file names that run's process while it reads, and the person's no to the provider meanwhile.

/**
 * Starts reading one provider in the background, in place of any reading of it kept before. `remote`
 * is the repo here's, whose own items are read first.
 * @param {string} self @param {string} folder @param {string} id @param {string | null} remote
 */
export function readAhead(self, folder, id, remote) {
  const files = readingFiles(id);
  rmQuietly(join(folder, files.kept));
  const args = [self, 'read', '--keep', '--provider', id, '--data', folder, ...(remote ? ['--repo', remote] : [])];
  const child = spawn(process.execPath, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    cwd: folder,
  });
  writeJson(join(folder, files.ahead), { pid: child.pid ?? null, startedAt: new Date().toISOString() });
  child.unref();
}

/**
 * On the person's no to the provider: a reading started ahead that is still at it drops what it kept
 * once it ends (`endReadAhead`). The no's own removal can't, as the run may write after it. No process
 * is stopped by its ID, which may name another by then.
 * @param {string} folder @param {string} id
 */
export function cancelReadAhead(folder, id) {
  const ahead = join(folder, readingFiles(id).ahead);
  const started = readJson(ahead);
  if (isObject(started)) writeJson(ahead, { ...started, cancelled: true });
}

/**
 * The last step of a reading started ahead: after the person's no, the reading it kept goes, and its
 * later steps' marker with it, so the background run of those adds nothing (`addLater`).
 * @param {string} folder @param {string} id
 */
export function endReadAhead(folder, id) {
  const files = readingFiles(id);
  const started = readJson(join(folder, files.ahead));
  if (!isObject(started) || started.pid !== process.pid || started.cancelled !== true) return;
  rmQuietly(join(folder, files.later));
  rmQuietly(join(folder, files.kept));
}

/**
 * Waits, up to `ms`, while a reading of the provider started ahead still reads; whether it ended. Its
 * marker goes once it ended, never while it reads on, so a no meanwhile still cancels it and `send`
 * still waits.
 * @param {string} folder @param {string} id
 */
export async function untilReadAhead(folder, id, ms = 120_000) {
  const ahead = join(folder, readingFiles(id).ahead);
  const until = Date.now() + ms;
  while (alive(readJson(ahead)?.pid) && Date.now() < until) await new Promise((done) => setTimeout(done, 300));
  if (alive(readJson(ahead)?.pid)) return false;
  rmQuietly(ahead);
  return true;
}

/**
 * Says the provider's kept reading, read at `readAt`, waits for its later steps, read by the process `pid`.
 * @param {string} folder @param {string} id @param {string} readAt @param {number | null} pid
 */
export const markLater = (folder, id, readAt, pid) =>
  writeJson(join(folder, readingFiles(id).later), { readAt, pid, startedAt: new Date().toISOString() });

/**
 * Reads the later steps of the CLI's provider's reading kept in the data folder, at the time it was
 * read, and adds them to it, once.
 * @param {Cli} cli @param {string} folder
 */
export async function addLater(cli, folder) {
  const files = readingFiles(cli.recipe.id);
  const kept = readJson(join(folder, files.kept));
  const marker = readJson(join(folder, files.later));
  if (!isObject(kept) || !Array.isArray(kept.answers) || !isObject(marker)) return;
  if (marker.readAt !== kept.readAt || marker.done) return;
  const readAt = new Date(String(kept.readAt));
  const remote = typeof kept.remote === 'string' ? kept.remote : null;
  const { account, answers, yes = 1, without = 0 } = kept;
  const later = await readAccount(cli, String(account), readAt, 'later', answers, yes, remote, without);
  // A newer reading kept meanwhile has later steps of its own, and one dropped, as on the person's
  // no, stays dropped.
  const now = readJson(join(folder, files.kept));
  if (!isObject(now) || !Array.isArray(now.answers) || now.readAt !== kept.readAt) return;
  if (!isObject(readJson(join(folder, files.later)))) return;
  writeJson(join(folder, files.kept), { ...now, answers: [...now.answers, ...later.answers] });
  // The no removes the marker, then the reading, and may land between the look above and the
  // write: with the marker gone, the reading written here goes too.
  if (!isObject(readJson(join(folder, files.later)))) return rmQuietly(join(folder, files.kept));
  writeJson(join(folder, files.later), { ...marker, done: true });
}

/**
 * Before the kept reading is sent: waits, up to two minutes, while the background run reads its later
 * steps, then reads here whatever it left.
 * @param {Cli} cli @param {string} folder
 */
export async function withLater(cli, folder) {
  const later = join(folder, readingFiles(cli.recipe.id).later);
  const until = Date.now() + 120_000;
  for (;;) {
    const marker = readJson(later);
    if (!isObject(marker) || marker.done || !alive(marker.pid) || Date.now() > until) break;
    await new Promise((done) => setTimeout(done, 500));
  }
  await addLater(cli, folder);
}

/**
 * One step: its command with the values filled in, then each next page. A flag whose value is empty
 * is left out with it, as is a query parameter.
 *
 * A passthrough runs `api.args`, the path, the method pinned to GET, then `api.flags`. A step whose
 * `page` says `all` gets every page in one run, with the flags `api.paginate` names, and files the
 * whole list under `all` as the answer to the command as written, a first page with no next one.
 * That is how Flashlit's connector reads it back. The recipe's `always` flags, and those paging
 * flags, go on every run but not into what is sent.
 * @param {Cli} cli @param {any} step @param {Record<string, string>} values
 * @param {{ failed: boolean }} stop set once another step of the reading failed
 */
export async function follow(cli, step, values, stop = { failed: false }) {
  const { recipe } = cli;
  const fill = (/** @type {string} */ text) => text.replace(/\{([\w.]+)\}/g, (_, name) => values[name] ?? '');
  /** @type {string | undefined} */
  const all = step.page?.all;
  if (all !== undefined && !recipe.api?.paginate)
    throw new Error(`The recipe's step "${String(step.name)}" can't page.`);
  const always = checked(recipe, recipe.always ?? [], false).map((arg) => arg.replaceAll('{folder}', cli.folder));
  const paging = all === undefined ? [] : checked(recipe, recipe.api.paginate.flags, false);
  /** @type {Answer[]} */
  const answers = [];
  /** @type {string | undefined} */
  let page;
  for (let count = 0; count < MAX_PAGES; count += 1) {
    if (stop.failed) return answers;
    /** @type {string[]} */
    let args;
    if (step.api) {
      const query = Object.entries({ ...step.query, ...(page ? { [step.page.param]: page } : {}) })
        .map(([name, value]) => [name, fill(String(value))])
        .filter(([, value]) => value !== '');
      const search = query.map(([name, value]) => `${name}=${encodeURIComponent(String(value))}`).join('&');
      const path = fill(step.api);
      args = [
        ...checked(recipe, [...recipe.api.args, search ? `${path}?${search}` : path]),
        ...pinnedGet(recipe.api.method),
        ...checked(recipe, recipe.api.flags ?? []),
      ];
    } else {
      args = [];
      for (const template of [...step.command, ...(page ? [step.page.flag, page] : [])]) {
        const part = fill(template);
        // `--flag={value}` with no value goes, as a flag before an empty value does.
        if (template.includes('{') && /^-[^=]*=$/.test(part)) continue;
        if (part !== '') args.push(part);
        else if (String(args.at(-1)).startsWith('-')) args.pop();
      }
      checked(recipe, args);
    }
    const { result, status } = await runWithRetries(cli, [...args, ...always, ...paging]);
    if (status === 401) throw new Failure(401);
    if (status !== 200) {
      answers.push({ args, status });
      return answers;
    }
    const body = step.lines
      ? group(
          result.stdout
            .split('\n')
            .filter((line) => line.trim() !== '')
            .map((line) => keep(json(line, cli.recipe), step.keep)),
          step.group,
        )
      : grouped(
          keep(
            all ? { [all]: allPages(result.stdout, recipe, all) } : parse(result.stdout, step.items, recipe),
            step.keep,
          ),
          step,
        );
    answers.push({ args, status, body, ...(step.lines ? { lines: true } : {}) });
    const next = step.page && !all ? at(body, step.page.next) : undefined;
    if (next === undefined || next === null || next === '') return answers;
    page = String(next);
    // A next page that reads as a flag would go into a command as one.
    if (!step.api && page.startsWith('-'))
      throw new Error(`The ${String(recipe.name)} CLI's next page looks like a flag.`);
  }
  return answers;
}

// A command the provider asked to wait on (429), that failed on its side (5xx), or that failed
// without a status, such as a dropped connection, runs again after these waits (ADR 0083). Anything
// else is the answer.
const RETRY_WAITS = [2000, 8000];

/**
 * Runs a command, and again after each wait while its failure is one that can pass.
 * @param {Cli} cli @param {string[]} args
 */
async function runWithRetries(cli, args) {
  const waits = cli.retryWaits ?? RETRY_WAITS;
  for (let attempt = 0; ; attempt += 1) {
    const result = cli.runner
      ? await cli.runner(args)
      : await run(cli.program, args, runOptions(cli.recipe, cli.folder));
    const status = statusOf(result, cli.recipe.errors);
    const wait = waits[attempt];
    if ((status !== 429 && status < 500) || wait === undefined) return { result, status };
    await new Promise((done) => setTimeout(done, wait));
  }
}

/**
 * Lines that differ only in what the recipe sums become one line a day, as Flashlit would add them
 * up anyway: a month of a team's billed usage is tens of thousands of lines, and a few hundred sums.
 * `day:` before a field counts it by its UTC day.
 * @param {unknown[]} lines @param {{ by: string[], sum: string[] } | undefined} rule
 */
function group(lines, rule) {
  if (!rule) return lines;
  /** @type {Map<string, any>} */
  const sums = new Map();
  for (const line of lines) {
    if (!isObject(line)) continue;
    const day = (/** @type {unknown} */ value) =>
      typeof value === 'string' && !Number.isNaN(Date.parse(value))
        ? `${new Date(value).toISOString().slice(0, 10)}T00:00:00.000Z`
        : value;
    const fields = rule.by.map((field) => (field.startsWith('day:') ? day(at(line, field.slice(4))) : at(line, field)));
    const key = JSON.stringify(fields);
    const kept = sums.get(key);
    if (!kept) {
      const first = structuredClone(line);
      rule.by.forEach((field) => {
        if (field.startsWith('day:')) first[field.slice(4)] = day(at(line, field.slice(4)));
      });
      sums.set(key, first);
      continue;
    }
    for (const field of rule.sum) kept[field] = (Number(kept[field]) || 0) + (Number(line[field]) || 0);
  }
  // A sum of decimals carries the float's noise, 0.30000000000000004 for 0.3. Every summed field is
  // cut to six places: Flashlit reads costs to a millionth, and a quantity needs no more.
  for (const kept of sums.values()) {
    for (const field of rule.sum) if (typeof kept[field] === 'number') kept[field] = Number(kept[field].toFixed(6));
  }
  return [...sums.values()];
}

/** An answer whose step groups its `items`, as GitHub's month of billing lines, with them summed. @param {any} body @param {any} step */
const grouped = (body, step) =>
  step.group && Array.isArray(body?.[step.items])
    ? { ...body, [step.items]: group(body[step.items], step.group) }
    : body;

/**
 * A CLI's answer as JSON. A parse error would quote the answer, so the error says only which CLI.
 * @param {string} text @param {any} recipe
 */
function json(text, recipe) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`The ${String(recipe.name)} CLI answered something other than JSON.`);
  }
}

/**
 * Every page as one list, as the CLI's paging flags print it: `one list` of every item, or a list of
 * `pages`, each a list of items or an object holding them under `all`. Nothing printed is an empty
 * list. Any other shape is refused: one page in its place would cut the list short without a word.
 * @param {string} text @param {any} recipe @param {string} all
 * @returns {unknown[]}
 */
function allPages(text, recipe, all) {
  const start = text.search(/[[{]/);
  if (start === -1 && text.trim() === '') return [];
  const value = json(start === -1 ? text : text.slice(start), recipe);
  const shape = () => new Error(`The ${String(recipe.name)} CLI answered its pages in another shape.`);
  if (!Array.isArray(value)) throw shape();
  if (recipe.api.paginate.prints !== 'pages') return value;
  return value.flatMap((page) => {
    const items = isObject(page) ? page[all] : page;
    if (!Array.isArray(items)) throw shape();
    return items;
  });
}

/** An answer's JSON, from its first bracket. A bare list is filed under the step's item name. @param {string} text @param {string | undefined} items @param {any} recipe */
function parse(text, items, recipe) {
  const start = text.search(/[[{]/);
  const value = json(start === -1 ? text : text.slice(start), recipe);
  return Array.isArray(value) && items ? { [items]: value } : value;
}

/** Whether a process is still running, such as a reading ahead or a CLI's sign-in. */
export const alive = (/** @type {unknown} */ pid) => {
  try {
    return typeof pid === 'number' && process.kill(pid, 0);
  } catch {
    return false;
  }
};
