// @ts-check
// Where each of a Vercel team's tokens belongs (ADR 0077, ADR 0084): the numbered tokens the setup
// and "sort my tokens" ask about, saving what the person said of them, and a project's tokens from
// the panel's Choose keys. It works on what this computer keeps (`local.mjs`) and sends only through
// `flashlit.mjs`. It runs no CLI, and never sees a token's value: Vercel gives the CLI none.

import { join } from 'node:path';

import * as local from './local.mjs';
import { list, plain, shown } from './quote.mjs';
import { step } from './setup.mjs';
import * as flashlit from './flashlit.mjs';

/** The numbers `keys sort` last gave, so `keys save` takes them back and the session never handles an ID. */
const NUMBERS = 'key-numbers.json';
const ENDED = /** @type {Record<string, string>} */ ({
  expired: 'expired',
  revoked: 'was revoked',
  inactive: 'went inactive',
  removed: 'is gone',
});

/** Why Flashlit proposed a home, in words; null for one a person chose. @param {any} reason */
export function because(reason) {
  switch (reason?.kind) {
    case 'successor':
      return `a token of the same name ${ENDED[reason.ended] ?? 'ended'}, and this was its home`;
    case 'name':
      return `its name holds ${shown(reason.match)}`;
    case 'only_project':
      return 'it reaches only this team, which has one project';
    case 'no_link':
      return 'nothing links it to one project';
    case 'guess':
      return "Claude's guess";
    default:
      return null;
  }
}

/**
 * A token's home: the whole team, or its projects by their Vercel IDs.
 * @typedef {'team' | { projects: string[] }} Home
 * @typedef {{ id: string, name: string, expiresAt: string | null, home: Home | null, note: string | null,
 *   noteBy: string | null, proposal: { home: Home, reason: any, note: string | null } | null }} KeyToken
 */

/**
 * The team's live tokens, numbered: those with no home first, each with Flashlit's proposal, then
 * those with one. Null before a reading whose answer gave homes (a Flashlit before ADR 0084).
 * @param {any} summary the last reading's summary @param {any} answer what Flashlit answered it, as kept
 */
export function keyLines(summary, answer) {
  if (!summary?.tokens || answer?.account !== summary.account.id || !answer.keys) return null;
  const homes = new Map(answer.keys.keys.map((/** @type {any} */ each) => [each.id, each]));
  const proposals = new Map(answer.keys.proposals.map((/** @type {any} */ each) => [each.key, each]));
  /** @type {KeyToken[]} */
  const tokens = summary.tokens.map((/** @type {any} */ token) => {
    const kept = homes.get(token.id);
    const proposal = proposals.get(token.id);
    return {
      id: String(token.id),
      name: String(token.name),
      expiresAt: token.expiresAt ?? null,
      home: kept?.home ?? null,
      note: kept?.note ?? null,
      noteBy: kept?.noteBy ?? null,
      proposal: kept?.home || !proposal ? null : { home: proposal.home, reason: proposal.reason, note: proposal.note },
    };
  });
  const ordered = [...tokens.filter((token) => !token.home), ...tokens.filter((token) => token.home)];
  // The Flashlit project each Vercel project is in, if any: a home is a Vercel project, which a
  // person may never have scanned (ADR 0088).
  const inFlashlit = new Map(
    (answer.resources ?? []).map((/** @type {any} */ resource) => [
      resource.externalId,
      resource.project?.name ?? null,
    ]),
  );
  /** @type {{ number: number, id: string, name: string, flashlit: string | null }[]} */
  const projects = summary.projects.map((/** @type {any} */ project, /** @type {number} */ index) => ({
    number: index + 1,
    id: String(project.id),
    name: String(project.name),
    flashlit: inFlashlit.get(project.id) ?? null,
  }));
  return {
    account: String(summary.account.id),
    tokens: ordered.map((token, index) => ({ line: index + 1, ...token })),
    projects,
  };
}

/**
 * A home in words: the whole team, or its Vercel projects' names in quotes, said as Vercel projects
 * so none reads as a Flashlit project (ADR 0088).
 * @param {any} home @param {Map<string, string>} names
 */
const homeWords = (home, names) =>
  home === 'team'
    ? 'the whole team'
    : `the Vercel project${home.projects.length > 1 ? 's' : ''} ${list(home.projects.map((/** @type {string} */ id) => shown(names.get(id) ?? id)))}`;

/**
 * The one question about the team's tokens, at the end of the setup or on "sort my tokens": every
 * token by its number, with its home or Flashlit's proposal and why, and its note; and the team's
 * projects by number. Null when there are no tokens to sort.
 * @param {string} data
 */
export function sortQuestion(data, args = /** @type {string[]} */ ([])) {
  const file = local.panelFile(data);
  const sorted = keyLines(file.summaries.vercel, file.answers.vercel);
  if (!sorted || sorted.tokens.length === 0) return null;
  // Claude's guessed notes, `--guess <line> "<note>"`, kept here by token so the prompt's list and the
  // panel show them before the person answers, and `keys save` saves them on that yes (round 4).
  const before = local.readJson(join(data, NUMBERS));
  /** @type {Record<string, string>} */
  const guesses = before?.account === sorted.account && before?.guesses ? { ...before.guesses } : {};
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] !== '--guess') continue;
    const token = sorted.tokens.find((each) => each.line === Number(args[index + 1]));
    const text = String(args[index + 2] ?? '').trim();
    index += 2;
    if (!token || !text) continue;
    if (text.length > 200) return { say: 'A note can be 200 characters at most.', next: 'stop' };
    if (flashlit.looksSecret(text))
      return { say: 'That note looks like it holds a key, so nothing was kept.', next: 'stop' };
    guesses[token.id] = text;
  }
  local.writeJson(join(data, NUMBERS), {
    account: sorted.account,
    tokens: sorted.tokens.map((token) => [token.line, token.id]),
    projects: sorted.projects.map((project) => [project.number, project.id]),
    guesses,
  });
  const names = new Map(sorted.projects.map((project) => [project.id, project.name]));
  const short = (/** @type {any} */ home) =>
    home === 'team'
      ? 'whole team'
      : home.projects.map((/** @type {string} */ id) => plain(names.get(id) ?? id)).join(', ');
  // A row a token without a home, for the panel's tokens step and the prompt's preview. An earlier
  // token's note comes with its home, so it is shown before the yes that saves it.
  const rows = sorted.tokens
    .filter((token) => !token.home)
    .map((token) => {
      const note = token.note ?? token.proposal?.note ?? null;
      const said = note ?? guesses[token.id];
      return {
        line: token.line,
        name: plain(token.name),
        home: token.proposal ? short(token.proposal.home) : 'no project proposed',
        note: said ? plain(said, 100) : null,
        guess: Boolean(said && !note),
      };
    });
  const open = rows.length > 0;
  if (open) step(data, 'tokens', 'now', 'Check the proposed projects in the chat', { rows });
  return {
    // The prompt's own list, drawn the same every time (round 4).
    ...(open ? { preview: keyList(rows) } : {}),
    say: `API keys at Vercel, which it calls tokens: ${
      open
        ? `${String(rows.length)} of ${String(sorted.tokens.length)} not matched to a project yet.`
        : `all ${String(sorted.tokens.length)} matched.`
    }`,
    next: open ? 'confirm_keys' : 'keys_sorted',
    tokens: sorted.tokens.map((token) => ({
      line: token.line,
      name: plain(token.name),
      ...(token.home ? { home: homeWords(token.home, names) } : {}),
      ...(token.proposal
        ? {
            proposed: homeWords(token.proposal.home, names),
            because: because(token.proposal.reason),
            ...(token.proposal.note ? { proposedNote: shown(token.proposal.note, 100) } : {}),
          }
        : {}),
      note: token.note ? shown(token.note, 100) : null,
      ...(token.note ? { noteBy: token.noteBy } : {}),
    })),
    // Each Vercel project, and the Flashlit project it's in, or null when it's in none yet.
    projects: sorted.projects.map((project) => ({
      number: project.number,
      name: plain(project.name),
      flashlit: project.flashlit === null ? null : plain(project.flashlit),
    })),
  };
}

/**
 * The keys with no home, for a prompt's narrow preview (round 8): a short line a key, under the Vercel
 * project proposed for it. What is the same for all of them is said once, below.
 * @param {{ line: number, name: string, home: string, note: string | null, guess: boolean }[]} rows
 */
function keyList(rows) {
  const noted = rows.filter((row) => row.note);
  const guessed = noted.length > 0 && noted.every((row) => row.guess);
  const groups = [...new Set(rows.map((row) => row.home))].map((home) => {
    const lines = rows
      .filter((row) => row.home === home)
      .map((row) => {
        const note = row.note ? ` · ${row.note}${row.guess && !guessed ? ' (guess)' : ''}` : '';
        return `- **${String(row.line)}** ${row.name}${note}`;
      });
    return [`**${home}**`, ...lines, ''].join('\n');
  });
  const change = `To change one, answer with Other, such as "${String(rows.at(-1)?.line)} = whole team".`;
  return [...groups, `${guessed ? "The notes are Claude's guesses. " : ''}${change}`].join('\n');
}

/**
 * The setup's end for the API keys: checks the panel's step off, but not on a no to matching them, and
 * says this project's keys for the last message, so keys matched before this setup, which nothing asks
 * about, are named too. '' before a reading gave homes.
 * @param {string} data @param {any} repo the repo as it was filed, with its linked Vercel projects
 * @param {boolean} refused
 */
export function keysFound(data, repo, refused) {
  /** @type {string[]} */
  const ids = repo?.linked?.vercel ?? [];
  const file = local.panelFile(data);
  const tokens = keyLines(file.summaries.vercel, file.answers.vercel)?.tokens;
  if (!tokens) return '';
  const own = tokens.filter(
    ({ home }) => home !== null && home !== 'team' && home.projects.some((id) => ids.includes(id)),
  );
  const left = tokens.filter((token) => !token.home).length;
  const team = tokens.filter(({ home }) => home === 'team').length;
  const matched =
    own.length > 0 ? `API keys of this project: ${String(own.length)}` : 'API keys are matched to projects';
  if (tokens.length === 0) {
    step(data, 'tokens', 'done', 'No API keys at Vercel');
    return 'Vercel has no API keys, which it calls tokens, for your team.';
  }
  if (!refused && left < tokens.length)
    step(data, 'tokens', 'done', `${matched}${left > 0 ? `, not matched: ${String(left)}` : ''}`);
  return [
    own.length > 0
      ? `This project's API keys at Vercel, which it calls tokens: ${list(own.map((token) => shown(token.name)))}.`
      : `None of the ${String(tokens.length)} API keys at Vercel, which it calls tokens, is this project's own.`,
    ...(team > 0 ? [`For the whole team: ${String(team)}.`] : []),
    ...(left > 0 ? [`Not matched yet: ${String(left)}.`] : []),
  ].join(' ');
}

/**
 * `keys save`: what the person said, by the numbers `keys sort` gave, or by IDs after `--ids`, as the
 * panel names them. `all` saves every proposal; `3` saves line 3's; `3=team` makes it the whole team's;
 * `3=1,4` gives it projects 1 and 4. `--note 3 <text>` is the person's note on it; `--guess 3 <text>`
 * the session's, which the person said yes to. An empty text clears a note. `none` is their no.
 * @param {string} data @param {local.Config | null} config @param {string} base @param {string[]} args @param {() => Promise<void>} keepView
 */
export async function saveKeys(data, config, base, args, keepView) {
  if (args[0] === 'none') {
    await keepView();
    return { say: 'Nothing was saved. The proposals stay in the panel.', next: 'done' };
  }
  const organization = config?.organizations[0];
  const file = local.panelFile(data);
  const sorted = keyLines(file.summaries.vercel, file.answers.vercel);
  if (!organization || !sorted) return { say: 'Read Vercel first, then sort its tokens.', next: 'read' };
  const byId = args.includes('--ids');
  const numbers = byId ? null : local.readJson(join(data, NUMBERS));
  if (!byId && numbers?.account !== sorted.account)
    return { say: 'The numbers are from another reading: sort the tokens again.', next: 'sort_keys' };
  const live = new Map(sorted.tokens.map((token) => [token.id, token]));
  const ids = new Set(sorted.projects.map((project) => project.id));
  const lookup = (/** @type {[number, string][]} */ pairs, /** @type {string} */ ref) =>
    byId ? ref : (new Map(pairs).get(Number(ref)) ?? '');
  const tokenOf = (/** @type {string} */ ref) => live.get(lookup(numbers?.tokens ?? [], ref));

  /** @type {Map<string, Record<string, unknown>>} */
  const choices = new Map();
  const choose = (/** @type {string} */ id, /** @type {Record<string, unknown>} */ choice) =>
    choices.set(id, { ...choices.get(id), key: id, ...choice });
  const proposed = (/** @type {any} */ token) =>
    choose(token.id, {
      home: token.proposal.home,
      reason: token.proposal.reason,
      // An earlier token's note comes with its home, unless this one has a note of its own.
      ...(token.proposal.note && !token.note ? { note: token.proposal.note, noteBy: 'person' } : {}),
    });
  const wrong = (/** @type {string} */ ref) => ({
    say: `There's no ${byId ? 'token' : 'line'} ${shown(ref)}: sort the tokens again, then say which.`,
    next: 'sort_keys',
  });

  for (let index = 0; index < args.length; index += 1) {
    const part = String(args[index]);
    if (part === '--ids') continue;
    if (part === '--note' || part === '--guess') {
      const token = tokenOf(String(args[index + 1]));
      const text = String(args[index + 2] ?? '').trim();
      index += 2;
      if (!token) return wrong(String(args[index - 1]));
      if (text.length > 200) return { say: 'A note can be 200 characters at most.', next: 'stop' };
      if (flashlit.looksSecret(text))
        return { say: 'That note looks like it holds a key, so nothing was saved.', next: 'stop' };
      choose(token.id, text ? { note: text, noteBy: part === '--guess' ? 'claude' : 'person' } : { note: null });
    } else if (part === 'all') {
      for (const token of sorted.tokens) if (token.proposal) proposed(token);
    } else {
      const [ref = '', home] = part.split('=');
      const token = tokenOf(ref);
      if (!token) return wrong(ref);
      if (home === undefined) {
        if (!token.proposal)
          return { say: `${shown(token.name)} has no proposal: say where it belongs.`, next: 'stop' };
        proposed(token);
      } else if (home === 'team') {
        choose(token.id, { home: 'team', reason: null });
      } else {
        const projects = home.split(',').map((each) => lookup(numbers?.projects ?? [], each));
        if (projects.some((id) => !ids.has(id))) return wrong(home);
        choose(token.id, { home: { projects: [...new Set(projects)] }, reason: null });
      }
    }
  }
  // Claude's guessed notes the prompt showed, for tokens the person gave none of their own.
  for (const [id, text] of Object.entries(numbers?.guesses ?? {})) {
    const choice = choices.get(id);
    if (choice && !('note' in choice) && !live.get(id)?.note) choose(id, { note: text, noteBy: 'claude' });
  }
  if (choices.size === 0) return { say: 'Nothing to save.', next: 'done' };

  /** @type {any} */
  let saved = null;
  const all = [...choices.values()];
  for (let start = 0; start < all.length; start += 100) {
    saved = await flashlit.sendKeyChoices(base, organization.key, {
      provider: 'vercel',
      account: sorted.account,
      choices: all.slice(start, start + 100),
    });
  }
  local.updatePanelFile(data, (kept) =>
    kept.answers.vercel?.account === sorted.account
      ? {
          ...kept,
          answers: {
            ...kept.answers,
            vercel: { ...kept.answers.vercel, keys: saved.keys, resources: saved.resources },
          },
        }
      : kept,
  );
  await keepView();
  const names = new Map(sorted.projects.map((project) => [project.id, project.name]));
  // The keys by their home, so it is said once.
  /** @type {Map<string, string[]>} */
  const homes = new Map();
  for (const choice of all) {
    if (!choice.home) continue;
    const words = homeWords(choice.home, names);
    homes.set(words, [...(homes.get(words) ?? []), shown(live.get(String(choice.key))?.name)]);
  }
  const notes = all.filter((choice) => choice.note !== undefined).length;
  return {
    say: [
      ...[...homes].map(([words, keys]) => `Matched to ${words}: ${list(keys)}.`),
      notes > 0 ? `${notes === 1 ? 'One note' : `${String(notes)} notes`} saved.` : '',
    ]
      .filter(Boolean)
      .join(' '),
    next: 'done',
  };
}

/**
 * `keys <project> [<token>…]`: exactly the tokens a Vercel project uses, as the panel's Choose keys
 * names them (ADR 0077). What this computer keeps of each token's home follows, until the next reading.
 * @param {string} data @param {local.Config | null} config @param {string} base @param {string[]} args @param {() => Promise<void>} keepView
 */
export async function chooseKeys(data, config, base, args, keepView) {
  const [first, ...chosen] = args;
  const summary = local.panelFile(data).summaries.vercel;
  const organization = config?.organizations[0];
  const project = summary?.projects.find((/** @type {any} */ each) => each.id === first);
  if (!organization || !summary || !project)
    return { say: 'Read Vercel first, then choose the tokens of one of its projects.', next: 'read' };
  const names = new Map((summary.tokens ?? []).map((/** @type {any} */ token) => [token.id, token.name]));
  const set = await flashlit.sendKeys(base, organization.key, {
    provider: 'vercel',
    account: summary.account.id,
    project: project.id,
    keys: chosen.filter((id) => names.has(id)),
  });
  local.updatePanelFile(data, (kept) => {
    const known = kept.answers.vercel;
    if (known?.account !== summary.account.id) return kept;
    const resources = known.resources.some((/** @type {any} */ each) => each.externalId === set.resource.externalId)
      ? known.resources.map((/** @type {any} */ each) =>
          each.externalId === set.resource.externalId ? set.resource : each,
        )
      : [...known.resources, set.resource];
    return { ...kept, answers: { ...kept.answers, vercel: { ...known, resources, keys: withProject(known.keys) } } };
  });
  await keepView();
  const used = set.resource.keys.map((/** @type {string} */ id) => shown(names.get(id) ?? id));
  return {
    say:
      used.length > 0
        ? `${shown(project.name)} uses ${list(used)}.`
        : `${shown(project.name)} uses none of the team's tokens.`,
    next: 'done',
    keys: set.resource.keys,
  };

  /**
   * Each token's home with this project's choice in it: a token chosen here has its projects, never
   * the whole team, and no reason; one taken off it keeps its other projects, or has none.
   * @param {any} keys
   */
  function withProject(keys) {
    if (!keys) return keys;
    const uses = new Set(set.resource.keys);
    const homes = keys.keys.map((/** @type {any} */ each) => {
      const others = (each.home?.projects ?? []).filter((/** @type {string} */ id) => id !== project.id);
      const projects = uses.has(each.id) ? [...others, project.id] : others;
      if (!uses.has(each.id) && others.length === (each.home?.projects ?? []).length) return each;
      return { ...each, home: projects.length > 0 ? { projects } : null, reason: null };
    });
    const sorted = new Set(
      homes.filter((/** @type {any} */ each) => each.home).map((/** @type {any} */ each) => each.id),
    );
    return { keys: homes, proposals: keys.proposals.filter((/** @type {any} */ each) => !sorted.has(each.key)) };
  }
}
