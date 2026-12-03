// @ts-check
// What the person's yes to a provider's reading covers. A recipe's steps each need a yes, numbered: the
// first, or one a newer version of the recipe added (`yes` on the step, and on the recipe the highest).
// A yes covers the steps of the recipe whose question it answered. A newer recipe's steps wait for one
// more question, in the panel or the chat, and until its answer the readings go without them (ADR 0094).
// The recipe's `more` words each later yes once, for every place: `what` it shares, what Flashlit `can`
// do with it, and what the person `says` to be asked again. This file keeps the answer, and reads and
// sends nothing.

import * as local from './local.mjs';

/** What a yes to the whole recipe shares beyond its `sends`, a line a later yes. @param {any} recipe @returns {string[]} */
export const sharedToo = (recipe) =>
  Object.values(recipe.more).map(({ what, can }) => `${what}, so Flashlit can ${can}`);

/** How far the yes already given goes: 0 before the first send, 1 for one from before they were numbered. */
export function covered(/** @type {string} */ data, /** @type {string} */ provider) {
  const run = local.state(data).providers[provider];
  return run?.sentAt ? (run.yes ?? 1) : 0;
}

/**
 * What a newer recipe reads that the yes given doesn't cover, and the question about it, until the
 * person answers; null when there is nothing to ask. `again`: also after a no.
 * @param {string} data @param {any} recipe @param {boolean} [again]
 */
export function moreToAsk(data, recipe, again = false) {
  const had = covered(data, recipe.id);
  const answered = again ? had : Math.max(had, local.state(data).providers[recipe.id]?.no ?? 0);
  if (had === 0 || answered >= recipe.yes) return null;
  const asked = Object.entries(recipe.more).flatMap(([yes, more]) => (Number(yes) > had ? [more] : []));
  const can = asked.map((more) => more.can).join('; ');
  const what = asked.map((more) => more.what).join('; ');
  return {
    can,
    says: String(asked.at(-1)?.says),
    question: `Flashlit can ${can}. For that, share with it from now on ${what}?`,
  };
}

/**
 * The person's answer, kept: `yes` reads all of the recipe from now on, and is null, for the reading to
 * go on; `no` asks nothing until the recipe grows. `ask` keeps nothing, and asks again after a no.
 * @param {string} data @param {any} recipe @param {string} answer
 */
export function answerMore(data, recipe, answer) {
  if (answer === 'yes') {
    local.updateRun(data, recipe.id, { yes: recipe.yes });
    return null;
  }
  const more = moreToAsk(data, recipe, true);
  if (!more) return { say: 'There is nothing more to ask about.', next: 'read' };
  if (answer === 'ask')
    return { say: 'Nothing more is read before your yes.', next: 'confirm_more', confirm: more.question };
  local.updateRun(data, recipe.id, { no: recipe.yes });
  return {
    say: `OK, nothing more is read or shared, so Flashlit can't ${more.can}. To change that, say “${more.says}”.`,
    next: 'done',
  };
}
