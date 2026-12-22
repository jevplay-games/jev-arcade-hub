import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGames, buildCatalog } from './lib/catalog.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

// Discord Activity: the hub is opened inside Discord's iframe (the URL carries frame_id). Only the HTML document is made frameable,
// and only by Discord's own origins; everything else keeps frame-ancestors 'none'.
const ACTIVITY_CSP = "default-src 'self'; img-src 'self' data:; frame-ancestors https://discord.com https://ptb.discord.com https://canary.discord.com; base-uri 'none'; form-action 'none'";
const HUB_DISCORD_CLIENT_ID = '1554746719227613214';

// Someone who opens a missing address in a browser gets the branded page; scripts, images and the API keep the JSON body.
const NOT_FOUND_PAGE = path.join(PUBLIC, '404.html');

const PROBE_TTL_MS = 60_000;
const PROBE_TIMEOUT_MS = 3_000;

// The host in front of this server lets browsers keep CSS, JS and icons for 31 days, whatever cache-control says here. So
// every page names its CSS, JS and icon links by content: /hub.css becomes /hub.css?v=<hash of the file>, worked out as the page is served.
// A changed file is a new URL, and a returning visitor gets it on an ordinary navigation. The HTML files keep plain
// paths, so there is nothing to regenerate. A script that loads another script names it in a data- attribute, which is
// versioned the same way. Other images (og:image, the 404 page's mark, card art) keep their plain URLs.
const ASSET_REF = /(?<==")\/[^"?#]+\.(?:css|js)(?=")|(?<=<link rel="(?:apple-touch-)?icon" href=")\/[^"?#]+(?=")/g;
const contentVersion = (body) => createHash('sha256').update(body).digest('hex').slice(0, 12);

async function readPage(file) {
  const html = await readFile(file, 'utf8');
  const versions = new Map();
  for (const [ref] of html.matchAll(ASSET_REF)) {
    if (!versions.has(ref)) versions.set(ref, contentVersion(await readFile(path.join(PUBLIC, ref))));
  }
  return Buffer.from(html.replace(ASSET_REF, (ref) => `${ref}?v=${versions.get(ref)}`));
}

function cacheControl(ext, body, search) {
  if (ext === '.html') return 'no-cache';
  const version = new URLSearchParams(search).get('v');
  // Only the exact current version may be kept for good. An outdated URL, or plain CSS or JS, is checked again on every use.
  if (version === contentVersion(body)) return 'public, max-age=31536000, immutable';
  return version !== null || ext === '.css' || ext === '.js' ? 'no-cache' : 'public, max-age=3600';
}

export function createHub({ env = process.env, games = loadGames(), fetchImpl = fetch } = {}) {
  const catalog = buildCatalog(games, env);
  let probeCache = { at: 0, value: null };

  // Reachability only: any HTTP response under 500 means the game's own origin is answering.
  // Games reject foreign Hosts with 403, which still counts as up.
  async function probe(game) {
    const started = Date.now();
    try {
      const res = await fetchImpl(game.url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
      await res.body?.cancel();
      return { slug: game.slug, up: res.status < 500, ms: Date.now() - started };
    } catch {
      return { slug: game.slug, up: false, ms: Date.now() - started };
    }
  }

  async function status() {
    if (probeCache.value && Date.now() - probeCache.at < PROBE_TTL_MS) return probeCache.value;
    const results = await Promise.all(catalog.map(probe));
    probeCache = { at: Date.now(), value: { checkedAt: new Date().toISOString(), games: results } };
    return probeCache.value;
  }

  const json = (res, code, body, extra = {}) => {
    res.writeHead(code, { 'content-type': TYPES['.json'], 'cache-control': 'no-store', ...HEADERS, ...extra });
    res.end(JSON.stringify(body));
  };

  const htmlHeaders = (search) => (new URLSearchParams(search).has('frame_id') ? { 'content-security-policy': ACTIVITY_CSP } : {});

  async function notFound(req, res, search) {
    if (!/\btext\/html\b/i.test(req.headers.accept ?? '')) return json(res, 404, { error: 'not_found' }, { vary: 'Accept' });
    let body;
    try {
      body = await readPage(NOT_FOUND_PAGE);
    } catch {
      return json(res, 404, { error: 'not_found' }, { vary: 'Accept' });
    }
    res.writeHead(404, {
      'content-type': TYPES['.html'],
      'content-length': body.length,
      'cache-control': 'no-store',
      vary: 'Accept',
      ...HEADERS,
      ...htmlHeaders(search),
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  async function serveStatic(req, res, pathname, search = '') {
    let rel;
    try {
      rel = decodeURIComponent(pathname);
    } catch {
      return json(res, 400, { error: 'bad_request' });
    }
    if (rel.includes('\0')) return json(res, 400, { error: 'bad_request' });
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.resolve(PUBLIC, `.${rel}`);
    // Compare against path.sep: path.resolve emits backslashes on Windows.
    if (file !== PUBLIC && !file.startsWith(PUBLIC + path.sep)) return json(res, 403, { error: 'forbidden' });
    try {
      let target = file;
      // Clean URLs: /terms serves terms.html.
      if (!path.extname(target)) target += '.html';
      const info = await stat(target);
      // /404 itself is only ever the error page, never a 200.
      if (!info.isFile() || target === NOT_FOUND_PAGE) return await notFound(req, res, search);
      const ext = path.extname(target);
      const body = ext === '.html' ? await readPage(target) : await readFile(target);
      res.writeHead(200, {
        'content-type': TYPES[ext] || 'application/octet-stream',
        'content-length': body.length,
        'cache-control': cacheControl(ext, body, search),
        ...HEADERS,
        ...(ext === '.html' ? htmlHeaders(search) : {}),
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      return notFound(req, res, search);
    }
  }

  const handler = async (req, res) => {
    const { pathname, search } = new URL(req.url, 'http://hub.local');
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method_not_allowed' }, { allow: 'GET, HEAD' });
    if (pathname === '/healthz') return json(res, 200, { ok: true });
    if (pathname === '/api/games') return json(res, 200, { games: catalog });
    if (pathname === '/api/status') return json(res, 200, await status());
    if (pathname === '/api/activity/config') return json(res, 200, { clientId: env.DISCORD_CLIENT_ID || HUB_DISCORD_CLIENT_ID });
    if (pathname.startsWith('/api/')) return json(res, 404, { error: 'not_found' });
    return serveStatic(req, res, pathname, search);
  };

  return { handler, catalog };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  const { handler } = createHub();
  createServer((req, res) => {
    handler(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) res.writeHead(500, { 'content-type': TYPES['.json'] });
      res.end(JSON.stringify({ error: 'internal_error' }));
    });
  }).listen(port, '0.0.0.0', () => console.log(`Server running on port ${port}`));
}
