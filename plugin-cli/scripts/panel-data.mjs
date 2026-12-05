// @ts-check
// What the panel shows, worked out from what this computer keeps (`local.mjs`): the status with its
// one action, and the Vercel team with each project's keys. Where each token belongs is `keys.mjs`.
// It reads nothing else and sends nothing.

import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { because, keyLines } from './keys.mjs';
import * as local from './local.mjs';
import { ACTING, STALE_DAYS, urgent } from './problems.mjs';
import { hasRecipe, recipe, recipeIds } from './recipe.mjs';
import { gitOf } from './scan.mjs';
import { setupView, toCome } from './setup.mjs';
import { moreToAsk } from './yes.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The repo a folder is in: the nearest folder up holding `.git`, and its origin. @param {string} folder */
export function repoAt(folder) {
  const start = resolve(folder);
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return { root: dir, remote: gitOf(dir).remote };
    if (dirname(dir) === dir) return { root: start, remote: null };
  }
}

/** The key a repo is kept under: its remote, so its clones and worktrees share one. @param {{ root: string, remote: string | null }} place */
export const repoKey = (place) => place.remote ?? place.root;

/** The repo filed from here, by key or by remote. @param {Record<string, any>} file @param {{ root: string, remote: string | null }} place */
export function filedRepo(file, place) {
  return (
    file.repos[repoKey(place)] ??
    (place.remote ? (Object.values(file.repos).find((repo) => repo?.remote === place.remote) ?? null) : null)
  );
}

/** Each status, the one the person acts on first first; a quiet failure just before what is connected. */
const FIRST = ['not_connected', 'signed_out', 'failed', 'no_cli', 'waiting', 'not_read', 'quiet', 'connected'];

/**
 * The providers the panel speaks of: each read, kept or chosen on this computer, else the ones this
 * repo's scan found, else Vercel, which a computer that read none yet is told about.
 * @param {Record<string, any>} file @param {string} data @param {{ root: string, remote: string | null }} place
 */
function inUse(file, data, place) {
  const ids = recipeIds();
  const runs = local.state(data).providers;
  const chosen = (/** @type {string} */ id) => Object.values(file.scanned).some((scan) => scan?.connect?.[id]);
  const kept = (/** @type {string} */ id) => existsSync(join(data, local.readingFiles(id).kept));
  const used = ids.filter((id) => runs[id]?.sentAt || file.rounds[id] || kept(id) || chosen(id));
  if (used.length > 0) return used;
  const found = /** @type {unknown[]} */ (file.scanned[repoKey(place)]?.connectable ?? []).filter(hasRecipe);
  return found.length > 0 ? found : ['vercel'];
}

/**
 * What the panel shows of this computer: its status, the setup, the repo it stands in, the Vercel team
 * and the dashboard's last view. `clis`: whether each recipe's CLI is on this computer, by its ID.
 * The status is of the provider the person acts on first, with the names of every one it speaks of.
 * @param {{ data: string, organization: { name?: string | null } | null, clis: Record<string, boolean>,
 *   place: { root: string, remote: string | null } }} here
 */
export function panelAnswer({ data, organization, clis, place }) {
  const file = local.panelFile(data);
  const summary = file.summaries.vercel ?? null;
  const filed = filedRepo(file, place);
  const runs = local.state(data).providers;
  const statuses = inUse(file, data, place).map((id) => {
    const found = recipe(id);
    const name = String(found.name);
    const status = panelStatus({
      connected: organization !== null,
      hasCli: clis[id] ?? false,
      last: file.rounds[id],
      summary: file.summaries[id] ?? null,
      waiting: existsSync(join(data, local.readingFiles(id).kept)),
      sentAt: runs[id]?.sentAt ?? null,
      more: moreToAsk(data, found)?.question ?? null,
      name,
    });
    return { ...status, provider: id, name };
  });
  const rank = (/** @type {{ state: string, quiet?: boolean }} */ status) =>
    FIRST.indexOf(status.quiet ? 'quiet' : status.state);
  const [first] = [...statuses].sort((a, b) => rank(a) - rank(b));
  return {
    status: { ...first, names: statuses.map((each) => each.name) },
    // The providers Flashlit connects from this computer, each with a recipe in `scripts/connectors`,
    // and the account of each it last sent.
    connects: recipeIds().map((id) => ({ id, name: String(recipe(id).name) })),
    accounts: Object.fromEntries(
      recipeIds().flatMap((id) => (file.answers[id]?.account ? [[id, String(file.answers[id].account)]] : [])),
    ),
    organization: organization?.name ?? null,
    // The setup's steps while it runs, and a little after (ADR 0088, `setup.mjs`); on a computer not
    // yet connected, the steps the chat will take (round 6).
    setup: setupView(file) ?? (organization ? null : toCome()),
    repo: {
      name: place.remote?.split('/').at(-1) ?? place.root.split(/[\\/]/).at(-1),
      remote: place.remote,
      filed: filed ? { project: filed.project, unread: filed.unread } : null,
      skipped: Boolean(file.skipped[repoKey(place)]),
    },
    team: summary
      ? {
          ...teamView(summary, file.answers.vercel, filed, place.remote),
          // Where each token belongs, with Flashlit's proposal and why (ADR 0084); null before a
          // reading from a Flashlit that keeps it.
          homes:
            keyLines(summary, file.answers.vercel)?.tokens.map(({ line, proposal, ...token }) => ({
              ...token,
              proposal: proposal && { home: proposal.home, because: because(proposal.reason) },
            })) ?? null,
        }
      : null,
    view: file.view,
  };
}

/**
 * The panel's status and its one action, in the order a person meets them. `waiting`: a reading
 * is kept here for the person's first yes. `sentAt`: when the last reading arrived. `more`: what this
 * version asks to share beyond the yes already given (`yes.mjs`).
 *
 * A reading that failed is a warning when the person can act on it, or nothing has arrived for
 * `STALE_DAYS`; otherwise it is `quiet`, a line under the data, since the next reading tries again
 * (ADR 0083). A round from before classes counts as Flashlit's. `name`: the provider's, as its recipe
 * gives it.
 * @param {{ connected: boolean, hasCli: boolean, last: any, summary: any, waiting?: boolean,
 *   sentAt?: string | null, more?: string | null, now?: number, name?: string }} input
 */
export function panelStatus({
  connected,
  hasCli,
  last,
  summary,
  waiting = false,
  sentAt = null,
  more = null,
  now = Date.now(),
  name = 'Vercel',
}) {
  const readAt = summary?.readAt ?? null;
  if (!connected)
    return { state: 'not_connected', action: 'connect', text: "Claude isn't connected to Flashlit", readAt };
  if (!hasCli) return { state: 'no_cli', action: 'set_up', text: `No ${name} CLI on this computer`, readAt };
  if (last?.signedOut)
    return { state: 'signed_out', action: 'sign_in', text: `Your ${name} CLI is signed out`, readAt };
  if (last && last.outcome !== 'sent') {
    const message = String(last.message);
    const problem = { class: typeof last.class === 'string' ? last.class : 'on_us' };
    if (problem.class === 'connect') return { state: 'not_connected', action: 'connect', text: message, readAt };
    if (!urgent(problem, sentAt, now))
      return { state: 'failed', action: 'refresh', text: message, quiet: true, readAt };
    const days = sentAt ? Math.floor((now - Date.parse(sentAt)) / DAY_MS) : 0;
    return {
      state: 'failed',
      action: 'refresh',
      text:
        ACTING.includes(problem.class) || days < STALE_DAYS
          ? `The last reading didn't arrive: ${message}`
          : `No reading has arrived for ${String(days)} days. ${message}`,
      readAt,
    };
  }
  if (summary) return { state: 'connected', action: 'refresh', text: `${name} connected`, readAt, more };
  return waiting
    ? {
        state: 'waiting',
        action: 'refresh',
        text: `${name} is read here, and shared with Flashlit once you approve it in the chat`,
        readAt,
      }
    : { state: 'not_read', action: 'refresh', text: `${name} not read yet`, readAt };
}

/**
 * The team, each project with its Flashlit project and keys, and the tokens no project uses. The
 * repo's own projects come first.
 * @param {any} summary @param {any} answer @param {any} repo @param {string | null} remote
 */
export function teamView(summary, answer, repo, remote) {
  const known = new Map(
    (answer?.account === summary.account.id ? answer.resources : []).map((/** @type {any} */ resource) => [
      resource.externalId,
      resource,
    ]),
  );
  const filed = new Set(repo?.linked?.vercel ?? []);
  const projects = summary.projects.map((/** @type {any} */ project) => {
    const resource = known.get(project.id);
    const flashlit = resource?.project ?? null;
    const thisRepo =
      filed.has(project.id) ||
      (repo !== null && flashlit !== null && flashlit.url === repo.project.url) ||
      (remote !== null && project.repo === remote);
    return { ...project, flashlit, keys: resource?.keys ?? [], thisRepo };
  });
  projects.sort(
    (/** @type {any} */ a, /** @type {any} */ b) =>
      Number(b.thisRepo) - Number(a.thisRepo) || a.name.localeCompare(b.name),
  );
  return {
    account: { id: summary.account.id, name: summary.account.name },
    readAt: summary.readAt,
    plan: summary.plan,
    cost: summary.cost,
    tokens: summary.tokens,
    projects,
  };
}
