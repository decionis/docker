# Runbook — Decionis Docker Desktop extension

Owner-facing runbook per `rules/discovery.rules.md` Rule 4.5 for building,
locally verifying, and submitting the extension.

## Local build, validate, install

```bash
docker build -f extension/Dockerfile -t decionis/desktop-extension:0.1.0 .
docker extension validate decionis/desktop-extension:0.1.0
docker extension install decionis/desktop-extension:0.1.0
```

- Docker Desktop blocks non-marketplace installs by default. For local
  testing: Docker Desktop → Settings → Extensions → uncheck **"Allow only
  extensions distributed through the Docker Marketplace"**, then install.
  (Verified blocked on this machine 2026-08-18 until that setting changes.)
- Iterate with `docker extension update <image>` after rebuilds;
  `docker extension rm decionis/desktop-extension` removes it.
- UI-only iteration without Desktop: `internal` daemon on loopback
  (`go run ./cmd/decionis-daemon -listen 127.0.0.1:8787 -data /tmp/decionis-dev`)
  plus `npm run dev` in `extension/ui` (vite proxies `/api`).

## Release candidate checks

CI covers the build, the Go and UI tests, the render smoke test, the image
smoke tests, Trivy, and two contract gates:

- `internal/api/contract_test.go`: every Decionis call is an operation in
  the published OpenAPI document. Refresh the vendored list when Decionis
  publishes new operations:
  `node scripts/PublishedOperations.mjs <decionis-protocol-public.yaml>`,
  written to `internal/api/testdata/published-operations.txt` under its
  header lines.
- `internal/daemon/uiroutes_test.go`: every daemon route the UI calls is
  registered.

GitHub runners have no Docker Desktop, so the rest is by hand on the
release candidate image, before the version tag:

```bash
docker extension validate -s -i decionis/desktop-extension:<rc>
docker extension install decionis/desktop-extension:<rc>
```

Then, in Docker Desktop:

- [ ] A fresh install sets up a workspace and shows the first-run guide.
- [ ] The policy pack runs in shadow, and its escalations show as practice
      items.
- [ ] Enforcement is unavailable until the workspace is claimed.
- [ ] A dossier opens, verifies, and shows the `npx @decionis/verify`
      command.
- [ ] Waiting on a person shows deadlines, and Decide in Decionis opens
      the workspace.
- [ ] A dossier downloads as JSON from inside Docker Desktop (the anchor
      and blob URL path is untested outside a browser).

Release order for 0.2.0:

1. decionis/Decionis#2151 is deployed: provisional workspaces report
   enforcement as unavailable, and the docker-desktop operations are in
   the published document.
2. `mcp-v0.9.0` is published, so `decionis/mcp:0.9.0` (the image `govern`
   runs by default) exists before any CLI release that pins it.
3. The checks above pass on the release candidate; then tag `ext-v0.2.0`.
4. The listing screenshots are pinned to commit `e16931fd`; the validator
   fetches them, so that commit must stay reachable (do not rewrite this
   branch's history).

The December 18 production retry passed the native checks, including downloading
and independently verifying the signed dossier. The `ext-v0.2.0` tag identifies
that candidate's source. The companion MCP image scan then blocked publication.
[Release run](https://github.com/decionis/docker/actions/runs/50214096848)

The 0.2.1 candidate pins four native screenshots to `a0eebba4`. They show
decision records, ESCALATE and ALLOW details, and the verified signed dossier.
[View the Docker Desktop gallery](https://github.com/decionis/docker/blob/master/extension/overview.md#decision-records-in-docker-desktop)

## Validation status (sweep 2026-08-18)

`docker extension validate` passes metadata, labels, and semver locally. Two
checks remain **publish-gated** and fail on any local single-arch build:

- [ ] `com.docker.extension.screenshots` — requires real captured screenshots
      at publicly accessible URLs. Plan: commit captures under
      `docs/screenshots/` and reference their `raw.githubusercontent.com`
      URLs once the repo is public; the validator live-checks them
      (Rule 1.1 enforced by Docker's own tooling).
- [x] Multi-platform image — `actions.yml` pushed
      `linux/amd64,linux/arm64` on 2026-08-18; `docker extension validate`
      against the published `0.1.0` now passes the multiplatform check.
      Screenshots are the single remaining validate item.

## Docker Hub home

The extension's Hub repository is **`decionis/desktop-extension`** — created
2026-08-18 (public). The stray `decionis/docker` Hub repository was deleted
by the owner the same day (Docker Hub does not support renaming
repositories).

First release, 2026-08-18: `ext-v0.1.0` → `decionis/desktop-extension:0.1.0`
+ `:latest`, multi-arch (linux/amd64 + linux/arm64), provenance + SBOM,
cosign keyless; index digest
`sha256:8894ebb49feb49ceac4f07ab2c624789bc11ca8b2ebce846df7b414828dfa563`.
Short description and overview (from `extension/overview.md`) set the same
day and verified via the Hub API.

Later releases (same pipeline, same guarantees):

- 2026-08-18 `ext-v0.1.1` → `:0.1.1` — screenshots label; first fully green
  `docker extension validate`.
- 2026-08-18 `ext-v0.1.2` → `:0.1.2` — enrollment-token connect (single-use
  `dcn_enroll_*` token exchanged by the daemon; org ID + API key demoted to
  Advanced).
- 2026-08-18 `ext-v0.1.3` → `:0.1.3` — update banner: the daemon checks the
  extension's own public Docker Hub tags listing (anonymous, cached 6 h,
  fail-open — an unreachable listing claims nothing) and the UI shows a
  dismissible per-version banner with the `docker extension update` command.
- 2026-08-19 `ext-v0.1.4` → `:0.1.4` — one-click connect: "Continue in
  browser" starts the control plane's docker-desktop flow (sign-in +
  auto-provision, RFC 8252 loopback redirect to the daemon's listener on
  host `127.0.0.1:53719`, state-bound single-use `/enroll`, minted token
  exchanged exactly like a pasted one). Also fixes the enrollment exchange
  endpoint path (`/connectors/…` → `/v1/connectors/…`): pasted-token
  connects against the hosted plane had been failing since 0.1.2 — earlier
  test fakes mirrored the client's wrong path, so only a test that drove
  the real HTTP client caught it. First release to arrive through the Hub
  release webhook (announcement email to connected owners).
- 2026-08-19 `ext-v0.1.5` — **BROKEN, do not use.** Published without the
  final-stage `COPY`/`CMD` instructions (an edit to the changelog label
  replaced everything from that label to end-of-file), so the image had no
  `metadata.json`, no UI, and no backend. `docker extension validate`
  caught it against the published image — after the tag had already pushed
  `:latest`. Superseded by 0.1.6 within the hour.
- 2026-08-19 `ext-v0.1.6` — 0.1.5's payload, correctly assembled, and the
  fix for `:latest`. Same feature set: automatic signup — the extension
  provisions a workspace on first run, so the feed is live with no account,
  no sign-in, and no typing; Advanced becomes an account email + password
  that Decionis resolves into a workspace and a minted key (no workspace
  UUID, no API key). Requires decionis/Decionis#917 deployed — the
  extension calls `/v1/public/connect/docker-desktop/{provision,credentials}`.
  NOTE on naming: the workspace is named "My Docker Workspace" because
  Docker Desktop exposes no identity to extensions — `docker info` carries
  no Username on Docker 29, and the only local alternative would mean
  reading the user's Docker Hub secret from the credential store, which
  this extension does not do.
- 2026-08-20 `ext-v0.1.7` — the approvals panel and Claim workspace. The
  panel lists the decisions held for human review, and keeps "nothing
  waiting" distinct from "could not read", so an unreachable control plane
  never reads as an empty queue. Claim workspace mints a short-lived claim
  token and hands off to the browser, turning the first-run provisional
  workspace into one owned by a real account without losing the decisions
  already recorded in it. Requires decionis/Decionis#926 deployed
  (2026-08-20) — the extension calls
  `/v1/protocol/decisions/awaiting-approval` and
  `/v1/docker-desktop/workspace/claim-token`; both were verified live
  against production with an authenticated probe before this tag was cut.
- 2026-08-20 `ext-v0.1.8` — the governance investigation console and the
  Docker policy pack. Client-side search and AND-combined filters (outcome,
  execution action, policy version, domain/type) over the loaded reports
  with matching/loaded counts, an accessible decision-details dialog,
  policy-mismatch and near-miss summary cards, approvals linking straight
  to their dossier, and local copy/download of the complete dossier JSON.
  The policy pack sends ten fixed action proposals to the connected
  workspace and renders the exact returned outcomes; the daemon owns every
  descriptor and nothing proposed is executed. Requires
  decionis/Decionis#929 deployed — the starter policy
  (`docker-desktop-starter-v1`) provisioned at workspace mint is what makes
  the destructive-action proposals come back REJECT; production ran it from
  the branch deploy (API SHA `b5a54da`) during the native verification on
  2026-08-20, and #929 lands the same commits on master so later deploys
  keep it.


## Before marketplace submission (Rule 1.1 gates)

- [x] Repo public: `https://github.com/decionis/docker` resolves (HTTP 200,
      2026-08-18) and is restored in `com.docker.extension.additional-urls`.
- [ ] Icon: `com.docker.desktop.extension.icon` currently points at the only
      verified hosted asset (`https://decionis.com/favicon.ico`). Host the
      512×512 `extension/decionis-logo.png` at a public decionis.com URL and
      swap the label.
- [ ] Screenshots captured from the real extension inside Docker Desktop
      (feed + dossier inspector), hosted, label added.
- [ ] Multi-arch image pushed to Docker Hub with provenance/SBOM (extend the
      publish workflow when the Hub repo exists).
- [x] `docker extension validate decionis/desktop-extension:0.1.1` — **fully
      green** (2026-08-18): all checks pass, including screenshots
      (SHA-pinned raw URLs) and multi-platform.
- [ ] Submit via Docker's extension submission form (URL given by the
      validator itself): https://www.docker.com/products/extensions/submissions/
      — a Docker web form, owner-owned; record the submission below.

## Record of submissions

| Date | PR | Status | Notes |
| ---- | -- | ------ | ----- |
| 2026-08-18 | https://github.com/docker/extensions-submissions/issues/257 | Submitted; **blocked by Docker's own pipeline** | Owner submitted via the web form. TOS accepted, issue parsed; the `validate` job fails at *Set up job* because the workflow's transitive actions (`mavrosxristoforos/get-xml-info@1.1.1`, `actions/cache@v3`) violate the repo's SHA-pinning policy — every submission since at least 2026-07-22 fails identically (#248, #255). Diagnosis commented on the issue (2026-08-18); the workflow supports revalidation via comment once Docker fixes the pins. Our side is clean: `docker extension validate` fully green on 0.1.1. |
