// @ts-check
// What the plugin does when a Claude Code session starts (`hooks/hooks.json`, through `fl.mjs hook`):
// it says a problem from the last background reading once, and once that a newer version asks to share
// more, then reads and sends each provider again in the background, without the model, when its last
// reading is 15 minutes old. Only a provider whose first send the person said yes to in the setup:
// before that, nothing of it leaves by itself. It reads nothing itself; the reading is
// `fl.mjs read --stale`, started here.

import { spawn } from 'node:child_process';

import * as local from './local.mjs';
import { hasRecipe, recipe } from './recipe.mjs';
import { moreToAsk } from './yes.mjs';

const FRESH_MS = 15 * 60_000;

/**
 * @param {string} data the plugin's data folder @param {local.Config | null} config
 * @param {string} self `fl.mjs`'s path, which runs the reading @param {(value: unknown) => void} print
 */
export function sessionHook(data, config, self, print) {
  if (!config?.organizations[0]) return;
  const { providers } = local.state(data);
  const says = Object.values(providers).flatMap((each) => (each.problem ? [each.problem] : []));
  // Each provider a newer recipe asks more of is told once.
  const ids = Object.keys(providers).filter(hasRecipe);
  /** @type {[string, number][]} */
  const told = [];
  for (const id of ids) {
    const found = recipe(id);
    const more = (providers[id]?.told ?? 0) < found.yes ? moreToAsk(data, found) : null;
    if (!more) continue;
    says.push(`This version can ${more.can}. Answer in the Flashlit panel, or say “${more.says}”.`);
    told.push([id, found.yes]);
  }
  if (says.length > 0) print({ systemMessage: `Flashlit: ${says.join(' ')}` });
  for (const [id, each] of Object.entries(providers)) if (each.problem) local.updateRun(data, id, { problem: null });
  for (const [id, yes] of told) local.updateRun(data, id, { told: yes });
  const due = (/** @type {string | null | undefined} */ at) => !at || Date.now() - Date.parse(at) >= FRESH_MS;
  const stale = ids.filter((id) => providers[id]?.sentAt && due(providers[id]?.sentAt) && due(providers[id]?.triedAt));
  if (stale.length === 0) return;
  const owner = `${String(process.pid)}-${String(Date.now())}`;
  if (!local.takeLock(data, owner)) return;
  const now = new Date().toISOString();
  for (const id of stale) local.updateRun(data, id, { triedAt: now, problem: null });
  spawn(process.execPath, [self, 'read', '--stale', owner, '--provider', stale.join(','), '--data', data], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    cwd: data,
  }).unref();
}
