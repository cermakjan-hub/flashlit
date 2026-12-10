// @ts-check
// The setup's steps, as the panel shows them while it runs (ADR 0088): each one done, under way or
// still to come, with a line of what happened; and the scan's answer, with what it found as rows, a
// question about each provider found that connects through its CLI, and the one question before
// anything leaves. It keeps them in the panel's file and sends nothing.

import { join } from 'node:path';

import { detect } from './detect.mjs';
import * as local from './local.mjs';
import { list, plain, shown } from './quote.mjs';
import { untilReadAhead } from './read.mjs';
import { hasRecipe, recipe, recipeIds, words } from './recipe.mjs';
import { CATALOG } from './scan.mjs';
import { covered, sharedToo, without } from './yes.mjs';

/**
 * The steps in the order the person meets them (round 5): each service found that connects through a
 * CLI is asked about on its own, before the one question that sends; `providers` and `tokens` only
 * when there is one to connect.
 */
const STEPS = /** @type {const} */ (['connect', 'scan', 'providers', 'answer', 'send', 'tokens']);
/** @typedef {typeof STEPS[number]} StepId */
/** @typedef {'done' | 'now' | 'failed' | 'next'} StepState */

/** What a step still to come says, in words that hold for every connector. */
const TO_COME = /** @type {Record<StepId, string>} */ ({
  connect: 'Connect Claude to Flashlit',
  scan: 'Scan this repo for the services it uses',
  providers: 'Connect your providers',
  answer: 'Review and approve what is shared',
  send: 'Sync your stack to Flashlit',
  tokens: 'Match API keys to projects',
});
/** A finished setup stays in the panel this long, then the panel shows the organization alone. */
const SHOWN_AFTER_MS = 10 * 60_000;
/**
 * One that stopped half way is let go after this long. While a setup runs, the panel shows its steps
 * alone (round 6), so one the person left goes before long.
 */
const KEPT_MS = 30 * 60_000;

/**
 * Sets one step. Only `start` and `connect` begin a setup, each a new one; any other step changes one
 * under way and leaves the panel alone otherwise. One step is under way at a time, and none is done
 * unless it was: another that wasn't done is forgotten. `without` names the steps this setup won't
 * have; `url` is the page a window opened at, for the panel to offer when it didn't open.
 * @param {string} data @param {StepId} id @param {Exclude<StepState, 'next'>} state @param {string} text
 * @param {{ begin?: boolean, rows?: unknown[], without?: StepId[], url?: string | null }} [extra]
 */
export function step(data, id, state, text, extra = {}) {
  local.updatePanelFile(data, (file) => {
    const running = file.setup && !file.setup.finished && !extra.begin ? file.setup : null;
    if (!running && !extra.begin) return file;
    const steps = done(running);
    steps[id] = { state, text, ...(extra.rows ? { rows: extra.rows } : {}), ...(extra.url ? { url: extra.url } : {}) };
    const without = extra.without ?? running?.without ?? [];
    return { ...file, setup: { at: new Date().toISOString(), without, steps } };
  });
}

/** The steps of a setup that were done. @param {any} setup @returns {Record<string, any>} */
const done = (setup) =>
  Object.fromEntries(
    Object.entries(setup?.steps ?? {}).filter(([, /** @type {any} */ each]) => each?.state === 'done'),
  );

/**
 * The setup is done: the steps that were done, shown a little longer. True when one was under way.
 * @param {string} data
 */
export function finish(data) {
  let ended = false;
  local.updatePanelFile(data, (file) => {
    if (!file.setup || file.setup.finished) return file;
    ended = true;
    return { ...file, setup: { ...file.setup, steps: done(file.setup), finished: new Date().toISOString() } };
  });
  return ended;
}

/** No setup: connecting from the panel, or one cancelled. @param {string} data */
export const clear = (data) => local.updatePanelFile(data, (file) => ({ ...file, setup: null }));

/**
 * The setup as the panel draws it: each step in order, or null when none runs or it is long done. A
 * step passed over is left out, and so is one this setup won't have.
 * @param {Record<string, any>} file the panel's file
 */
export function setupView(file, now = Date.now()) {
  const setup = file.setup;
  if (!setup) return null;
  const since = now - Date.parse(String(setup.finished ?? setup.at));
  if (since > (setup.finished ? SHOWN_AFTER_MS : KEPT_MS)) return null;
  const reached = STEPS.findLastIndex((id) => setup.steps?.[id]);
  const ahead = (/** @type {StepId} */ id) =>
    !setup.finished && STEPS.indexOf(id) > reached && !setup.without?.includes(id);
  return {
    started: true,
    finished: Boolean(setup.finished),
    steps: STEPS.filter((id) => setup.steps?.[id] || ahead(id)).map((id) => {
      const kept = setup.steps?.[id];
      return {
        id,
        state: kept?.state ?? 'next',
        text: String(kept?.text ?? TO_COME[id]),
        ...(Array.isArray(kept?.rows) && !setup.finished ? { rows: kept.rows } : {}),
        ...(kept?.state === 'now' && typeof kept.url === 'string' ? { url: kept.url } : {}),
      };
    }),
  };
}

/**
 * The setup's steps before it starts, every one still to come: what the panel shows on a computer
 * not yet connected, so the steps the chat will take are there from the install (round 6).
 */
export const toCome = () => ({
  started: false,
  finished: false,
  steps: STEPS.map((id) => ({ id, state: /** @type {StepState} */ ('next'), text: TO_COME[id] })),
});

/**
 * The question about connecting one provider through its CLI, asked on its own (round 5), and its
 * `options`, each with the command its answer runs. One whose reading shows other services says why
 * to connect it (`connectOrder.why`), and that this repo's files name no host, when they don't; one
 * with a later yes that needs a scope its CLI's login may lack asks about that scope in the same
 * question, with the reason, so a sign-in asks for it at once (round 11).
 * @param {string} data @param {any} found the provider's recipe @param {any[]} rows what the scan found
 */
const connectAsk = (data, found, rows) => {
  const { name } = found;
  const id = String(found.id);
  const [needs, more] = Object.entries(found.more ?? {}).find(([, each]) => each.scope) ?? [];
  // Not asked once the yes covers it, nor after a no, as in the panel (`moreToAsk`): the person asks
  // for it in words.
  const has = covered(data, id) >= Number(needs) && without(data, found) !== Number(needs);
  const scoped = more && !has && (local.state(data).providers[id]?.no ?? 0) < Number(needs) ? more : null;
  const signIn = found.signIn?.terminal
    ? // Round 9: the person was away, on Remote Control, and could type nothing into a terminal.
      'If the CLI is signed out, it signs in in a terminal on this computer, so only while you are at it.'
    : found.signIn?.device
      ? // Round 11: gh started without a terminal opens no browser; it gives a code to enter.
        `If the CLI is signed out${scoped ? ' or lacks the scope' : ''}, you approve that at ${String(found.signIn.host)}, with a code I give you here.`
      : `If the CLI is signed out, ${name}'s sign-in opens in your browser first.`;
  const host = rows.some((row) => row.kind === 'hosting') ? '' : ": this repo's files name none";
  const why = found.connectOrder?.why ? ` ${String(found.connectOrder.why)}${host}.` : '';
  const scope = scoped
    ? ` Add ${String(found.cli)}'s ${String(scoped.scope.name)} scope too? ${String(scoped.scope.why)}.`
    : '';
  const run = (/** @type {string} */ answer) => `status . --${answer} ${id}`;
  return {
    id,
    name: String(name),
    ask: `Connect ${name} through your ${name} CLI?${why} It reads your ${name} ${words(found).account} on this computer, and nothing is shared before you approve it.${scope} ${signIn}`,
    options: [
      ...(scoped
        ? [
            {
              label: `Connect with ${String(scoped.option)}`,
              description: scoped.scope.allows,
              run: `${run('connect')} --more yes`,
            },
            { label: `Connect without ${String(scoped.option)}`, run: `${run('connect')} --more no` },
          ]
        : [{ label: `Connect ${name}`, run: run('connect') }]),
      { label: 'Skip', run: run('skip') },
    ],
  };
};

/** The providers this repo's scan found, or the person named, that the person chose to connect. @param {any} scanned */
export const chosen = (scanned) =>
  /** @type {string[]} */ (scanned?.connectable ?? []).filter((/** @type {string} */ id) => scanned.connect?.[id]);

/**
 * Providers in the order the setup asks about them (ADR 0101, "Connection order"): first each whose
 * reading shows other services, by its recipe's `connectOrder.rank`, so what it shows is asked about
 * after it; then the rest. Ties keep the scan's order.
 * @param {string[]} ids
 */
export const inConnectOrder = (ids) => {
  const rank = (/** @type {string} */ id) => Number(recipe(id).connectOrder?.rank ?? Number.MAX_SAFE_INTEGER);
  return [...ids].sort((a, b) => rank(a) - rank(b));
};

/**
 * How long the answer after connecting a provider whose reading shows others waits for the first part
 * of that reading, which reads the repo here: GitHub's took 2.4 seconds on the owner's account (GH-09).
 */
const SHOWN_WITHIN_MS = 20_000;

/**
 * Once the person connects a provider whose reading shows other services (`connectOrder`), waits for
 * the first part of its reading, started ahead, so the next question asks about what it shows of this
 * repo too (`offerSeen`): at most `ms`. Answers a line saying so when it isn't in by then, or nothing.
 * @param {string} data @param {string} id
 */
export async function untilShown(data, id, ms = SHOWN_WITHIN_MS) {
  const found = recipe(id);
  if (!found.connectOrder || (await untilReadAhead(data, id, ms))) return '';
  return `${String(found.name)} is still reading this repo, so this question doesn't wait for what it shows.`;
}

/**
 * That none of the providers with a recipe is in the repo, worded for one, two or more of them.
 * @param {string[]} names
 */
export function noneHere(names) {
  const why = 'so nothing connects from this computer.';
  if (names.length === 1) {
    return `${String(names[0])} isn't in this repo, ${why} If this app runs on ${String(names[0])}, say so.`;
  }
  if (names.length === 2) {
    return `Neither ${String(names[0])} nor ${String(names[1])} is in this repo, ${why} If this app runs on either, say so.`;
  }
  const most = names.slice(0, -1).join(', ');
  return `None of ${most} or ${String(names.at(-1))} is in this repo, ${why} If this app runs on one of them, say so.`;
}

/**
 * Looks through the repo here and answers what it found, as rows. It runs no CLI and sends nothing.
 * Each service found that connects through a CLI, one with a recipe, is asked about next, on its own
 * (`connect_cli`, round 5); without one, the one question before anything leaves comes straight away
 * (ADR 0081, ADR 0088). `said` names the providers the person said the app runs on.
 * @param {{ data: string, root: string, key: string, connected: boolean, said?: string[] }} options
 */
export function scanAnswer({ data, root, key, connected, said = [] }) {
  const report = detect(root);
  const found = [
    ...new Set(report.findings.flatMap((finding) => (hasRecipe(finding.service) ? [finding.service] : []))),
  ];
  const before = /** @type {string[]} */ (local.panelFile(data).scanned[key]?.said ?? []);
  const told = [...new Set([...said, ...before])].filter((id) => hasRecipe(id) && !found.includes(id));
  // One row a service: where the repo shows it most surely, the file quoted and cut short, and how it
  // joins. A link to the provider's project or a config file says more than a package or a setting.
  const rows = [
    ...told.map((id) => ({
      name: plain(recipe(id).name),
      kind: String(CATALOG.find((/** @type {any} */ rule) => rule.id === id)?.kind ?? 'service'),
      file: null,
      line: null,
      joins: 'cli',
      provider: id,
    })),
    ...report.findings.map((finding) => {
      const first = [...finding.evidence].sort((a, b) => strength(a.signal) - strength(b.signal))[0];
      return {
        name: plain(finding.name),
        kind: finding.kind,
        file: first ? shown(first.path, 60) : null,
        line: first?.line ?? null,
        joins: hasRecipe(finding.service) ? 'cli' : 'card',
        ...(hasRecipe(finding.service) ? { provider: finding.service } : {}),
      };
    }),
  ];
  const connectable = [...told, ...found];
  // A provider is read only once the person chooses to connect it (`connect`), on its own prompt.
  local.updatePanelFile(data, (file) => ({
    ...file,
    scanned: { ...file.scanned, [key]: { connectable, said: told, connect: {}, rows, at: new Date().toISOString() } },
  }));
  const names = rows.map((row) => row.name);
  const each = inConnectOrder(connectable).map((id) => {
    const { name } = recipe(id);
    return `${name}${told.includes(id) ? ', as you said,' : ''} can connect through your ${name} CLI, if you want.`;
  });
  const none = noneHere(recipeIds().map((id) => String(recipe(id).name)));
  // A host whose Git integration deploys the repo leaves no trace in it (ADR 0097, G6): said, not asked.
  const github = connectable.includes('github') ? "; GitHub's reading may show it too" : '';
  const noHost = rows.some((row) => row.kind === 'hosting')
    ? []
    : [`No host is in this repo. If this app runs on one, such as Vercel, say so${github}.`];
  const say = [
    'I scanned this repo on this computer, and sent nothing.',
    ...(each.length > 0 ? [...each, ...noHost] : [none]),
  ].join('\n');
  // `joins`: `cli` connects through the provider's CLI here; `card` gets a card of its own.
  if (!connected) return { say, next: 'connect', services: rows };
  step(data, 'scan', 'done', rows.length > 0 ? `Found ${list(names)}` : 'Found no services', {
    rows,
    without: connectable.length > 0 ? [] : ['providers', 'tokens'],
  });
  return { say, services: rows, ...nextQuestion(data, key) };
}

/** How GitHub showed a provider, said of it by name. */
const SHOWN = {
  deploys: (/** @type {string} */ name) => `GitHub shows ${name} deploying this repo`,
  checks: (/** @type {string} */ name) => `GitHub shows ${name}'s app checking this repo's commits`,
  homepage: (/** @type {string} */ name) => `This repo's homepage on GitHub is on ${name}`,
  secret: (/** @type {string} */ name) => `This repo has an Actions secret named for ${name} on GitHub`,
};

/** @param {unknown} value @returns {any[]} */
const listOf = (value) => (Array.isArray(value) ? value : []);

/**
 * The providers GitHub's reading kept here shows of the repo at `remote`, such as
 * `github.com/acme/shop`, each with how it showed it first, by the catalog's `github` blocks and env
 * names (ADR 0101): the app that made its deployments or posted a status on its latest commit, an
 * address its newest deployment or a status is at, an app that checked that commit, its homepage, or an
 * Actions secret's name. A tool the team works with counts by none of them. Flashlit's server finds the
 * same when it files the scan.
 * @param {string} data @param {string | null} remote @returns {Map<string, keyof typeof SHOWN>}
 */
export function githubShows(data, remote) {
  const full = String(remote)
    .toLowerCase()
    .replace(/^github\.com\//, '');
  const kept = local.readJson(join(data, local.readingFiles('github').kept));
  const answers = listOf(kept?.answers);
  /** This repo's answers whose path ends so. @param {RegExp} end */
  const bodies = (end) =>
    answers.flatMap((answer) => {
      const path = String(answer.args?.[1]).toLowerCase().split('?')[0] ?? '';
      return answer.status === 200 && path.startsWith(`/repos/${full}/`) && end.test(path) ? [answer.body ?? {}] : [];
    });
  /** @type {any[]} */
  const counted = CATALOG.filter((/** @type {any} */ rule) => rule.id !== 'github' && !rule.github?.devTool);
  const app = (/** @type {unknown} */ login) => {
    const slug = String(login ?? '')
      .toLowerCase()
      .replace(/\[bot\]$/, '');
    return counted.find((rule) =>
      listOf(rule.github?.apps).some((each) =>
        each.endsWith('*') ? slug.startsWith(each.slice(0, -1)) : slug === each,
      ),
    );
  };
  const bot = (/** @type {unknown} */ login) => (String(login).endsWith('[bot]') ? app(login) : undefined);
  const at = (/** @type {unknown} */ text) => {
    const host = typeof text === 'string' && URL.canParse(text) ? new URL(text).hostname.toLowerCase() : '';
    return counted.find(
      (rule) => host && listOf(rule.github?.domains).some((domain) => host === domain || host.endsWith(`.${domain}`)),
    );
  };
  const named = (/** @type {unknown} */ name) =>
    counted.find(
      (rule) =>
        listOf(rule.envNames).includes(name) || listOf(rule.envPrefixes).some((each) => String(name).startsWith(each)),
    );
  /** @type {Map<string, keyof typeof SHOWN>} */
  const shows = new Map();
  const add = (/** @type {any} */ rule, /** @type {keyof typeof SHOWN} */ how) => {
    if (rule && !shows.has(rule.id)) shows.set(rule.id, how);
  };
  for (const body of bodies(/\/deployments$/))
    for (const each of listOf(body.deployments))
      add(bot(each.creator?.login) ?? app(each.performed_via_github_app?.slug), 'deploys');
  for (const body of bodies(/\/status$/))
    for (const each of listOf(body.statuses)) add(bot(each.creator?.login) ?? at(each.target_url), 'deploys');
  for (const body of bodies(/\/deployments\/\d+\/statuses$/))
    for (const each of listOf(body.statuses).slice(0, 1)) add(at(each.environment_url) ?? at(each.log_url), 'deploys');
  // An app's suite with no check run is GitHub's place for one, made on every push: not a trace.
  for (const body of bodies(/\/check-suites$/))
    for (const each of listOf(body.check_suites))
      if (each.latest_check_runs_count !== 0) add(app(each.app?.slug), 'checks');
  const own = answers
    .flatMap((answer) => listOf(answer.body?.repositories))
    .find((item) => `${item.owner?.login}/${item.name}`.toLowerCase() === full);
  if (own?.fork === false) add(at(own.homepage), 'homepage');
  for (const body of bodies(/\/actions\/secrets$/))
    for (const each of listOf(body.secrets)) add(named(each.name), 'secret');
  return shows;
}

/**
 * Asks about each provider GitHub's reading kept here shows of the repo, that has a recipe and isn't
 * asked about yet, as if the person had said the app runs on it: Vercel's Git integration, say, deploys
 * a repo that holds no trace of it. It waits for nothing: connecting GitHub, asked about first, waits
 * for the part of its reading this needs (`untilShown`). Answers the lines saying so, or nothing.
 * @param {string} data @param {string} key @param {string | null} remote
 */
export function offerSeen(data, key, remote) {
  const scanned = local.panelFile(data).scanned[key];
  const added = [...githubShows(data, remote)].filter(([id]) => hasRecipe(id) && !scanned?.connectable?.includes(id));
  if (!scanned || added.length === 0) return '';
  const rows = added.map(([id]) => ({
    name: plain(recipe(id).name),
    kind: String(CATALOG.find((/** @type {any} */ rule) => rule.id === id)?.kind ?? 'service'),
    file: 'seen on GitHub',
    line: null,
    joins: 'cli',
    provider: id,
  }));
  const ids = added.map(([id]) => id);
  local.updatePanelFile(data, (file) => ({
    ...file,
    scanned: {
      ...file.scanned,
      [key]: { ...scanned, connectable: [...scanned.connectable, ...ids], rows: [...rows, ...scanned.rows] },
    },
  }));
  return added
    .map(([id, how]) => `${SHOWN[how](String(recipe(id).name))}, so it can connect too, if you want.`)
    .join('\n');
}

/**
 * What the setup asks next: about each provider found that the person hasn't answered about yet, on
 * its own and in the order to connect them, or, once they all are, the one question before anything
 * leaves. One whose reading shows other services, as GitHub's does, is asked about alone and first, so
 * the next question can ask about what it showed too.
 * @param {string} data @param {string} key
 */
export function nextQuestion(data, key) {
  const scanned = local.panelFile(data).scanned[key];
  const open = inConnectOrder(
    /** @type {string[]} */ (scanned?.connectable ?? []).filter(
      (/** @type {string} */ id) => scanned.connect?.[id] === undefined,
    ),
  );
  if (open.length === 0) return sendQuestion(data, key);
  const asked = recipe(String(open[0])).connectOrder ? open.slice(0, 1) : open;
  const names = asked.map((id) => recipe(id).name);
  const then = open.slice(asked.length).map((id) => recipe(id).name);
  step(
    data,
    'providers',
    'now',
    `Connect ${list(names)}${then.length > 0 ? ` first, then ${list(then)}` : ''}? Answer in the chat`,
  );
  const rows = Array.isArray(scanned?.rows) ? scanned.rows : [];
  return {
    next: 'connect_cli',
    preview: foundList(rows),
    // Each service that connects through a CLI, asked about on its own (round 5).
    connectable: asked.map((id) => connectAsk(data, recipe(id), rows)),
  };
}

/**
 * The one question before anything leaves (ADR 0081): what the scan sends, and the reading of each
 * service the person chose to connect, with the prompt's own preview, drawn the same every time.
 * @param {string} data @param {string} key
 */
export function sendQuestion(data, key) {
  const scanned = local.panelFile(data).scanned[key];
  const reads = chosen(scanned).map(recipe);
  const rows =
    /** @type {{ name: string, kind: string, file: string | null, line: number | null, joins: string }[]} */ (
      Array.isArray(scanned?.rows) ? scanned.rows : []
    );
  const names = rows.map((row) => row.name);
  step(data, 'answer', 'now', 'Review what is shared, and answer in the chat');
  const sends = [
    "The repo's scan: its name, Git address and commit, each service above with the file and line that show it, and the names of its settings.",
    ...reads.flatMap((each) => {
      const { account, resources } = words(each);
      return [
        `Your ${each.name} ${account}, read through your ${each.name} CLI: all of its ${resources}, not only this repo's, ${each.sends}.`,
        ...sharedToo(each, each.yes, without(data, each)).map((line) => `And ${line}.`),
      ];
    }),
  ];
  const which = names.length > 0 ? ` (${list(names)})` : '';
  const accounts = reads.map((each) => `your ${each.name} ${words(each).account}`);
  return {
    next: 'confirm_send',
    confirm: `Share this repo's scan${which}${accounts.length > 0 ? ` and ${list(accounts)}` : ''} with Flashlit?`,
    sends,
    preview: [foundList(rows), '', '**What is shared, on your yes:**', ...sends.map((line) => `- ${line}`)].join('\n'),
  };
}

/**
 * What the scan found, a line a service, for a prompt's narrow preview: the one place a person reads it,
 * as what a session says between two runs often isn't shown (round 8).
 * @param {{ name: string, kind: string, file: string | null, line: number | null }[]} rows
 */
const foundList = (rows) =>
  [
    '**Found in this repo**',
    ...rows.map((row) => {
      const where = row.file ? `${plain(row.file, 60)}${row.line ? `:${String(row.line)}` : ''}` : 'as you said';
      return `- ${row.name} · ${row.kind} · ${where}`;
    }),
    ...(rows.length === 0 ? ['No services'] : []),
  ].join('\n');

/**
 * The person's answer about connecting a provider's CLI: `connect` keeps it in what the send reads, and
 * `skip` leaves it out.
 * @param {string} data @param {string} key @param {string} id @param {boolean} connect
 */
export function chooseCli(data, key, id, connect) {
  local.updatePanelFile(data, (file) => {
    const scanned = file.scanned[key];
    if (!scanned) return file;
    const connectable = scanned.connectable?.includes(id) ? scanned.connectable : [...(scanned.connectable ?? []), id];
    const changed = { ...scanned, connectable, connect: { ...scanned.connect, [id]: connect } };
    return { ...file, scanned: { ...file.scanned, [key]: changed } };
  });
  const { name } = recipe(id);
  const any = chosen(local.panelFile(data).scanned[key]).length > 0;
  if (connect) step(data, 'providers', 'now', `Connecting ${name} through your ${name} CLI`, { without: [] });
  else step(data, 'providers', 'done', `${name} was skipped`, { without: any ? [] : ['tokens'] });
}

/**
 * Keeps the provider's account a question in this repo names, and how far its yes goes (`yes.mjs`). Its
 * yes sends that account's reading and no other: one reading of a provider waits on the computer, and
 * another repo may have put its own account's in its place. `setup` is the setup's own question, and
 * `read` the one `read` asks.
 * @param {string} data @param {string} key @param {'setup' | 'read'} question @param {string} id
 * @param {string | null} account @param {number} yes
 */
export const askAbout = (data, key, question, id, account, yes) =>
  local.updatePanelFile(data, (file) => ({
    ...file,
    asked: {
      ...file.asked,
      [key]: { ...file.asked[key], [question]: { ...file.asked[key]?.[question], [id]: { account, yes } } },
    },
  }));

/**
 * That account's ID, or null when the question named none, and how far its yes goes.
 * @param {string} data @param {string} key @param {'setup' | 'read'} question @param {string} id
 * @returns {{ account: string | null, yes: number }}
 */
export const askedAbout = (data, key, question, id) => {
  const asked = local.panelFile(data).asked[key]?.[question]?.[id];
  return local.isObject(asked) ? { account: asked.account ?? null, yes: asked.yes ?? 1 } : { account: null, yes: 1 };
};

/** How surely a kind of evidence shows a service, surest first. @param {string} signal */
const strength = (signal) => {
  const order = ['linked_id', 'config_file', 'git_remote', 'package', 'env_var'];
  return order.includes(signal) ? order.indexOf(signal) : order.length;
};
