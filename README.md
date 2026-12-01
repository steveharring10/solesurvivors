# Sole Survivor

Exported from Tesana on 2026-12-01 (game `game-20261130-0a8d96e1`).

A complete web game: plain TypeScript on Vite, with its source, its assets, and the library versions it was built with. It calls Tesana's play SDK for the pieces listed under [Tesana runtime](#tesana-runtime), which you can keep, stub or replace.

## Run it locally

Needs Node.js 20.19 or newer (Vite 7).

```bash
npm install
npm run dev        # http://localhost:5173, reloads as you edit
npm run build      # a static site in dist/
npm run preview    # serves dist/ on http://localhost:4173
```

`dist/` is plain HTML, JavaScript and assets: put it on any static host. The game loads files from `assets/` by relative URL, so serve `dist/` from a web server (not `file://`).

## What's in this folder

| Path | What it holds |
|---|---|
| `index.html` | the page that boots the game; Vite's entry, it loads `src/main.ts` |
| `src/` | the game's TypeScript source (11 files); `src/main.ts` is the entry |
| `assets/` | everything the game loads at runtime: models, textures, sounds, fonts, data (25 files, 16.7 MB); listed in `ASSETS.md` |
| `README.md` | this file |
| `ASSETS.md` | every asset: path, kind, size and where it came from |
| `assets.json` | the same list as data, with generation prompts where there are any |
| `package.json` | standalone: the npm scripts and the library versions the game was built with |
| `vite.config.ts` | standalone Vite config: copies `assets/` into the build and three's Draco/Basis decoders into `public/decoders/` |
| `tsconfig.json` | standalone TypeScript settings (the same compiler options as on Tesana) |
| `.gitignore` | keeps `node_modules/`, `dist/` and the copied decoders out of git |

Inside `assets/`:

- `assets/imports/` (15 files): files your team uploaded
- `assets/models/` (1 file): 3D models
- `assets/ui/` (9 files): UI art and text, and the store-page art Tesana made for the game (cover, banner, poster, icon)

## Libraries

The game imports `three` 0.185.1. `package.json` lists every library Tesana builds games with, pinned to the same versions; remove the ones the game doesn't import if you like.

## Tesana runtime

The game's code calls no Tesana runtime piece. `index.html` still loads the play SDK (three `<script data-tesana-bootstrap>` tags); you can delete them.

## Assets

25 files: 8 generated, 15 uploaded, 2 project. Each one's path, kind, size and source is in `ASSETS.md` (and `assets.json`).

## Left out of this zip

- Tesana's own files: version history, the agent's notes and task list, asset jobs and ledgers, generation records (their facts are in the asset list), play-test captures, store-page copy, and run state.
- Build output and installed packages (`web-export/`, `node_modules/`): `npm install` and `npm run build` make them again.
- The Tesana loading screen and watermark the platform adds when it publishes.
