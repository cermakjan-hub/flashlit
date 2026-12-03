// @ts-check
// The plugin's own updates (ADR 0079), as the panel or the person asks: whether new versions arrive by
// themselves, turning that on for the marketplace the plugin came from, and `claude plugin update`. It
// sends nothing.

import { findOnPath, run } from './cli.mjs';
import * as local from './local.mjs';

/**
 * Says whether auto-update is on, or turns it on when the person asked (`on`).
 * @param {string} self `fl.mjs`'s path, which names the marketplace @param {boolean} on
 */
export function autoUpdate(self, on) {
  const from = local.marketplaceOf(self);
  if (!from)
    return {
      say: "This Flashlit wasn't installed from a marketplace, so it has no auto-update to turn on.",
      next: 'done',
    };
  if (on)
    return local.turnOnAutoUpdate(from.marketplace) === 'on'
      ? {
          say: 'Auto-update is on: new versions of Flashlit arrive by themselves, from the next start of Claude Code.',
          next: 'done',
        }
      : { say: `Turn on auto-update in /plugin: Marketplaces, ${from.marketplace}.`, next: 'stop' };
  return local.autoUpdateState(from.marketplace)
    ? { say: 'Auto-update is on: new versions of Flashlit arrive by themselves.', next: 'done' }
    : { say: 'New versions of Flashlit arrive by themselves only with auto-update on.', next: 'offer_auto_update' };
}

/** Updates the plugin with Claude Code's own command. @param {string} self @param {string} data */
export async function update(self, data) {
  const from = local.marketplaceOf(self);
  const claude = findOnPath('claude');
  const elsewhere = 'Update it in /plugin: Installed, Flashlit.';
  if (!from || !claude) return { say: elsewhere, next: 'stop' };
  const result = await run(claude, ['plugin', 'update', from.plugin], { cwd: data, clear: [], set: {} });
  return result.exitCode === 0
    ? {
        say: 'Flashlit is updated. To use it, type /reload-plugins in the chat, or start a new session.',
        next: 'reload',
      }
    : { say: `The update didn't finish. ${elsewhere}`, next: 'stop' };
}
