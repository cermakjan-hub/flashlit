// @ts-check
// The commands the setup skill and the panel run. Each prints one JSON object: `say`, what Claude
// tells the person, and `next`, what it does next. It never prints a key or a value. Of what a CLI or
// Flashlit answered, it prints only names, cut short and quoted (`plain`, `shown`), counts,
// Flashlit's own links, and a sign-in's address and code. A provider is named by its recipe's ID
// (`connectors/<id>.json`); reading and sending one is `provider.mjs`.
//
// The setup goes: connect, scan, a question about each provider found, one question, then each
// service the scan found (ADR 0088).
//   start [dir]              where the setup begins: connect when this computer isn't; once it is, the
//                            scan waits for the person's OK (next: scan)
//   scan [dir]               scan the repo here, and say what it found; runs no CLI, sends nothing
//   status [dir] --connect <id> | --skip <id>   the person's answer about connecting a provider's CLI:
//                            set it up, sign it in and wait for it, or choose an account; then read it
//                            in the background and ask about the next provider, or the one question
//                            that sends; --said <id> when they say the app runs on it, which scans again
//   install [id] | login [id] [wait]   how to install a provider's CLI; its own sign-in, in the browser
//   connect [--wait secs | wait [secs] | cancel]  connect this computer to Flashlit, in the browser,
//                            then ask to scan; --wait waits in the same run; cancel stops it
//   account <id> <account>   the account of a provider to read, when its CLI sees several
//   read [dir] [--provider <id>[,<id>…]] [--keep] [--more yes|no|ask] [--setup]  read each provider
//                            connected here; send it only once the person has said yes to a first send,
//                            and never with --keep. Before that yes, the recipe's `later` steps go on in
//                            the background (`read --later`), and `send` waits for them; --more is their
//                            answer about what a newer recipe reads, or asks them again (yes.mjs), and
//                            --setup goes on with the setup after it; --scope-wait first waits for
//                            the approval of the scope that yes started
//   send [dir] [--reading]   on the person's yes: read each provider they chose to connect here, and
//                            send that with the repo's scan, then ask a later yes that needs a scope;
//                            --reading sends what `read` kept, alone
//   setup clear              the panel's ✕ on a setup, a press elsewhere after one, or the person's no
//   repo skip [dir]          the panel's "Not this repo": it stops offering to set this repo up
//   pair listen --nonce <n>  the connection listener `connect` starts in the background
//   link <id> <resource>|none [dir]   the person's pick of the repo's project at a provider
//   keys sort | keys save …  where each of the team's tokens belongs, and its note (ADR 0084, keys.mjs)
//   keys <project> [<token>…]  a project's tokens, from the panel's Choose keys (ADR 0077)
//   view | inbox <id> approve|reject | panel [dir]   for the panel (ADR 0078)
//   org rename <name>        the organization's new name, from the panel (ADR 0089)
//   hook                     at session start: read and send again once the last is 15 minutes old
//                            (session-hook.mjs)
//   autoupdate [on] | update the plugin's own updates (ADR 0079)
// Version 0.10's forms, `team <id>`, `link <resource>|none` and `status --vercel`, are Vercel's.

import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { findOnPath } from './cli.mjs';
import { cliStep, installStep, loginStep, scopeStep, signInHere } from './cli-steps.mjs';
import { BROWSER_NEXT, cancelConnecting, connect, listen, openBrowser, waitForApproval } from './connect.mjs';
import { detect } from './detect.mjs';
import { foundDomains } from './domains.mjs';
import { keepLink, keepScan, pickQuestion } from './filed.mjs';
import { chooseKeys, keysFound, saveKeys, sortQuestion } from './keys.mjs';
import * as local from './local.mjs';
import { filedRepo, panelAnswer, repoAt, repoKey } from './panel-data.mjs';
import { failure, urgent } from './problems.mjs';
import { OFFLINE, readProvider, round, sendKept } from './provider.mjs';
import { list, shown } from './quote.mjs';
import { addLater, cancelReadAhead, endReadAhead, findCli, readAhead, untilReadAhead } from './read.mjs';
import { hasRecipe, recipe, recipeIds, words } from './recipe.mjs';
import { sessionHook } from './session-hook.mjs';
import {
  askAbout,
  askedAbout,
  chooseCli,
  chosen,
  clear as clearSetup,
  finish as finishSetup,
  nextQuestion,
  offerSeen,
  scanAnswer,
  step,
  untilShown,
} from './setup.mjs';
import * as flashlit from './flashlit.mjs';
import { autoUpdate, update } from './updates.mjs';
import { answerMore, covered, firstYes, moreToAsk, scopeToAsk } from './yes.mjs';

const SELF = fileURLToPath(import.meta.url);
/** The provider a form from version 0.10 names: it read Vercel alone. */
const BEFORE = 'vercel';
/** What each answer adds: the provider whose scope's approval to wait for (`--scope-wait`). */
const also = /** @type {{ scopeWait?: string }} */ ({});
const print = (/** @type {object} */ value) =>
  process.stdout.write(`${JSON.stringify({ ...value, ...also }, null, 2)}\n`);
const answer = (/** @type {string} */ say, /** @type {string} */ next, data = {}) => print({ say, next, ...data });
const named = (/** @type {{ name?: unknown } | null | undefined} */ organization) =>
  organization?.name ? shown(organization.name) : 'Flashlit';
/** A panel closed in this repo stays closed, the setup's steps in it, until the person opens it. */
const STEPS_SHOWN = 'The panel beside the chat shows each step; if you closed it here, /flashlit opens it.';

const argv = process.argv.slice(2);
const at = argv.indexOf('--data');
const folder = local.dataFolder(at === -1 ? process.env.CLAUDE_PLUGIN_DATA : argv[at + 1]);
const args = at === -1 ? argv : [...argv.slice(0, at), ...argv.slice(at + 2)];
const [command, ...rest] = args;
const flag = (/** @type {string} */ name) => rest.includes(name);
const valueOf = (/** @type {string} */ name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
// The repo folder: the first plain argument, or the one after `link <id> <resource>` or `repo skip`.
const positional = rest.filter((part, index) => !part.startsWith('--') && !rest[index - 1]?.startsWith('--'));
const linkNames = command === 'link' && hasRecipe(positional[0]);
const dir = resolve(
  (command === 'link'
    ? positional[linkNames ? 2 : 1]
    : command === 'repo'
      ? positional[1]
      : ['start', 'scan', 'status', 'read', 'send', 'panel'].includes(String(command))
        ? positional[0]
        : undefined) ?? '.',
);

/** @param {string} data */
async function main(data) {
  local.moveOldReadings(data);
  let config = local.config(data);
  let base = flashlit.flashlitUrl(config);
  let organization = config?.organizations[0] ?? null;
  const place = repoAt(dir);
  const key = repoKey(place);
  // A reading the setup started ahead runs in the data folder, and is told the repo it reads first.
  const told = String(valueOf('--repo'));
  const remote = place.remote ?? (/^[\w.-]+(?:\/[\w.-]+){2}$/.test(told) ? told : null);

  /** The repo's scan and the questions after it (`setup.mjs`); `said` names the providers the person said it runs on. */
  const scanHere = (/** @type {string[]} */ said = []) =>
    scanAnswer({ data, root: place.root, key, connected: organization !== null, said });

  /** The providers the person chose to connect for this repo. */
  const chosenHere = () => chosen(local.panelFile(data).scanned[key]);

  /** The provider a command that names none is about: this repo's first chosen, else one read here before. */
  const current = () => {
    const ids = recipeIds();
    const runs = local.state(data).providers;
    return chosenHere()[0] ?? ids.find((id) => runs[id]?.sentAt) ?? ids.find((id) => config?.accounts[id]) ?? BEFORE;
  };

  /** Where a provider's CLI's steps start from (`cli-steps.mjs`). @param {string} id */
  const cliAt = (id) => ({ data, config, key, connected: `Connected to ${named(organization)}.`, id });
  /** After the person chose to connect a provider, its CLI's next step, then the send (ADR 0088). @param {string} id */
  const next = async (id) => (organization ? cliStep(cliAt(id)) : OFFLINE);

  /** The domains this run's view holds, for the answer; nothing until one came (`domains.mjs`). */
  let domains = /** @type {ReturnType<typeof foundDomains>} */ ({});
  const keepView = async () => {
    if (!organization) return;
    try {
      const view = await flashlit.getView(base, organization.key);
      local.updatePanelFile(data, (file) => ({ ...file, view }));
      domains = foundDomains(local.panelFile(data), view, place, base);
    } catch {
      // The panel shows what it had.
    }
  };

  /** Where `provider.mjs` reads and sends from. @returns {import('./provider.mjs').Here} */
  const here = () => ({ data, key, remote, self: SELF, config, organization, base, keepView });

  /** The setup's end: this project's keys and the domains, also where nothing was asked about them. */
  const ended = (/** @type {string} */ say, reads = chosenHere().length > 0, refused = false) => {
    const keys = reads ? keysFound(data, filedRepo(local.panelFile(data), place), refused) : '';
    finishSetup(data);
    return answer([say, keys].filter(Boolean).join('\n'), 'done', reads ? domains : {});
  };

  /** The setup's last step: one question about the team's tokens, when any has no home (ADR 0084). */
  const thenKeys = (/** @type {string} */ say) => {
    const question = sortQuestion(data);
    if (question?.next !== 'confirm_keys') return ended(say);
    // `sortQuestion` set the panel's tokens step, with a row a token. The domains come last (`keys save`).
    return print({ ...question, say: `${say}\n${question.say}` });
  };

  /**
   * After the send or a pick: the person's pick of the repo's project at the next provider read here
   * that matched none, or the tokens' question.
   * @param {string} say
   */
  const nextPick = (say) => {
    const pick = pickQuestion(data, place);
    if (!pick) return thenKeys(say);
    step(data, 'send', 'now', pick.step);
    return answer(`${say} ${pick.say}`, 'pick', pick.ask);
  };

  // Connected: the panel shows the organization, and the scan waits for the person's OK, so it is a
  // step they see rather than one that slips by (round 4).
  const connectedThenScan = (also = '') => {
    step(data, 'connect', 'done', `Connected to ${named(organization)}`, { begin: true });
    step(data, 'scan', 'now', 'Ready to scan this repo: answer in the chat. Nothing is sent.');
    return answer(`Claude is connected to ${named(organization)}.${also}`, 'scan', {
      ask: 'Scan this repo now for the services it uses? It runs on this computer and sends nothing.',
    });
  };

  /**
   * The providers `read` reads: those it names, or each one the person said yes to, chose to connect
   * here, or chose an account of, else those this repo's scan found.
   */
  const toRead = () => {
    const named = (valueOf('--provider') ?? '').split(',').filter(hasRecipe);
    if (named.length > 0) return named;
    const ids = recipeIds().filter(
      (id) => covered(data, id) > 0 || chosenHere().includes(id) || config?.accounts[id] !== undefined,
    );
    if (ids.length > 0) return ids;
    const found = /** @type {string[]} */ (local.panelFile(data).scanned[key]?.connectable ?? []).filter(hasRecipe);
    return found.length > 0 ? found : [current()];
  };

  switch (command) {
    case 'start':
      // Connecting comes first, so the panel shows the organization before anything else happens.
      if (organization) return connectedThenScan(` ${STEPS_SHOWN}`);
      step(data, 'connect', 'now', 'Approve the connection in your browser, which Claude opens next', { begin: true });
      return print({ ...OFFLINE, say: `${OFFLINE.say} ${BROWSER_NEXT} ${STEPS_SHOWN}` });
    case 'scan':
      return print(scanHere());
    case 'status': {
      // "It runs on Vercel" scans again with the provider in, for its own prompt.
      const said = flag('--vercel') ? BEFORE : valueOf('--said');
      if (said !== undefined) {
        if (!hasRecipe(said)) return answer(`Flashlit reads ${list(recipeIds())} through their CLIs.`, 'stop');
        return print(scanHere([said]));
      }
      // The person's answer about connecting a provider's CLI, asked on its own before the one question
      // that sends (round 5): `--connect <id>` sets the CLI up here, `--skip <id>` leaves it out.
      const id = valueOf('--connect') ?? valueOf('--skip');
      // After `said`, the providers GitHub's reading kept here shows of this repo, then what comes next.
      const thenAsk = (/** @type {string[]} */ ...said) => {
        const seen = offerSeen(data, key, place.remote);
        return print({ say: [...said, seen].filter(Boolean).join('\n'), ...nextQuestion(data, key) });
      };
      if (id !== undefined) {
        if (!hasRecipe(id)) return answer(`Flashlit reads ${list(recipeIds())} through their CLIs.`, 'stop');
        const { name } = recipe(id);
        chooseCli(data, key, id, flag('--connect'));
        if (!flag('--connect')) {
          // A reading kept earlier, as by the panel's Read again, goes nowhere on this no, nor do the
          // steps its background run still reads (`addLater`), nor one the setup started ahead.
          const files = local.readingFiles(id);
          cancelReadAhead(data, id);
          local.rmQuietly(join(data, files.later));
          local.rmQuietly(join(data, files.kept));
          return thenAsk(`${String(name)} is left out: nothing of it is read.`);
        }
        const first = await next(id);
        // Signed out: its sign-in opens, as the question said, and this run waits for it (round 6).
        const then = first.next === 'login' && organization ? await signInHere(cliAt(id)) : first;
        if (then.next !== 'send') return print(then);
        const account = 'account' in then && typeof then.account === 'string' ? ` to ${then.account}` : '';
        const accountId = 'accountId' in then && typeof then.accountId === 'string' ? then.accountId : null;
        askAbout(data, key, 'setup', id, accountId, firstYes(recipe(id)));
        step(data, 'providers', 'done', `${String(name)} is connected`);
        // Read while the person reads the question: it sends nothing, and `send` then only sends. A
        // provider whose reading shows others, as GitHub's does, is read this far first (`untilShown`).
        readAhead(SELF, data, id, place.remote);
        return thenAsk(
          `${String(name)} is connected through your ${String(name)} CLI, signed in${account}. I'm reading your ${String(name)} ${words(recipe(id)).account} here while you decide; nothing is shared before your yes.`,
          await untilShown(data, id),
        );
      }
      // On a yes, from an older skill: each provider's CLI's steps, then the send.
      step(data, 'answer', 'done', 'You approved what is shared');
      for (const each of chosenHere()) {
        const then = await next(each);
        if (then.next !== 'send') return print(then);
        step(data, 'providers', 'done', `${String(recipe(each).name)} is connected`);
      }
      return answer(`Connected to ${named(organization)}.`, organization ? 'send' : 'connect');
    }
    case 'install':
      return print(await installStep(data, hasRecipe(rest[0]) ? rest[0] : current()));
    case 'login':
      return print(await loginStep(data, hasRecipe(rest[0]) ? rest[0] : current(), rest.includes('wait')));
    case 'connect': {
      if (rest[0] === 'cancel') {
        cancelConnecting(data);
        clearSetup(data);
        return organization
          ? answer(`Cancelled. Claude stays connected to ${named(organization)}.`, 'done')
          : answer('Cancelled. Connect Claude when you are ready.', 'connect');
      }
      /** The wait for the person's approval in the browser, and what comes after it. @param {string | undefined} url */
      const approval = async (/** @type {number} */ seconds, url) => {
        const result = await waitForApproval(data, base, seconds);
        if (result === 'waiting')
          return answer(
            `Not approved yet: click Connect in the browser.${url ? ` If the page didn't open: ${url}` : ''}`,
            'connect_wait',
            url ? { url } : {},
          );
        if (result !== 'approved') {
          // Cancelled: the cancel cleared the setup itself, or a newer connection now owns it.
          if (result !== 'cancelled') clearSetup(data);
          return result === 'cancelled'
            ? answer('Connecting was cancelled.', organization ? 'done' : 'connect')
            : answer("Connecting didn't go through. It can be started again.", 'connect');
        }
        config = local.config(data);
        organization = config?.organizations[0] ?? null;
        base = flashlit.flashlitUrl(config);
        // From the panel, as Switch account: connected, and nothing more happens.
        if (flag('--panel')) {
          clearSetup(data);
          await keepView();
          return answer(`Claude is connected to ${named(organization)}.`, 'done');
        }
        await keepView();
        return connectedThenScan();
      };
      const seconds = (/** @type {string | undefined} */ given) => Math.min(Number(given ?? '90') || 90, 540);
      if (rest[0] === 'wait') return approval(seconds(rest[1]), undefined);
      const started = await connect(data, SELF, base);
      if ('error' in started) return answer(started.error, 'stop');
      step(data, 'connect', 'now', "Approve the connection in your browser. Only this computer's name is sent.", {
        begin: !flag('--panel'),
        url: started.url,
      });
      openBrowser(started.url, base);
      // The setup waits in the same run: one command where there were two (round 6).
      if (flag('--wait')) return approval(seconds(valueOf('--wait')), started.url);
      answer(
        `Now connect Claude to Flashlit, once on this computer. I opened its page in your browser: sign up or sign in with GitHub, then click Connect. If it didn't open: ${started.url}`,
        'connect_wait',
        { url: started.url },
      );
      return;
    }
    case 'pair':
      if (rest[0] === 'listen') await listen(data, base, String(valueOf('--nonce')));
      return;
    case 'team':
    case 'account': {
      const [id, accountId] = command === 'team' ? [BEFORE, rest[0]] : rest;
      if (!config || !organization || !hasRecipe(id) || !accountId || !/^[A-Za-z0-9_-]{1,100}$/.test(accountId))
        return answer('Name an account by its ID, as status listed it.', 'account');
      local.saveConfig(data, { ...config, accounts: { ...config.accounts, [id]: { [accountId]: [organization.id] } } });
      // The person named the account themself, for this repo's setup; what its question covers stays.
      askAbout(data, key, 'setup', id, accountId, askedAbout(data, key, 'setup', id).yes);
      return answer(`I read that ${String(recipe(id).name)} ${words(recipe(id)).account} from now on.`, 'status');
    }
    case 'read': {
      // Read here and keep it until the person's yes in the chat. Once they have said yes to a first
      // send, the panel's "Read again" and the session-start reading send too; before that, only `send`
      // sends anything of a provider, whoever runs `read`. `--keep` keeps it even then.
      if (flag('--later')) {
        const id = valueOf('--provider');
        if (!hasRecipe(id)) return;
        const cli = await findCli(recipe(id), data);
        if (!('problem' in cli)) await addLater(cli, data);
        return;
      }
      const owner = valueOf('--stale');
      // An answer about what a newer recipe reads is about the providers that have more to ask.
      const more = flag('--more') ? String(valueOf('--more')) : undefined;
      const asking = more === undefined ? [] : toRead().filter((id) => moreToAsk(data, recipe(id), true) !== null);
      /** @type {any[]} */
      const answers = [];
      try {
        for (const id of asking.length > 0 ? asking : toRead()) {
          const found = recipe(id);
          const answered = more === undefined ? null : answerMore(data, found, more);
          if (answered) {
            answers.push(answered);
            continue;
          }
          // A yes to reads that need a scope the CLI's login lacks starts its CLI's command that adds
          // it, and the reading after its approval reads what it opens, so none runs now (round 10). A
          // login that holds it already is read at once.
          const scope = await scopeStep(data, id, more, flag('--scope-wait'));
          if (scope) {
            answers.push(scope);
            continue;
          }
          const agreed = covered(data, id);
          try {
            const shared = local.panelFile(data).answers[id]?.account ?? null;
            const got = await readProvider(here(), id, {
              send: agreed > 0 && !flag('--keep'),
              only: shared,
              question: 'read',
              yes: agreed,
              stale: owner !== undefined,
            });
            // What a newer recipe reads is asked about once, after the reading the yes already covers.
            const asked = got.next === 'done' ? moreToAsk(data, found) : null;
            answers.push(asked ? { ...got, next: 'confirm_more', confirm: asked.question } : got);
          } catch (error) {
            // Its class says whose move it is (ADR 0083): the panel shows it as a quiet line or a warning.
            const { problem, message } = failure(error, String(found.name));
            round(data, id, {
              outcome: 'failed',
              signedOut: problem.class === 'sign_in',
              message,
              class: problem.class,
              reason: problem.reason,
            });
            if (owner === undefined) throw error;
            // A background reading's problem is said at the next session start only when the person can
            // act on it, or nothing has arrived for days; one that passes is read again then, unsaid.
            const sentAt = local.state(data).providers[id]?.sentAt ?? null;
            const said = urgent(problem, sentAt) ? message : null;
            local.updateRun(data, id, { triedAt: new Date().toISOString(), problem: said });
          }
        }
      } finally {
        if (owner !== undefined) local.releaseLock(data, owner);
        // A reading the setup started ahead, after the person's no to its provider meanwhile.
        if (flag('--keep')) for (const id of toRead()) endReadAhead(data, id);
      }
      if (owner !== undefined) return;
      // One answer: what each said, and the first step still to take.
      const waiting = answers.find((each) => each.next !== 'done');
      const last = waiting ?? answers.at(-1) ?? { next: 'done' };
      const said = answers.map((each) => each.say).join('\n');
      // A scope's approval, said with its address and code, is waited for in the background (`scopeWait`),
      // also as the setup's question after its send (`--setup`) goes on to the picks, the keys and its end.
      also.scopeWait = last.scopeWait;
      if (flag('--setup') && ['done', 'scope_wait', 'read'].includes(last.next)) return nextPick(said);
      return print({ ...last, say: said, ...(waiting ? {} : domains) });
    }
    case 'send': {
      if (!config || !organization) return print(OFFLINE);
      // On the yes to what `read` asked, which names the reading alone: no scan goes with it.
      if (flag('--reading')) {
        const sent = [];
        for (const id of toRead()) sent.push(await sendKept(here(), id, 'read'));
        const said = sent.filter(Boolean);
        return said.length > 0
          ? answer(said.join('\n'), 'done', domains)
          : answer('The reading you were asked about no longer waits here, so nothing was sent.', 'read');
      }
      // A repo never scanned here was never asked about: its scan comes first, and then its question.
      if (!local.panelFile(data).scanned[key]) return connectedThenScan();
      // Run on the person's yes to sending (ADR 0081).
      step(data, 'answer', 'done', 'You approved what is shared');
      const reads = chosenHere();
      const names = list(reads.map((id) => String(recipe(id).name)));
      step(
        data,
        'send',
        'now',
        reads.length > 0 ? `Reading ${names}, then syncing it with the scan` : 'Syncing the scan',
      );
      // Only the providers this repo's question named: a reading another repo kept waits for its own yes.
      const sent = [];
      for (const id of reads) {
        // The reading the setup started once the provider was connected, if it is still at it (round 6).
        await untilReadAhead(data, id);
        let said = await sendKept(here(), id, 'setup');
        if (!said) {
          // None kept of the account the question named: it is read now (ADR 0088). A step it needs
          // first, such as a sign-in, or a yes to another account, comes back to the session, and `send`
          // runs again.
          const asked = askedAbout(data, key, 'setup', id);
          const then = await readProvider(here(), id, {
            send: true,
            only: asked.account ?? '',
            question: 'setup',
            yes: asked.yes,
          });
          if (then.next !== 'done') {
            step(data, 'send', 'now', `${String(recipe(id).name)} needs one more step: answer in the chat`);
            return print(then);
          }
          said = then.say;
        }
        sent.push(said);
      }
      const report = detect(place.root);
      const filed = await flashlit.sendScan(base, organization.key, {
        repo: report.repo,
        linkedIds: report.linkedIds,
        findings: report.findings,
        scannerVersion: report.scannerVersion,
      });
      const matched = keepScan(data, key, report, filed, reads);
      await keepView();
      const project = `${shown(filed.project.name)} is now a project in Flashlit: ${filed.project.url}`;
      // With the services Flashlit filed from what GitHub showed of the repo, which its files may not
      // name, as Vercel's Git integration (round 10).
      const seen = (Array.isArray(filed.seenOnGitHub) ? filed.seenOnGitHub : []).map(
        (/** @type {unknown} */ name) => `${shown(name)} (seen on GitHub)`,
      );
      const services = [...report.findings.map(({ name }) => name), ...seen.slice(0, 20)];
      const found = services.length > 0 ? ` Services found: ${list(services)}.` : '';
      const told = `${sent.length > 0 ? ` ${sent.join(' ')}` : ''}${found}`;
      const hereNow =
        reads.length > 0 ? (domains.domains ?? []).filter((domain) => domain.here).map(({ name }) => name) : [];
      const withIts = hereNow.length > 0 ? `, with ${list(hereNow)}` : '';
      step(data, 'send', 'done', `${shown(filed.project.name)} is in Flashlit${withIts}`);
      const said = `${project}.${matched}${told}`;
      // A later yes that needs a scope, as GitHub's billing, is asked here, once and on its own (round 10).
      const scoped = reads.find((id) => scopeToAsk(data, recipe(id)));
      const more = scoped ? scopeToAsk(data, recipe(scoped)) : null;
      if (more) return answer(said, 'confirm_more', { provider: scoped, confirm: more.question });
      return nextPick(said);
    }
    case 'link': {
      const filed = filedRepo(local.panelFile(data), place);
      const [id, choice] = linkNames ? positional : [BEFORE, positional[0]];
      if (!config || !organization || !filed?.remote || !choice || !hasRecipe(id))
        return answer('Send the repo to Flashlit first.', 'send');
      step(data, 'send', 'done', `${shown(filed.project.name)} is in Flashlit`);
      const found = recipe(id);
      const { resource } = words(found);
      if (choice === 'none') {
        local.rememberNone(data, filed.remote, id);
        await keepView();
        return nextPick(`OK: this app has no ${String(found.name)} ${resource}.`);
      }
      const linked = await flashlit.sendLink(base, organization.key, {
        remote: filed.remote,
        provider: id,
        externalId: choice,
      });
      keepLink(data, key, filed, id, linked);
      await keepView();
      return nextPick(
        `I matched ${shown(linked.project.name)} to your ${String(found.name)} ${resource} ${shown(linked.linked.name)}: ${linked.project.url}`,
      );
    }
    case 'keys':
      if (rest[0] === 'sort')
        return print(
          sortQuestion(data, rest.slice(1)) ?? { say: 'Read Vercel first, then sort its tokens.', next: 'read' },
        );
      if (rest[0] !== 'save') return print(await chooseKeys(data, config, base, rest, keepView));
      {
        const saved = await saveKeys(data, config, base, rest.slice(1), keepView);
        // The tokens' answer is the setup's last step, when one runs.
        const { setup } = local.panelFile(data);
        const ends = saved.next === 'done' && setup && !setup.finished;
        return ends ? ended(saved.say, true, rest[1] === 'none') : print(saved);
      }
    case 'view':
      if (!organization) return print(OFFLINE);
      await keepView();
      return answer('The panel shows the latest from Flashlit.', 'done');
    case 'setup':
      // The setup's box, closed with its ✕, by a press elsewhere once it is done (round 5), or on the
      // person's no in the chat (round 6), in every panel.
      if (rest[0] !== 'clear') return answer('Commands: setup clear.', 'stop');
      clearSetup(data);
      return answer('The setup box is closed.', 'done');
    case 'repo':
      // The panel's "Not this repo": it no longer offers to set this repo up here (round 6).
      if (rest[0] !== 'skip') return answer('Commands: repo skip.', 'stop');
      local.updatePanelFile(data, (file) => ({ ...file, skipped: { ...file.skipped, [key]: true } }));
      return answer("OK: the panel won't offer to set this repo up.", 'done');
    case 'org': {
      // The organization's new name, from the panel's Rename; owners only, which Flashlit checks
      // (ADR 0089). Kept here too, so the panel and the chat say it at once.
      if (!config || !organization) return print(OFFLINE);
      const name = rest.slice(1).join(' ').trim();
      if (rest[0] !== 'rename' || !name || name.length > 80 || /\p{Cc}/u.test(name))
        return answer('Give the new name, 1 to 80 characters.', 'stop');
      const renamed = await flashlit.sendOrganizationName(base, organization.key, name);
      const saved = String(renamed?.organization?.name ?? name);
      local.saveConfig(data, {
        ...config,
        organizations: config.organizations.map((each, index) => (index === 0 ? { ...each, name: saved } : each)),
      });
      await keepView();
      return answer(`Your organization is now called ${shown(saved)}.`, 'done');
    }
    case 'inbox': {
      const [id, decision] = rest;
      if (!organization || !id || (decision !== 'approve' && decision !== 'reject'))
        return answer('Name a waiting service by its ID, and approve or reject.', 'stop');
      const waiting = local.panelFile(data).view?.suggestions?.find((/** @type {any} */ each) => each.id === id);
      const name = waiting ? shown(waiting.name) : 'The service';
      const decided = await flashlit.sendInbox(base, organization.key, { id, decision });
      await keepView();
      if (!decided?.decided) return answer(`${name} was decided already.`, 'done');
      return answer(
        decision === 'reject'
          ? `${name} is dismissed.`
          : `${name} is in ${decided.project?.name ? shown(decided.project.name) : 'its project'} now.`,
        'done',
      );
    }
    case 'panel': {
      const from = local.marketplaceOf(SELF);
      // Each provider's own pages, as to change the plan or manage its API keys, come with Flashlit's view.
      const clis = Object.fromEntries(recipeIds().map((id) => [id, findOnPath(recipe(id).cli) !== null]));
      return print({
        ...panelAnswer({ data, organization, place, clis }),
        plugin: { autoUpdate: from ? local.autoUpdateState(from.marketplace) : null },
        links: { connections: new URL('/settings/connections', base).toString() },
        start: '/flashlit:start',
      });
    }
    case 'hook':
      return sessionHook(data, config, SELF, print);
    case 'autoupdate':
      return print(autoUpdate(SELF, rest[0] === 'on'));
    case 'update':
      return print(await update(SELF, data));
    default:
      print({
        error:
          'Commands: scan, status, install [id], login [id] [wait], connect [wait], account <id> <account>, read, send, link <id> <resource>|none, keys, view, inbox, panel, hook, autoupdate [on], update',
      });
  }
}

if (!folder) {
  if (command !== 'hook') print({ error: "Run from the Flashlit plugin, with the plugin's own data folder." });
} else {
  main(folder).catch((/** @type {unknown} */ error) => {
    const say = error instanceof Error ? error.message : 'Flashlit stopped.';
    if (command !== 'hook' && !flag('--stale')) print({ say, next: 'stop' });
    process.exitCode = 1;
    // The panel says at once that nothing more is syncing, rather than when the setup is let go.
    if (command === 'send') step(folder, 'send', 'failed', `The sync stopped. ${say} Ask Claude to try again.`);
  });
}
