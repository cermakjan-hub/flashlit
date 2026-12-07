// @ts-check
// The one place anything leaves this computer: every request to Flashlit, and every field it
// sends, and the one question to a registry. Nothing goes anywhere else.
//
//   POST /api/reader/pairings              connecting: hashes of a new key and a secret, this
//                                          computer's name, a PKCE challenge, the 127.0.0.1 address
//   POST /api/reader/pairings/{id}/redeem  the one-time grant the browser passed back, the PKCE verifier
//   GET  /api/reader/pairings/{id}         whether the person approved, denied or let it expire
//   DELETE /api/reader/key                 revoking this computer's earlier key
//   POST /api/ingest/cli-reading           a CLI's answers to the read commands its recipe lists, with
//                                          only the fields the recipe keeps (see connectors/*.json)
//   POST /api/ingest/scan                  the repo's name, Git address, commit, each provider's project
//                                          ID its files name, and each service found with the files,
//                                          lines and setting names that show it
//   POST /api/ingest/link | keys | inbox   the person's pick of a provider's project, a project's tokens,
//                                          or their answer to a waiting service
//   POST /api/ingest/key-choices           where each of the team's tokens belongs, by its ID: its
//                                          projects or the whole team, why, and a note on what it is for
//   POST /api/ingest/organization          the organization's new name, on the person's Rename in the
//                                          panel (ADR 0089)
//   GET  /api/reader/view                  the organization as the dashboard shows it, for the panel
//   WHOIS on port 43, to a server          one domain's name, such as nase.je, whose ending has no RDAP
//   whois.json lists (whois.je, whois.gg)  Flashlit may ask, once the yes covers the domains (ADR 0102);
//                                          the answer stays here, `whois.mjs` keeps a few of its lines
//
// Never a key's value, a file's contents, or code. Only to flashlit.app, to a Flashlit on this
// computer, and to those registries' WHOIS servers.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';

import { problemOf, Refusal, UNREACHABLE } from './problems.mjs';

export const DEFAULT_URL = 'https://flashlit.app';

/** Whether a Flashlit address is one the plugin talks to. @param {string} url */
export function trustedServer(url) {
  try {
    const { protocol, hostname, origin } = new URL(url);
    if (origin === DEFAULT_URL) return true;
    return (protocol === 'http:' || protocol === 'https:') && ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  } catch {
    return false;
  }
}

/** The address to use: the one this computer connected to, else the plugin's setting, else the default. */
export function flashlitUrl(/** @type {{ url: string } | null} */ config, env = process.env) {
  const chosen = config?.url ?? env.FLASHLIT_URL ?? DEFAULT_URL;
  return trustedServer(chosen) ? chosen : DEFAULT_URL;
}

// What Flashlit's refusals of a step the person took mean, such as a pick. A reading's refusals,
// and its key's, are problems with a class (`problems.mjs`). Only the code is read, never a message.
const REFUSED = /** @type {Record<string, string>} */ ({
  no_project: 'This repo has no project in Flashlit yet: send its scan first.',
  not_found: "That project isn't in the account I read: read the account again, then pick.",
  in_another_project: 'That project is in another Flashlit project already.',
  repo_elsewhere: 'Another project in this organization has this repo already.',
  no_account: "Flashlit hasn't got this account yet: read it first.",
  no_resource: "That project isn't in the account I read: read the account again.",
  unknown_key: "A key isn't one I read in this account: read the account again, then choose.",
  no_key_homes: "This Flashlit doesn't keep where tokens belong yet.",
  invalid_key_choices: "Flashlit couldn't take that: a note may be too long, or look like a key.",
  link_failed: "That service couldn't be linked: approve it on the dashboard, where you can pick.",
  invalid_scan: "Flashlit couldn't take the scan: part of it didn't pass its checks.",
  not_owner: 'Only an owner of the organization can rename it.',
  invalid_name: 'A name is 1 to 80 characters, with no hidden characters.',
});

/**
 * One request, with JSON both ways. No `Origin` header, which Flashlit refuses from a reader.
 * @param {string} base
 * @param {string} path
 * @param {{ method?: string, key?: string, secret?: string, body?: unknown }} options
 */
async function request(base, path, { method = 'GET', key, secret, body } = {}) {
  /** @type {Record<string, string>} */
  const headers = {};
  if (key) headers.authorization = `Bearer ${key}`;
  if (secret) headers['x-pairing-secret'] = secret;
  if (body !== undefined) headers['content-type'] = 'application/json';
  let response;
  try {
    response = await fetch(new URL(path, base), {
      method,
      headers,
      redirect: 'error',
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new Refusal(UNREACHABLE);
  }
  const text = await response.text();
  /** @type {any} */
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, ok: response.ok, json, date: response.headers.get('date') };
}

/**
 * Throws Flashlit's refusal in plain words: a problem with its class, or the words for a step the
 * person took. @param {{ status: number, json: any }} answer
 */
function refused(answer) {
  const problem = problemOf(answer.status, answer.json);
  if (problem) throw new Refusal(problem);
  const code = typeof answer.json?.error === 'string' ? answer.json.error : '';
  throw new Error(REFUSED[code] ?? `Flashlit didn't take it (${String(answer.status)}).`);
}

/** @param {string} base @param {string} key @param {string} path @param {unknown} body */
async function post(base, key, path, body) {
  const answer = await request(base, path, { method: 'POST', key, body });
  if (!answer.ok) refused(answer);
  return answer.json;
}

export const sendScan = (/** @type {string} */ base, /** @type {string} */ key, /** @type {unknown} */ scan) =>
  post(base, key, '/api/ingest/scan', scan);
export const sendLink = (/** @type {string} */ base, /** @type {string} */ key, /** @type {unknown} */ link) =>
  post(base, key, '/api/ingest/link', link);
export const sendKeys = (/** @type {string} */ base, /** @type {string} */ key, /** @type {unknown} */ keys) =>
  post(base, key, '/api/ingest/keys', keys);
export const sendKeyChoices = (/** @type {string} */ base, /** @type {string} */ key, /** @type {unknown} */ body) =>
  post(base, key, '/api/ingest/key-choices', body);
export const sendInbox = (/** @type {string} */ base, /** @type {string} */ key, /** @type {unknown} */ answer) =>
  post(base, key, '/api/ingest/inbox', answer);
export const sendOrganizationName = (
  /** @type {string} */ base,
  /** @type {string} */ key,
  /** @type {string} */ name,
) => post(base, key, '/api/ingest/organization', { name });

/** The organization as the dashboard shows it. @param {string} base @param {string} key */
export async function getView(base, key) {
  const answer = await request(base, '/api/reader/view', { key });
  if (!answer.ok) refused(answer);
  return answer.json;
}

export const sha256 = (/** @type {string} */ text) => createHash('sha256').update(text, 'utf8').digest('hex');

// Shapes of well-known keys and tokens, never sent even inside a name or a path. Flashlit checks
// every request again, more thoroughly, and refuses one that holds anything shaped like a secret.
const SECRET_SHAPES = [
  /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{8,}/,
  /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b|\bAIza[0-9A-Za-z_-]{30,}/,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\./,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bswk_[A-Za-z0-9_-]{43}\b/,
];

/** Whether a text looks like it holds a key or a token. @param {string} text */
export const looksSecret = (text) => SECRET_SHAPES.some((shape) => shape.test(text));

/**
 * Sends what a CLI answered, and gets back what Flashlit stored and the summary the panel shows.
 * @param {string} base @param {string} key @param {unknown} reading
 */
export const sendReading = (base, key, reading) => post(base, key, '/api/ingest/cli-reading', reading);

/** The WHOIS servers the plugin asks, as `whois.json` lists them, and no other. */
const WHOIS_SERVERS = JSON.parse(readFileSync(new URL('./whois.json', import.meta.url), 'utf8')).servers.map(
  (/** @type {any} */ server) => String(server.host),
);
const DOMAIN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const MAX_WHOIS_BYTES = 64 * 1024;

/**
 * Asks a registry's WHOIS server about one domain, on port 43: the name and a line's end, nothing else.
 * Its answer, at most 64 KB within `ms`, is for `whois.mjs`, which keeps a few lines of it. Refused for
 * a server `whois.json` doesn't list and for anything but a plain domain name. `open` stands in for the
 * connection in the repo's tests.
 * @param {string} host @param {string} name @param {number} ms
 * @param {(options: { host: string, port: number }) => import('node:net').Socket} [open]
 * @returns {Promise<string>}
 */
export function askWhois(host, name, ms, open = connect) {
  if (!WHOIS_SERVERS.includes(host) || !DOMAIN.test(name)) {
    return Promise.reject(new Error('That is not a WHOIS question the plugin asks.'));
  }
  return new Promise((resolve, reject) => {
    const socket = open({ host, port: 43 });
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    const fail = () => {
      clearTimeout(timer);
      socket.destroy();
      reject(new Error("The registry's WHOIS gave no answer, in time and in size, that the plugin keeps."));
    };
    const timer = setTimeout(fail, ms);
    socket.on('connect', () => socket.write(`${name}\r\n`));
    socket.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_WHOIS_BYTES) return fail();
      chunks.push(Buffer.from(chunk));
    });
    socket.on('error', fail);
    socket.on('close', () => {
      clearTimeout(timer);
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
  });
}

/**
 * Starts connecting this computer. Flashlit gets only hashes of the key and the secret.
 * @param {string} base
 * @param {Record<string, unknown>} body
 */
export async function startPairing(base, body) {
  const answer = await request(base, '/api/reader/pairings', { method: 'POST', body });
  if (answer.status === 429) throw new Error('Flashlit asks to wait a few minutes before connecting again.');
  if (!answer.ok || typeof answer.json?.id !== 'string') {
    throw new Error(`Flashlit didn't start connecting (${String(answer.status)}).`);
  }
  return { ...answer.json, date: answer.date };
}

/** Whether the person approved yet. @param {string} base @param {string} id @param {string} secret */
export async function pairingStatus(base, id, secret) {
  const answer = await request(base, `/api/reader/pairings/${encodeURIComponent(id)}`, { secret });
  return answer.ok && typeof answer.json?.status === 'string' ? String(answer.json.status) : 'pending';
}

/**
 * Turns the browser's one-time grant into this computer's key, retrying only when Flashlit is down.
 * @param {string} base @param {string} id @param {string} secret @param {{ grant: string, code_verifier: string }} body
 */
export async function redeemGrant(base, id, secret, body) {
  for (const wait of [0, 1000, 2000]) {
    if (wait) await new Promise((done) => setTimeout(done, wait));
    try {
      const answer = await request(base, `/api/reader/pairings/${encodeURIComponent(id)}/redeem`, {
        method: 'POST',
        secret,
        body,
      });
      if (answer.ok && Array.isArray(answer.json?.organizations)) return answer.json;
      if (answer.status < 500) return null;
    } catch {
      // Not reached: try again.
    }
  }
  return null;
}

/** Revokes a key this computer no longer uses. @param {string} base @param {string} key */
export async function revokeKey(base, key) {
  try {
    await request(base, '/api/reader/key', { method: 'DELETE', key });
  } catch {
    // It expires by itself within 90 days.
  }
}
