// @ts-check
// What the person's yes to a provider's reading covers. A recipe's steps each need a yes, numbered: the
// first, or one a newer version of the recipe added (`yes` on the step, and on the recipe the highest).
// A yes covers the steps of the recipe whose question it answered. A newer recipe's steps wait for one
// more question, in the panel or the chat, and until its answer the readings go without them (ADR 0094).
// The recipe's `more` words each later yes once, for every place: `what` it shares, what Flashlit `can`
// do with it, and what the person `says` to be asked again. A later yes whose reads need a scope the
// CLI's login lacks (`scope`), such as GitHub's `user`, is asked in the setup's question about
// connecting the provider (round 11), or later on its own, and its yes starts the CLI's own command
// that adds it, unless the login holds it already (`cli-steps.mjs`). This file keeps the answer, and
// reads and sends nothing.

import * as local from './local.mjs';

/**
 * How far the first question's yes goes: the whole recipe, or up to the first later yes that needs a
 * scope, which the person chooses on its own. @param {any} recipe @returns {number}
 */
export const firstYes = (recipe) =>
  Math.min(recipe.yes, ...Object.entries(recipe.more).flatMap(([yes, more]) => (more.scope ? [Number(yes) - 1] : [])));

/**
 * How far the setup's yes goes: the first question's, or as far as the person chose when they
 * connected the provider, as GitHub with its billing (`wantMore`). @param {string} data @param {any} recipe
 */
export const wanted = (data, recipe) =>
  Math.max(firstYes(recipe), Math.min(recipe.yes, local.state(data).providers[recipe.id]?.want ?? 0));

/**
 * The person's answer, as they chose to connect the provider, about a later yes that needs a scope:
 * kept until the setup's send, whose yes goes as far; a no is kept as one to that later yes, so it
 * isn't asked again after the send. @param {string} data @param {any} recipe @param {boolean} yes
 */
export const wantMore = (data, recipe, yes) =>
  local.updateRun(data, recipe.id, yes ? { want: recipe.yes, no: 0 } : { want: firstYes(recipe), no: recipe.yes });

/**
 * What a yes this far shares beyond the recipe's `sends`, a line a later yes it covers: the first
 * question's, unless told. @param {any} recipe @param {number} [to] @returns {string[]}
 */
export const sharedToo = (recipe, to = firstYes(recipe)) =>
  Object.entries(recipe.more).flatMap(([yes, { what, can }]) =>
    Number(yes) <= to ? [`${what}, so Flashlit can ${can}`] : [],
  );

/**
 * The recipe's steps a yes this far covers, each keeping what its `keepMore` adds for each yes up to
 * it, such as the plan GitHub's `/user` gives once the login holds the scope a later yes added.
 * @param {any} recipe @param {number} yes @returns {any[]}
 */
export const stepsCovered = (recipe, yes) =>
  recipe.reads.flatMap((/** @type {any} */ step) => {
    if ((step.yes ?? 1) > yes) return [];
    const more = Object.entries(step.keepMore ?? {}).flatMap(([needs, keep]) => (Number(needs) <= yes ? [keep] : []));
    return [more.length > 0 ? { ...step, keep: Object.assign({}, step.keep, ...more) } : step];
  });

/** How far the yes already given goes: 0 before the first send, 1 for one from before they were numbered. */
export function covered(/** @type {string} */ data, /** @type {string} */ provider) {
  const run = local.state(data).providers[provider];
  return run?.sentAt ? (run.yes ?? 1) : 0;
}

/**
 * What a newer recipe reads that the yes given doesn't cover, and the question about it, until the
 * person answers; null when there is nothing to ask. A later yes that needs a scope is asked on its
 * own, after the others: `to` is how far this question's yes goes. `again`: also after a no, and after
 * a yes that needs a scope, whose approval at the provider may never have come.
 * @param {string} data @param {any} recipe @param {boolean} [again]
 */
export function moreToAsk(data, recipe, again = false) {
  const had = covered(data, recipe.id);
  const answered = again
    ? Math.min(had, firstYes(recipe))
    : Math.max(had, local.state(data).providers[recipe.id]?.no ?? 0);
  if (had === 0 || answered >= recipe.yes) return null;
  const to = answered < firstYes(recipe) ? firstYes(recipe) : recipe.yes;
  const asked = Object.entries(recipe.more).flatMap(([yes, more]) =>
    Number(yes) > answered && Number(yes) <= to ? [more] : [],
  );
  const can = asked.map((more) => more.can).join('; ');
  const what = asked.map((more) => more.what).join('; ');
  // What a scope the yes adds to the CLI's login lets it do, said before the yes.
  const scopes = asked.flatMap((more) => (more.scope ? [` ${more.scope.allows}`] : [])).join('');
  return {
    can,
    to,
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
    local.updateRun(data, recipe.id, { yes: Math.max(covered(data, recipe.id), asked?.to ?? recipe.yes) });
    return null;
  }
  const more = moreToAsk(data, recipe, true);
  if (!more) return { say: 'There is nothing more to ask about.', next: 'read' };
  if (answer === 'ask')
    return { say: 'Nothing more is read before your yes.', next: 'confirm_more', confirm: more.question };
  const first = firstYes(recipe);
  local.updateRun(data, recipe.id, {
    no: recipe.yes,
    want: first,
    ...(covered(data, recipe.id) > first ? { yes: first } : {}),
  });
  return {
    say: `OK, nothing more is read or shared, so Flashlit can't ${more.can}. To change that, say “${more.says}”.`,
    next: 'done',
  };
}
