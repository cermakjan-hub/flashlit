// @ts-check
// Says when each read a recipe marks `daily` last ran for an item, such as a Supabase project's
// database size, so `read.mjs` runs it at most once a day; Flashlit keeps its last answer. It keeps
// only those times, in `daily.json` in the data folder, for two days, never an answer.

import { readJson, writeJson } from './local.mjs';

/**
 * The runs of `daily` reads the file holds, at `now`. A run counts once the provider answered it, not
 * with a failure that can pass (429, 5xx), and once `save` notes it, after a reading that didn't fail.
 * With no file, as for a CLI made by hand in the tests, every run is due.
 * @param {string | undefined} file @param {Date} now
 */
export function dailyRuns(file, now) {
  const within = (/** @type {unknown} */ when, /** @type {number} */ days) =>
    Date.parse(String(when)) > now.getTime() - days * 86_400_000;
  const kept = () => (file ? readJson(file)?.ran : undefined) ?? {};
  const ran = kept();
  /** @type {Record<string, string>} */
  const noted = {};
  return {
    /** Whether a run, named by its provider, account, read and item, is due. @param {string} key */
    due: (key) => !within(ran[key], 1),
    /** @param {string} key @param {{ status: number }[]} got */
    note(key, got) {
      if (got.length > 0 && got.every(({ status }) => status < 500 && status !== 429)) noted[key] = now.toISOString();
    },
    save() {
      if (!file || Object.keys(noted).length === 0) return;
      // With what another reading noted meanwhile, and without runs over two days old.
      const all = Object.entries({ ...kept(), ...noted }).filter(([, when]) => within(when, 2));
      writeJson(file, { version: 1, ran: Object.fromEntries(all) });
    },
  };
}
