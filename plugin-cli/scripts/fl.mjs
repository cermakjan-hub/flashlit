// @ts-check
// The commands the setup skill and the panel run. Each prints one JSON object: `say`, what Claude
// tells the person, and `next`, what it does next. It never prints a key or a value. Of what a CLI or
// Flashlit answered, it prints only names, cut short and quoted (`plain`, `shown`), counts,
// Flashlit's own links, and a sign-in's address and code.
//
// The setup goes: connect, scan, one question, then each service the scan found (ADR 0088).
//   start [dir]              where the setup begins: connect when this computer isn't; once it is, the
//                            scan waits for the person's OK (next: scan)
//   scan [dir]               scan the repo here, and say what it found; runs no CLI, sends nothing
//   status [dir] --connect vercel | --skip vercel   the person's answer about connecting Vercel's CLI:
//                            set it up, sign it in and wait for it, or choose a team; then read it in
//                            the background and ask the one question that sends; --vercel when they
//                            say the app runs on Vercel, which scans again
//   install | login [wait]   how to install the Vercel CLI; its own sign-in, in the browser
//   connect [--wait secs | wait [secs] | cancel]  connect this computer to Flashlit, in the browser,
//                            then ask to scan; --wait waits in the same run; cancel stops it
//   team <id>                the Vercel team to read, when the CLI sees several
//   read [dir] [--keep] [--more yes|no|ask]  read Vercel here; send it only once the person has said yes
//                            to a first send, and never with --keep. Before that yes, the recipe's `later`
//                            steps go on in the background (`read --later`), and `send` waits for them;
//                            --more is their answer about what a newer recipe reads, or asks them again
//                            (yes.mjs)
//   send [dir] [--reading]   on the person's yes: read Vercel when they chose to connect it here, and
//                            send that with the repo's scan; --reading sends what `read` kept, alone
//   setup clear              the panel's ✕ on a setup, a press elsewhere after one, or the person's no
//   repo skip [dir]          the panel's "Not this repo": it stops offering to set this repo up
//   pair listen --nonce <n>  the connection listener `connect` starts in the background
//   link <id>|none [dir]     the person's pick of the repo's Vercel project
//   keys sort | keys save …  where each of the team's tokens belongs, and its note (ADR 0084, keys.mjs)
//   keys <project> [<token>…]  a project's tokens, from the panel's Choose keys (ADR 0077)
//   view | inbox <id> approve|reject | panel [dir]   for the panel (ADR 0078)
//   org rename <name>        the organization's new name, from the panel (ADR 0089)
//   hook                     at session start: read and send again once the last is 15 minutes old
//                            (session-hook.mjs)
//   autoupdate [on] | update the plugin's own updates (ADR 0079)

import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { findOnPath } from './cli.mjs';
import { cliStep, installStep, loginStep, plainTeams, signInHere } from './cli-steps.mjs';
import { BROWSER_NEXT, cancelConnecting, connect, listen, openBrowser, waitForApproval } from './connect.mjs';
import { detect } from './detect.mjs';
import { foundDomains } from './domains.mjs';
import { chooseKeys, matchedLine, saveKeys, sortQuestion } from './keys.mjs';
import * as local from './local.mjs';
import { filedRepo, panelAnswer, repoAt, repoKey } from './panel-data.mjs';
import {
  askAbout,
  askedAbout,
  chooseCli,
  clear as clearSetup,
  finish as finishSetup,
  scanAnswer,
  sendQuestion,
  step,
} from './setup.mjs';
import { failure, OTHER_TEAM, Refusal, urgent } from './problems.mjs';
import { list, plain, shown } from './quote.mjs';
import { sessionHook } from './session-hook.mjs';
import {
  accounts,
  addLater,
  Failure,
  findCli,
  LATER,
  markLater,
  projectCount,
  readAccount,
  readAhead,
  recipe,
  untilReadAhead,
  withLater,
} from './read.mjs';
import * as flashlit from './flashlit.mjs';
import { autoUpdate, update } from './updates.mjs';
import { answerMore, covered, moreToAsk, sharedToo } from './yes.mjs';

const SELF = fileURLToPath(import.meta.url);
const VERCEL = recipe('vercel');
const print = (/** @type {unknown} */ value) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
const answer = (/** @type {string} */ say, /** @type {string} */ next, data = {}) => print({ say, next, ...data });
const named = (/** @type {{ name?: unknown } | null | undefined} */ organization) =>
  organization?.name ? shown(organization.name) : 'Flashlit';
const OFFLINE = { say: "Claude isn't connected to Flashlit yet.", next: 'connect' };
/** A panel closed in this repo stays closed, the setup's steps in it, until the person opens it. */
const STEPS_SHOWN = 'The panel beside the chat shows each step; if you closed it here, /flashlit opens it.';

const argv = process.argv.slice(2);
const at = argv.indexOf('--data');
const folder = local.dataFolder(at === -1 ? process.env.CLAUDE_PLUGIN_DATA : argv[at + 1]);
const args = at === -1 ? argv : [...argv.slice(0, at), ...argv.slice(at + 2)];
const [command, ...rest] = args;
const flag = (/** @type {string} */ name) => rest.includes(name);
const valueOf = (/** @type {string} */ name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
// The repo folder: the first plain argument, or the second after `link <id>` or `repo skip`.
const positional = rest.filter((part, index) => !part.startsWith('--') && !rest[index - 1]?.startsWith('--'));
const dir = resolve(
  (command === 'link' || command === 'repo'
    ? positional[1]
    : ['start', 'scan', 'status', 'read', 'send', 'panel'].includes(String(command))
      ? positional[0]
      : undefined) ?? '.',
);

/** @param {string} data */
async function main(data) {
  let config = local.config(data);
  let base = flashlit.flashlitUrl(config);
  let organization = config?.organizations[0] ?? null;
  const place = repoAt(dir);
  const key = repoKey(place);

  /** The repo's scan and the one question (`setup.mjs`); `said` when the person said it runs on Vercel. */
  const scanHere = (said = false) =>
    scanAnswer({ data, root: place.root, key, connected: organization !== null, said });

  /** Whether the person chose to connect Vercel for this repo. @returns {boolean} */
  const usesVercel = () => local.panelFile(data).scanned[key]?.usesVercel ?? false;

  /** Where the Vercel CLI's steps start from (`cli-steps.mjs`). */
  const cliAt = () => ({ data, config, key, connected: `Connected to ${named(organization)}.` });
  /** After the person chose to connect Vercel, its CLI's next step, then the send (ADR 0088). */
  const next = async () => (organization ? cliStep(cliAt()) : OFFLINE);

  /**
   * Reads Vercel here; sends only when `send` is set. `only` is the team the yes was to: another, as
   * after the CLI signed in elsewhere, is asked about first, as this repo's `question`. `yes` is how far
   * the yes goes (`yes.mjs`): what it doesn't cover isn't read for it.
   * @param {boolean} send @param {string | null} only @param {'setup' | 'read'} question @param {number} yes
   */
  const readVercel = async (send, only, question, yes) => {
    const cli = await findCli(VERCEL, data);
    if ('problem' in cli) return { say: cli.problem, next: 'install_cli', install: VERCEL.install };
    if (!organization) return OFFLINE;
    // With a team chosen, the reading's own answers name it; the CLI is asked for its teams first only
    // when there is a choice to make.
    const chosen = Object.keys(config?.accounts.vercel ?? {})[0];
    /** @type {{ id: string, name: string }[]} */
    let seen = [];
    /** @type {Awaited<ReturnType<typeof readAccount>> & { yes: number }} */
    let reading;
    try {
      if (!chosen) seen = await accounts(cli);
      const account = chosen ?? (seen.length === 1 ? seen[0]?.id : undefined);
      if (!account) return { say: 'Your Vercel CLI sees several teams.', next: 'team', teams: plainTeams(seen) };
      if (only !== null && account !== only) {
        if (flag('--stale')) throw new Refusal(OTHER_TEAM);
        send = false;
      }
      // Without a yes, what is asked about is everything the recipe reads.
      if (!send) yes = VERCEL.yes;
      // Before the yes, the steps read later go on in the background, so the question comes sooner.
      const read = await readAccount(cli, account, new Date(), send ? undefined : 'first', [], yes);
      reading = { ...read, yes };
      if (chosen) seen = await accounts(cli, reading.answers);
    } catch (error) {
      if (error instanceof Failure && error.status === 401) return signedOut();
      throw error;
    }
    const account = reading.account;
    local.writeJson(join(data, 'reading.json'), reading);
    if (!send) {
      // Marked first, so the run finds its reading waiting; then with the run's process ID.
      markLater(data, reading.readAt, null);
      const later = spawn(process.execPath, [SELF, 'read', '--later', '--data', data], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        cwd: data,
      });
      markLater(data, reading.readAt, later.pid ?? null);
      later.unref();
    }
    const name = shown(seen.find((each) => each.id === account)?.name ?? account);
    const projects = projectCount(reading);
    // No count of tokens: the CLI lists the person's tokens of every team, and the team's own come
    // with the tokens' question (ADR 0088).
    const read = `Read your Vercel team ${name}: ${String(projects)} projects.`;
    if (!send) {
      askAbout(data, key, question, account, yes);
      return {
        say: `${read} Nothing has been sent yet.`,
        next: 'confirm_send',
        confirm: `Share with Flashlit what I read of the Vercel team ${name}: all ${String(projects)} of its projects, not only this repo's, ${[VERCEL.sends, ...sharedToo(VERCEL)].join('; and ')}?`,
      };
    }
    return { say: `${read} ${await sendReading({ team: account, yes }, name)}`, next: 'done' };
  };

  const signedOut = () => {
    round({ outcome: 'failed', signedOut: true, message: 'Your Vercel CLI is signed out.', class: 'sign_in' });
    return { say: 'Your Vercel CLI here is signed out.', next: 'login' };
  };

  /** @param {{ outcome: string, signedOut: boolean, message: string, class?: string, reason?: string }} last */
  const round = (last) =>
    local.updatePanelFile(data, (file) => ({
      ...file,
      rounds: { ...file.rounds, vercel: { ...last, at: new Date().toISOString() } },
    }));

  /**
   * Sends the reading kept here of the team the yes was to, when it holds no more than the yes covers,
   * and keeps what Flashlit answered for the panel; '' when none such is kept. Without the team's name,
   * as from `send` after a reading kept ahead, it says what was read, naming the team Flashlit's answer
   * names.
   * @param {{ team: string | null, yes: number }} asked @param {string} [team]
   */
  const sendReading = async (asked, team) => {
    const kept = local.readJson(join(data, 'reading.json'));
    if (!kept || !organization || kept.account !== asked.team || (kept.yes ?? 1) > asked.yes) return '';
    const { yes: _, ...reading } = kept;
    const stored = await flashlit.sendReading(base, organization.key, reading);
    local.rmQuietly(join(data, 'reading.json'));
    local.rmQuietly(join(data, LATER));
    const now = new Date().toISOString();
    local.updatePanelFile(data, (file) => ({
      ...file,
      summaries: stored?.summary ? { ...file.summaries, vercel: stored.summary } : file.summaries,
      // Each token's home and Flashlit's proposals, from a Flashlit that keeps them (ADR 0084).
      answers: {
        ...file.answers,
        vercel: { account: reading.account, at: now, resources: stored?.resources ?? [], keys: stored?.keys ?? null },
      },
    }));
    round({ outcome: 'sent', signedOut: false, message: 'Read and sent.' });
    const yes = Math.max(covered(data, 'vercel'), asked.yes);
    local.updateRun(data, 'vercel', { sentAt: now, triedAt: now, problem: null, yes });
    await keepView();
    const answered = stored?.summary?.account?.name;
    if (team) return 'Synced it to Flashlit.';
    const projects = Array.isArray(reading.answers) ? projectCount(reading) : 0;
    return `Read your Vercel team${answered ? ` ${shown(answered)}` : ''}: ${String(projects)} projects. Synced it to Flashlit.`;
  };

  /**
   * Sends the kept reading, when it is of the team this repo's question named, with what the background
   * run read since; without that, as it is. @param {'setup' | 'read'} question
   */
  const sendKept = async (question) => {
    const asked = askedAbout(data, key, question);
    if (asked.team === null || local.readJson(join(data, 'reading.json'))?.account !== asked.team) return '';
    const cli = await findCli(VERCEL, data);
    if (!('problem' in cli)) await withLater(cli, data).catch(() => undefined);
    return sendReading(asked);
  };

  /** The domains this run's view holds, for the answer; nothing until one came (`domains.mjs`). */
  let domains = {};
  const keepView = async () => {
    if (!organization) return;
    try {
      const view = await flashlit.getView(base, organization.key);
      local.updatePanelFile(data, (file) => ({ ...file, view }));
      domains = foundDomains(local.panelFile(data), view, place);
    } catch {
      // The panel shows what it had.
    }
  };

  /**
   * Marks the Vercel projects a send or a pick just put in a Flashlit project, in what this computer
   * keeps of the reading's answer, which came before the scan made the project.
   * @param {string[]} ids @param {{ name: string, url: string }} project
   */
  const markFiled = (ids, project) =>
    local.updatePanelFile(data, (file) => {
      const kept = file.answers.vercel;
      if (!kept?.resources) return file;
      const resources = kept.resources.map((/** @type {any} */ each) =>
        ids.includes(String(each.externalId)) ? { ...each, project: { name: project.name, url: project.url } } : each,
      );
      return { ...file, answers: { ...file.answers, vercel: { ...kept, resources } } };
    });

  /** The setup's last step: one question about the team's tokens, when any has no home (ADR 0084). */
  const thenKeys = (/** @type {string} */ say) => {
    const question = sortQuestion(data);
    if (question?.next !== 'confirm_keys') {
      // Every key had its home already; with no key, or no provider connected, the step is left out.
      const matched = usesVercel() ? matchedLine(data) : null;
      if (matched) step(data, 'tokens', 'done', matched);
      finishSetup(data);
      return answer(say, 'done', usesVercel() ? domains : {});
    }
    // `sortQuestion` set the panel's tokens step, with a row a token. The domains come last (`keys save`).
    return print({ ...question, say: `${say}\n${question.say}` });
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

  switch (command) {
    case 'start':
      // Connecting comes first, so the panel shows the organization before anything else happens.
      if (organization) return connectedThenScan(` ${STEPS_SHOWN}`);
      step(data, 'connect', 'now', 'Approve the connection in your browser, which Claude opens next', { begin: true });
      return print({ ...OFFLINE, say: `${OFFLINE.say} ${BROWSER_NEXT} ${STEPS_SHOWN}` });
    case 'scan':
      return print(scanHere());
    case 'status': {
      // "It runs on Vercel" scans again with Vercel in, for its own prompt.
      if (flag('--vercel')) return print(scanHere(true));
      // The person's answer about connecting Vercel's CLI, asked on its own before the one question
      // that sends (round 5): `--connect vercel` sets the CLI up here, `--skip vercel` leaves it out.
      if (valueOf('--connect') === 'vercel' || valueOf('--skip') === 'vercel') {
        chooseCli(data, key, flag('--connect'));
        if (!flag('--connect')) {
          // A reading kept earlier, as by the panel's Read again, goes nowhere on this no.
          local.rmQuietly(join(data, 'reading.json'));
          return print({ say: 'Vercel is left out: nothing of it is read.', ...sendQuestion(data, key) });
        }
        const first = await next();
        // Signed out: its sign-in opens, as the question said, and this run waits for it (round 6).
        const then = first.next === 'login' && organization ? await signInHere(cliAt()) : first;
        if (then.next !== 'send') return print(then);
        const team = 'team' in then && typeof then.team === 'string' ? ` to ${then.team}` : '';
        askAbout(data, key, 'setup', 'id' in then && typeof then.id === 'string' ? then.id : null, VERCEL.yes);
        step(data, 'providers', 'done', `${VERCEL.name} is connected`);
        // Read while the person reads the question: it sends nothing, and `send` then only sends.
        readAhead(SELF, data);
        return print({
          say: `Vercel is connected through your Vercel CLI, signed in${team}. I'm reading your Vercel team here while you decide; nothing is shared before your yes.`,
          ...sendQuestion(data, key),
        });
      }
      // On a yes, from an older skill: the CLI's steps, then the send.
      step(data, 'answer', 'done', 'You approved what is shared');
      const then = await next();
      if (then.next === 'send' && usesVercel()) step(data, 'providers', 'done', `${VERCEL.name} is connected`);
      return print(then);
    }
    case 'install':
      return print(await installStep(data));
    case 'login':
      return print(await loginStep(data, rest[0] === 'wait'));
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
    case 'team': {
      const id = rest[0];
      if (!config || !organization || !id || !/^[A-Za-z0-9_-]{1,100}$/.test(id))
        return answer('Name a team by its ID, as status listed it.', 'team');
      local.saveConfig(data, { ...config, accounts: { ...config.accounts, vercel: { [id]: [organization.id] } } });
      // The person named the team themself, for this repo's setup; what its question covers stays.
      askAbout(data, key, 'setup', id, askedAbout(data, key, 'setup').yes);
      return answer('I read that Vercel team from now on.', 'status');
    }
    case 'read': {
      // Read here and keep it until the person's yes in the chat. Once they have said yes to a first
      // send, the panel's "Read again" and the session-start reading send too; before that, only `send`
      // sends anything about Vercel, whoever runs `read`. `--keep` keeps it even then.
      if (flag('--later')) {
        const cli = await findCli(VERCEL, data);
        if (!('problem' in cli)) await addLater(cli, data);
        return;
      }
      const owner = valueOf('--stale');
      const answered = flag('--more') ? answerMore(data, VERCEL, String(valueOf('--more'))) : null;
      if (answered) return print(answered);
      const agreed = covered(data, 'vercel');
      try {
        const shared = local.panelFile(data).answers.vercel?.account ?? null;
        const step = await readVercel(agreed > 0 && !flag('--keep'), shared, 'read', agreed);
        // What a newer recipe reads is asked about once, after the reading the yes already covers.
        const more = step.next === 'done' ? moreToAsk(data, VERCEL) : null;
        if (owner !== undefined) return;
        print({ ...step, ...(more ? { next: 'confirm_more', confirm: more.question } : domains) });
      } catch (error) {
        // Its class says whose move it is (ADR 0083): the panel shows it as a quiet line or a warning.
        const { problem, message } = failure(error);
        round({
          outcome: 'failed',
          signedOut: problem.class === 'sign_in',
          message,
          class: problem.class,
          reason: problem.reason,
        });
        if (owner === undefined) throw error;
        // A background reading's problem is said at the next session start only when the person can
        // act on it, or nothing has arrived for days; one that passes is read again then, unsaid.
        const sentAt = local.state(data).providers.vercel?.sentAt ?? null;
        const said = urgent(problem, sentAt) ? message : null;
        local.updateRun(data, 'vercel', { triedAt: new Date().toISOString(), problem: said });
      } finally {
        if (owner !== undefined) local.releaseLock(data, owner);
      }
      return;
    }
    case 'send': {
      if (!config || !organization) return print(OFFLINE);
      // On the yes to what `read` asked, which names the reading alone: no scan goes with it.
      if (flag('--reading')) {
        const sent = await sendKept('read');
        return sent
          ? answer(sent, 'done', domains)
          : answer('The reading you were asked about no longer waits here, so nothing was sent.', 'read');
      }
      // A repo never scanned here was never asked about: its scan comes first, and then its question.
      if (!local.panelFile(data).scanned[key]) return connectedThenScan();
      // Run on the person's yes to sending (ADR 0081).
      step(data, 'answer', 'done', 'You approved what is shared');
      const reads = usesVercel();
      let vercelSent = '';
      step(data, 'send', 'now', reads ? `Reading ${VERCEL.name}, then syncing it with the scan` : 'Syncing the scan');
      // Only where this repo's question named Vercel: a reading another repo kept waits for its own yes.
      if (reads) {
        // The reading the setup started once Vercel was connected, if it is still at it (round 6).
        await untilReadAhead(data);
        vercelSent = await sendKept('setup');
        if (!vercelSent) {
          // None kept of the team the question named: it is read now (ADR 0088). A step it needs first,
          // such as a sign-in, or a yes to another team, comes back to the session, and `send` runs again.
          const asked = askedAbout(data, key, 'setup');
          const then = await readVercel(true, asked.team ?? '', 'setup', asked.yes);
          if (then.next !== 'done') {
            step(data, 'send', 'now', `${VERCEL.name} needs one more step: answer in the chat`);
            return print(then);
          }
          vercelSent = then.say;
        }
      }
      const report = detect(place.root);
      const filed = await flashlit.sendScan(base, organization.key, {
        repo: report.repo,
        linkedIds: report.linkedIds,
        findings: report.findings,
        scannerVersion: report.scannerVersion,
      });
      const unread = report.findings.filter((finding) => finding.service !== 'vercel').map((finding) => finding.name);
      const ids = filed.vercel.map((/** @type {any} */ each) => String(each.externalId));
      local.updatePanelFile(data, (file) => ({
        ...file,
        repos: {
          ...file.repos,
          [key]: {
            remote: report.repo.remote,
            project: { name: filed.project.name, url: filed.project.url },
            vercel: ids,
            unread,
          },
        },
      }));
      markFiled(ids, filed.project);
      await keepView();
      const project = `${shown(filed.project.name)} is now a project in Flashlit: ${filed.project.url}`;
      const matched =
        filed.vercel.length > 0
          ? ` Matched to your Vercel project ${list(filed.vercel.map((/** @type {any} */ each) => shown(each.name)))} by its Git address.`
          : '';
      const sent = vercelSent ? ` ${vercelSent}` : '';
      step(data, 'send', 'done', `${shown(filed.project.name)} is in Flashlit`);
      if (
        reads &&
        filed.vercel.length === 0 &&
        filed.pick.length > 0 &&
        report.repo.remote &&
        !local.noVercelFor(data, report.repo.remote)
      ) {
        step(data, 'send', 'now', `Synced. Which ${VERCEL.name} project is this app? Answer in the chat`);
        return answer(`${project}.${sent} No Vercel project matched this repo by its Git address.`, 'pick', {
          pick: filed.pick.map((/** @type {any} */ each) => ({ externalId: each.externalId, name: plain(each.name) })),
          question: 'Which of these Vercel projects is this app?',
        });
      }
      return thenKeys(`${project}.${matched}${sent}`);
    }
    case 'link': {
      const filed = filedRepo(local.panelFile(data), place);
      const choice = rest[0];
      if (!config || !organization || !filed?.remote || !choice)
        return answer('Send the repo to Flashlit first.', 'send');
      step(data, 'send', 'done', `${shown(filed.project.name)} is in Flashlit`);
      if (choice === 'none') {
        local.rememberNoVercel(data, filed.remote);
        await keepView();
        return thenKeys('OK: this app has no Vercel project.');
      }
      const linked = await flashlit.sendLink(base, organization.key, {
        remote: filed.remote,
        provider: 'vercel',
        externalId: choice,
      });
      local.updatePanelFile(data, (file) => ({
        ...file,
        repos: {
          ...file.repos,
          [key]: { ...filed, vercel: [...new Set([...filed.vercel, linked.linked.externalId])] },
        },
      }));
      markFiled([String(linked.linked.externalId)], linked.project);
      await keepView();
      return thenKeys(
        `I matched ${shown(linked.project.name)} to your Vercel project ${shown(linked.linked.name)}: ${linked.project.url}`,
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
        if (saved.next === 'done') {
          const matched = rest[1] === 'none' ? null : matchedLine(data);
          if (matched) step(data, 'tokens', 'done', matched);
          if (finishSetup(data)) return print({ ...saved, ...domains });
        }
        return print(saved);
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
      return print({
        ...panelAnswer({ data, organization, place, hasCli: findOnPath('vercel') !== null }),
        plugin: { autoUpdate: from ? local.autoUpdateState(from.marketplace) : null },
        links: {
          connections: new URL('/settings/connections', base).toString(),
          tokens: 'https://vercel.com/account/tokens',
        },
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
          'Commands: scan, status, install, login [wait], connect [wait], team <id>, read, send, link <id>|none, keys, view, inbox, panel, hook, autoupdate [on], update',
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
