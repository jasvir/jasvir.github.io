# Jasvir’s island

This repository is the canonical home for Jasvir Nagra’s interactive Fiji island
portfolio and the source used to generate its GitHub profile presentation.

The full website lives in **`dist/`**. Its geography, buildings, content, textures,
and JavaScript interactions originated in `jasvir/jasvir`. The website and profile
capture tool now import the same reusable scene modules.
The profile repository will consume generated outputs; it should not become a
second independently maintained scene implementation.

## Work here

- Content and links: `dist/content.js`.
- Island layout and building positions: `dist/island-layout.js`.
- Coastlines: `dist/coastlines.js`.
- Scene construction, models, materials and motion: `dist/scene/`.
- Browser orbit controls, picking, label placement and motion toggle: `dist/script.js`.
- Browser labels, directory and popups: `dist/content-view.js`.
- Latest writing snapshot: `dist/writing-posts.js`.

[The authoring guide](docs/island-authoring.md) describes the existing content
format and layout. [The shared scene API](docs/shared-scene.md) explains how the
website and profile capture tool use the same models and animation.

## Preview and test

Serve **`dist/`**, not the repository root, with any static HTTP server. For example:

```sh
python3 -m http.server 8423 --directory dist --bind 127.0.0.1
```

The browser loads the pinned Three.js dependency from jsDelivr. No package install
or build is required for the website. Use Node.js 22 or newer for the tests:

```sh
npm ci --ignore-scripts
npm test
```

`node scripts/refresh-writing-posts.mjs` refreshes writing previews from the public
RSS feed. The checked-in snapshot is retained if the feed is unavailable.

## Profile exporter

Run `npm run build:profile` to generate the overview and four configured highlight
views, their descriptions, links, README and preview in `build/profile/`.
Run `npm run verify:profile` to check source freshness and output integrity.
See [setup, output contract and limitations](docs/profile-exporter.md).
The build does not publish or modify the profile repository.

After updating the island, `npm run profile:check` checks whether the sibling
`../jasvir` profile source copy matches. `npm run profile:sync` rebuilds, imports
and verifies that local copy in one command. Both accept `-- --profile-dir /path/to/profile`
for a different checkout. Project links remain in `dist/content.js`; publishing
is a separate step. See the [sync instructions](docs/profile-exporter.md#keep-the-local-profile-in-sync).

## Profile export experiment

[`examples/island-profile-spike/`](examples/island-profile-spike/) retains the
labelled rotating overview and four destination views with their capture tool. It reads this
repository’s shared scene directly, without rewriting browser source. Its generated SVG is a compatibility fixture,
not the production profile asset; see the [findings](examples/island-profile-spike/FINDINGS.md).
The [navigation notes](docs/profile-navigation.md) describe the zoom-then-card
sequence, generated assets, read-more links and GitHub layout limitations.

## Publishing status

The Actions workflow publishes **only `dist/`**, and only from `main` with
`ISLAND_PAGES_ENABLED` set to `true`. GitHub Pages uses the Actions publishing
source. The obsolete root `index.html` has been removed; `dist/index.html` is
the full interactive island entrypoint, including its JavaScript modules.

[Deployment and rollback instructions](docs/deployment.md) explain switching
Pages publishing and recovery. Do not change production settings to preview a branch.

The old cookie test is also included at `/legacy-cookie-test/` in the new site,
and its existing `/setrandomcookie.js` URL is preserved in the Pages artifact.

See [migration provenance and repository ownership](docs/migration.md).
