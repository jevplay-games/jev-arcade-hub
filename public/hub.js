const grid = document.getElementById('grid');
const tagsEl = document.getElementById('tags');
const search = document.getElementById('q');
const count = document.getElementById('count');
const clear = document.getElementById('clear');
const empty = document.getElementById('empty');
const failed = document.getElementById('failed');
const retry = document.getElementById('retry');
const note = document.getElementById('status-note');
const github = document.getElementById('github');

// Inside a Discord Activity (opened with frame_id) the iframe cannot navigate to other sites, so links open outside Discord.
const inActivity = new URLSearchParams(location.search).has('frame_id');
let sdk = null;
function openOutside(url) {
  return (event) => {
    if (!sdk) return;
    event.preventDefault();
    sdk.commands.openExternalLink({ url }).catch(() => {});
  };
}

let games = [];
let activeTag = '';
// One card per game, built once. Filtering moves these nodes in and out of the grid and a status check edits them in
// place, so neither a late status nor a keystroke throws away the control that has keyboard focus.
const cards = new Map();

const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};

const STATUS = { up: 'Online', down: 'Offline', checking: 'Checking', unknown: 'Unknown' };

function card(game) {
  const dot = el('span', { className: 'dot' });
  const word = el('span', {}, STATUS.checking);
  dot.dataset.state = 'checking';
  const art = el('img', { className: 'hub-art', src: game.art ?? `/brand/games/${game.slug}.png`, alt: '', width: 160, height: 160, loading: 'lazy', decoding: 'async' });
  // The play link stretches over the whole window (hub.css), so a click anywhere but the Discord link plays.
  const play = el('a', { className: 'play', href: game.url, rel: 'noopener' }, 'Play');
  play.dataset.game = game.slug;
  play.setAttribute('aria-label', `Play ${game.name}`);
  play.addEventListener('click', openOutside(game.url));
  const actions = el('div', { className: 'hub-actions' }, play);
  if (/^\d{17,20}$/.test(game.discordAppId ?? '')) {
    // Guild install: anyone with Manage Server can add the game to their own server (it only requests the slash-command scope).
    const add = el('a', { className: 'hub-add', rel: 'noopener', target: '_blank', href: `https://discord.com/oauth2/authorize?client_id=${game.discordAppId}&scope=applications.commands&integration_type=0` }, 'Add to Discord');
    add.setAttribute('aria-label', `Add to Discord: ${game.name}, for a server you manage`);
    add.addEventListener('click', openOutside(add.href));
    actions.append(add);
  }
  // A pixel window: the ink title bar is the card's heading, the grey body holds art, status, tagline, tags and actions.
  const node = el('li', { className: 'hub-card' },
    el('h2', { className: 'jv-titlebar' }, el('span', {}, game.name)),
    el('div', { className: 'hub-win' },
      el('span', { className: 'hub-art-wrap' }, art),
      el('div', { className: 'hub-body' },
        el('p', { className: 'hub-status' }, dot, word),
        el('p', { className: 'hub-tagline' }, game.tagline),
        el('ul', { className: 'hub-chips' }, ...(game.tags ?? []).map((t) => el('li', {}, t))))),
    actions);
  const setStatus = (state) => {
    dot.dataset.state = state;
    word.textContent = STATUS[state];
  };
  return { node, setStatus };
}

function render() {
  if (!games.length) return; // Still loading, or failed: keep that message.
  const typed = search.value.trim();
  const q = typed.toLowerCase();
  const shown = games.filter((g) =>
    (!activeTag || g.tags?.includes(activeTag)) &&
    (!q || `${g.name} ${g.tagline} ${g.tags?.join(' ') ?? ''}`.toLowerCase().includes(q)));
  const filtered = Boolean(activeTag || q);
  const scope = `${activeTag ? ` in ${activeTag}` : ''}${q ? ` for “${typed}”` : ''}`;
  grid.replaceChildren(...shown.map((g) => cards.get(g.slug).node));
  grid.hidden = shown.length === 0;
  count.replaceChildren(filtered ? `${shown.length} of ${games.length} games` : `${games.length} games`, el('span', { className: 'hub-scope' }, scope));
  clear.hidden = !filtered || shown.length === 0;
  empty.hidden = shown.length > 0;
}

function pressTag(value) {
  activeTag = value;
  for (const b of tagsEl.children) b.setAttribute('aria-pressed', String(b.dataset.tag === value));
}

function renderTags() {
  const tags = [...new Set(games.flatMap((g) => g.tags ?? []))].sort();
  tagsEl.replaceChildren(...['', ...tags].map((value) => {
    const b = el('button', { type: 'button' }, value || 'All');
    b.dataset.tag = value;
    b.addEventListener('click', () => {
      pressTag(value);
      render();
    });
    return b;
  }));
  pressTag('');
}

// The button that clears hides itself, so focus moves to "All", now the pressed filter.
function clearFilters() {
  search.value = '';
  pressTag('');
  render();
  tagsEl.children[0]?.focus();
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}

async function loadStatus() {
  const states = new Map();
  try {
    const { games: results } = await getJson('/api/status');
    for (const r of results) states.set(r.slug, r.up ? 'up' : 'down');
    note.textContent = `${results.filter((r) => r.up).length} of ${results.length} games online`;
  } catch {
    note.textContent = 'Status unavailable';
  }
  // The check is over either way: a game it said nothing about is unknown, not still being checked.
  for (const [slug, { setStatus }] of cards) setStatus(states.get(slug) ?? 'unknown');
}

search.addEventListener('input', render);
clear.addEventListener('click', clearFilters);
github.addEventListener('click', openOutside(github.href));
document.getElementById('empty-clear').addEventListener('click', clearFilters);
// On phones the tag strip scrolls under an arrow tab. Browsers leave a half-visible chip where it is when it takes
// focus, so finish the scroll; hub.css's scroll padding stops it clear of the arrow.
tagsEl.addEventListener('focusin', (event) => event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' }));

if (inActivity) {
  document.getElementById('activity-note').hidden = false;
  try {
    // index.html names the SDK file, so the server can version its URL like every other script.
    const { DiscordSDK } = await import(document.querySelector('script[data-activity-sdk]').dataset.activitySdk);
    const { clientId } = await getJson('/api/activity/config');
    sdk = new DiscordSDK(clientId);
    await sdk.ready();
  } catch {
    // Without the SDK the page still lists the games; links just open normally.
    sdk = null;
  }
}

// Without a game list there is nothing to search, and "no games match" would be untrue: the field is off and the load
// error is the only message until a retry works.
async function load() {
  failed.hidden = true;
  count.textContent = 'Loading games…';
  try {
    games = (await getJson('/api/games')).games;
    for (const game of games) cards.set(game.slug, card(game));
  } catch {
    games = [];
    search.disabled = true;
    tagsEl.hidden = true;
    grid.hidden = true;
    count.textContent = '';
    note.textContent = 'Status unavailable';
    failed.hidden = false;
    return;
  }
  search.disabled = false;
  tagsEl.hidden = false;
  renderTags();
  render();
  loadStatus();
}

retry.addEventListener('click', async () => {
  await load();
  // The button was hidden while the list loaded, which drops focus: put it back, or on the search field once that works.
  (failed.hidden ? search : retry).focus();
});

await load();
