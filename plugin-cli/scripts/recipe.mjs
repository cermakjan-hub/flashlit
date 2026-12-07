// @ts-check
// A connector's recipe (`connectors/<id>.json`): loads it and checks it before anything runs. A read
// may keep no field its recipe names as a secret, a passthrough runs only pinned to GET, and no
// command passes a flag that sends data, sets a method or a header, passes a token, prints requests,
// or asks for a decrypted value, and none signs the CLI out.
// It runs nothing itself: `read.mjs` follows the recipe.

import { readdirSync, readFileSync } from 'node:fs';

import { isObject } from './local.mjs';

/**
 * The flags no read passes, for any CLI: anything that sets a method, sends a body or a header,
 * passes a token, or prints requests. Flashlit's server holds the same list (`FORBIDDEN_CLI_ARGS`),
 * and a test keeps the two equal. A recipe adds its own CLI's in `refuse`.
 */
export const REFUSED = [
  ...['-X', '--method', '-F', '--field', '-f', '--raw-field', '--input', '-H', '--header', '-d', '--data'],
  ...['--debug', '--verbose', '-i', '--include', '-t', '--token'],
];

/** One plain word, never a flag: what a value from a CLI's answer must be to go into a command. */
export const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._:@+-]{0,199}$/;

/**
 * A connector's recipe, from `connectors/<id>.json`, checked. One whose steps never grew asks one yes
 * (`yes.mjs`), and has no `more` to ask about.
 * @param {string} id
 * @returns {Record<string, any>}
 */
export const recipe = (id) =>
  checkRecipe({
    yes: 1,
    more: {},
    ...JSON.parse(readFileSync(new URL(`./connectors/${id}.json`, import.meta.url), 'utf8')),
  });

/** The IDs of every recipe the plugin has. */
export const recipeIds = () =>
  readdirSync(new URL('./connectors/', import.meta.url))
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -5))
    .sort();

/** Whether the plugin has a recipe of this ID. @param {unknown} id @returns {id is string} */
export const hasRecipe = (id) => typeof id === 'string' && recipeIds().includes(id);

/**
 * What the recipe calls what it reads, for every line said about it: an `account` its CLI sees, the
 * person's own (`personal`), its API keys (`keys`) and the `resources` a reading counts.
 * @param {any} found
 */
export const words = (found) => ({
  account: String(found.words?.account ?? 'account'),
  personal: String(found.words?.personal ?? 'account'),
  keys: String(found.words?.keys ?? 'API keys'),
  resource: String(found.words?.resource ?? 'project'),
  resources: String(found.words?.resources ?? 'projects'),
});

/**
 * The recipe, refused when a read would keep a field its `secrets` names or says whose its items are
 * by a field it doesn't keep, a passthrough isn't pinned to GET, or a command would sign the CLI out.
 * @param {any} found @returns {Record<string, any>}
 */
export function checkRecipe(found) {
  if (found.api) pinnedGet(found.api.method);
  // Signing a CLI out can revoke the person's login everywhere on the computer, as `gh auth logout`
  // does, whatever folder the CLI's settings are in. A scope's command adds to the login it has, and
  // what adds it to a sign-in goes with the sign-in's own arguments.
  const scopes = Object.values(found.more ?? {}).flatMap((/** @type {any} */ more) => [
    more.scope?.args ?? [],
    more.scope?.atSignIn ?? [],
  ]);
  for (const args of [
    found.signIn?.args ?? [],
    ...scopes,
    ...found.reads.map((/** @type {any} */ step) => step.command ?? []),
  ]) {
    if (args.some((/** @type {unknown} */ arg) => /^(?:log|sign)-?out$/i.test(String(arg))))
      throw new Error('The recipe signs its CLI out, which it never does.');
  }
  for (const step of found.reads) {
    const kept = keptPaths(step.keep);
    // The reader sorts out the account's own items by a field it keeps, in a list at the top.
    if (step.owner !== undefined && !kept.includes(`${String(step.items)}[].${String(step.owner)}`))
      throw new Error(`The recipe's step "${String(step.name)}" says whose its items are by a field it doesn't keep.`);
    for (const secret of step.secrets ?? []) {
      if (kept.some((path) => covers(path, secret) || covers(secret, path)))
        throw new Error(`The recipe's step "${String(step.name)}" keeps the secret ${String(secret)}.`);
    }
  }
  return found;
}

/**
 * The paths a `keep` shape keeps, such as `projects[].link.repo`, as Flashlit's server names fields.
 * @param {unknown} shape @param {string} [prefix] @returns {string[]}
 */
export function keptPaths(shape, prefix = '') {
  if (shape === true || shape === 'address') return [prefix];
  if (Array.isArray(shape)) return keptPaths(shape[0], `${prefix}[]`);
  if (!isObject(shape)) return [];
  return Object.entries(shape).flatMap(([name, inner]) => keptPaths(inner, prefix ? `${prefix}.${name}` : name));
}

/** Whether keeping `path` keeps what `other` names, a `*` standing for any one key. @param {string} path @param {string} other */
const covers = (path, other) =>
  new RegExp(`^${path.replace(/[.[\]]/g, '\\$&').replace(/\*/g, '[^.[\\]]+')}(?:$|[.[])`).test(other);

/** The passthrough's method flags: a method flag and GET, nothing else. @param {unknown} method */
export function pinnedGet(method) {
  const [flag, value, ...rest] = Array.isArray(method) ? method : [];
  if (rest.length > 0 || (flag !== '-X' && flag !== '--method') || value !== 'GET')
    throw new Error("The recipe's passthrough is pinned to GET, or not run.");
  return [flag, value];
}

/**
 * The arguments, refused when one is on the shared list or, with `own`, on the recipe's `refuse`.
 * The flags on every run are checked against the shared list only: a CLI's own may be ones no step
 * passes, such as the folder it works in.
 * @param {any} recipe @param {string[]} args @param {boolean} [own]
 */
export function checked(recipe, args, own = true) {
  const refused = new Set([...REFUSED, ...(own ? (recipe.refuse ?? []) : [])]);
  for (const arg of args) {
    const flag = arg.split('=', 1)[0] ?? arg;
    if (refused.has(flag) || /decrypt/i.test(arg)) throw new Error(`The recipe asks for a refused flag: ${flag}`);
  }
  return args;
}

/**
 * How to install the provider's CLI here: its command for this platform, or the provider's page for it.
 * @param {any} recipe @returns {{ command: string | null, page: string | null }}
 */
export function installOf(recipe, platform = process.platform) {
  const install = recipe.install;
  if (typeof install === 'string') return { command: install, page: null };
  return { command: install?.[platform] ?? null, page: install?.page ?? null };
}

/**
 * Variables no CLI runs with, whatever its recipe says: a colour forced on, which some CLIs print into
 * a pipe even with `NO_COLOR` set, and so into the JSON a read keeps or the address a sign-in prints.
 */
const COLOR_FORCED = ['CLICOLOR_FORCE', 'FORCE_COLOR'];

/**
 * The options every run of the recipe's CLI gets: the data folder, the recipe's variables after colour
 * is switched off, and what the CLI prints as it starts a sign-in of its own.
 * @param {any} recipe @param {string} folder @returns {import('./cli.mjs').RunOptions}
 */
export const runOptions = (recipe, folder) => ({
  cwd: folder,
  clear: [...COLOR_FORCED, ...(recipe.env?.clear ?? [])],
  set: { NO_COLOR: '1', ...recipe.env?.set },
  ...(recipe.signIn?.starts ? { starts: new RegExp(recipe.signIn.starts, 'i') } : {}),
});
