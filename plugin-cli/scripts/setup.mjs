// @ts-check
// The setup's steps, as the panel shows them while it runs (ADR 0088): each one done, under way or
// still to come, with a line of what happened; and the scan's answer, with what it found as rows and
// the one question before anything leaves. It keeps them in the panel's file and sends nothing.

import { detect } from './detect.mjs';
import * as local from './local.mjs';
import { list, plain, shown } from './quote.mjs';
import { recipe } from './read.mjs';
import { sharedToo } from './yes.mjs';

/** The provider a line names while it is about one: Vercel, the only one with a recipe today. */
const VERCEL = recipe('vercel');
const PROVIDER = VERCEL.name;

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
 * Looks through the repo here and answers what it found, as rows. It runs no CLI and sends nothing.
 * A service found that connects through a CLI is asked about next, on its own (`connect_cli`, round
 * 5); without one, the one question before anything leaves comes straight away (ADR 0081, ADR 0088).
 * `said` keeps Vercel when the person said the app runs on it.
 * @param {{ data: string, root: string, key: string, connected: boolean, said?: boolean }} options
 */
export function scanAnswer({ data, root, key, connected, said = false }) {
  const report = detect(root);
  const found = report.findings.some((finding) => finding.service === 'vercel');
  const connectable = found || said || Boolean(local.panelFile(data).scanned[key]?.saidVercel);
  // One row a service: where the repo shows it most surely, the file quoted and cut short, and how it
  // joins. A link to the provider's project or a config file says more than a package or a setting.
  const rows = report.findings.map((finding) => {
    const first = [...finding.evidence].sort((a, b) => strength(a.signal) - strength(b.signal))[0];
    return {
      name: plain(finding.name),
      kind: finding.kind,
      file: first ? shown(first.path, 60) : null,
      line: first?.line ?? null,
      joins: finding.service === 'vercel' ? 'cli' : 'card',
    };
  });
  if (!found && connectable) rows.unshift({ name: 'Vercel', kind: 'hosting', file: null, line: null, joins: 'cli' });
  // Vercel is read only once the person chooses to connect it (`usesVercel`), on its own prompt.
  local.updatePanelFile(data, (file) => ({
    ...file,
    scanned: {
      ...file.scanned,
      [key]: {
        usesVercel: false,
        connectable,
        saidVercel: !found && connectable,
        rows,
        at: new Date().toISOString(),
        vercelTokens: [],
      },
    },
  }));
  const names = rows.map((row) => row.name);
  const say = [
    'I scanned this repo on this computer, and sent nothing.',
    connectable
      ? found
        ? 'Vercel can connect through your Vercel CLI, if you want.'
        : 'Vercel, as you said, can connect through your Vercel CLI, if you want.'
      : "Vercel isn't in this repo, so nothing connects from this computer. If this app runs on Vercel, say so.",
  ].join('\n');
  // `joins`: `cli` connects through the provider's CLI here; `card` gets a card of its own.
  if (!connected) return { say, next: 'connect', services: rows };
  step(data, 'scan', 'done', rows.length > 0 ? `Found ${list(names)}` : 'Found no services', {
    rows,
    without: connectable ? [] : ['providers', 'tokens'],
  });
  if (!connectable) return { say, services: rows, ...sendQuestion(data, key) };
  step(data, 'providers', 'now', `Connect ${PROVIDER}? Answer in the chat`);
  return {
    say,
    next: 'connect_cli',
    services: rows,
    preview: foundList(rows),
    // Each service that connects through a CLI, asked about on its own (round 5).
    connectable: [
      {
        id: 'vercel',
        name: PROVIDER,
        ask: `Connect ${PROVIDER} through your ${PROVIDER} CLI? It reads your ${PROVIDER} team on this computer, and nothing is shared before you approve it. If the CLI is signed out, ${PROVIDER}'s sign-in opens in your browser first.`,
      },
    ],
  };
}

/**
 * The one question before anything leaves (ADR 0081): what the scan sends, and the reading of each
 * service the person chose to connect, with the prompt's own preview, drawn the same every time.
 * @param {string} data @param {string} key
 */
export function sendQuestion(data, key) {
  const scanned = local.panelFile(data).scanned[key];
  const usesVercel = Boolean(scanned?.usesVercel);
  const rows =
    /** @type {{ name: string, kind: string, file: string | null, line: number | null, joins: string }[]} */ (
      Array.isArray(scanned?.rows) ? scanned.rows : []
    );
  const names = rows.map((row) => row.name);
  step(data, 'answer', 'now', 'Review what is shared, and answer in the chat');
  const sends = [
    "The repo's scan: its name, Git address and commit, each service above with the file and line that show it, and the names of its settings.",
    ...(usesVercel
      ? [
          `Your Vercel team, read through your Vercel CLI: all of its projects, not only this repo's, ${VERCEL.sends}.`,
          ...sharedToo(VERCEL).map((line) => `And ${line}.`),
        ]
      : []),
  ];
  const which = names.length > 0 ? ` (${list(names)})` : '';
  return {
    next: 'confirm_send',
    confirm: usesVercel
      ? `Share this repo's scan${which} and your Vercel team with Flashlit?`
      : `Share this repo's scan${which} with Flashlit?`,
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
 * The person's answer about connecting a service's CLI: `connect` keeps it in what the send reads, and
 * `skip` leaves it out. Today Vercel is the only one.
 * @param {string} data @param {string} key @param {boolean} chosen
 */
export function chooseCli(data, key, chosen) {
  local.updatePanelFile(data, (file) =>
    file.scanned[key]
      ? { ...file, scanned: { ...file.scanned, [key]: { ...file.scanned[key], usesVercel: chosen } } }
      : file,
  );
  if (chosen) step(data, 'providers', 'now', `Connecting ${PROVIDER} through your ${PROVIDER} CLI`, { without: [] });
  else step(data, 'providers', 'done', `${PROVIDER} was skipped`, { without: ['tokens'] });
}

/**
 * Keeps the Vercel team a question in this repo names, and how far its yes goes (`yes.mjs`). Its yes
 * sends that team's reading and no other: one reading waits on the computer, and another repo may have
 * put its own team's in its place. `setup` is the setup's own question, and `read` the one `read` asks.
 * @param {string} data @param {string} key @param {'setup' | 'read'} question @param {string | null} team
 * @param {number} yes
 */
export const askAbout = (data, key, question, team, yes) =>
  local.updatePanelFile(data, (file) => ({
    ...file,
    asked: { ...file.asked, [key]: { ...file.asked[key], [question]: { team, yes } } },
  }));

/**
 * That team's ID, or null when the question named none, and how far its yes goes: 1 for a question from
 * before yeses were numbered, kept as the team alone.
 * @param {string} data @param {string} key @param {'setup' | 'read'} question
 * @returns {{ team: string | null, yes: number }}
 */
export const askedAbout = (data, key, question) => {
  const asked = local.panelFile(data).asked[key]?.[question] ?? null;
  return local.isObject(asked) ? { team: asked.team ?? null, yes: asked.yes ?? 1 } : { team: asked, yes: 1 };
};

/** How surely a kind of evidence shows a service, surest first. @param {string} signal */
const strength = (signal) => {
  const order = ['linked_id', 'config_file', 'git_remote', 'package', 'env_var'];
  return order.includes(signal) ? order.indexOf(signal) : order.length;
};
