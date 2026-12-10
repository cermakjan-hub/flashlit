// @ts-check
// What the person's yes to a provider's reading covers. A recipe's steps each need a yes, numbered: the
// first, or one a newer version of the recipe added (`yes` on the step, and on the recipe the highest).
// A yes covers the steps of the recipe whose question it answered. A newer recipe's steps wait for one
// more question, in the panel or the chat, and until its answer the readings go without them (ADR 0094).
// The recipe's `more` words each later yes once, for every place: `what` it shares, what Flashlit `can`
// do with it, and what the person `says` to be asked again. A later yes whose reads need a scope the
// CLI's login lacks (`scope`), such as GitHub's `user`, is a choice of its own (`without`): asked in the
// setup's question about connecting the provider (round 11), or later on its own. Its yes starts the
// CLI's own command that adds it, unless the login holds it already (`cli-steps.mjs`). This file keeps
// the answer, and reads and sends nothing.

import * as local from './local.mjs';

/** The number of the recipe's later yes that needs a scope, or 0. @param {any} recipe @returns {number} */
export const scopedYes = (recipe) => Number(Object.entries(recipe.more).find(([, more]) => more.scope)?.[0] ?? 0);

/** How far the yes already given goes: 0 before the first send, 1 for one from before they were numbered. */
export function covered(/** @type {string} */ data, /** @type {string} */ provider) {
  const run = local.state(data).providers[provider];
  return run?.sentAt ? (run.yes ?? 1) : 0;
}

/**
 * The later yes that needs a scope which the person's yes leaves out, or 0: one they said no to, or
 * never chose. Kept as the run's `without`; a run from an earlier version took it only with a yes that
 * went as far, kept as its `yes` or `want`.
 * @param {string} data @param {any} recipe @returns {number}
 */
export function without(data, recipe) {
  const scoped = scopedYes(recipe);
  const run = local.state(data).providers[recipe.id];
  if (!scoped || run?.without === 0) return 0;
  if (run?.without === scoped) return scoped;
  return Math.max(covered(data, recipe.id), run?.want ?? 0) >= scoped ? 0 : scoped;
}

/**
 * The person's answer, as they chose to connect the provider, about a later yes that needs a scope:
 * kept at once. A no is kept as one to it, so it isn't asked again after the send.
 * @param {string} data @param {any} recipe @param {boolean} yes
 */
export const wantMore = (data, recipe, yes) =>
  local.updateRun(data, recipe.id, yes ? { no: 0, without: 0 } : { no: recipe.yes, without: scopedYes(recipe) });

/**
 * What a yes this far shares beyond the recipe's `sends`, a line a later yes it covers, but the one
 * that needs a scope it leaves out (`skip`). @param {any} recipe @param {number} to @param {number} [skip]
 * @returns {string[]}
 */
export const sharedToo = (recipe, to, skip = 0) =>
  Object.entries(recipe.more).flatMap(([yes, { what, can }]) =>
    Number(yes) <= to && Number(yes) !== skip ? [`${what}, so Flashlit can ${can}`] : [],
  );

/**
 * The recipe's steps a yes this far covers, but those of the yes it leaves out (`skip`), each keeping
 * what its `keepMore` adds for each yes it covers, such as the plan GitHub's `/user` gives once the
 * login holds the scope a later yes added.
 * @param {any} recipe @param {number} yes @param {number} [skip] @returns {any[]}
 */
export const stepsCovered = (recipe, yes, skip = 0) =>
  recipe.reads.flatMap((/** @type {any} */ step) => {
    const covers = (/** @type {unknown} */ needs) => Number(needs) <= yes && Number(needs) !== skip;
    if (!covers(step.yes ?? 1)) return [];
    const more = Object.entries(step.keepMore ?? {}).flatMap(([needs, keep]) => (covers(needs) ? [keep] : []));
    return [more.length > 0 ? { ...step, keep: Object.assign({}, step.keep, ...more) } : step];
  });

/**
 * What a newer recipe reads that the yes given doesn't cover, and the question about it, until the
 * person answers; null when there is nothing to ask. A later yes that needs a scope is asked on its
 * own, after the others: `to` is how far this question's yes goes, and `scope` whether it is that one.
 * `again`, when the person asks in words and nothing is unasked: everything left after a no, together,
 * so a no to one never keeps the other out of reach; or a yes that needs a scope, whose approval at the
 * provider may never have come.
 * @param {string} data @param {any} recipe @param {boolean} [again]
 */
export function moreToAsk(data, recipe, again = false) {
  const had = covered(data, recipe.id);
  if (had === 0) return null;
  const scoped = scopedYes(recipe);
  const skip = without(data, recipe);
  const left = (/** @type {number} */ no) =>
    Object.keys(recipe.more)
      .map(Number)
      .filter((yes) => (yes > had || yes === skip) && yes > no);
  const unasked = left(local.state(data).providers[recipe.id]?.no ?? 0);
  let yeses = unasked.some((yes) => yes !== scoped) ? unasked.filter((yes) => yes !== scoped) : unasked;
  if (yeses.length === 0 && again) {
    const all = left(0);
    yeses = all.length > 0 ? all : scoped ? [scoped] : [];
  }
  if (yeses.length === 0) return null;
  const asked = yeses.map((yes) => recipe.more[yes]);
  const can = asked.map((more) => more.can).join('; ');
  const what = asked.map((more) => more.what).join('; ');
  // What a scope the yes adds to the CLI's login lets it do, said before the yes.
  const scopes = asked.flatMap((more) => (more.scope ? [` ${more.scope.allows}`] : [])).join('');
  return {
    can,
    to: Math.max(...yeses),
    scope: yeses.includes(scoped),
    says: String(asked.at(-1)?.says),
    question: `Flashlit can ${can}.${scopes} For that, share with it from now on ${what}?`,
  };
}

/**
 * The person's answer, kept: `yes` reads as far as the question asked goes from now on, and is null,
 * for the reading to go on; `no` asks nothing until the recipe grows, and takes back a scope's yes
 * asked again. `ask` keeps nothing, and asks again after a no, or after a scope's yes.
 * @param {string} data @param {any} recipe @param {string} answer
 */
export function answerMore(data, recipe, answer) {
  if (answer === 'yes') {
    const asked = moreToAsk(data, recipe) ?? moreToAsk(data, recipe, true);
    local.updateRun(data, recipe.id, {
      yes: Math.max(covered(data, recipe.id), asked?.to ?? recipe.yes),
      without: asked?.scope ? 0 : without(data, recipe),
    });
    return null;
  }
  const more = moreToAsk(data, recipe, true);
  if (!more) return { say: 'There is nothing more to ask about.', next: 'read' };
  if (answer === 'ask')
    return { say: 'Nothing more is read before your yes.', next: 'confirm_more', confirm: more.question };
  local.updateRun(data, recipe.id, { no: recipe.yes, ...(more.scope ? { without: scopedYes(recipe) } : {}) });
  return {
    say: `OK, nothing more is read or shared, so Flashlit can't ${more.can}. To change that, say “${more.says}”.`,
    next: 'done',
  };
}
