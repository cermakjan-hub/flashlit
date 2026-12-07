// @ts-check
// The domains the chat names after a reading, from the dashboard's view just read, in its words: each
// one's price, renewal and registrar, and who answers its DNS, serves it and handles its mail. They
// reach the model as data only, cut short (`quote.mjs`). It reads and sends nothing.

import { filedRepo } from './panel-data.mjs';
import { plain } from './quote.mjs';

/** How many the chat names; Flashlit shows them all. */
const MAX = 10;

/**
 * This repo's domains first (`here`), then the other projects', then those no project serves, each once.
 * Nothing from a Flashlit from before domains. `add` is Flashlit's page where the person adds what isn't
 * known; only an address at `base`, the Flashlit this computer is connected to.
 * @param {Record<string, any>} file the panel's file @param {any} view
 * @param {{ root: string, remote: string | null }} place @param {string} base
 */
export function foundDomains(file, view, place, base) {
  if (!Array.isArray(view?.looseDomains)) return {};
  const filed = filedRepo(file, place)?.project.url;
  const isHere = (/** @type {any} */ project) =>
    project.url === filed || (place.remote !== null && project.repo === place.remote);
  const projects = [...view.projects].sort((a, b) => Number(isHere(b)) - Number(isHere(a)));
  const of = (/** @type {any} */ project, /** @type {boolean} */ here) =>
    (project.domains ?? []).map((/** @type {any} */ domain) => ({ domain, here }));
  const listed = [
    ...projects.flatMap((project) => of(project, isHere(project))),
    ...of({ domains: view.looseDomains }, false),
  ];
  // One of two projects is this one's when either is: it stands first.
  const found = listed.filter(
    ({ domain }, index) => listed.findIndex((each) => each.domain.serviceId === domain.serviceId) === index,
  );
  return {
    domains: found.slice(0, MAX).map(({ domain, here }) => ({
      name: plain(domain.title, 64),
      here,
      price: valueOf(domain, 'price')?.type === 'none' ? null : field(domain, 'price'),
      renewal: field(domain, 'renews'),
      registrar: field(domain, 'registrar'),
      // Who answers its DNS, without the nameservers the card lists after it.
      dns: words(String(valueOf(domain, 'dns')?.text ?? '').split(' · ')[0], 60),
      servedBy: field(domain, 'served_by'),
      mail: field(domain, 'mail'),
      why: words(domain.note, 200),
      add: addressAt(base, domain.add?.href),
    })),
    moreDomains: Math.max(found.length - MAX, 0),
  };
}

const valueOf = (/** @type {any} */ domain, /** @type {string} */ id) =>
  domain.rows.find((/** @type {any} */ row) => row.id === id)?.value;

/** A field as its card says it, such as "About 2 Nov 2027"; null: it has none. */
function field(/** @type {any} */ domain, /** @type {string} */ id) {
  const value = valueOf(domain, id);
  return words(value?.text ?? value?.word, 60);
}

const words = (/** @type {unknown} */ text, /** @type {number} */ max) =>
  text ? plain(text, max, '\\p{Sc},“”·') : null;

/** A page of that Flashlit, its address of plain characters alone, or null. */
const addressAt = (/** @type {string} */ base, /** @type {unknown} */ href) =>
  typeof href === 'string' && href.startsWith(`${base}/`) && /^[A-Za-z0-9:/.?=_-]{1,200}$/.test(href) ? href : null;
