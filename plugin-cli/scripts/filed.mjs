// @ts-check
// What Flashlit filed of a repo, kept on this computer for the panel and the setup's last questions:
// its project, each provider's resources in it, and the ones the person picks among when none matched
// by the repo's Git address. It keeps Flashlit's answers to a scan and to a pick (`flashlit.mjs`), and
// reads and sends nothing.

import * as local from './local.mjs';
import { filedRepo } from './panel-data.mjs';
import { list, plain, shown } from './quote.mjs';
import { hasRecipe, recipe, words } from './recipe.mjs';

/** The provider a Flashlit before 0.11 answers about: it read Vercel alone. */
const BEFORE = 'vercel';

/** @typedef {{ provider: string, externalId: string, name: string }} Resource */

/** A Flashlit before 0.11's resources, of Vercel alone. @param {unknown} old @returns {Resource[]} */
const vercels = (old) => (Array.isArray(old) ? old.map((each) => ({ provider: BEFORE, ...each })) : []);

/**
 * Flashlit's answer to a scan, kept: the repo's project, each provider's resources it matched, and, for
 * each provider read for this repo that matched none, the ones to pick from. Answers what it says of
 * the matches.
 * @param {string} data @param {string} key the repo's key (`panel-data.mjs`)
 * @param {{ repo: { remote: string | null }, findings: { service: string, name: string }[] }} report the scan
 * @param {any} filed Flashlit's answer @param {string[]} reads the providers read for this repo
 */
export function keepScan(data, key, report, filed, reads) {
  /** @type {Resource[]} */
  const linked = filed.linked ?? vercels(filed.vercel);
  /** @type {Resource[]} */
  const offered = filed.picks ?? vercels(filed.pick);
  const ids = (/** @type {string} */ id) =>
    linked.filter((each) => each.provider === id).map((each) => String(each.externalId));
  const linkedTo = [...new Set(linked.map((each) => each.provider))];
  const picks = Object.fromEntries(
    reads.flatMap((id) => {
      const own = offered.filter((each) => each.provider === id);
      return ids(id).length === 0 && own.length > 0
        ? [[id, own.map((each) => ({ externalId: String(each.externalId), name: String(each.name) }))]]
        : [];
    }),
  );
  local.updatePanelFile(data, (file) => ({
    ...file,
    repos: {
      ...file.repos,
      [key]: {
        remote: report.repo.remote,
        project: { name: filed.project.name, url: filed.project.url },
        linked: Object.fromEntries(linkedTo.map((id) => [id, ids(id)])),
        picks,
        // The services found that no recipe reads, for the panel's row of each.
        unread: report.findings.filter((finding) => !hasRecipe(finding.service)).map((finding) => finding.name),
      },
    },
  }));
  for (const id of linkedTo) local.markFiled(data, id, ids(id), filed.project);
  return linkedTo
    .filter(hasRecipe)
    .map((id) => {
      const own = linked.filter((each) => each.provider === id).map((each) => shown(each.name));
      return ` Matched to your ${String(recipe(id).name)} ${words(recipe(id)).resource} ${list(own)} by its Git address.`;
    })
    .join('');
}

/**
 * Flashlit's answer to the person's pick, kept: the resource joins the repo's linked ones.
 * @param {string} data @param {string} key @param {any} filed the repo as kept @param {string} id the provider
 * @param {{ linked: { externalId: unknown }, project: { name: string, url: string } }} answer
 */
export function keepLink(data, key, filed, id, answer) {
  const externalId = String(answer.linked.externalId);
  local.updatePanelFile(data, (file) => {
    const repo = file.repos[key] ?? filed;
    const own = [...new Set([...(repo.linked?.[id] ?? []), externalId])];
    return { ...file, repos: { ...file.repos, [key]: { ...repo, linked: { ...repo.linked, [id]: own } } } };
  });
  local.markFiled(data, id, [externalId], answer.project);
}

/**
 * The next pick of the repo's resource at a provider read for it that matched none, and that the person
 * didn't say it has none at; null when none is left. `step` is the panel's line while it waits.
 * @param {string} data @param {{ root: string, remote: string | null }} place
 */
export function pickQuestion(data, place) {
  const filed = filedRepo(local.panelFile(data), place);
  const open = Object.keys(filed?.picks ?? {}).find(
    (id) =>
      hasRecipe(id) &&
      filed.picks[id].length > 0 &&
      !(filed.linked?.[id]?.length > 0) &&
      !local.noneAt(data, String(filed.remote), id),
  );
  if (!open) return null;
  const found = recipe(open);
  const name = String(found.name);
  const { resource, resources } = words(found);
  return {
    step: `Synced. Which ${name} ${resource} is this app? Answer in the chat`,
    say: `No ${name} ${resource} matched this repo by its Git address.`,
    ask: {
      provider: open,
      pick: filed.picks[open].map((/** @type {any} */ each) => ({
        externalId: each.externalId,
        name: plain(each.name),
      })),
      question: `Which of these ${name} ${resources} is this app?`,
    },
  };
}
