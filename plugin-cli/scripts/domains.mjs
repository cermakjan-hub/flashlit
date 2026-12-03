// @ts-check
// The domains the chat names after a reading, from the dashboard's view just read, in its words. They
// reach the model as data only, cut short (`quote.mjs`). It reads and sends nothing.

import { filedRepo } from './panel-data.mjs';
import { plain } from './quote.mjs';

/** How many the chat names; Flashlit shows them all. */
const MAX = 10;

/**
 * This repo's domains first, then the other projects', then those no project serves, each once. Nothing
 * from a Flashlit from before domains.
 * @param {Record<string, any>} file the panel's file @param {any} view
 * @param {{ root: string, remote: string | null }} place
 */
export function foundDomains(file, view, place) {
  if (!Array.isArray(view?.looseDomains)) return {};
  const filed = filedRepo(file, place)?.project.url;
  const here = (/** @type {any} */ project) =>
    Number(project.url === filed || (place.remote !== null && project.repo === place.remote));
  const projects = [...view.projects].sort((a, b) => here(b) - here(a));
  const listed = [...projects.flatMap((project) => project.domains ?? []), ...view.looseDomains];
  const found = [...new Map(listed.map((domain) => [domain.serviceId, domain])).values()];
  return {
    domains: found.slice(0, MAX).map((domain) => ({
      name: plain(domain.title, 64),
      price: field(domain, 'price'),
      renewal: field(domain, 'renews'),
      why: words(domain.note, 200),
    })),
    moreDomains: Math.max(found.length - MAX, 0),
  };
}

/** A field as its card says it, such as "About 2 Nov 2027"; null: it has none. */
function field(/** @type {any} */ domain, /** @type {string} */ id) {
  const value = domain.rows.find((/** @type {any} */ row) => row.id === id)?.value;
  return words(value?.text ?? value?.word, 60);
}

const words = (/** @type {unknown} */ text, /** @type {number} */ max) =>
  text ? plain(text, max, '\\p{Sc},“”') : null;
