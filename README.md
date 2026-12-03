<!-- showcase:banner:start -->
<p align="center">
  <img src="docs/images/banner.png" alt="jev-arcade-hub by jevplay.games" width="100%">
</p>
<!-- showcase:banner:end -->

<!-- showcase:nav:start -->
**jevplay.games** · [All repositories](https://github.com/jevplay-games) · [Contributing](https://github.com/jevplay-games/.github/blob/main/CONTRIBUTING.md) · [Security](https://github.com/jevplay-games/.github/blob/main/SECURITY.md)
<!-- showcase:nav:end -->

<p align="center"><img src="assets/banner.png" alt="The jevplay.games hub on a pink retro desktop with nine game chips, a launcher window, and Jev the pixel robot." width="100%"></p>

<h1 align="center">jevplay.games</h1>

<p align="center"><b>Nine games. Pick one. Play Jev.</b></p>

<p align="center">
  <img alt="Node 18 or newer" src="https://img.shields.io/badge/node-%E2%89%A518-F386A1?style=flat-square&labelColor=1E1E1E">
  <img alt="Zero runtime dependencies" src="https://img.shields.io/badge/runtime%20deps-0-F386A1?style=flat-square&labelColor=1E1E1E">
  <img alt="Nine games" src="https://img.shields.io/badge/games-9-F386A1?style=flat-square&labelColor=1E1E1E">
  <img alt="MIT licence" src="https://img.shields.io/badge/license-MIT-E551BA?style=flat-square&labelColor=1E1E1E">
</p>

<p align="center">
  <a href="https://jevplay.games">Live hub</a> · <a href="#quick-start">Quick start</a> · <a href="#how-it-works">How it works</a> · <a href="#config">Config</a> · <a href="#godaddy-nodejs-hosting">Hosting</a> · <a href="DISCORD.md">Discord</a> · <a href="deploy/REDIRECTS.md">Rename cutover</a>
</p>

The front door at `jevplay.games`. It is a launcher: each card links to that game's own subdomain
(`noul-who.jevplay.games`, `typedoku.jevplay.games`, …). Every game stays a separate app with its own Discord
application, secrets and origin checks, so nothing in the games changes. The games: Tic-Tac-Typed, Choice Four,
Typecheckers, Box Score, Noul Who, Typecrack, SafeSweep, Typedoku and Slide Score.

> [!NOTE]
> All nine games run as Discord Activities, but only Tic-Tac-Typed has been verified launching inside Discord
> (`DISCORD.md`). The other eight use the same pattern and have not been launched there yet. During the rename,
> cards link to each game's pre-rename subdomain until that game cuts over (`deploy/REDIRECTS.md`).

## Quick start

Requires Node 18 or newer (`engines` in `package.json`). Zero runtime dependencies, native Node `http`.

```sh
npm test        # node --test
npm run build   # validates games.json and the shipped assets, prints each game's URL
npm start       # listens on process.env.PORT (default 3000), 0.0.0.0
```

Open `http://localhost:3000`.

## How it works

```mermaid
flowchart LR
  B[Browser or Discord Activity] -->|GET /| H[Hub: server.js]
  B -->|GET /api/games| H
  B -->|GET /api/status| H
  H -->|reads| J[games.json]
  H -->|probe, cached 60 s| G[Game subdomains<br/>slug.jevplay.games]
  B -->|card click| G
  classDef ink fill:#1E1E1E,stroke:#1E1E1E,color:#FEFEFE
  classDef pink fill:#F386A1,stroke:#1E1E1E,color:#1E1E1E
  classDef grey fill:#DEDEDE,stroke:#1E1E1E,color:#1E1E1E
  class B grey
  class H ink
  class J grey
  class G pink
```

- `games.json` is the one source of names, slugs, taglines and card art, for the launcher and the art scripts.
- `/api/games` returns the catalog with each game's resolved URL. `/api/status` probes each game's origin
  server-side (cached 60 s); any response under 500, including a 403 `origin_rejected`, counts as online.
- `public/brand/brand.css` is the shared pink/ink stylesheet, with Inter and VT323 self-hosted (SIL OFL 1.1,
  `public/brand/OFL.txt`, `public/brand/OFL-VT323.txt`). This repo owns it: change it here, then copy it to the nine
  games byte for byte and check the hash (`deploy/BRAND-RESYNC.md`).

## Config

Add or rename games in `games.json`. URLs come from `HUB_BASE_DOMAIN` (default `jevplay.games`) or per-game
`GAME_URL_<SLUG>` overrides; see `.env.example`.

While a row carries `legacySlug`, its card points at `https://<legacySlug>.<HUB_BASE_DOMAIN>`: the game's new
subdomain is not live yet, so the card goes where the game answers today. Override per game with
`GAME_URL_<NEW_SLUG>`, for example `GAME_URL_NOUL_WHO=https://noul-who.jevplay.games` to flip one game early. An
override set under the pre-rename key is still honoured while the row has `legacySlug`. When a game's new subdomain
is live, delete `legacySlug` from its row. The full runbook, including the Cloudflare 301s, is
[`deploy/REDIRECTS.md`](deploy/REDIRECTS.md).

## GoDaddy Node.js hosting

Follows the [upload guide](https://www.godaddy.com/help/upload-my-ai-generated-app-to-godaddy-nodejs-hosting-42987):
root `package.json` with `build` and `start`, port from `PORT`, no `node_modules` in the zip
(`package.json` has no zip script, so build the zip by hand), well under 100 MB, one app per upload.

1. `npm test && npm run build`
2. Zip the folder contents (not the folder, no `node_modules`, no `.env`, no `art/`).
3. GoDaddy Node.js Hosting → Upload ZIP → Deploy → check Runtime Logs on the preview URL.
4. Set `HUB_BASE_DOMAIN` (and any `GAME_URL_*`) in Settings, then Publish Now.

The games are deployed separately and each is attached to its own subdomain. The hub never proxies them.

### Continuous deployment

`.github/workflows/deploy.yml` runs `npm test` on every pull request and push. On a push to `main` (or **Run workflow**) it then zips the committed tree with `git archive` and `scripts/godaddy-deploy.js` uploads it through the GoDaddy Hosting API (`https://api.godaddy.com/v1/hosting`), waits for the import, and deploys it to the published app `NODEJS-0n4hbgyu3g`. A failed test, import or build stops the run and leaves the live app unchanged.

- Repository secret `GODADDY_PAT`: a GoDaddy Personal Access Token with `hosting.application:read`, `hosting.source:write` and `hosting.deployment:execute`. Without it the deploy step is skipped with a warning.
- Optional repository variable `GODADDY_APP_ID` overrides the target app (API IDs carry the `NODEJS-` prefix).
- Runtime configuration is not in the zip: keep it under the app's **Settings → Secrets** (Preview and Publish) in GoDaddy.
- Manual deploy: put `GODADDY_APP_ID` and `GODADDY_PAT` in `.env`, then `git archive --format=zip -o deploy.zip HEAD && npm run deploy:godaddy -- deploy.zip`.

## Repository layout

| Path | What it is |
| --- | --- |
| `server.js` | The hub: static files, `/api/games`, `/api/status`, `/api/activity/config`, `/healthz` |
| `lib/catalog.js` | Loads and validates `games.json`, resolves each game's URL |
| `games.json` | The nine games: slug, legacy slug, name, tagline, tags, Discord app ID, card art |
| `public/` | Landing page, terms, privacy, `hub.css`, `hub.js` |
| `public/brand/` | Shared `brand.css`, fonts and their licences, icons, card art, hosted social cards |
| `art/` | Art pipeline (emblems, Discord art, icons); not shipped |
| `deploy/` | Rename cutover runbook, brand.css re-sync procedure (`BRAND-RESYNC.md`), Train compose for SafeSweep and Typedoku |
| `tests/` | `node --test` suite |

## Contributing

Run `npm test` and `npm run build` before opening a pull request. Keep `brand.css` byte-identical across the ten
repos: change it here, copy it out, compare hashes. Write the opponent as **Jev** and the brand as **jevplay.games**.

<p align="center"><sub>A jevplay.games project · Steward: CompleteTech LLC · MIT licensed<br>Not an official TypeSafe AI publication; the pink, ink and pixel-window styling is a nod to typesafe.ai. Jev, System One and TypeSafe are their respective owners' names.</sub></p>

## License

<!-- showcase:license -->
<!-- showcase:license:sha256=1e1da3e1b8f3b1434745e8bb2b65c4b9646d9e9805dee9275d59268bfda85bc4 -->
<!-- showcase:license:body:start -->
Code and documentation are licensed under the MIT License; see `LICENSE`.
<!-- showcase:license:body:end -->

<!-- showcase:credit:start -->
<!-- generated-by: github-showcase-skill v=1.0.0 std=ct-std-v1 -->
<p align="center"><sub>README styled with <a href="https://github.com/CompleteTech-Skills/github-showcase-skill">github-showcase-skill</a> by CompleteTech LLC · <a href="https://github.com/CompleteTech-Skills/github-showcase-skill#quick-start">Get the skill</a></sub></p>
<!-- showcase:credit:end -->

<!-- showcase:footer:start -->
<p align="center">
  <a href="https://www.complete.tech">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/CompleteTech-Skills/github-showcase-skill/main/assets/brand/logo-dark.png">
      <img src="https://raw.githubusercontent.com/CompleteTech-Skills/github-showcase-skill/main/assets/brand/logo.png" alt="CompleteTech LLC" width="200">
    </picture>
  </a>
  <br>
  Built by <a href="https://www.complete.tech">CompleteTech LLC</a> · Innovation at Every Integration
</p>
<!-- showcase:footer:end -->
