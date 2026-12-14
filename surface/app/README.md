# Herdr Workspaces surface app

This directory contains the editor and review code adapted from Agent Brief. Herdr Workspaces uses it for sketches, Markdown notes, page reviews, outlines and questions. For installation and everyday use, start with the [Herdr Workspaces README](../../README.md).

The [window client](../window-client.cjs) connects to the shared macOS app. The [pane host](../host.cjs) uses Pixel. Both use `hws` to file work and deliver feedback. See the [host contract](../../docs/CONTRACT.md#host-environment) and [delivery rules](../../docs/CONTRACT.md#delivery-on-done).

## Develop locally

From this directory with pnpm 12, build the CLI before running its tests.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
pnpm compile
```

From the repository root, run `python3 surface/test/verify.py` to exercise the terminal host. See [development notes](docs/DEVELOPMENT.md) for editor internals and [the prebuilt workflow](../../.github/workflows/release.yml) for distribution.

Herdr Workspaces distributes the editor through `hws update`. On macOS, [Herdr Surfaces](../../docs/CONTRACT.md#own-window) groups pop-outs without installing a standalone Agent Brief app.
