// @ts-check
// What the plugin does when a Claude Code session starts (`hooks/hooks.json`, through `fl.mjs hook`):
// it says a problem from the last background reading once, and once that a newer version asks to share
// more, then reads and sends Vercel again in the background, without the model, when the last reading is
// 15 minutes old. Only once the person said yes to a first send in the setup: before that, nothing
// leaves by itself. It reads nothing itself; the reading is `fl.mjs read --stale`, started here.

import { spawn } from 'node:child_process';

import * as local from './local.mjs';
import { recipe } from './read.mjs';
import { moreToAsk } from './yes.mjs';

const FRESH_MS = 15 * 60_000;

/**
 * @param {string} data the plugin's data folder @param {local.Config | null} config
 * @param {string} self `fl.mjs`'s path, which runs the reading @param {(value: unknown) => void} print
 */
export function sessionHook(data, config, self, print) {
  if (!config?.organizations[0]) return;
  const { providers } = local.state(data);
  const vercel = recipe('vercel');
  const says = Object.values(providers).flatMap((each) => (each.problem ? [each.problem] : []));
  const more = (providers.vercel?.told ?? 0) < vercel.yes ? moreToAsk(data, vercel) : null;
  if (more) says.push(`This version can ${more.can}. Answer in the Flashlit panel, or say “${more.says}”.`);
  if (says.length > 0) print({ systemMessage: `Flashlit: ${says.join(' ')}` });
  for (const [id, each] of Object.entries(providers)) if (each.problem) local.updateRun(data, id, { problem: null });
  if (more) local.updateRun(data, 'vercel', { told: vercel.yes });
  const last = providers.vercel;
  const due = (/** @type {string | null | undefined} */ at) => !at || Date.now() - Date.parse(at) >= FRESH_MS;
  if (!last?.sentAt || !due(last.sentAt) || !due(last.triedAt)) return;
  const owner = `${String(process.pid)}-${String(Date.now())}`;
  if (!local.takeLock(data, owner)) return;
  local.updateRun(data, 'vercel', { triedAt: new Date().toISOString(), problem: null });
  spawn(process.execPath, [self, 'read', '--stale', owner, '--data', data], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    cwd: data,
  }).unref();
}
