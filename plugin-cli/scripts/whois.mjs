// @ts-check
// A domain's registrar and the day its fee is due, looked up by this computer at its registry's WHOIS, for
// a domain whose ending has no RDAP that Flashlit's server may ask, such as nase.je (ADR 0102). It is part
// of the person's request: it runs only when a reading is sent, and only once their yes covers the
// provider recipe's `whois`, a yes of its own (`provider.mjs`). The recipe, `whois.json`, names each
// ending's server and the lines kept of its answer; every other line, the registrant's among them, is
// dropped here, and the answer itself never leaves this computer. A domain is asked about once a day at
// most: what was found is kept in the data folder and sent with each reading until then. It asks only
// through `flashlit.mjs`, and sends nothing itself.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { askWhois } from './flashlit.mjs';
import { isObject, readJson, writeJson } from './local.mjs';
import { itemsOf } from './read.mjs';

/** The facts a recipe may keep, as Flashlit's server reads them (`WhoisAnswer`), and no other. */
const FACTS = ['registrar', 'expires', 'due', 'status'];
/** What was asked, and when, in the data folder. */
const ASKED = 'whois-asked.json';
const DAY_MS = 86_400_000;
/** How many questions are out at once, and how long new ones are started for. */
const AT_ONCE = 2;
const START_FOR_MS = 6000;

/** The recipe, checked: every server a host name, every kept fact one Flashlit reads, every line a pattern. */
export function whoisRecipe() {
  return checkWhois(JSON.parse(readFileSync(new URL('./whois.json', import.meta.url), 'utf8')));
}

/**
 * The names a provider's kept reading gives for the lookup, from the reads its recipe's `whois` lists:
 * none before the person's yes reaches that `whois.yes`, nor for a recipe without one.
 * @param {any} recipe @param {{ yes?: number, answers: any[] }} kept @returns {unknown[]}
 */
export const whoisNames = (recipe, kept) =>
  recipe.whois && (kept.yes ?? 1) >= recipe.whois.yes
    ? recipe.whois.reads.flatMap((/** @type {string} */ read) =>
        itemsOf(recipe, { read }, kept.answers).map((/** @type {any} */ item) => item.name),
      )
    : [];

/** @param {any} found */
export function checkWhois(found) {
  for (const server of found.servers) {
    if (!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(server.host)) throw new Error('A WHOIS server is not a host name.');
    for (const [fact, rule] of Object.entries(server.keep)) {
      if (!FACTS.includes(fact)) throw new Error(`The WHOIS recipe keeps "${fact}", which is no fact Flashlit reads.`);
      new RegExp(rule.line);
    }
  }
  return found;
}

/**
 * The registered domain a name is under at one of the recipe's endings, such as `nase.je` for
 * `www.nase.je`, and its server; null for any other name.
 * @param {any} recipe @param {unknown} name
 */
export function whoisDomain(recipe, name) {
  const lower = String(name).toLowerCase().replace(/\.$/, '');
  if (!/^(?=.{4,253}$)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(lower)) return null;
  /** @type {{ server: any, ending: string }[]} */
  const under = recipe.servers.flatMap((/** @type {any} */ server) =>
    server.endings
      .filter((/** @type {string} */ ending) => lower.endsWith(`.${ending}`))
      .map((/** @type {string} */ ending) => ({ server, ending })),
  );
  const found = under.sort((a, b) => b.ending.length - a.ending.length)[0];
  const label =
    found &&
    lower
      .slice(0, -found.ending.length - 1)
      .split('.')
      .at(-1);
  if (!found || !label) return null;
  const domain = `${label}.${found.ending}`;
  const endings = recipe.servers.flatMap((/** @type {any} */ server) => server.endings);
  return endings.includes(domain) ? null : { name: domain, server: found.server };
}

/**
 * What the recipe keeps of a server's answer: the lines under each of its labels that match its pattern,
 * five at most. A label starts a line and ends with a colon, its lines follow it indented, or on its own
 * line after the colon, and a blank line ends it. `found` is false where the server said nobody has the name.
 * @param {any} server @param {string} text
 * @returns {{ found: boolean, kept: Record<string, string[]> }}
 */
export function keptOf(server, text) {
  if (new RegExp(server.notFound).test(text.trim())) return { found: false, kept: {} };
  /** @type {Map<string, string[]>} */
  const under = new Map();
  /** @type {string | null} */
  let label = null;
  const add = (/** @type {string} */ value) => {
    if (label && value !== '') under.set(label, [...(under.get(label) ?? []), value]);
  };
  for (const line of text.replaceAll('\r', '').split('\n')) {
    if (line.trim() === '') label = null;
    else if (/^\s/.test(line)) add(line.trim());
    else {
      const head = /^([^:]{1,60}):(.*)$/.exec(line);
      label = head?.[1] ? head[1].trim().toLowerCase() : null;
      add(head?.[2]?.trim() ?? '');
    }
  }
  /** @type {Record<string, string[]>} */
  const kept = {};
  for (const [fact, rule] of Object.entries(server.keep)) {
    const pattern = new RegExp(rule.line);
    const lines = (under.get(rule.label.toLowerCase()) ?? []).filter(
      (line) => line.length <= 200 && pattern.test(line),
    );
    if (lines.length > 0) kept[fact] = lines.slice(0, 5);
  }
  return { found: true, kept };
}

/**
 * What each of these names' registered domains has in its registry's WHOIS, for the reading's send:
 * asked now where it wasn't asked in the last day, else as found then. A server that doesn't answer in
 * time leaves its domain out until the next day; one not reached within a few seconds waits for the next
 * send. `ask` stands in for the real question in the repo's tests.
 * @param {string} data @param {unknown[]} names
 * @returns {Promise<{ name: string, server: string, askedAt: string, found: boolean, kept: Record<string, string[]> }[]>}
 */
export async function whoisFor(data, names, now = new Date(), ask = askWhois) {
  const recipe = whoisRecipe();
  /** @type {Map<string, any>} */
  const domains = new Map();
  for (const name of names) {
    const found = whoisDomain(recipe, name);
    if (found && domains.size < recipe.most) domains.set(found.name, found.server);
  }
  if (domains.size === 0) return [];
  const path = join(data, ASKED);
  const file = readJson(path);
  /** @type {Record<string, any>} */
  const asked = isObject(file?.asked) ? { ...file.asked } : {};
  const fresh = (/** @type {string} */ name) => Date.parse(asked[name]?.at) > now.getTime() - DAY_MS;
  const due = [...domains].filter(([name]) => !fresh(name));
  const until = Date.now() + START_FOR_MS;
  const next = async () => {
    for (let item = due.shift(); item && Date.now() < until; item = due.shift()) {
      const [name, server] = item;
      const at = now.toISOString();
      try {
        asked[name] = { at, server: server.host, ...keptOf(server, await ask(server.host, name, recipe.timeout)) };
      } catch {
        asked[name] = { at, server: server.host, failed: true };
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, next));
  // Kept two days, so a domain read in another account's reading isn't asked about twice a day.
  for (const [name, each] of Object.entries(asked)) {
    if (!(Date.parse(each?.at) > now.getTime() - 2 * DAY_MS)) delete asked[name];
  }
  writeJson(path, { version: 1, asked });
  return [...domains].flatMap(([name, server]) => {
    const each = asked[name];
    return fresh(name) && each.server === server.host && typeof each.found === 'boolean' && sendable(each.kept)
      ? [{ name, server: each.server, askedAt: each.at, found: each.found, kept: each.kept }]
      : [];
  });
}

/** Whether kept lines, as read back from the data folder, are what Flashlit takes: a stray one would refuse the reading. */
const sendable = (/** @type {unknown} */ kept) =>
  isObject(kept) &&
  Object.entries(kept).every(
    ([fact, lines]) =>
      FACTS.includes(fact) &&
      Array.isArray(lines) &&
      lines.length <= 5 &&
      lines.every((line) => typeof line === 'string' && line.length >= 1 && line.length <= 200),
  );
