# notemd-plugins registry Worker

Cloudflare Worker backing the note.md v2 **plugin marketplace**. KV holds the
published `index.json`; R2 holds the `.notemdpkg` packages and their `.minisig`
signatures. The desktop client
(`src-tauri/src/plugin_runtime/market.rs`) reads this worker at
`https://plugins.notemd.net`; the CLI (`notemd plugin install/update/remove`)
uses the same endpoints.

Packages are minisign-signed and sha256-pinned in the index, so integrity is
verified **client-side**. Every route here is public — there is nothing secret
to protect on read, which is why CORS is `*`.

The landing page renders the latest entry for each plugin from the same index.
`retired-plugins.json` lists permanently withdrawn plugin IDs. The index
generator drops every version from both local builds and the live index; the
Worker also filters stale KV entries and returns 404 for their packages and
signatures, even if an old R2 object remains. Other entries pass through unchanged.
Each card shows its `min_host` requirement and translates its published
`archs` into user-facing platform support. `universal` means the package has no
native binary and can run on both currently supported host platforms; native
packages are shown only for the exact target triples present in the index.
Native backends, when a plugin has one, run out of process; UI-only plugins
must not be described as native processes.

The page keeps a small static map for each official plugin's category and
human-readable entry point. When publishing a new official plugin, update
`ENTRY_MAP` and `OFFICIAL_GROUPS` in `src/page.ts` together and add its expected
entry and group to `tests/index.test.ts`. Names and descriptions still come
from the registry index and its localized manifest data.

## Routes

- `GET /api/index.json` — the published index from KV key `index`, excluding retired IDs
  (`{"plugins":[]}` when unpublished). `content-type: application/json`,
  `cache-control: public, max-age=300`, `access-control-allow-origin: *`.
- `GET /api/download/<id>/<version>/<arch>` — streams R2 object
  `<id>/<version>/<arch>.notemdpkg` as `application/octet-stream`. `404` if
  absent.
- `GET /api/download/<id>/<version>/<arch>.minisig` — streams R2 object
  `<id>/<version>/<arch>.notemdpkg.minisig` (the detached minisign signature).
  The client's signature URL is always the package URL + `.minisig`.
- `POST /api/stats/install` — body `{id,version}`; bumps KV counter
  `stats:<id>`. Fire-and-forget: **always** returns `200 {"ok":true}`, even on a
  malformed body or a KV error, so install telemetry can never block or surface
  to the user.
- `OPTIONS *` → `204` CORS preflight. Wrong method → `405`. Unknown path →
  `404`.

### R2 key layout

```
<id>/<version>/<arch>.notemdpkg           # the zip package
<id>/<version>/<arch>.notemdpkg.minisig   # detached minisign signature
```

e.g. `notemd.md2pdf/1.2.0/aarch64-apple-darwin.notemdpkg`.

## One-time setup (user steps — NOT done by CI)

The GitHub Actions workflow runs `cf build`, `cf deploy --prebuilt --dry-run`,
and `cf deploy --prebuilt` from `cloudflare.config.ts`; it does **not** create
the KV namespace, R2 bucket, or custom domain. Do these once by hand:

```bash
cd plugins-registry
pnpm install          # isolated: this dir has its own pnpm-workspace.yaml + lockfile
pnpm exec cf auth login

# 1. Create the KV namespace, then paste the printed `id` into
#    worker.env.INDEX in cloudflare.config.ts (and wrangler.toml for vitest).
pnpm exec cf kv namespaces create --title notemd-plugins-INDEX

# 2. Create the R2 buckets. Names match cloudflare.config.ts / wrangler.toml.
pnpm exec cf r2 buckets create --name notemd-plugins
pnpm exec cf r2 buckets create --name notemd-plugins-preview   # used by preview / tests

# 3. First build + deploy.
pnpm exec cf build
pnpm exec cf deploy --prebuilt
```

### Custom domain `plugins.notemd.net`

`cloudflare.config.ts` (and `wrangler.toml` for local Vitest) declares the
`plugins.notemd.net` custom-domain route. For it to bind:

1. `notemd.net` must be a zone on your Cloudflare account (DNS on Cloudflare).
2. `cf deploy` provisions the route + certificate for `plugins.notemd.net`.

Until DNS resolves, the worker is also reachable at
`https://notemd-plugins.<account>.workers.dev`. The client's base URL is
overridable via note.md `settings.json` → `plugins_v2.registry_url` if you need
to point at the `workers.dev` host or a mirror during setup.

### CI deploy secret

The `.github/workflows/deploy-plugins-registry.yml` workflow tests, builds,
dry-run validates, and deploys on every push to `main` that touches
`plugins-registry/**`. It needs the repo secret **`CLOUDFLARE_API_TOKEN`** (an
Account API Token with *Edit Cloudflare Workers* permission on account
`9aec351745dbb8adf336b98a0f473761`) — the same secret the share worker uses.
Create it under *Settings → Secrets and variables → Actions* if it does not
already exist.

## Publishing flow — how index.json + packages get into KV/R2

Content is produced by the release pipeline (Task 5,
`scripts/release-plugins.sh` + `scripts/gen-plugin-index.mjs`), which:

1. builds each plugin, packages it into `.notemdpkg`, signs it with minisign
   (`.notemdpkg.minisig`), and computes its sha256;
2. generates `dist-plugins/index.json` (the `RegistryEntry[]` shape this worker
   serves — id / version / min_host / archs / size / sha256 / name /
   download-URLs, etc.).

Upload the artifacts to R2 and publish the index to KV using the pinned
Cloudflare `cf` CLI (with `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID=9aec351745dbb8adf336b98a0f473761`; these are manual
release steps, not part of CI):

```bash
# Packages + signatures → R2, keyed <id>/<version>/<arch>.notemdpkg[.minisig]
pnpm --dir plugins-registry exec cf r2 objects put \
  notemd.md2pdf/1.2.0/aarch64-apple-darwin.notemdpkg \
  --bucket-name notemd-plugins \
  --file dist-plugins/notemd.md2pdf/1.2.0/aarch64-apple-darwin.notemdpkg \
  --content-type application/octet-stream
pnpm --dir plugins-registry exec cf r2 objects put \
  notemd.md2pdf/1.2.0/aarch64-apple-darwin.notemdpkg.minisig \
  --bucket-name notemd-plugins \
  --file dist-plugins/notemd.md2pdf/1.2.0/aarch64-apple-darwin.notemdpkg.minisig \
  --content-type application/octet-stream

# The full index → KV key `index`
pnpm --dir plugins-registry exec cf kv keys put index \
  --namespace-id a9899694de9345ae961c11027815c897 \
  --file dist-plugins/index.json
```

Reading the install counter for a plugin:

```bash
pnpm --dir plugins-registry exec cf kv keys get stats:notemd.md2pdf \
  --namespace-id a9899694de9345ae961c11027815c897 --text
```

## Development & tests

```bash
cd plugins-registry
pnpm install
pnpm test          # vitest + @cloudflare/vitest-pool-workers (miniflare KV/R2 via wrangler.toml)
pnpm build         # cf build → .cloudflare/output/v1/
pnpm dev           # cf dev — local worker against the preview bucket
```
