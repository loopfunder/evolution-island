# Evolution Island

A creature is a tree of rigid bars with a pulse generator at every hinge. Put it on sand, stone or a broken causeway and watch what its design can do. The field guide records its measured journey and lets anyone replay, slow down or race it with other inhabitants of its course.

## Visit the field station

Serve this folder over HTTP. The initial catalogue, thumbnails and full genomes are included. The local preview serves only the public Pages file list. There are no downloads at startup beyond the site's own static files.

```sh
npm run serve
```

Visit `http://localhost:8080/` or open a specimen directly at `/#e003`. The replay controls include Space to play or pause, R to return to the start, left and right arrows to change specimen, and 1 or 2 for normal or half speed. Reduced motion starts paused with frame-stepped trails. Each course race runs its entrants independently against their recorded slot limits.

## Evolve a creature

1. Pick an open course slot. [Evolution Island desk](https://loopfunder.com/help-build/evolution-island)
2. Read its base item file, then design the body and controller. [File format](docs/FORMAT.md) · [Quality floor](docs/QUALITY.md)
3. Choose a tick and describe its limb contacts, hinge swing or travel. [Measured field-note examples](docs/FORMAT.md#writing-the-field-note)
4. Save one JSON file at the listed slot path. Run `node tools/desk-check/local.mjs creatures/e004.json` with the assigned ID.
5. Submit the passing genome. [Contribution instructions](CONTRIBUTING.md)

The ten habitats have fixed finish lines. The desk accepts one genome per open slot. A lineage may continue in a new slot. The checker verifies structure, movement, efficiency limits and measured differences from every merged design.

## Rebuild and verify

Use Node 22 with its standard library. The following commands regenerate the local catalogue and previews, then run the suite.

```sh
npm run registry
npm test
```

The local registry uses Loopfunder for seeds and unknown for other contributors. Publishing resolves the latest adding commit for each file, including builder credit from the configured desk account. Regenerate the local registry after any genome change. In an environment where invoking Git is prohibited use `EVOLUTION_ISLAND_NO_GIT=1 npm test` to exclude the real-repository integration cases.

The engine is in `src/physics.js`, terrain in `courses/`, genomes in `creatures/`, item specifications in `desk/items/` and the judge in `tools/desk-check/creature.mjs`. The publish job validates the full merged catalogue, regenerates thumbnails and assembles the Pages artifact. Private authoring fixtures live outside that artifact.

## Creator setup

Set Pages to GitHub Actions, allow fork pull-request checks with read-only access, and require the trusted desk check and owner review on protected paths. Restrict branch deletion, force pushes and bypass. Allow the desk app to manage its desk branches. Recheck the exact candidate against the current base before merging. Catalogue validation on main catches collisions between candidates admitted against older inventories.

Code uses Apache-2.0. Genomes use CC BY 4.0. Credit the builder in the published index when reusing a genome. [Code licence](LICENSE) · [Genome licence](LICENSE-CREATURES) · [Attribution](NOTICE)

### Watch the collection grow

The field guide shows current builders beside their courses and lists recent arrivals in Happening now. Open **Replay the collection** or visit `?replay=1` to step through recorded arrivals and withdrawals. **Watch a replay** opens the separate motion study of one specimen.

When desk history is unavailable, the collection replay uses the published archive order and labels undated records. Visitor markers can be hidden. Reduced-motion visitors can turn them on with **Show visitors**.

To export the current collection replay, use an environment with Chromium, Playwright Core and FFmpeg already available. Run `npm run serve`, then `node tools/make-replay.mjs http://127.0.0.1:8080/`. The tool writes `shots/replay.webm` and `shots/replay.jpg`. To capture current credits on a deployed site, pass its public project URL. Set `REPLAY_PLAYWRIGHT` to an existing Playwright module path when needed.
