import { expect, mock, test } from 'claude-code/testing';
import type { Mounted, TestBody } from 'claude-code/testing';

import { register } from './panel';

// The panel as `fl.mjs panel` describes an organization with two projects: the repo's, on Vercel and
// Supabase, and another on Supabase, with a service waiting for an OK and a task.
const NOW = new Date().toISOString();
const WEB = '11111111-1111-4111-8111-111111111111';
const SHOP = '22222222-2222-4222-8222-222222222222';
const RESEND = '44444444-4444-4444-8444-444444444444';
// The services of web, and the one of shop.
const VERCEL_CARD = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SUPABASE_CARD = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SHOP_CARD = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const OWN_VERSION = '0.4.0';

/** A card's field, as a test rewrites one. */
interface Row {
  id: string;
  label: string;
  value: object;
}

const card = (serviceId: string, provider: string, title: string, rows: unknown[], vercel: unknown = null) => ({
  serviceId,
  provider,
  title,
  kind: provider === 'vercel' ? 'Hosting' : 'Database',
  subtitle: null,
  type: provider === 'vercel' ? 'vercel' : 'service',
  source: provider === 'vercel' ? 'Imported from Vercel' : 'Found by a scan',
  notSeenInLatestScan: false,
  rows,
  vercel,
});

const VIEW = {
  organization: { id: '33333333-3333-4333-8333-333333333333', name: 'Kancl' },
  at: NOW,
  projects: [
    {
      id: WEB,
      name: 'web',
      color: 'blue',
      status: 'live',
      clientName: null,
      repo: 'github.com/acme/web',
      bucket: null,
      url: `https://flashlit.example/projects/${WEB}`,
      waiting: 1,
      cards: [
        card(
          VERCEL_CARD,
          'vercel',
          'Vercel',
          [
            { id: 'status', label: 'Status', value: { type: 'status', word: 'Running', detail: '', tone: 'ok' } },
            { id: 'cost', label: 'Cost this month', value: { type: 'text', text: 'USD 3.20', mono: false } },
            {
              id: 'keys',
              label: 'API keys',
              value: {
                type: 'keys',
                items: [{ id: 'k1', name: 'Web deploy', expiry: '21 Dec 2026 · in 26 days', tone: 'ok' }],
                more: 0,
                stale: null,
                unassigned: null,
                manage: null,
              },
            },
            {
              id: 'deployments',
              label: 'Deployments, 30 days',
              value: { type: 'metric', total: '192', days: [1, 4, 2, 8] },
            },
          ],
          { account: 'team_acme', project: 'prj_web' },
        ),
        card(SUPABASE_CARD, 'supabase', 'Supabase', [
          { id: 'price', label: 'Plan and price', value: { type: 'text', text: 'Pro · $25/mo', mono: false } },
          { id: 'env', label: 'Env var names', value: { type: 'list', items: ['SUPABASE_URL'], more: 0 } },
        ]),
      ],
    },
    {
      id: SHOP,
      name: 'shop',
      color: 'red',
      status: 'dev',
      clientName: 'Harbor',
      repo: 'github.com/acme/shop',
      bucket: null,
      url: `https://flashlit.example/projects/${SHOP}`,
      waiting: 0,
      cards: [
        card(SHOP_CARD, 'supabase', 'Supabase', [
          { id: 'price', label: 'Plan and price', value: { type: 'text', text: 'Free', mono: false } },
        ]),
      ],
    },
  ],
  providers: [
    {
      provider: 'vercel',
      title: 'Vercel',
      summary: '1 account · 1 project',
      monthly: '$20',
      trial: null,
      accounts: [{ name: 'Acme Team', owner: 'You', monthly: '$20', plan: 'pro', reads: 'Through the Vercel CLI' }],
      projects: [{ id: WEB, name: 'web', color: 'blue' }],
      unassigned: 0,
    },
    {
      provider: 'supabase',
      title: 'Supabase',
      summary: '1 account · 2 projects',
      monthly: '$25',
      trial: null,
      accounts: [{ name: 'Acme', owner: 'You', monthly: '$25', plan: null, reads: 'Entered by hand' }],
      projects: [
        { id: SHOP, name: 'shop', color: 'red' },
        { id: WEB, name: 'web', color: 'blue' },
      ],
      unassigned: 0,
    },
  ],
  tasks: [
    {
      id: 'key-expiring:k1',
      kind: 'key-expiring',
      severity: 'warning',
      title: 'Web deploy expires in 26 days',
      summary: 'Make a new token at Vercel before it expires.',
      step: {
        text: 'Create a new key at Vercel for Acme.',
        link: { label: 'Open keys at Vercel', url: 'https://vercel.example/tokens' },
      },
      due: '21 Dec',
      project: { id: WEB, name: 'web' },
      url: 'https://flashlit.example/?task=key-expiring%3Ak1',
    },
    {
      id: 'suggestions-waiting:web',
      kind: 'suggestions-waiting',
      severity: 'info',
      title: '1 service waits for approval',
      summary: 'Found in web by a scan.',
      due: null,
      project: { id: WEB, name: 'web' },
      url: 'https://flashlit.example/?task=suggestions-waiting%3Aweb',
    },
    {
      id: 'suggestions-waiting:new-projects',
      kind: 'suggestions-waiting',
      severity: 'info',
      title: '1 service waits for a new project',
      summary: 'Recorded by Claude Code for a project that does not exist yet.',
      due: null,
      project: null,
      url: 'https://flashlit.example/?task=suggestions-waiting%3Anew-projects',
    },
  ],
  suggestions: [
    {
      id: '44444444-4444-4444-8444-444444444444',
      name: 'Resend',
      provider: 'resend',
      kind: 'Email',
      project: { id: WEB, name: 'web' },
    },
  ],
  fields: {
    vercel: [
      { id: 'status', label: 'Status' },
      { id: 'cost', label: 'Cost this month' },
      { id: 'keys', label: 'API keys' },
      { id: 'deployments', label: 'Deployments, 30 days' },
    ],
    service: [
      { id: 'price', label: 'Plan and price' },
      { id: 'env', label: 'Env var names' },
    ],
  },
  defaults: { vercel: ['status', 'deployments'], service: ['price', 'env'] },
  links: { home: 'https://flashlit.example/', services: 'https://flashlit.example/services' },
};

const PANEL = {
  status: { state: 'connected', action: 'refresh', text: 'Vercel connected', readAt: NOW },
  organization: 'Kancl',
  repo: { name: 'web', remote: 'github.com/acme/web', filed: null },
  team: {
    account: { id: 'team_acme' },
    tokens: [
      { id: 'token_web', name: 'Web deploy', expiresAt: null },
      { id: 'token_ci', name: 'ci', expiresAt: null },
    ],
    projects: [
      { id: 'prj_web', name: 'web', keys: ['token_web'], thisRepo: true, flashlit: { name: 'web' } },
      { id: 'prj_blog', name: 'blog', keys: [], thisRepo: false, flashlit: null },
    ],
  },
  view: VIEW,
};

/** The same panel where no Vercel project is this repo's yet: two are in no Flashlit project. */
const UNMATCHED = {
  ...PANEL,
  team: {
    ...PANEL.team,
    projects: [
      { id: 'prj_shop', name: 'shop', keys: [], thisRepo: false, flashlit: { name: 'shop' } },
      { id: 'prj_blog', name: 'blog', keys: [], thisRepo: false, flashlit: null },
      { id: 'prj_docs', name: 'docs', keys: [], thisRepo: false, flashlit: null },
    ],
  },
};

const PANE = {
  plugin: 'flashlit',
  component: 'Pane',
  requestId: 'flashlit',
  props: {
    title: 'Flashlit',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 60 },
    view: {},
  },
} as const;

/** The engine beneath the panel: each call it makes answered, and every script run recorded. */
/**
 * The engine beneath the panel on a computer whose Node.js is `node` (its `--version`, or null for
 * none): the plugin's scripts answer only on Node.js 22 or newer.
 */
function engine(
  on: Parameters<TestBody>[1],
  runs: string[][],
  panel: object = PANEL,
  stored: unknown[][] = [],
  node: string | null = 'v24.1.0',
  /** When the plugin's state files last changed; without it, the panel has no data folder to look at. */
  stateChangedAt?: () => number,
  /** A test's own answer to a step of the script, or undefined for the usual one. */
  answers?: (argv: readonly string[]) => Promise<object> | undefined,
  /**
   * What the panel's store already keeps, the panes it opened, whether the session is in a repo, and
   * whether the host `fails` to say which, and what was closed.
   */
  pane: { kept?: Record<string, unknown>; opened?: string[]; inRepo?: boolean; fails?: boolean } = {},
) {
  on('command.register', () => ({ value: { command: 'flashlit' } }));
  on('ui.open', (_, e) => {
    pane.opened?.push(e.id);
    return { value: { isPlaced: true } };
  });
  on('ui.status', () => ({ value: undefined }));
  const refuse = (key: string) => {
    if (pane.fails && key.startsWith('closed:')) throw new Error('The store is gone.');
  };
  on('store.get', (_, e) => {
    refuse(e.key);
    return { value: pane.kept?.[e.key] };
  });
  on('store.set', (_, e) => {
    refuse(e.key);
    stored.push([e.key, e.value]);
    return { value: undefined };
  });
  // The plugin's own manifest, which says its version.
  on('fs.read', () => ({ value: JSON.stringify({ name: 'flashlit', version: OWN_VERSION }) }));
  // A clock that moves only when a test moves it, so the panel's own refresh waits its turn.
  const clock = mock.clock(on);
  const env: Record<string, string> = stateChangedAt ? { CLAUDE_PLUGIN_DATA: '/data' } : {};
  on('process.hookEnv', () => ({ value: env }));
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: stateChangedAt?.() ?? 0, isLink: false } }));
  on('session.cwd', () => ({ value: '/code/web/.claude/worktrees/x' }));
  // A worktree's repo is its main checkout.
  on('session.repo', () => {
    if (pane.fails) throw new Error('No repo here.');
    return {
      value: pane.inRepo === false ? null : { root: '/code/Web', remote: null, internal: false, name: null },
    };
  });
  on('session.start', (_, e) => ({ cwd: e.cwd }));
  // A shell command the chat runs answers with nothing.
  on('tool.call', () => ({ result: {} }));
  on('process.run', (_, e) => {
    runs.push([...e.argv]);
    const answer = (stdout: string, exitCode = 0) => ({
      value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
    });
    if (e.argv[1] === '--version') return node === null ? answer('', 1) : answer(`${node}\n`);
    if (node === null || Number(/^v(\d+)\./.exec(node)?.[1]) < 22) return answer('', 1);
    const command = e.argv[2];
    const own = answers?.(e.argv);
    if (own) return own.then((value) => answer(JSON.stringify(value)));
    if (command === 'panel') return answer(JSON.stringify(panel));
    if (command === 'update') return answer(JSON.stringify({ say: 'Flashlit is updated.', next: 'reload' }));
    return answer(JSON.stringify({ say: 'Done.', next: 'done' }));
  });
  return clock;
}

async function started($: Parameters<TestBody>[0]) {
  await $.session.start({ cwd: '/code/web', surface: 'desktop', isInteractive: true });
}

test("opens on the repo's project with its cards and their default fields, on every surface", async ($, on) => {
  engine(on, []);
  await started($);
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface });
    expect(await ui.find({ type: 'Text', text: /^web$/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /this repo/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /Running/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /^192$/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: 'SUPABASE_URL' })).toBeDefined();
    // A Vercel card shows its keys by default, where the panel chooses them; the cost stays off.
    expect(await ui.find({ type: 'Text', text: /Web deploy/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /USD 3\.20/ })).toBeUndefined();
    expect(await ui.find({ type: 'Button', key: 'nav-home', text: /Dashboard/ })).toBeDefined();
    // A control, filled on every surface, as VS Code fills every button that isn't dim (owner, 0.5.1).
    const nav = await ui.find({ type: 'Button', key: 'nav-home' });
    expect(nav?.props.plain).toBeUndefined();
    expect(nav?.props.dimColor).toBeUndefined();
    await ui.unmount();
  }
});

test("shows a project's own tasks on its page, without a link back to itself", async ($, on) => {
  engine(on, []);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: 'Tasks' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'Web deploy expires in 26 days' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'Soon · by 21 Dec' })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: 'task-key-expiring:k1' })).toBeUndefined();
  // Its waiting service is in its own section, not again as a task.
  expect(await ui.find({ type: 'Text', text: /waits for approval/ })).toBeUndefined();
  // Another project's page has none of web's tasks.
  await ui.press({ key: 'nav-home' });
  await ui.press({ key: `project-${SHOP}` });
  expect(await ui.find({ type: 'Text', text: 'Web deploy expires in 26 days' })).toBeUndefined();
  await ui.unmount();
});

test('says why each task is there and what to do, with a step from an older Flashlit left out', async ($, on) => {
  engine(on, []);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect(await ui.find({ type: 'Text', text: 'Make a new token at Vercel before it expires.' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'What to do: Create a new key at Vercel for Acme.' })).toBeDefined();
  const link = await ui.find({ type: 'Link', text: 'Open keys at Vercel ↗' });
  expect(link?.props.href).toBe('https://vercel.example/tokens');
  // The one without a step still says why it is there, and nothing to do is made up.
  expect(await ui.find({ type: 'Text', text: /^Recorded by Claude Code for a project/ })).toBeDefined();
  expect(await ui.findAll({ type: 'Text', text: /^What to do:/ })).toHaveLength(1);
  await ui.unmount();

  // A terminal without links would write the whole address into the box.
  const terminal = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await terminal.press({ key: 'nav-home' });
  expect(await terminal.find({ type: 'Text', text: /^What to do:/ })).toBeDefined();
  expect(await terminal.find({ type: 'Link', text: /Open keys at Vercel/ })).toBeUndefined();
  await terminal.unmount();
});

test('says what to do without a link when the step has none, and "Urgent" with the day', async ($, on) => {
  const urgent = VIEW.tasks
    .slice(0, 1)
    .map((task) => ({ ...task, severity: 'critical', step: { text: 'Look at it on the dashboard.', link: null } }));
  engine(on, [], { ...PANEL, view: { ...VIEW, tasks: urgent } });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect(await ui.find({ type: 'Text', text: 'Urgent · by 21 Dec' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'What to do: Look at it on the dashboard.' })).toBeDefined();
  expect((await ui.findAll({ type: 'Link', text: /^↗$/ })).map((link) => link.props.href)).toEqual(
    urgent.map((task) => task.url),
  );
  expect(await ui.find({ type: 'Link', text: /Open keys at Vercel/ })).toBeUndefined();
  await ui.unmount();
});

test('says "Soon" only with the day a task is due by', async ($, on) => {
  const undated = { ...VIEW, tasks: VIEW.tasks.map((task) => ({ ...task, due: null })) };
  engine(on, [], { ...PANEL, view: undated });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect(await ui.find({ type: 'Text', text: 'Web deploy expires in 26 days' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /^Soon/ })).toBeUndefined();
  expect(await ui.find({ type: 'Text', text: 'When you can' })).toBeDefined();
  await ui.unmount();
});

test("lists a waiting service among its project's tasks and approves it there, through the script", async ($, on) => {
  const runs: string[][] = [];
  engine(on, runs);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  // A task of its own, after the urgent ones, in place of the dashboard's count of waiting services.
  const tasks = await ui.findAll({ type: 'Text', text: /expires in 26 days|waits for/ });
  expect(tasks.map((each) => each.text)).toEqual(['Web deploy expires in 26 days', 'Resend waits for your OK']);
  expect(await ui.find({ type: 'Text', text: 'When you can · Email' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'Waiting for your OK' })).toBeUndefined();
  // Approve, the main action, is the surface's primary button; Reject a filled control beside it.
  expect((await ui.find({ type: 'Button', key: `approve-${RESEND}` }))?.props.variant).toBe('primary');
  const reject = await ui.find({ type: 'Button', key: `reject-${RESEND}` });
  expect(reject?.props.variant).toBeUndefined();
  expect(reject?.props.plain).toBeUndefined();
  await ui.press({ key: 'approve-44444444-4444-4444-8444-444444444444' });
  expect(runs.find((argv) => argv[2] === 'inbox')?.slice(2)).toEqual([
    'inbox',
    '44444444-4444-4444-8444-444444444444',
    'approve',
  ]);
  await ui.unmount();
});

test('shows Home with no Projects or Services button, and the tasks one to a line, without the approvals', async ($, on) => {
  engine(on, []);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect(await ui.find({ type: 'Text', text: /^2 projects · 2 services · 1 waiting for your OK$/ })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: 'home-projects' })).toBeUndefined();
  expect(await ui.find({ type: 'Button', key: 'home-services' })).toBeUndefined();
  // A task says how urgent it is, and its project's name opens the project; an approval waits there.
  expect(await ui.find({ type: 'Text', text: 'Web deploy expires in 26 days' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'Soon · by 21 Dec' })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: 'task-key-expiring:k1', text: 'web ›' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /waits for approval/ })).toBeUndefined();
  expect(await ui.find({ type: 'Button', key: 'approve-44444444-4444-4444-8444-444444444444' })).toBeUndefined();
  // Services waiting for a project not made yet have no project to wait in, so their task stays here.
  expect(await ui.find({ type: 'Text', text: '1 service waits for a new project' })).toBeDefined();
  await ui.press({ key: 'task-key-expiring:k1' });
  expect(await ui.find({ type: 'Text', text: 'Resend waits for your OK' })).toBeDefined();
  await ui.unmount();
});

test("keeps a task's title in its row on a terminal, where a link writes its whole URL", async ($, on) => {
  engine(on, []);
  await started($);
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface });
    await ui.press({ key: 'nav-home' });
    expect(await ui.find({ type: 'Text', text: 'Web deploy expires in 26 days' })).toBeDefined();
    const links = await ui.findAll({ type: 'Link', text: /^↗$/ });
    expect(links.length === 0).toBe(surface === 'terminal');
    // The tasks stay one link away: "On the dashboard" above them.
    expect(await ui.find({ type: 'Link', text: 'On the dashboard ↗' })).toBeDefined();
    await ui.unmount();
  }
});

test('shows each project on Home with a row for each service, each name opening what it names', async ($, on) => {
  engine(on, []);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect(await ui.find({ type: 'Button', key: `project-${SHOP}`, text: 'shop ›' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'Harbor' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'dev' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: '1 waiting for your OK' })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: `line-${WEB}-${VERCEL_CARD}`, text: 'Vercel ›' })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: `line-${WEB}-${SUPABASE_CARD}`, text: 'Supabase ›' })).toBeDefined();
  // A project has its dot and a service never does; a title is bright, a name on the line under it quiet,
  // and a name that has a row of its own neither.
  expect(await ui.find({ type: 'Box', key: `project-${SHOP}-named` })).toBeDefined();
  expect(await ui.find({ type: 'Box', key: `line-${WEB}-${SUPABASE_CARD}-named` })).toBeUndefined();
  expect((await ui.find({ type: 'Button', key: `project-${SHOP}` }))?.props.dimColor).toBeUndefined();
  expect((await ui.find({ type: 'Button', key: `line-${WEB}-${SUPABASE_CARD}` }))?.props.dimColor).toBeUndefined();
  expect((await ui.find({ type: 'Button', key: 'service-supabase' }))?.props.dimColor).toBeUndefined();
  expect((await ui.find({ type: 'Button', key: `service-supabase-${SHOP}` }))?.props.dimColor).toBe(true);
  // A service there opens its detail, with the project it was pressed in first.
  await ui.press({ key: `line-${SHOP}-${SHOP_CARD}` });
  const projects = await ui.findAll({ type: 'Button', text: /^(web|shop) ›$/ });
  expect(projects.map((each) => each.text)).toEqual(['shop ›', 'web ›']);
  expect(await ui.find({ type: 'Text', text: /you came from here/ })).toBeDefined();
  await ui.press({ key: 'nav-home' });
  await ui.press({ key: `project-${SHOP}` });
  expect(await ui.find({ type: 'Text', text: /^Client: Harbor · github\.com\/acme\/shop/ })).toBeDefined();
  await ui.unmount();
});

/** The panel where web is a project with these services, alone or with shop and its own. */
const withCards = (cards: object[], shopCards: object[] | null = null) => ({
  ...PANEL,
  view: {
    ...VIEW,
    projects: [{ ...VIEW.projects[0], cards }, ...(shopCards ? [{ ...VIEW.projects[1], cards: shopCards }] : [])],
  },
});
const textRow = (id: string, text: string): Row => ({ id, label: id, value: { type: 'text', text, mono: false } });
const noneRow = (id: string, text: string): Row => ({ id, label: id, value: { type: 'none', text } });
/** A service's ID in a test, by its number. */
const cardId = (n: number) => `${String(n).padStart(8, '0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;

/** A service's row on Home, part by part. */
async function rowOf(ui: Pick<Mounted, 'find'>, serviceId: string, project = WEB) {
  const row = await ui.find({ type: 'Box', key: `row-${serviceId}` });
  const [kind, name, facts] = (row?.children ?? []) as { type: string; props: object; children: { props: object }[] }[];
  const shown = (await ui.find({ type: 'Button', key: `line-${project}-${serviceId}` }))?.text ?? '';
  const text = row?.text ?? '';
  return { row, kind, name, facts, shown, said: text.slice(text.indexOf(shown) + shown.length) };
}

test('says in a row what a service is, its name and its facts, for every kind and on every surface', async ($, on) => {
  const [hosting, database] = VIEW.projects[0]?.cards ?? [];
  // A kind the panel has never seen is a row as any other.
  const queue = {
    ...card(cardId(1), 'vercel', 'Vercel', [textRow('price', '$12/yr')]),
    kind: 'Queue',
    subtitle: 'kancl-jobs',
    type: 'service',
  };
  const email = {
    ...card(cardId(2), 'resend', 'Resend', [noneRow('price', 'No price yet'), noneRow('billing', 'Not read')]),
    kind: 'Email',
  };
  engine(on, [], withCards([hosting ?? {}, database ?? {}, queue, email]));
  await started($);
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface });
    await ui.press({ key: 'nav-home' });
    // A price nothing reads says so, rather than nothing.
    const rows = await Promise.all([VERCEL_CARD, SUPABASE_CARD, cardId(1), cardId(2)].map((id) => rowOf(ui, id)));
    expect(rows.map(({ row }) => row?.text)).toEqual([
      'HostingVercel ›✓ Running',
      'DatabaseSupabase ›Pro · $25/mo',
      'QueueVercel · kancl-jobs ›$12/yr',
      "EmailResend ›Can't read billing yet",
    ]);
    for (const { kind, name } of rows) {
      // The kinds line up, quiet and small, and a name is neither: VS Code alone has it dim, as it
      // fills every button that isn't.
      expect(kind?.props).toMatchObject({ width: 11, flexShrink: 0 });
      expect(kind?.children[0]?.props).toMatchObject({ size: 'footnote', dimColor: true, wrap: 'truncate-end' });
      expect(name?.children[0]?.props).toMatchObject({ weight: 'medium' });
      expect((name?.props as { dimColor?: boolean }).dimColor ?? false).toBe(surface === 'vscode');
    }
    expect(
      (await ui.findAll({ type: 'Text', text: /^✓ Running$/ })).some((each) => each.props.color === 'success'),
    ).toBe(true);
    await ui.unmount();
  }
});

/** A domain as Flashlit sends it: a card at its place among a project's services (ADR 0094). */
const domainCard = (place: number) => ({
  ...card(cardId(9), 'domain', 'harbor.example.com', [
    { id: 'price', label: 'Price', value: { type: 'text', text: '$15 / year', mono: false, note: 'counted on shop' } },
    {
      id: 'renews',
      label: 'Renews',
      value: { type: 'text', text: 'About 2 Nov 2027', mono: false, note: 'read 3 Dec 2026' },
      brief: 'renews about 2 Nov 2027',
    },
    {
      id: 'managed_at',
      label: 'Managed at',
      value: { type: 'text', text: 'Vercel', mono: false },
    },
    { id: 'status', label: 'Status', value: { type: 'status', word: 'Works', detail: '', tone: 'ok' } },
  ]),
  kind: 'Domain',
  type: 'domain',
  source: 'Imported',
  manage: { label: 'Manage at Vercel', href: 'https://vercel.example/domains' },
  place,
});
/** The panel where web has that domain after its first service, from a Flashlit that sends its fields. */
const withDomain = (place = 1, domain: Record<string, unknown> = {}) => ({
  ...PANEL,
  view: {
    ...VIEW,
    projects: [{ ...VIEW.projects[0], domains: [{ ...domainCard(place), ...domain }] }, ...VIEW.projects.slice(1)],
    fields: {
      ...VIEW.fields,
      domain: [
        { id: 'price', label: 'Price' },
        { id: 'renews', label: 'Renews' },
        { id: 'managed_at', label: 'Managed at' },
        { id: 'status', label: 'Status' },
      ],
    },
    defaults: { ...VIEW.defaults, domain: ['price', 'renews'] },
  },
});

test('says a domain in a row of its own at its place, which opens its project', async ($, on) => {
  engine(on, [], withDomain());
  await started($);
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface });
    await ui.press({ key: 'nav-home' });
    const rows = (await ui.findAll({ type: 'Box' })).filter((box) => box.key?.startsWith('row-'));
    expect(rows.map((row) => row.text).slice(0, 3)).toEqual([
      'HostingVercel ›✓ Running',
      'Domainharbor.example.com ›$15 / year · renews about 2 Nov 2027',
      'DatabaseSupabase ›Pro · $25/mo',
    ]);
    // What a domain's row says is chosen as any row's.
    await ui.press({ key: 'fields-row' });
    await ui.press({ key: 'field-row-domain-renews' });
    await ui.press({ key: 'field-row-domain-status' });
    await ui.press({ key: 'fields-row' });
    expect((await rowOf(ui, cardId(9))).said).toBe('$15 / year · ✓ Works');
    await ui.press({ key: 'fields-row' });
    await ui.press({ key: 'field-row-domain-renews' });
    await ui.press({ key: 'field-row-domain-status' });
    await ui.press({ key: `line-${WEB}-${cardId(9)}` });
    expect(await ui.find({ type: 'Text', text: /this repo/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /About 2 Nov 2027/ })).toBeDefined();
    await ui.unmount();
  }
});

test("puts a domain after a project's services where its place is past them, also as its only card", async ($, on) => {
  const view = withDomain(7);
  engine(on, [], {
    ...view,
    view: {
      ...view.view,
      projects: [view.view.projects[0], { ...VIEW.projects[1], cards: [], domains: [domainCard(0)] }],
    },
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  const rows = (await ui.findAll({ type: 'Box' })).filter((box) => box.key?.startsWith('row-'));
  expect(rows.map((row) => row.text.slice(0, 8))).toEqual(['HostingV', 'Database', 'Domainha', 'Domainha']);
  expect(await ui.find({ type: 'Text', text: 'No services yet' })).toBeUndefined();
  await ui.unmount();
});

test("shows a domain's price and renewal on its project's page, and each field chosen there", async ($, on) => {
  const stored: unknown[][] = [];
  engine(on, [], withDomain(), stored);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: 'harbor.example.com' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /^\$15 \/ year/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /counted on shop/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /About 2 Nov 2027/ })).toBeDefined();
  // It has no detail of its own to open, and the rest of its fields stay off until they are chosen.
  expect(await ui.find({ type: 'Button', key: `open-${cardId(9)}` })).toBeUndefined();
  expect(await ui.find({ type: 'Text', text: 'Managed at' })).toBeUndefined();
  await ui.press({ key: 'fields-project' });
  expect(await ui.find({ type: 'Text', text: 'Domains' })).toBeDefined();
  await ui.press({ key: 'field-project-domain-managed_at' });
  await ui.press({ key: 'field-project-domain-renews' });
  await ui.press({ key: 'fields-project' });
  expect(await ui.find({ type: 'Text', text: 'Managed at' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /About 2 Nov 2027/ })).toBeUndefined();
  expect(stored.at(-1)).toMatchObject([
    'fields-v4',
    { project: { domain: ['price', 'managed_at'], service: ['price', 'env'] } },
  ]);
  await ui.unmount();
});

test('links to where a domain is managed, whichever of its fields are chosen', async ($, on) => {
  engine(on, [], withDomain());
  await started($);
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface });
    const link = { type: 'Link', text: 'Manage at Vercel ↗' } as const;
    expect(await ui.findAll(link)).toMatchObject([{ props: { href: 'https://vercel.example/domains' } }]);
    await ui.press({ key: 'fields-project' });
    for (const id of ['price', 'renews']) await ui.press({ key: `field-project-domain-${id}` });
    expect(await ui.findAll(link)).toHaveLength(1);
    for (const id of ['price', 'renews']) await ui.press({ key: `field-project-domain-${id}` });
    await ui.press({ key: 'fields-project' });
    await ui.unmount();
  }
});

for (const manage of [null, undefined]) {
  test(`draws a domain without that link where Flashlit sends it as ${manage}`, async ($, on) => {
    engine(on, [], withDomain(1, { manage }));
    await started($);
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
    expect(await ui.find({ type: 'Text', text: 'harbor.example.com' })).toBeDefined();
    expect(await ui.find({ type: 'Link', text: /^Manage at/ })).toBeUndefined();
    await ui.unmount();
  });
}

test('links to where the person adds what could not be found of a domain, before where it is managed', async ($, on) => {
  const add = { label: 'Add its details', href: 'https://flashlit.example/projects/p?card=d' };
  engine(on, [], withDomain(1, { add }));
  await started($);
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface });
    const links = await ui.findAll({ type: 'Link', text: /^(Add its details|Manage at Vercel) ↗$/ });
    expect(links.map((link) => link.props.href)).toEqual([add.href, 'https://vercel.example/domains']);
    await ui.unmount();
  }
});

const RENEWS = { id: 'renews', label: 'Renews' };
const STATUS = { id: 'status', label: 'Status' };

test('says of a domain bought elsewhere that its renewal is not known, and once why and where to look', async ($, on) => {
  const note = "Not bought in the Vercel account that serves it, so its price and renewal aren't known.";
  const rows = [
    { ...RENEWS, value: { type: 'none', text: 'Not known' }, brief: 'renewal not known', always: false },
    { ...STATUS, value: { type: 'status', word: 'Works', detail: '', tone: 'ok' }, brief: null, always: false },
  ];
  engine(on, [], withDomain(1, { rows, note }));
  await started($);
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface });
    await ui.press({ key: 'nav-home' });
    expect((await rowOf(ui, cardId(9))).said).toBe('renewal not known');
    await ui.press({ key: `line-${WEB}-${cardId(9)}` });
    expect(await ui.findAll({ type: 'Text', text: note })).toHaveLength(1);
    expect(await ui.find({ type: 'Text', text: 'Not known' })).toBeUndefined();
    // With neither chosen, there is nothing to explain.
    await ui.press({ key: 'fields-project' });
    for (const id of ['price', 'renews', 'status']) await ui.press({ key: `field-project-domain-${id}` });
    expect(await ui.find({ type: 'Text', text: note })).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: /Works/ })).toBeDefined();
    for (const id of ['price', 'renews', 'status']) await ui.press({ key: `field-project-domain-${id}` });
    await ui.press({ key: 'fields-project' });
    await ui.unmount();
  }
});

test("says first that a domain doesn't point to its hosting, whether or not its status was chosen", async ($, on) => {
  const astray = { type: 'status', word: "Doesn't point to Vercel", detail: '', tone: 'crit' };
  const [price, renews] = domainCard(1).rows;
  engine(on, [], withDomain(1, { rows: [{ ...STATUS, value: astray, brief: null, always: true }, price, renews] }));
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect((await rowOf(ui, cardId(9))).said).toBe("✕ Doesn't point to Vercel · $15 / year · renews about 2 Nov 2027");
  // The person's other fields stay theirs.
  await ui.press({ key: 'fields-row' });
  await ui.press({ key: 'field-row-domain-price' });
  await ui.press({ key: 'field-row-domain-renews' });
  expect((await rowOf(ui, cardId(9))).said).toBe("✕ Doesn't point to Vercel");
  await ui.press({ key: 'field-row-domain-price' });
  await ui.press({ key: 'field-row-domain-renews' });
  await ui.press({ key: 'fields-row' });
  await ui.press({ key: `line-${WEB}-${cardId(9)}` });
  expect(await ui.find({ type: 'Text', text: /Doesn't point to Vercel/ })).toBeDefined();
  await ui.unmount();
});

test('keeps a choice of fields from before domains, with the defaults for a domain', async ($, on) => {
  const kept = {
    'fields-v4': { project: { vercel: ['cost'], service: [] }, detail: { vercel: ['status'], service: ['price'] } },
  };
  engine(on, [], withDomain(), [], undefined, undefined, undefined, { kept });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: /USD 3\.20/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'SUPABASE_URL' })).toBeUndefined();
  expect(await ui.find({ type: 'Text', text: /^\$15 \/ year/ })).toBeDefined();
  await ui.unmount();
});

// ADR 0100: a toggle kept every type's list, so a service card's list from before it showed what a
// provider read gives way to the defaults, and the other lists stay.
test("keeps a choice of fields from before the service card's details, but the service card's", async ($, on) => {
  const kept = {
    'fields-v3': { project: { vercel: ['cost'], service: [] }, detail: { vercel: ['status'], service: ['price'] } },
  };
  engine(on, [], withDomain(), [], undefined, undefined, undefined, { kept });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: /USD 3\.20/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'SUPABASE_URL' })).toBeDefined();
  await ui.unmount();
});

test("opens a service's detail from its row, also one of two at a provider, told apart by its own name", async ($, on) => {
  const [hosting, database] = VIEW.projects[0]?.cards ?? [];
  const docs = { ...hosting, serviceId: cardId(1), subtitle: 'docs' };
  engine(on, [], withCards([hosting ?? {}, docs, database ?? {}]));
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  const names = await ui.findAll({ type: 'Button', text: /^Vercel.* ›$/ });
  expect(names.map((each) => each.text).slice(0, 2)).toEqual(['Vercel ›', 'Vercel · docs ›']);
  await ui.press({ key: `line-${WEB}-${cardId(1)}` });
  expect(await ui.find({ type: 'Text', text: /you came from here/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'docs' })).toBeDefined();
  await ui.unmount();
});

const DOWN: Row = {
  id: 'status',
  label: 'Status',
  value: { type: 'status', word: 'Down', detail: '', tone: 'crit' },
};
const METRIC: Row = {
  id: 'visitors',
  label: 'Visitors, 30 days',
  value: { type: 'metric', total: '1.2k', days: [1, 2] },
};
const LIST: Row = { id: 'env', label: 'Env var names', value: { type: 'list', items: ['A_KEY', 'B_KEY'], more: 3 } };
const keysRow = (items: object[], more = 0): Row => ({
  id: 'keys',
  label: 'API keys',
  value: { type: 'keys', items, more, stale: null, unassigned: null, manage: null },
});
const KEY = { id: 'k1', name: 'Web deploy', expiry: '21 Dec 2026', tone: 'ok' };
const ACME = { account: 'team_acme', project: 'prj_web' };
/** Fields chosen on a computer before the rows had their own. */
const FIELDS = { project: { vercel: [], service: [] }, detail: { vercel: [], service: [] } };

// ADR 0095: the person chooses what the rows say; a field with nothing to say takes no room.
test('says the fields chosen for the rows, each in a few words', async ($, on) => {
  const cases: [Row[], string][] = [
    [[DOWN, textRow('plan', 'Pro · $20 / month')], '✕ Down · Pro · $20 / month'],
    [[noneRow('status', 'Not read yet'), textRow('plan', 'Hobby · free')], 'Hobby · free'],
    // An amount alone is the month's so far, and says so.
    [[textRow('cost', 'USD 3.20')], 'USD 3.20 this month'],
    [[textRow('cost', 'USD 3.20 of usage')], 'USD 3.20 of usage'],
    [[textRow('cost', 'Free')], 'Free'],
    [[keysRow([KEY], 2), METRIC], '3 keys · 1.2k visitors, 30 days'],
    [[keysRow([]), LIST], 'A_KEY, B_KEY +3 more'],
    [[textRow('url', 'web.example')], ''],
  ];
  const cards = cases.map(([rows], index) =>
    card(cardId(index), 'vercel', 'Vercel', rows, { ...ACME, account: `team_${String(index)}` }),
  );
  const kept = { ...FIELDS, row: { vercel: ['status', 'plan', 'cost', 'keys', 'visitors', 'env'], service: [] } };
  const panel = withCards(cards.slice(0, 4), cards.slice(4));
  engine(on, [], panel, [], undefined, undefined, undefined, { kept: { 'fields-v4': kept } });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  for (const [index, each] of cards.entries())
    expect((await rowOf(ui, each.serviceId, index < 4 ? WEB : SHOP)).said).toBe(cases[index]?.[1] ?? '?');
  await ui.unmount();
});

test('chooses what the rows say on Home, and keeps it beside the fields chosen elsewhere', async ($, on) => {
  const stored: unknown[][] = [];
  // What a plugin before the rows' fields kept: the rows say what they say by default.
  engine(on, [], PANEL, stored, undefined, undefined, undefined, { kept: { 'fields-v4': FIELDS } });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect((await rowOf(ui, VERCEL_CARD)).said).toBe('✓ Running');
  expect((await rowOf(ui, SUPABASE_CARD)).said).toBe('Pro · $25/mo');
  await ui.press({ key: 'fields-row' });
  await ui.press({ key: 'field-row-vercel-cost' });
  await ui.press({ key: 'field-row-vercel-status' });
  await ui.press({ key: 'field-row-service-env' });
  await ui.press({ key: 'fields-row' });
  expect(await ui.find({ type: 'Button', key: 'field-row-vercel-cost' })).toBeUndefined();
  expect((await rowOf(ui, VERCEL_CARD)).said).toBe('USD 3.20 this month');
  expect((await rowOf(ui, SUPABASE_CARD)).said).toBe('Pro · $25/mo · SUPABASE_URL');
  // The rows' defaults have the plan's limits since 0.14, and a detail chosen before gained them (ADR 0105).
  expect(stored.filter(([key]) => key === 'fields-v4').at(-1)).toMatchObject([
    'fields-v4',
    {
      ...FIELDS,
      row: { vercel: ['plan', 'limits', 'cost'], service: ['status', 'price', 'limits', 'env'] },
      detail: { vercel: ['limits'], service: ['limits'] },
    },
  ]);
  await ui.unmount();
});

// ADR 0105: a plan's limits as the dashboard draws them, numbers first, the same on every surface.
const ACTIONS = {
  label: 'Actions',
  figure: '2,476 / 3,000 min',
  percent: '82%',
  ratio: 0.825,
  tone: 'warn',
  left: '524 min left',
  share: 'web 0 min',
  part: '0 min',
  reached: null,
};
const STORAGE = {
  label: 'Actions storage',
  figure: '18 / 744 GB-hours',
  percent: '2%',
  ratio: 0.024,
  tone: 'ok',
  left: '726 GB-hours left',
  share: 'web 0 GB-hours',
  part: '0 GB-hours',
  reached: null,
};
/** A plan's limits as Flashlit sends them: each as a line for a panel before 0.14, and as a meter. */
const limitsRow = (...meters: object[]): Row => ({
  id: 'limits',
  label: 'Plan limits',
  value: { type: 'list', items: ['Actions 2,476 / 3,000 min (82%) · web 0 min'], more: 0, meters },
});
const GITHUB_ACCOUNT = {
  name: 'acme-dev',
  owner: 'Personal',
  monthly: '$0.00',
  plan: 'Pro, $0.00 billed, Pro covered $14.86 of its $18.00 of Actions',
  reads: 'Connected',
  figures: {
    plan: 'Pro',
    tiles: [
      { label: 'Billed this month', value: '$0.00', of: null },
      { label: 'Covered by Pro', value: '$14.86', of: '$18.00' },
    ],
    meters: [
      { ...ACTIONS, share: null, part: null },
      { ...STORAGE, share: null, part: null },
    ],
    note: 'Beyond what Pro includes, GitHub bills the rest, up to your budgets.',
  },
};
/** The panel where web uses GitHub too, with these fields, and its project's cards show its limits. */
const withGitHub = (rows: Row[]) => {
  const github = { ...card(cardId(7), 'github', 'GitHub', rows), kind: 'Source code' };
  const panel = withCards([...(VIEW.projects[0]?.cards ?? []), github]);
  const provider = {
    provider: 'github',
    title: 'GitHub',
    summary: '1 account · 1 project',
    monthly: '$0.00',
    trial: null,
    accounts: [GITHUB_ACCOUNT],
    projects: [{ id: WEB, name: 'web', color: 'blue' }],
    unassigned: 0,
  };
  return {
    ...panel,
    view: {
      ...panel.view,
      providers: [...VIEW.providers, provider],
      defaults: { ...VIEW.defaults, service: ['price', 'limits'] },
    },
  };
};

test("draws a plan's limits as meters, numbers first, with the project's part, on every surface", async ($, on) => {
  engine(on, [], withGitHub([textRow('price', 'Pro'), limitsRow(ACTIONS, STORAGE)]));
  await started($);
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface });
    // A bar of characters as wide as the field's column leaves room for, the used part in its tone.
    const bar = '━'.repeat(28);
    expect((await ui.find({ type: 'Box', key: `${cardId(7)}-limits` }))?.text).toBe(
      `Plan limitsActions2,476 / 3,000 min${bar}82%web 0 minActions storage18 / 744 GB-hours${bar}2%web 0 GB-hours`,
    );
    const bars = await ui.findAll({ type: 'Text', text: bar });
    expect(bars.map((each) => each.props)).toMatchObject([{ mono: true }, { mono: true }]);
    const parts = bars.map((each) => (each.children as { props: object }[]).map((part) => part.props));
    expect(parts).toMatchObject([
      [{ color: 'warning' }, { dimColor: true }],
      [{ color: 'success' }, { dimColor: true }],
    ]);
    expect((await ui.find({ type: 'Text', text: /^━{23}$/ }))?.props).toMatchObject({ color: 'warning' });
    expect((await ui.find({ type: 'Text', text: /^2,476 \/ 3,000 min$/ }))?.props).toMatchObject({
      weight: 'semibold',
    });
    // How much is used in its tone where it is near, and quiet where all is well.
    expect((await ui.find({ type: 'Text', text: /^82%$/ }))?.props).toMatchObject({ color: 'warning' });
    expect((await ui.find({ type: 'Text', text: /^2%$/ }))?.props.color).toBeUndefined();
    await ui.unmount();
  }
});

test("says on Home's row what is left of the plan's nearest limit, in its tone once it is near", async ($, on) => {
  const older = { id: 'limits', label: 'Plan limits', value: { type: 'list', items: ['Actions 82%'], more: 0 } };
  const cases: [Row[], string][] = [
    [[textRow('price', 'pro'), limitsRow(ACTIONS, STORAGE)], 'pro · 524 min left'],
    [[textRow('price', 'pro'), limitsRow(STORAGE)], 'pro · 726 GB-hours left'],
    [[textRow('price', 'pro'), noneRow('limits', 'Not read yet')], 'pro'],
    // From a Flashlit before them, the limits are a list with nothing to say in a few words.
    [[textRow('price', 'pro'), older], 'pro'],
  ];
  const cards = cases.map(([rows], index) => card(cardId(index), 'github', 'GitHub', rows));
  engine(on, [], withCards(cards));
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  for (const [index, each] of cards.entries()) expect((await rowOf(ui, each.serviceId)).said).toBe(cases[index]?.[1]);
  expect((await ui.find({ type: 'Text', text: /^524 min left$/ }))?.props).toMatchObject({ color: 'warning' });
  expect((await ui.find({ type: 'Text', text: /^726 GB-hours left$/ }))?.props.color).toBeUndefined();
  await ui.unmount();
});

test("says a service's account in figures, and each project's own part of its limits", async ($, on) => {
  engine(on, [], withGitHub([textRow('price', 'Pro'), limitsRow(ACTIONS, STORAGE)]));
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  await ui.press({ key: 'service-github' });
  // Its plan alone beside its name: the figures say the month.
  expect(await ui.find({ type: 'Text', text: /^Personal · Connected · Pro$/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /^Billed this month$/ })).toBeDefined();
  expect((await ui.find({ type: 'Text', text: /^\$14\.86 of \$18\.00$/ }))?.props).toMatchObject({
    weight: 'semibold',
  });
  // The whole account's use once, as meters across the box, and what the plan does at its limits.
  expect(await ui.findAll({ type: 'Text', text: /^━{40}$/ })).toHaveLength(2);
  expect(await ui.find({ type: 'Text', text: /^Beyond what Pro includes/ })).toBeDefined();
  expect((await ui.find({ type: 'Box', key: `${cardId(7)}-limits` }))?.text).toBe(
    'Its part, this month0 min Actions · 0 GB-hours Actions storage',
  );
  await ui.unmount();
});

/** A repository's languages as Flashlit sends them: the largest named for a panel before 0.15, and as shares. */
const LANGUAGES: Row = {
  id: 'github.languages',
  label: 'Languages',
  value: {
    type: 'list',
    items: ['TypeScript 87.7%', 'CSS 10.0%', 'Shell 1.5%', 'HTML 0.5%'],
    more: 1,
    shares: [
      { label: 'TypeScript', percent: 87.7, color: '#3178c6' },
      { label: 'CSS', percent: 10, color: '#663399' },
      { label: 'Shell', percent: 1.5, color: '#89e051' },
      { label: 'HTML', percent: 0.5, color: '#e34c26' },
      { label: 'Dockerfile', percent: 0.3, color: '#384d54' },
    ],
  },
};
const ALERT = 'https://github.com/acme/web/security/secret-scanning/3';
/** An open leaked key, shown whether or not its field was chosen (ADR 0106). */
const LEAKED = {
  id: 'github.leaks',
  label: 'Leaked keys',
  value: {
    type: 'status',
    word: 'OpenAI API Key',
    detail: 'still works, open 3 days · revoke it at OpenAI',
    tone: 'crit',
    link: { label: 'Open the alert', href: ALERT },
  },
  always: true,
};

test("draws a repository's languages as one bar in their colours, the largest four named, on every surface", async ($, on) => {
  const panel = withGitHub([textRow('price', 'Pro'), LANGUAGES]);
  engine(on, [], {
    ...panel,
    view: { ...panel.view, defaults: { ...panel.view.defaults, service: ['github.languages'] } },
  });
  await started($);
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface });
    // As wide as the field's column leaves room for, each language its share of it.
    expect((await ui.find({ type: 'Box', key: `${cardId(7)}-github.languages` }))?.text).toBe(
      `Languages${'━'.repeat(38)}● TypeScript 87.7%● CSS 10.0%● Shell 1.5%● HTML 0.5%+1 more`,
    );
    const bar = await ui.find({ type: 'Text', text: '━'.repeat(38) });
    expect(bar?.props).toMatchObject({ mono: true });
    const parts = (bar?.children as { props: { color?: string }; text?: string }[]).map((part) => part.props.color);
    expect(parts.slice(0, 3)).toEqual(['#3178c6', '#663399', '#89e051']);
    expect((await ui.find({ type: 'Text', text: /^━{33}$/ }))?.props).toMatchObject({ color: '#3178c6' });
    expect((await ui.find({ type: 'Text', text: /^87\.7%$/ }))?.props).toMatchObject({ weight: 'semibold' });
    await ui.unmount();
  }
});

test('shows an open leaked key first on its card and its row, chosen or not, with its alert on the card', async ($, on) => {
  // Flashlit sends what is wrong first.
  const panel = withGitHub([LEAKED, textRow('price', 'Pro'), LANGUAGES]);
  engine(on, [], { ...panel, view: { ...panel.view, defaults: { ...panel.view.defaults, service: ['price'] } } });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect((await ui.find({ type: 'Box', key: `${cardId(7)}-github.leaks` }))?.text).toBe(
    'Leaked keys✕ OpenAI API Key · still works, open 3 days · revoke it at OpenAIOpen the alert ↗',
  );
  expect((await ui.find({ type: 'Link', text: 'Open the alert ↗' }))?.props.href).toBe(ALERT);
  expect((await ui.find({ type: 'Text', text: /^✕ OpenAI API Key/ }))?.props).toMatchObject({ color: 'error' });
  expect(await ui.find({ type: 'Box', key: `${cardId(7)}-github.languages` })).toBeUndefined();
  // Home's row says it in a line, before the fields chosen for rows, with the alert on the card.
  await ui.press({ key: 'nav-home' });
  const row = await rowOf(ui, cardId(7));
  expect(row.said).toBe('✕ OpenAI API Key · still works, open 3 days · revoke it at OpenAI · Pro');
  expect(await ui.find({ type: 'Link', text: 'Open the alert ↗' })).toBeUndefined();
  await ui.unmount();
});

test('adds a field made default since to the fields chosen before it, and not one taken away', async ($, on) => {
  const stored: unknown[][] = [];
  const kept = {
    project: { vercel: ['status'], service: ['price'] },
    detail: { vercel: ['cost'], service: [] },
    row: { vercel: ['status'], service: ['price'] },
  };
  // The rows were chosen among the limits, and they were taken away; the rest was chosen before them.
  const offered = { row: { vercel: ['status', 'plan', 'limits'], service: ['status', 'price', 'limits'] } };
  engine(on, [], withGitHub([textRow('price', 'Pro'), limitsRow(ACTIONS)]), stored, undefined, undefined, undefined, {
    kept: { 'fields-v4': kept, 'fields-offered': offered },
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect((await rowOf(ui, cardId(7))).said).toBe('Pro');
  expect(stored.filter(([key]) => key === 'fields-v4').at(-1)).toEqual([
    'fields-v4',
    {
      project: { vercel: ['status'], service: ['price', 'limits'] },
      detail: { vercel: ['cost', 'limits'], service: ['limits'] },
      row: { vercel: ['status'], service: ['price'] },
    },
  ]);
  expect(stored.at(-1)).toMatchObject(['fields-offered', { row: { service: ['status', 'price', 'limits'] } }]);
  await ui.unmount();
});

test("marks a team's plan as shared by its projects, not as each project's own", async ($, on) => {
  const plan = textRow('plan', 'Pro · $20 / month');
  const web = card(cardId(1), 'vercel', 'Vercel', [plan], ACME);
  const alone = card(cardId(2), 'vercel', 'Vercel', [plan], { account: 'team_other', project: 'prj_other' });
  const shop = card(cardId(3), 'vercel', 'Vercel', [plan], { ...ACME, project: 'prj_shop' });
  engine(on, [], withCards([web, alone], [shop]));
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect((await rowOf(ui, web.serviceId)).said).toBe('Pro · $20 / month · shared by 2');
  expect((await rowOf(ui, alone.serviceId)).said).toBe('Pro · $20 / month');
  expect((await rowOf(ui, shop.serviceId, SHOP)).said).toBe('Pro · $20 / month · shared by 2');
  await ui.unmount();
});

/** A Vercel service a scan found, not connected. */
const FOUND_VERCEL = {
  ...card(cardId(1), 'vercel', 'Vercel', [noneRow('price', 'No price yet')]),
  type: 'service',
  source: 'Repo scan',
};
const status = (state: string) => ({ state, action: 'refresh', text: state, readAt: null });

test('offers to connect what Flashlit can, in the chat, and nothing for a service it can not', async ($, on) => {
  const runs: string[][] = [];
  const found = { ...FOUND_VERCEL, serviceId: cardId(2) };
  engine(on, runs, { ...withCards([FOUND_VERCEL, card(cardId(3), 'stripe', 'Stripe', [])], [found]) });
  const filled: string[] = [];
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }));
  on('prompt.fill', (_, e) => {
    filled.push(e.text);
    return { isFilled: true };
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect((await ui.find({ type: 'Button', key: `connect-${cardId(1)}` }))?.props.label).toBe('Connect');
  expect(await ui.find({ type: 'Button', key: `connect-${cardId(3)}` })).toBeUndefined();
  // Its billing can be read, once it is connected.
  expect((await rowOf(ui, cardId(1))).said).toBe('Connect');
  // With the CLI connected, another repo's service is matched in a session there.
  expect(await ui.find({ type: 'Button', key: `connect-${cardId(2)}` })).toBeUndefined();
  const before = runs.length;
  await ui.press({ key: `connect-${cardId(1)}` });
  // Only the words, in the chat's box: the person sends them, and nothing runs here.
  expect(filled).toEqual(['Connect my Vercel to Flashlit']);
  expect(runs.slice(before).filter((argv) => argv[2] !== 'panel')).toEqual([]);
  expect(await ui.find({ type: 'Text', text: /"Connect my Vercel to Flashlit" is in the chat/ })).toBeDefined();
  await ui.unmount();
});

for (const state of ['not_read', 'no_cli', 'signed_out', 'not_connected']) {
  test(`offers Connect for every project's found service while Vercel is ${state}`, async ($, on) => {
    const found = { ...FOUND_VERCEL, serviceId: cardId(2) };
    engine(on, [], { ...withCards([FOUND_VERCEL], [found]), status: status(state) });
    await started($);
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
    await ui.press({ key: 'nav-home' });
    expect(await ui.find({ type: 'Button', key: `connect-${cardId(1)}` })).toBeDefined();
    expect(await ui.find({ type: 'Button', key: `connect-${cardId(2)}` })).toBeDefined();
    await ui.unmount();
  });
}

test('offers the sign-in in the row of a service whose CLI a reading found signed out', async ($, on) => {
  const runs: string[][] = [];
  const own = card(cardId(1), 'vercel', 'Vercel', [], ACME);
  // Read by another computer: this one's sign-in says nothing of it.
  const theirs = card(cardId(2), 'vercel', 'Vercel', [], { account: 'team_other', project: 'prj_other' });
  engine(on, runs, { ...withCards([own, theirs]), status: { ...status('signed_out'), action: 'sign_in' } });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect((await ui.find({ type: 'Button', key: `connect-${cardId(1)}` }))?.props.label).toBe('Sign in');
  expect(await ui.find({ type: 'Button', key: `connect-${cardId(2)}` })).toBeUndefined();
  await ui.press({ key: `connect-${cardId(1)}` });
  expect(runs.some((argv) => argv[2] === 'login')).toBe(true);
  await ui.unmount();
});

// ADR 0096: any provider with a recipe is connected, and signed in, the way Vercel is.
const CONNECTS = [
  { id: 'supabase', name: 'Supabase' },
  { id: 'vercel', name: 'Vercel' },
];

test('offers to connect each provider with a recipe, and nothing once its project is read', async ($, on) => {
  const found = { ...card(cardId(1), 'supabase', 'Supabase', []), type: 'service', source: 'Repo scan' };
  const read = {
    ...card(cardId(2), 'supabase', 'Supabase', []),
    linked: { provider: 'supabase', account: 'org_acme', project: 'abcdefghijklmnopqrst' },
  };
  engine(on, [], { ...withCards([found], [read]), connects: CONNECTS, status: status('not_read') });
  const filled: string[] = [];
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }));
  on('prompt.fill', (_, e) => {
    filled.push(e.text);
    return { isFilled: true };
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  await ui.press({ key: `connect-${cardId(1)}` });
  expect(filled).toEqual(['Connect my Supabase to Flashlit']);
  expect(await ui.find({ type: 'Button', key: `connect-${cardId(2)}` })).toBeUndefined();
  await ui.unmount();
});

test('signs in the CLI of the provider the status is of, and names it', async ($, on) => {
  const runs: string[][] = [];
  const own = {
    ...card(cardId(1), 'supabase', 'Supabase', []),
    linked: { provider: 'supabase', account: 'org_acme', project: 'abcdefghijklmnopqrst' },
  };
  engine(on, runs, {
    ...withCards([own]),
    connects: CONNECTS,
    accounts: { supabase: 'org_acme' },
    status: {
      state: 'signed_out',
      action: 'sign_in',
      text: 'Your Supabase CLI is signed out',
      readAt: null,
      provider: 'supabase',
      name: 'Supabase',
      names: ['Supabase', 'Vercel'],
    },
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect((await ui.find({ type: 'Button', key: 'action' }))?.props.label).toBe('Sign in to Supabase');
  await ui.press({ key: 'nav-home' });
  expect((await ui.find({ type: 'Button', key: `connect-${cardId(1)}` }))?.props.label).toBe('Sign in');
  await ui.press({ key: `connect-${cardId(1)}` });
  expect(runs.some((argv) => argv[2] === 'login' && argv[3] === 'supabase')).toBe(true);
  await ui.unmount();
});

test('offers nothing to connect in the row of a connected service', async ($, on) => {
  engine(on, [], withCards([card(cardId(1), 'vercel', 'Vercel', [], ACME), { ...FOUND_VERCEL, serviceId: cardId(2) }]));
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect((await ui.findAll({ type: 'Button' })).filter((each) => each.key?.startsWith('connect-'))).toEqual([]);
  await ui.unmount();
});

// ADR 0095: where nothing reads a service's billing, the panel says that, not that there is no price.
test("says it can't read a service's billing, in its row and on its card, and nothing else's", async ($, on) => {
  const found = card(cardId(1), 'resend', 'Resend', [noneRow('price', 'No price yet')]);
  const planned = card(cardId(2), 'supabase', 'Supabase', [textRow('price', 'Pro · no price yet')]);
  // A price entered on the dashboard, and billing something reads, stay as Flashlit says them.
  const entered = card(cardId(3), 'stripe', 'Stripe', [textRow('price', '$20/mo')]);
  const billed = card(cardId(4), 'openai', 'OpenAI', [
    textRow('price', 'Tier 2 · no price yet'),
    textRow('billing', 'Nov 2026 · $31.20'),
  ]);
  // Vercel's billing can be read, once it is connected.
  const vercel = { ...FOUND_VERCEL, serviceId: cardId(5) };
  const cards = [found, planned, entered, billed, vercel];
  engine(on, [], withCards(cards), [], undefined, undefined, undefined, {
    kept: { 'fields-v4': { ...FIELDS, project: { vercel: ['plan'], service: ['price'] } } },
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  const onCard = async (text: string) => (await ui.findAll({ type: 'Text', text })).length;
  expect(
    await Promise.all(
      ["Can't read billing yet", "Pro · can't read billing yet", '$20/mo', 'Tier 2 · no price yet', 'No price yet'].map(
        onCard,
      ),
    ),
  ).toEqual([1, 1, 1, 1, 1]);
  await ui.press({ key: 'nav-home' });
  expect(await Promise.all(cards.map(async ({ serviceId }) => (await rowOf(ui, serviceId)).said))).toEqual([
    "Can't read billing yet",
    "Pro · can't read billing yet",
    '$20/mo',
    'Tier 2 · no price yet',
    'Connect',
  ]);
  await ui.unmount();
});

test('says of a service with no monthly cost that it is free, or that nothing can read its billing', async ($, on) => {
  const unspent = VIEW.providers.map((each) => ({ ...each, monthly: '$0.00' }));
  const panel = withCards([
    card(cardId(1), 'vercel', 'Vercel', [textRow('plan', 'Hobby · free')], ACME),
    card(cardId(2), 'supabase', 'Supabase', [noneRow('price', 'No price yet')]),
  ]);
  engine(on, [], { ...panel, view: { ...panel.view, providers: unspent } });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  const line = async (provider: string) => (await ui.find({ type: 'Box', key: `service-line-${provider}` }))?.text;
  expect(await line('vercel')).toContain('Free');
  expect(await line('supabase')).toContain("Can't read billing yet");
  await ui.unmount();
});

test('says of a service Flashlit can connect that it has no price yet', async ($, on) => {
  const panel = withCards([FOUND_VERCEL]);
  const unspent = VIEW.providers.map((each) => ({ ...each, monthly: '$0.00' }));
  engine(on, [], { ...panel, view: { ...panel.view, providers: unspent } });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect((await ui.find({ type: 'Box', key: 'service-line-vercel' }))?.text).toContain('No price yet');
  await ui.unmount();
});

for (const count of [6, 7, 40]) {
  test(`lists every one of a project's ${String(count)} services`, async ($, on) => {
    const cards = Array.from({ length: count }, (_, index) => card(cardId(index), 'supabase', 'Supabase', []));
    engine(on, [], withCards(cards));
    await started($);
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
    await ui.press({ key: 'nav-home' });
    expect((await ui.findAll({ type: 'Box' })).filter((box) => box.key?.startsWith('row-'))).toHaveLength(count);
    expect(await ui.find({ type: 'Text', text: /more$/ })).toBeUndefined();
    await ui.press({ key: `project-${WEB}` });
    expect(await ui.find({ type: 'Text', text: `${String(count)} services` })).toBeDefined();
    await ui.unmount();
  });
}

test('says a project has no services yet', async ($, on) => {
  engine(on, [], withCards([]));
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect(await ui.find({ type: 'Text', text: 'No services yet' })).toBeDefined();
  await ui.unmount();
});

test('keeps a row in its panel, however long its kind, name and facts, and however narrow the panel', async ($, on) => {
  const long = {
    ...card(cardId(1), 'supabase', 'Supabase', [textRow('price', 'Pro · trial ends in 12 days · then $25.00 / month')]),
    kind: 'A kind nobody has thought of yet',
    subtitle: '🚀 kancl-production-eu-central-1-replica',
  };
  engine(on, [], withCards([long]));
  await started($);
  for (const [bodyColumns, name] of [
    [100, 'Supabase · 🚀 kancl-production-eu-centra… ›'],
    [60, 'Supabase · 🚀 kancl-prod… ›'],
    [40, 'Supabase · 🚀 ka… ›'],
    [28, 'Supabas… ›'],
  ] as const) {
    for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
      const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns }, surface });
      await ui.press({ key: 'nav-home' });
      const { row, kind, facts, shown } = await rowOf(ui, cardId(1));
      // A name is cut for its width; its facts go under it where they don't fit, and are cut there.
      expect(shown).toBe(name);
      expect(row?.props.flexWrap).toBe('wrap');
      expect(kind?.children[0]?.props).toMatchObject({ wrap: 'truncate-end' });
      expect(facts?.props).toMatchObject({ flexGrow: 1, minWidth: 0, justifyContent: 'flex-end' });
      expect(facts?.children[0]?.props).toMatchObject({ wrap: 'truncate-end' });
      await ui.unmount();
    }
  }
});

test('shows each service on Home in two lines: its name and spend, then its projects, each opening what it names', async ($, on) => {
  engine(on, []);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect(await ui.find({ type: 'Button', key: 'service-supabase', text: 'Supabase ›' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: '$25/mo' })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: `service-supabase-${SHOP}`, text: 'shop ›' })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: `service-supabase-${WEB}`, text: 'web ›' })).toBeDefined();
  await ui.press({ key: `service-supabase-${SHOP}` });
  expect(await ui.find({ type: 'Text', text: /^Client: Harbor/ })).toBeDefined();
  await ui.press({ key: 'nav-home' });
  await ui.press({ key: 'service-supabase' });
  expect(await ui.find({ type: 'Text', text: /Entered by hand/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /you came from here/ })).toBeUndefined();
  await ui.unmount();
});

test('searches the services on Home as the person types: by name, or a project or account they are in', async ($, on) => {
  engine(on, []);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  const shown = async () =>
    (await ui.findAll({ type: 'Button', text: /^(Vercel|Supabase) ›$/ }))
      .filter((each) => each.key?.startsWith('service-'))
      .map((each) => each.text);
  expect(await shown()).toEqual(['Vercel ›', 'Supabase ›']);
  await ui.input({ key: 'service-search', text: 'VERC', kind: 'change' });
  expect(await shown()).toEqual(['Vercel ›']);
  await ui.input({ key: 'service-search', text: 'shop', kind: 'change' });
  expect(await shown()).toEqual(['Supabase ›']);
  await ui.input({ key: 'service-search', text: 'acme team', kind: 'change' });
  expect(await shown()).toEqual(['Vercel ›']);
  await ui.input({ key: 'service-search', text: 'stripe ', kind: 'change' });
  expect(await shown()).toEqual([]);
  expect(await ui.find({ type: 'Text', text: 'No service matches “stripe”.' })).toBeDefined();
  // The projects above are not searched.
  expect(await ui.find({ type: 'Button', key: `project-${SHOP}` })).toBeDefined();
  await ui.input({ key: 'service-search', text: '', kind: 'change' });
  expect(await shown()).toEqual(['Vercel ›', 'Supabase ›']);
  await ui.unmount();
});

test("opens a card's service detail with the project it came from first, and one choice of fields", async ($, on) => {
  engine(on, []);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'open-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' });
  expect(await ui.find({ type: 'Text', text: /you came from here/ })).toBeDefined();
  const projects = await ui.findAll({ type: 'Button', text: /^(web|shop) ›$/ });
  expect(projects.map((each) => each.text)).toEqual(['web ›', 'shop ›']);
  expect(await ui.find({ type: 'Text', text: /Entered by hand/ })).toBeDefined();
  // The page names the service once; its cards are headed by their projects, without its name or kind again.
  expect(await ui.findAll({ type: 'Text', text: 'Supabase' })).toHaveLength(1);
  expect(await ui.find({ type: 'Text', text: 'Database' })).toBeUndefined();
  // The detail's own choice, one for every project in it: turning env var names off hides them all.
  expect(await ui.findAll({ type: 'Text', text: /Free|Pro · \$25\/mo/ })).toHaveLength(2);
  expect(await ui.find({ type: 'Text', text: 'SUPABASE_URL' })).toBeDefined();
  await ui.press({ key: 'fields-detail' });
  await ui.press({ key: 'field-detail-service-env' });
  expect(await ui.find({ type: 'Text', text: 'SUPABASE_URL' })).toBeUndefined();
  await ui.unmount();
});

test("chooses a Vercel project's keys in the service detail and saves exactly those", async ($, on) => {
  const runs: string[][] = [];
  engine(on, runs);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'open-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
  expect(await ui.find({ type: 'Text', text: /USD 3\.20/ })).toBeDefined();
  await ui.press({ key: 'choose-keys-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
  await ui.press({ key: 'token-token_ci' });
  await ui.press({ key: 'save-keys' });
  expect(runs.find((argv) => argv[2] === 'keys')?.slice(2)).toEqual(['keys', 'prj_web', 'token_web', 'token_ci']);
  await ui.unmount();
});

test("takes a project's last key off it, and says so instead of listing the account's", async ($, on) => {
  // The owner's panel on 30 Nov: the tokens chosen for one project showed on every other one too.
  const unassigned = 'Choose the keys it uses.';
  const none = { type: 'keys', items: [], more: 0, stale: null, unassigned, manage: null };
  const cleared = {
    ...PANEL,
    view: {
      ...VIEW,
      projects: VIEW.projects.map((project) => ({
        ...project,
        cards: project.cards.map((each) => ({
          ...each,
          rows: (each.rows as Row[]).map((row) => (row.id === 'keys' ? { ...row, value: none } : row)),
        })),
      })),
    },
  };
  const runs: string[][] = [];
  engine(on, runs, cleared);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'open-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
  expect(await ui.find({ type: 'Text', text: unassigned })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'None listed' })).toBeUndefined();
  // Unticking the one the project had saves none, which the server stores as none.
  await ui.press({ key: 'choose-keys-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
  await ui.press({ key: 'token-token_web' });
  await ui.press({ key: 'save-keys' });
  expect(runs.find((argv) => argv[2] === 'keys')?.slice(2)).toEqual(['keys', 'prj_web']);
  await ui.unmount();
});

test("links to the provider's own pages to change the plan and manage the API keys", async ($, on) => {
  const links = {
    plan: 'https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fsettings%2Fbilling',
    keys: 'https://vercel.com/account/tokens',
  };
  const plan = { id: 'plan', label: 'Plan', value: { type: 'text', text: 'Pro', mono: false } };
  const withPages = {
    ...PANEL,
    view: {
      ...VIEW,
      fields: { ...VIEW.fields, vercel: [{ id: 'plan', label: 'Plan' }, ...VIEW.fields.vercel] },
      providers: VIEW.providers.map((each) => (each.provider === 'vercel' ? { ...each, links } : each)),
      projects: VIEW.projects.map((project) => ({
        ...project,
        cards: project.cards.map((each) =>
          each.provider !== 'vercel'
            ? each
            : {
                ...each,
                rows: [
                  plan,
                  ...(each.rows as Row[]).map((row) =>
                    row.id === 'keys'
                      ? { ...row, value: { ...row.value, manage: { href: links.keys, provider: 'Vercel' } } }
                      : row,
                  ),
                ],
              },
        ),
      })),
    },
  };
  engine(on, [], withPages);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  // The keys field links to the provider's keys page beside Choose keys.
  expect((await ui.find({ type: 'Link', text: 'Manage API keys ↗' }))?.props.href).toBe(links.keys);
  // The service's page links to both, and a plan field to its page.
  await ui.press({ key: 'open-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
  const pages = await ui.findAll({ type: 'Link', text: /^(Change plan|Manage API keys) ↗$/ });
  expect(pages.map((each) => [each.text, each.props.href])).toEqual([
    ['Change plan ↗', links.plan],
    ['Manage API keys ↗', links.keys],
    ['Manage API keys ↗', links.keys],
  ]);
  await ui.press({ key: 'fields-detail' });
  await ui.press({ key: 'field-detail-vercel-plan' });
  expect(await ui.findAll({ type: 'Link', text: 'Change plan ↗' })).toHaveLength(2);
  // A provider whose connector names no page has no link.
  await ui.press({ key: 'nav-home' });
  await ui.press({ key: 'service-supabase' });
  expect(await ui.find({ type: 'Link', text: /^(Change plan|Manage API keys) ↗$/ })).toBeUndefined();
  await ui.unmount();
});

// The team's tokens with their homes (ADR 0084): two without one, each with Flashlit's proposal, and
// one with its project and Claude's note.
const HOMES = {
  ...PANEL,
  team: {
    ...PANEL.team,
    homes: [
      {
        id: 'token_ci',
        name: 'ci',
        expiresAt: null,
        home: null,
        note: null,
        noteBy: null,
        proposal: { home: 'team', because: 'nothing links it to one project' },
      },
      {
        id: 'token_blog',
        name: 'blog-deploy',
        expiresAt: null,
        home: null,
        note: null,
        noteBy: null,
        proposal: { home: { projects: ['prj_blog'] }, because: 'its name holds “blog”' },
      },
      {
        id: 'token_web',
        name: 'Web deploy',
        expiresAt: null,
        home: { projects: ['prj_web'] },
        note: 'Deploys web from GitHub Actions',
        noteBy: 'claude',
        proposal: null,
      },
    ],
  },
};
const keyRuns = (runs: string[][]) => runs.filter((argv) => argv[2] === 'keys').map((argv) => argv.slice(2));

test("proposes a home for each new token on the team's Vercel page, and saves only on Save", async ($, on) => {
  const runs: string[][] = [];
  engine(on, runs, HOMES);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect(await ui.find({ type: 'Text', text: '2 Vercel tokens without a home' })).toBeDefined();
  await ui.press({ key: 'homes-task-open' });
  expect(
    await ui.find({ type: 'Text', text: 'Proposed: Whole team, as nothing links it to one project' }),
  ).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'Proposed: blog, as its name holds “blog”' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'web · never expires' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: "Claude's note: Deploys web from GitHub Actions" })).toBeDefined();
  // A token with a home has no Save: only Change and its note.
  expect(await ui.find({ type: 'Button', key: 'home-accept-token_web' })).toBeUndefined();
  expect(keyRuns(runs)).toEqual([]);
  await ui.press({ key: 'home-accept-token_ci' });
  await ui.press({ key: 'homes-save-all' });
  expect(keyRuns(runs)).toEqual([
    ['keys', 'save', '--ids', 'token_ci'],
    ['keys', 'save', '--ids', 'all'],
  ]);
  await ui.unmount();
});

test("changes a token's home to its projects or the whole team, and writes its note", async ($, on) => {
  const runs: string[][] = [];
  engine(on, runs, HOMES);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  await ui.press({ key: 'service-vercel' });
  await ui.press({ key: 'home-change-token_blog' });
  await ui.press({ key: 'home-token_blog-prj_web' });
  await ui.press({ key: 'home-token_blog-prj_blog' });
  await ui.press({ key: 'home-save-token_blog' });
  // The whole team unticks the projects ticked before it.
  await ui.press({ key: 'home-change-token_web' });
  await ui.press({ key: 'home-team-token_web' });
  await ui.press({ key: 'home-save-token_web' });
  await ui.press({ key: 'note-token_ci' });
  await ui.input({ key: 'note-token_ci', text: 'Deploys from CI', kind: 'submit' });
  expect(keyRuns(runs)).toEqual([
    ['keys', 'save', '--ids', 'token_blog=prj_web,prj_blog'],
    ['keys', 'save', '--ids', 'token_web=team'],
    ['keys', 'save', '--ids', '--note', 'token_ci', 'Deploys from CI'],
  ]);
  await ui.unmount();
});

test("names the Vercel project matched to this repo on the repo's page", async ($, on) => {
  engine(on, []);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: 'Matched to your Vercel project web.' })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: 'pick-none' })).toBeUndefined();
  await ui.unmount();
});

test('offers the Vercel projects in no Flashlit project when none is matched, and links the one picked', async ($, on) => {
  const runs: string[][] = [];
  engine(on, runs, UNMATCHED);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: /^No Vercel project is matched to this repo yet/ })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: 'pick-prj_blog', text: 'blog' })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: 'pick-prj_docs', text: 'docs' })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: 'pick-none', text: 'None of these' })).toBeDefined();
  // One already in a Flashlit project is not offered.
  expect(await ui.find({ type: 'Button', key: 'pick-prj_shop' })).toBeUndefined();
  await ui.press({ key: 'pick-prj_docs' });
  expect(runs.find((argv) => argv[2] === 'link')?.slice(2)).toEqual([
    'link',
    'prj_docs',
    '/code/web/.claude/worktrees/x',
  ]);
  await ui.unmount();
});

test('reads what it shows again once the chat runs a step of the script, and not for its own reads', async ($, on) => {
  const runs: string[][] = [];
  const clock = engine(on, runs);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await clock.settle();
  const panelRuns = () => runs.filter((argv) => argv[2] === 'panel').length;
  // The panel reads again beside the call, without holding the call up.
  const ran = async (tool: 'Bash' | 'PowerShell', command: string) => {
    await $.tool.call({ tool, command, agentId: 'a1' });
    await clock.settle();
  };
  const before = panelRuns();
  const script = 'node "/p/flashlit/scripts/fl.mjs" --data "/d/flashlit"';
  await ran('Bash', `${script} panel`);
  await ran('Bash', 'ls scripts');
  expect(panelRuns()).toBe(before);
  await ran('Bash', `${script} send .`);
  expect(panelRuns()).toBe(before + 1);
  await ran('PowerShell', `& ${script} link prj_web .`);
  expect(panelRuns()).toBe(before + 2);
  await ui.unmount();
});

test('asks Flashlit for the dashboard when it opens and every 10 minutes, as the README says', async ($, on) => {
  const runs: string[][] = [];
  const clock = engine(on, runs);
  await started($);
  await clock.settle();
  const views = () => runs.filter((argv) => argv[2] === 'view').length;
  expect(views()).toBe(1);
  await clock.advance(9 * 60_000);
  expect(views()).toBe(1);
  await clock.advance(60_000);
  expect(views()).toBe(2);
});

test('draws what any session writes within seconds, for as long as the panel is open', async ($, on) => {
  const runs: string[][] = [];
  let changed = 1;
  const clock = engine(on, runs, PANEL, [], 'v24.1.0', () => changed);
  await started($);
  await clock.settle();
  const panels = () => runs.filter((argv) => argv[2] === 'panel').length;
  const before = panels();
  await clock.advance(3_000);
  expect(panels()).toBe(before);
  // The hook's reading lands: Flashlit answered, and the plugin wrote down what it said.
  changed = 2;
  await clock.advance(3_000);
  expect(panels()).toBe(before + 1);
  // Minutes later, another session's step still shows within seconds (round 4: a panel stayed mid-setup).
  await clock.advance(4 * 60_000);
  expect(panels()).toBe(before + 1);
  changed = 3;
  await clock.advance(3_000);
  expect(panels()).toBe(before + 2);
});

// Round 4: one day's charges on the 1st read as "$1.33/mo".
test("says a provider's charges so far this month as such, and keeps /mo for a monthly price", async ($, on) => {
  const spent = { amount: '$1.33', since: '2026-12-01' };
  engine(on, [], {
    ...PANEL,
    view: {
      ...VIEW,
      providers: VIEW.providers.map((each) =>
        each.provider === 'vercel'
          ? {
              ...each,
              monthly: '$1.33',
              spent,
              accounts: each.accounts.map((account) => ({ ...account, monthly: '$1.33', spent })),
            }
          : each,
      ),
    },
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect(await ui.find({ type: 'Text', text: '$1.33 so far this month' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: '$1.33/mo' })).toBeUndefined();
  expect(await ui.find({ type: 'Text', text: '$25/mo' })).toBeDefined();
  await ui.unmount();
});

test('shows no monthly cost for a service whose bill names none', async ($, on) => {
  const free = {
    ...PANEL,
    view: {
      ...VIEW,
      providers: VIEW.providers.map((each) =>
        each.provider === 'vercel'
          ? { ...each, monthly: '$0.00', accounts: each.accounts.map((account) => ({ ...account, monthly: '$0.00' })) }
          : each,
      ),
    },
  };
  engine(on, [], free);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect(await ui.find({ type: 'Text', text: '$25/mo' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /\$0(?:\.00)?\/mo/ })).toBeUndefined();
  await ui.press({ key: 'service-vercel' });
  expect(await ui.find({ type: 'Text', text: /\$0(?:\.00)?\/mo/ })).toBeUndefined();
  await ui.unmount();
});

test('says it is a local build, and that a local build connects on its own', async ($, on) => {
  const unconnected = {
    ...PANEL,
    status: {
      state: 'not_connected',
      action: 'connect',
      text: "Claude isn't connected to Flashlit",
      readAt: null,
    },
    organization: null,
    team: null,
    view: null,
  };
  engine(on, [], unconnected);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect((await ui.find({ type: 'Text', text: /^Local build · / }))?.text).toMatch(/^Local build · \S+ · 0\.4\.0$/);
  expect(await ui.find({ type: 'Text', text: /keeps a connection of its own/ })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: 'action', text: 'Connect Claude to Flashlit' })).toBeDefined();
  await ui.unmount();
});

// ADR 0083: a failure the next reading tries again is a line, and one the person can act on a warning.
test('says a failure the next reading tries again as a quiet line, with no action', async ($, on) => {
  const failed = (quiet: boolean, text: string) => ({
    ...PANEL,
    status: { state: 'failed', action: 'refresh', text, readAt: NOW, ...(quiet ? { quiet } : {}) },
  });
  engine(on, [], failed(true, 'Vercel asked to slow down. The next reading tries again by itself.'));
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: /^Vercel asked to slow down/ })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: 'action' })).toBeUndefined();
  await ui.unmount();
});

// ADR 0088: while the setup runs, its step stands in for the warning, and says why a window opened.
test('shows the setup as checked steps, with what the scan found, in place of a warning', async ($, on) => {
  engine(on, [], {
    ...PANEL,
    status: { state: 'signed_out', action: 'sign_in', text: 'Your Vercel CLI is signed out', readAt: null },
    setup: {
      finished: false,
      steps: [
        { id: 'connect', state: 'done', text: 'Connected to “Studio”' },
        {
          id: 'scan',
          state: 'done',
          text: 'Found Vercel and Resend',
          rows: [
            { name: 'Vercel', kind: 'hosting', file: '“.vercel/project.json”', line: 1, joins: 'cli' },
            { name: 'Resend', kind: 'email', file: '“src/mail.ts”', line: 12, joins: 'card' },
          ],
        },
        { id: 'providers', state: 'now', text: "Approve the Vercel CLI's sign-in in your browser" },
        { id: 'answer', state: 'next', text: 'Review and approve what is shared' },
        { id: 'send', state: 'next', text: 'Sync your stack to Flashlit' },
      ],
    },
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: 'Setting up Flashlit' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: '✓ Connected to “Studio”' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: "→ Approve the Vercel CLI's sign-in in your browser" })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: '○ Review and approve what is shared' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: '○ Sync your stack to Flashlit' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'src/mail.ts:12' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: '· connects through its CLI' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'Your Vercel CLI is signed out' })).toBeUndefined();
  expect(await ui.find({ type: 'Button', key: 'action' })).toBeUndefined();
  await ui.unmount();
});

test('shows a step that failed, with what happened, and can be closed', async ($, on) => {
  const runs: string[][] = [];
  const text = "The sync stopped. Flashlit didn't answer. Ask Claude to try again.";
  engine(on, runs, {
    ...PANEL,
    setup: {
      started: true,
      finished: false,
      steps: [
        { id: 'answer', state: 'done', text: 'You approved what is shared' },
        { id: 'send', state: 'failed', text },
      ],
    },
  });
  await started($);
  for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface });
    expect(await ui.find({ type: 'Text', text: `✕ ${text}` })).toBeDefined();
    expect(await ui.find({ type: 'Button', key: 'setup-dismiss' })).toBeDefined();
    await ui.unmount();
  }
});

// Round 4: the guessed notes were shown nowhere before the person's answer.
test("shows the tokens the setup asks about, each with its proposed project and Claude's guessed note", async ($, on) => {
  engine(on, [], {
    ...PANEL,
    setup: {
      finished: false,
      steps: [
        {
          id: 'tokens',
          state: 'now',
          text: 'Check the proposed projects in the chat',
          rows: [
            {
              line: 1,
              name: 'Flashlit CI',
              home: 'flashlit',
              note: 'Deploys from CI',
              guess: true,
            },
            { line: 2, name: 'old-script', home: 'whole team', note: null, guess: false },
          ],
        },
      ],
    },
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: '→ flashlit' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: '· Deploys from CI (guess)' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: '→ whole team' })).toBeDefined();
  await ui.unmount();
});

test('shows a failure the person can act on in a warning with its action', async ($, on) => {
  engine(on, [], {
    ...PANEL,
    status: { state: 'failed', action: 'refresh', text: "The last reading didn't arrive: No role.", readAt: NOW },
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: "The last reading didn't arrive: No role." })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: 'action', text: 'Read again' })).toBeDefined();
  await ui.unmount();
});

/** The panel as the marketplace's copy sees it: Flashlit names `latest`, and auto-update is as given. */
const fromMarketplace = (latest: string, autoUpdate: boolean | null) => ({
  ...PANEL,
  view: { ...VIEW, plugin: { latest } },
  plugin: { autoUpdate },
});

/** A connected computer in a repo no Flashlit project holds, Vercel not read yet. */
const NOT_SCANNED = {
  ...PANEL,
  status: { state: 'not_read', action: 'refresh', text: 'Vercel not read yet', readAt: null },
  repo: { name: 'blog', remote: 'github.com/acme/blog', filed: null },
};

// Round 5: a connected computer whose repo isn't set up showed "Vercel not read yet · Read again".
// Round 6: the owner asked that it say the repo isn't scanned yet.
test("says a repo isn't scanned yet, with a way into the chat, rather than a warning", async ($, on) => {
  const runs: string[][] = [];
  engine(on, runs, NOT_SCANNED);
  const filled: string[] = [];
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }));
  on('prompt.fill', (_, e) => {
    filled.push(e.text);
    return { isFilled: true };
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: "This repo isn't scanned yet" })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'Vercel not read yet' })).toBeUndefined();
  expect((await ui.find({ type: 'Button', key: 'setup-start' }))?.props.label).toBe('Scan it in the chat');
  await ui.press({ key: 'setup-start' });
  expect(filled).toEqual(['Set up Flashlit here']);
  // The panel puts the words in the chat's box; the person sends them.
  expect(runs.filter((argv) => argv[2] === 'send')).toEqual([]);
  await ui.unmount();
});

test('stops offering to set a repo up once the person says it is not this repo, in every panel', async ($, on) => {
  const runs: string[][] = [];
  engine(on, runs, NOT_SCANNED);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'setup-skip' });
  expect(runs.find((argv) => argv[2] === 'repo')?.slice(2, 4)).toEqual(['repo', 'skip']);
  expect(await ui.find({ type: 'Text', text: "This repo isn't scanned yet" })).toBeUndefined();
  await ui.unmount();
});

// ADR 0094: a newer version's recipe reads more than the person's yes covers, and asks once more.
test('asks once to share what this version reads beyond the yes already given, and runs the answer', async ($, on) => {
  const runs: string[][] = [];
  const more = 'Flashlit can show what your domains cost. For that, share with it from now on their prices?';
  engine(on, runs, { ...PANEL, status: { ...PANEL.status, state: 'connected', more } });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: 'Share more with Flashlit?' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: more })).toBeDefined();
  await ui.press({ key: 'more-no' });
  expect(runs.find((argv) => argv[2] === 'read')?.slice(-2)).toEqual(['--more', 'no']);
  await ui.press({ key: 'more-yes' });
  expect(
    runs
      .filter((argv) => argv[2] === 'read')
      .at(-1)
      ?.slice(-2),
  ).toEqual(['--more', 'yes']);
  await ui.unmount();
});

test('has no such question once it is answered, nor from a script that asks none', async ($, on) => {
  engine(on, [], { ...PANEL, status: { ...PANEL.status, state: 'connected', more: null } });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: 'Share more with Flashlit?' })).toBeUndefined();
  expect(await ui.find({ type: 'Button', key: 'more-yes' })).toBeUndefined();
  await ui.unmount();
});

// Round 6: a repo another computer put in Flashlit is set up, whatever this computer sent.
test('offers no setup for a repo already in a Flashlit project', async ($, on) => {
  engine(on, [], { ...NOT_SCANNED, repo: PANEL.repo });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: "This repo isn't scanned yet" })).toBeUndefined();
  await ui.unmount();
});

// Round 6: the panel offered Connect while the chat said to start the setup, and a person did both.
test('shows the steps to come before the computer is connected, with the way into the chat and no Connect', async ($, on) => {
  const runs: string[][] = [];
  engine(on, runs, {
    ...PANEL,
    status: {
      state: 'not_connected',
      action: 'connect',
      text: "Claude isn't connected to Flashlit",
      readAt: null,
    },
    organization: null,
    team: null,
    view: null,
    setup: {
      started: false,
      finished: false,
      steps: [
        { id: 'connect', state: 'next', text: 'Connect Claude to Flashlit' },
        { id: 'scan', state: 'next', text: 'Scan this repo for the services it uses' },
      ],
    },
  });
  const filled: string[] = [];
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }));
  on('prompt.fill', (_, e) => {
    filled.push(e.text);
    return { isFilled: true };
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: 'Set up Flashlit' })).toBeDefined();
  expect(
    await ui.find({ type: 'Text', text: /^Claude walks you through these steps in the chat, and asks before/ }),
  ).toBeDefined();
  expect(await ui.find({ type: 'Text', text: '○ Connect Claude to Flashlit' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: '○ Scan this repo for the services it uses' })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: 'action' })).toBeUndefined();
  expect(await ui.find({ type: 'Button', key: 'setup-dismiss' })).toBeUndefined();
  await ui.press({ key: 'setup-start' });
  expect(filled).toEqual(['Set up Flashlit here']);
  expect(runs.filter((argv) => argv[2] === 'connect')).toEqual([]);
  await ui.unmount();
});

test('shows only the checklist while a setup runs, with the page a step opened', async ($, on) => {
  engine(on, [], {
    ...PANEL,
    setup: {
      started: true,
      finished: false,
      steps: [
        { id: 'connect', state: 'done', text: 'Connected to “Kancl”' },
        {
          id: 'providers',
          state: 'now',
          text: "Approve the Vercel CLI's sign-in in your browser",
          url: 'https://vercel.com/oauth/device?user_code=ABCD-EFGH',
        },
      ],
    },
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: 'Setting up Flashlit' })).toBeDefined();
  expect((await ui.find({ type: 'Link', text: "Didn't open? Open the page ↗" }))?.props.href).toBe(
    'https://vercel.com/oauth/device?user_code=ABCD-EFGH',
  );
  expect(await ui.find({ type: 'Button', key: 'nav-home' })).toBeUndefined();
  expect(await ui.find({ type: 'Button', key: 'refresh' })).toBeUndefined();
  await ui.unmount();
});

// Round 5: the owner asked that a finished setup's box go with a ✕, or once they move on.
const FINISHED = {
  ...PANEL,
  setup: { finished: true, steps: [{ id: 'connect', state: 'done', text: 'Connected to “Kancl”' }] },
};
const setupRuns = (runs: string[][]) => runs.filter((argv) => argv[2] === 'setup').map((argv) => argv.slice(2));

test("closes a finished setup's box with its ✕, in every panel", async ($, on) => {
  const runs: string[][] = [];
  engine(on, runs, FINISHED);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: 'Flashlit is set up' })).toBeDefined();
  await ui.press({ key: 'setup-dismiss' });
  expect(setupRuns(runs)).toContainEqual(['setup', 'clear']);
  expect(await ui.find({ type: 'Text', text: 'Flashlit is set up' })).toBeUndefined();
  await ui.unmount();
});

test("closes a finished setup's box once the person moves on", async ($, on) => {
  const runs: string[][] = [];
  engine(on, runs, FINISHED);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  expect(setupRuns(runs)).toContainEqual(['setup', 'clear']);
  await ui.unmount();
});

test('tells of a newer version among the tasks, updates through the script, and offers auto-update', async ($, on) => {
  const runs: string[][] = [];
  engine(on, runs, fromMarketplace('0.5.0', false));
  const filled: string[] = [];
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }));
  on('prompt.fill', (_, e) => {
    filled.push(e.text);
    return { isFilled: true };
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  // A task, so on Home, first among the tasks; not on a project's page.
  expect(await ui.find({ type: 'Text', text: 'Flashlit 0.5.0 is out' })).toBeUndefined();
  await ui.press({ key: 'nav-home' });
  expect(await ui.find({ type: 'Text', text: 'Flashlit 0.5.0 is out' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'You have 0.4.0' })).toBeDefined();
  expect((await ui.find({ type: 'Button', key: 'plugin-update' }))?.props.variant).toBe('primary');
  expect(await ui.find({ type: 'Text', text: 'Turn on auto-update' })).toBeDefined();
  await ui.press({ key: 'auto-update-on' });
  expect(runs.find((argv) => argv[2] === 'autoupdate')?.slice(2)).toEqual(['autoupdate', 'on']);
  // The update runs past a press's 10 seconds, so the press only starts it, and the task says what
  // makes the new version run once it is installed.
  await ui.press({ key: 'plugin-update' });
  expect(runs.some((argv) => argv[2] === 'update')).toBe(true);
  expect(await ui.find({ type: 'Text', text: 'Flashlit 0.5.0 is installed' })).toBeDefined();
  expect(
    await ui.find({
      type: 'Text',
      text: 'When you can · To use it, reload the plugins or start a new session.',
    }),
  ).toBeDefined();
  expect(await ui.find({ type: 'Button', key: 'plugin-update' })).toBeUndefined();
  // Said once, in the task: the script's own answer isn't drawn under it again.
  expect(await ui.find({ type: 'Text', text: 'Flashlit is updated.' })).toBeUndefined();
  // One press puts /reload-plugins in the chat; the person sends it.
  await ui.press({ key: 'reload-plugins' });
  expect(filled).toEqual(['/reload-plugins']);
  expect(await ui.find({ type: 'Text', text: '/reload-plugins is in the chat: press Enter.' })).toBeDefined();
  await ui.unmount();
});

test('dismisses a newer version until a newer one is out', async ($, on) => {
  const stored: unknown[][] = [];
  engine(on, [], fromMarketplace('0.5.0', true), stored);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  await ui.press({ key: 'plugin-update-dismiss' });
  expect(await ui.find({ type: 'Text', text: 'Flashlit 0.5.0 is out' })).toBeUndefined();
  expect(stored).toContainEqual(['update-dismissed', '0.5.0']);
  await ui.unmount();
});

test('switches this computer to another account from Home, by connecting it again', async ($, on) => {
  const runs: string[][] = [];
  engine(on, runs);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  await ui.press({ key: 'switch-account' });
  // `--panel`: connecting from here begins no setup (ADR 0088).
  expect(runs.filter((argv) => argv[2] === 'connect').map((argv) => argv.slice(2))).toEqual([['connect', '--panel']]);
  // Connected again: the panel asks for the organization it now goes to.
  expect(runs.filter((argv) => argv[2] === 'view').length).toBeGreaterThan(0);
  await ui.unmount();
});

// ADR 0089: an owner renames the organization from Home, through the plugin's script.
test('renames the organization from Home, and Cancel leaves it as it was', async ($, on) => {
  const runs: string[][] = [];
  engine(on, runs);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  await ui.press({ key: 'org-rename' });
  await ui.press({ key: 'org-name-cancel' });
  expect(runs.filter((argv) => argv[2] === 'org')).toEqual([]);
  await ui.press({ key: 'org-rename' });
  await ui.input({ key: 'org-name', text: 'cermak.jan22', kind: 'submit' });
  expect(runs.filter((argv) => argv[2] === 'org').map((argv) => argv.slice(2))).toEqual([
    ['org', 'rename', 'cermak.jan22'],
  ]);
  await ui.unmount();
});

test('cancels a connection the browser waits for, and offers Switch account again', async ($, on) => {
  const runs: string[][] = [];
  let release: () => void = () => undefined;
  const cancelled = new Promise<void>((done) => (release = done));
  engine(on, runs, PANEL, [], 'v24.1.0', undefined, (argv) => {
    if (argv[2] !== 'connect') return undefined;
    if (argv[3] === '--panel') return Promise.resolve({ say: 'Opened.', next: 'connect_wait' });
    if (argv[3] === 'wait') return cancelled.then(() => ({ say: 'Connecting was cancelled.', next: 'done' }));
    release();
    return Promise.resolve({ say: 'Cancelled. Claude stays connected to “Kancl”.', next: 'done' });
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  await ui.press({ key: 'nav-home' });
  await ui.press({ key: 'switch-account' });
  // The page may be closed, or show the wrong account: the wait says so, with a way out.
  expect(await ui.find({ type: 'Text', text: /^Flashlit opened in your browser/ })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: 'switch-account' })).toBeUndefined();
  await ui.press({ key: 'connect-cancel' });
  expect(runs.some((argv) => argv[2] === 'connect' && argv[3] === 'cancel')).toBe(true);
  expect(await ui.find({ type: 'Button', key: 'switch-account' })).toBeDefined();
  expect(await ui.find({ type: 'Button', key: 'connect-cancel' })).toBeUndefined();
  await ui.unmount();
});

test('draws VS Code its own spacing in numbers, and its buttons as every surface', async ($, on) => {
  engine(on, [], fromMarketplace('0.5.0', false));
  await started($);
  for (const surface of ['vscode', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface });
    await ui.press({ key: 'nav-home' });
    const boxes = await ui.findAll({ type: 'Box' });
    const named = boxes.flatMap((box) => [box.props.gap, box.props.paddingY].filter((v) => typeof v === 'string'));
    expect(named.length === 0).toBe(surface === 'vscode');
    // A control is a filled button on every surface, and a name a link: VS Code fills a button that
    // isn't dim, and dimmed, nothing in the panel caught the eye.
    const refresh = await ui.find({ type: 'Button', key: 'refresh' });
    expect(refresh?.props.dimColor).toBeUndefined();
    expect(refresh?.props.plain).toBeUndefined();
    const [name] = await ui.findAll({ type: 'Button', text: /›$/ });
    expect(name?.props.plain).toBe(true);
    // A project's or a service's name stays a button that isn't dim, which VS Code fills: it flattens
    // what a button holds to plain text, so a bold or coloured name can't show there.
    expect(name?.props.dimColor).toBeUndefined();
    expect((await ui.find({ type: 'Button', key: 'plugin-update' }))?.props.variant).toBe('primary');
    expect((await ui.find({ type: 'Button', key: 'plugin-update' }))?.props.dimColor).toBeUndefined();
    await ui.unmount();
  }
});

test('tells nothing, and offers nothing, on the newest version with auto-update on', async ($, on) => {
  engine(on, [], fromMarketplace(OWN_VERSION, true));
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: /is out$/ })).toBeUndefined();
  // Every view starts with which version runs; a test runs from the source, as a local build.
  const [first] = await ui.findAll({ type: 'Text' });
  expect(first?.text).toMatch(new RegExp(`^Local build · \\S+ · ${OWN_VERSION.replaceAll('.', '\\.')}$`));
  await ui.press({ key: 'nav-home' });
  expect(await ui.find({ type: 'Button', key: 'auto-update-on' })).toBeUndefined();
  await ui.unmount();
});

test("says nothing of updates where the plugin isn't its marketplace's copy", async ($, on) => {
  engine(on, [], fromMarketplace('0.5.0', null));
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: /is out$/ })).toBeUndefined();
  await ui.press({ key: 'nav-home' });
  expect(await ui.find({ type: 'Button', key: 'auto-update-on' })).toBeUndefined();
  await ui.unmount();
});

test('offers auto-update among the tasks on Home, and keeps its Dismiss', async ($, on) => {
  const runs: string[][] = [];
  const stored: unknown[][] = [];
  engine(on, runs, fromMarketplace(OWN_VERSION, false), stored);
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  // Not on a project's page: Home is where it is offered.
  expect(await ui.find({ type: 'Button', key: 'auto-update-on' })).toBeUndefined();
  await ui.press({ key: 'nav-home' });
  expect(await ui.find({ type: 'Text', text: /arrive by themselves only with auto-update on/ })).toBeDefined();
  await ui.press({ key: 'auto-update-later' });
  expect(await ui.find({ type: 'Button', key: 'auto-update-on' })).toBeUndefined();
  expect(stored).toContainEqual(['auto-update-declined', true]);
  expect(runs.some((argv) => argv[2] === 'autoupdate')).toBe(false);
  await ui.unmount();
});

test('says Node.js is missing, and that Claude can install it or where to get it, instead of reading for ever', async ($, on) => {
  engine(on, [], PANEL, [], null);
  const filled: string[] = [];
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }));
  on('prompt.fill', (_, e) => {
    filled.push(e.text);
    return { isFilled: true };
  });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: 'Flashlit needs Node.js 22 or newer' })).toBeDefined();
  expect(
    await ui.find({
      type: 'Text',
      text: /which this computer doesn't have\. Ask Claude in the chat to install it, or download it, then restart Claude Code\.$/,
    }),
  ).toBeDefined();
  expect(await ui.find({ type: 'Link', text: 'Download Node.js ↗' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /reading what this computer knows/ })).toBeUndefined();
  // One press puts the ask in the chat; the person sends it, and Claude installs Node.js.
  await ui.press({ key: 'node-ask' });
  expect(filled).toEqual(['Install Node.js 22 or newer on this computer.']);
  expect(await ui.find({ type: 'Text', text: 'The ask is in the chat: press Enter.' })).toBeDefined();
  await ui.unmount();
});

test("says the session's folder is gone, not that Node.js is missing, when the folder was removed", async ($, on) => {
  // A program can't start in a folder that is gone, and Node.js then reports itself missing.
  engine(on, [], PANEL, [], null);
  on('fs.exists', () => ({ value: false }));
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(await ui.find({ type: 'Text', text: "This session's folder is gone" })).toBeDefined();
  expect(
    await ui.find({
      type: 'Text',
      text: "Flashlit reads the repo this session works in, and /code/web/.claude/worktrees/x no longer exists. Start a new session in the repo's folder.",
    }),
  ).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /Node\.js/ })).toBeUndefined();
  expect(await ui.find({ type: 'Button', key: 'node-ask' })).toBeUndefined();
  await ui.unmount();
});

test('says which Node.js this computer has when it is too old', async ($, on) => {
  engine(on, [], PANEL, [], 'v20.11.0');
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' });
  expect(
    await ui.find({ type: 'Text', text: /needs Node\.js 22 or newer, and this computer has v20\.11\.0/ }),
  ).toBeDefined();
  await ui.unmount();
});

/** `/flashlit`, as the person sends it. */
const FLASHLIT = {
  command: 'flashlit',
  args: '',
  origin: { kind: 'composer' },
  presentation: { isFullscreen: false, columns: 80 },
} as const;

/** The panes a session's start opens, where the panel's store keeps `kept`. */
async function opensAtStart(
  $: Parameters<TestBody>[0],
  on: Parameters<TestBody>[1],
  pane: { kept: Record<string, unknown>; inRepo?: boolean },
  stored: unknown[][] = [],
) {
  const opened: string[] = [];
  const clock = engine(on, [], PANEL, stored, undefined, undefined, undefined, { ...pane, opened });
  await started($);
  await clock.settle();
  return opened;
}

test('opens by itself, also in a repo when another one is closed', async ($, on) => {
  const opened = await opensAtStart($, on, { kept: { 'closed:/code/api': true } });
  expect(opened).toEqual(['flashlit']);
});

test('stays closed in the repo it was closed in, its worktrees too, until /flashlit', async ($, on) => {
  const stored: unknown[][] = [];
  const opened = await opensAtStart($, on, { kept: { 'closed:/code/web': true } }, stored);
  expect(opened).toEqual([]);
  expect(stored).toEqual([]);
  await $.command.run(FLASHLIT);
  expect(opened).toEqual(['flashlit']);
  expect(stored).toEqual([['closed:/code/web', false]]);
});

test('opens by itself again in the repo /flashlit opened it in', async ($, on) => {
  const opened = await opensAtStart($, on, { kept: { 'closed:/code/web': false } });
  expect(opened).toEqual(['flashlit']);
});

test('opens, with the rest of the panel, where Claude Code cannot say whether it was closed', async ($, on) => {
  const opened: string[] = [];
  const runs: string[][] = [];
  const clock = engine(on, runs, PANEL, [], undefined, undefined, undefined, { opened, fails: true });
  await started($);
  await clock.settle();
  expect(opened).toEqual(['flashlit']);
  expect(runs.some((argv) => argv[2] === 'panel')).toBe(true);
  // And /flashlit opens it, though it can't be kept.
  await $.command.run(FLASHLIT);
  expect(opened).toEqual(['flashlit', 'flashlit']);
});

// The kit has no way to close a pane, so the hook is called as the panel registers it. That Claude Code
// raises it on the ✕ was tried in a real one (build log OR7-08).
/** What the panel does on its ✕, in a host whose `$` has these, and what it answers. */
async function closes(host: object) {
  type Hook = ($: object, e: object, next: (e: object) => string) => Promise<string>;
  const found: { matcher: unknown; hook: Hook; failed?: Hook }[] = [];
  const on = (event: string, ...rest: unknown[]) => {
    const entry = { matcher: rest[0], hook: rest.at(-1) as Hook, failed: undefined as Hook | undefined };
    if (event === 'ui.close') found.push(entry);
    return { catch: (failed: Hook) => void (entry.failed = failed) };
  };
  register(on as never, {} as never);
  expect(found.map((each) => each.matcher)).toEqual([{ id: 'flashlit', origin: { kind: 'person' } }]);
  const toasts: string[] = [];
  const $ = { ui: { toast: (text: string) => void toasts.push(text) }, ...host };
  // Claude Code closes the pane only once the hook passes the close on.
  const answer = await found[0]?.hook($, { id: 'flashlit' }, () => 'closed');
  return { answer, toasts, failed: await found[0]?.failed?.($, { id: 'flashlit' }, () => 'closed') };
}

test('keeps its ✕ by the repo, says how to open it, and lets it close', async () => {
  const stored: unknown[][] = [];
  const store = { set: async (key: string, value: unknown) => void stored.push([key, value]) };
  const session = { repo: async () => ({ root: 'C:\\code\\Web' }), cwd: async () => 'C:\\code\\Web\\sub' };
  const closed = await closes({ store, session });
  expect(closed).toEqual({ answer: 'closed', toasts: ['/flashlit opens it again.'], failed: 'closed' });
  expect(stored).toEqual([['closed:c:\\code\\web', true]]);
});

test('closes all the same in a Claude Code that keeps nothing, or names no repo', async () => {
  const gone = async () => {
    throw new Error('The store is gone.');
  };
  const session = { cwd: async () => '/code/loose' };
  expect((await closes({ store: { set: gone }, session })).answer).toBe('closed');
  // One without `session.repo` keeps it by the session's folder.
  const stored: unknown[][] = [];
  const store = { set: async (key: string, value: unknown) => void stored.push([key, value]) };
  expect((await closes({ store, session })).answer).toBe('closed');
  expect(stored).toEqual([['closed:/code/loose', true]]);
});

test("outside a repo stays closed by the session's folder", async ($, on) => {
  const kept = { 'closed:/code/web/.claude/worktrees/x': true };
  expect(await opensAtStart($, on, { kept, inRepo: false })).toEqual([]);
});
