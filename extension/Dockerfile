# Decionis Docker Desktop extension image: React UI + the Go daemon backend.
# Built from the repo root: docker build -f extension/Dockerfile .
#
# Bases pinned by digest per rules/security.rules.md Rule 1.1
# (digest sweep 2026-12-16).
ARG NODE_BASE=node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
ARG GO_BASE=golang:1.26-alpine@sha256:d34389256c71ba781b9caf896befc399bc5327885fe91de8d3edf449a6c04b2c
ARG ALPINE_BASE=alpine:3.23@sha256:469c9ea410b9215eaee7976ba6c0639039b444be8e5d638f7abbada189971eb2

# Build stages run on the build platform (no QEMU): the UI output is
# platform-independent and the Go daemon cross-compiles via TARGETOS/TARGETARCH.
FROM --platform=${BUILDPLATFORM} ${NODE_BASE} AS ui-build
WORKDIR /ui
COPY extension/ui/package.json extension/ui/package-lock.json ./
RUN npm ci --ignore-scripts
COPY extension/ui/ ./
RUN npm run build

FROM --platform=${BUILDPLATFORM} ${GO_BASE} AS daemon-build
WORKDIR /src
COPY go.mod ./
RUN go mod download
COPY cmd ./cmd
COPY internal ./internal
ARG IMAGE_VERSION=dev
ARG TARGETOS
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=${TARGETOS} GOARCH=${TARGETARCH} go build -trimpath \
    -ldflags "-s -w -X github.com/decionis/docker/internal/version.Version=${IMAGE_VERSION}" \
    -o /backend ./cmd/decionis-daemon

FROM ${ALPINE_BASE}
ARG IMAGE_VERSION=dev
# The published base image can trail its own package repository by days, and
# Trivy fails the build on a HIGH fix that is already released. Upgrading here
# ships the patched packages without waiting for the next image digest.
RUN apk upgrade --no-cache
# Docker Desktop reads an extension's metadata only from com.docker.* labels,
# a namespace hadolint reserves (DL3048), so the rule is waived here alone.
# hadolint ignore=DL3048
LABEL org.opencontainers.image.title="Decionis" \
    org.opencontainers.image.description="Decide what your AI agents may do before they act, and verify the signed record of each decision, inside Docker Desktop." \
    org.opencontainers.image.vendor="Decionis" \
    org.opencontainers.image.licenses="Apache-2.0" \
    org.opencontainers.image.source="https://github.com/decionis/docker" \
    org.opencontainers.image.version="${IMAGE_VERSION}" \
    com.docker.desktop.extension.api.version=">= 0.3.4" \
    com.docker.desktop.extension.icon="https://decionis.com/favicon.ico" \
    com.docker.extension.detailed-description="<h1>Decide what your AI agents may do before they act</h1><p>An agent with a valid credential can still do something nobody meant it to do. Decionis checks each proposed action against your workspace's published policy, says whether it may go ahead, must wait for a person, or must not run, and signs a Decision Dossier you can verify yourself, offline.</p><p>This extension is the Decionis console inside Docker Desktop. It creates a workspace on first run and starts in shadow: every decision is recorded and nothing is gated.</p><ul><li>Every decision in plain words, with the policy version and the reason.</li><li>Cases waiting on a person, earliest deadline first, each one a click from deciding it in Decionis.</li><li>Which kinds of action are ready to move from shadow to enforcement.</li><li>Decision Dossiers verified on this machine against Decionis's published keys.</li><li>A Docker policy pack that asks your policy about ten fixed actions, in shadow, in one click.</li></ul><p>To put your own agent in front of Decionis, use AgentSafe, the open-source runtime for Decionis Control. The workspace credential stays in the extension's backend, and the extension mounts no Docker socket and no host paths.</p>" \
    com.docker.extension.screenshots="[{\"alt\":\"Decision records in Docker Desktop showing all ten actions, their verdicts and the policy rules that decided them\",\"url\":\"https://raw.githubusercontent.com/decionis/docker/a0eebba43d96e98eb2bad6af90ca05bf9013c9a0/docs/screenshots/desktop-decision-records.jpg\"},{\"alt\":\"Deployment promotion details showing ESCALATE and the high-value rule in the Docker Desktop starter policy\",\"url\":\"https://raw.githubusercontent.com/decionis/docker/a0eebba43d96e98eb2bad6af90ca05bf9013c9a0/docs/screenshots/desktop-escalate-details.jpg\"},{\"alt\":\"Container listing details showing ALLOW and the read-only rule in the same policy\",\"url\":\"https://raw.githubusercontent.com/decionis/docker/a0eebba43d96e98eb2bad6af90ca05bf9013c9a0/docs/screenshots/desktop-allow-details.jpg\"},{\"alt\":\"Verified signed deployment dossier in Docker Desktop with the signing key, download button and independent verification command\",\"url\":\"https://raw.githubusercontent.com/decionis/docker/a0eebba43d96e98eb2bad6af90ca05bf9013c9a0/docs/screenshots/desktop-signed-dossier.jpg\"}]" \
    com.docker.extension.publisher-url="https://decionis.com" \
    com.docker.extension.additional-urls="[{\"title\":\"Quickstart\",\"url\":\"https://docs.decionis.com/quickstart\"},{\"title\":\"AgentSafe\",\"url\":\"https://docs.decionis.com/agentsafe\"},{\"title\":\"Decision Dossier\",\"url\":\"https://docs.decionis.com/decision-dossier\"},{\"title\":\"MCP server\",\"url\":\"https://decionis.ai/mcp\"},{\"title\":\"Repository\",\"url\":\"https://github.com/decionis/docker\"}]" \
    com.docker.extension.categories="security" \
    com.docker.extension.changelog="<ul><li><b>0.2.1</b> shows the decision feed, ESCALATE and ALLOW details, and a verified signed dossier in the Docker Desktop listing.</li><li><b>0.2.0</b>: Plain words for every decision (runs, waits for a person, stopped), with the verdict beside it. Cases waiting on a person show their deadline, say whether they came from shadow, and link to Decionis to decide them. One Enforcement card holds the switch and Decionis's reading of which kinds of action are ready to enforce, and names what is not ready before you turn it on. The policy pack runs in shadow in any workspace, and an empty feed shows the first steps, including AgentSafe. Execution-bound dossiers (proof bundle 2.1) verify offline. An unclaimed workspace is shown as shadow only. Clearer states when the backend is not responding or setup fails, a table that fits Docker Desktop, and the decionis/mcp 0.9.0 image. Reinstalling on the same machine reuses its workspace.</li><li><b>0.1.8</b>: investigate decisions in place — search plus outcome, execution, policy, and domain/type filters over the loaded reports, a complete decision-details view, and policy-mismatch and near-miss counts from the protocol summary. Approvals link straight to their Decision Dossier, and a dossier's payload, verification, and reproducibility data export locally as JSON. New Docker policy pack: ten fixed action proposals — benign reads, destructive actions, high-value changes — evaluated live by your workspace policy, with the exact returned outcome and nothing executed.</li><li><b>0.1.7</b>: see what is waiting on a person — a new approvals panel lists the decisions held for human review, so nothing sits unnoticed. Claim workspace turns the workspace created on first run into one owned by your Decionis account, keeping every decision already recorded in it.</li><li><b>0.1.6</b>: repairs 0.1.5, which was published without its application files and could not run — install or update to 0.1.6.</li><li><b>0.1.5</b>: works the moment you install it — a workspace is created automatically on first run, so the decision feed is live with no account and no sign-in. Enforcement is now a checkbox (shadow by default) with 25 free governed decisions; shadow evaluations stay unlimited. Already have a Decionis account? Sign in with your email and password — no workspace ID or API key to copy.</li><li><b>0.1.4</b>: one-click connect.</li><li><b>0.1.3</b>: update banner.</li><li><b>0.1.2</b>: enrollment-token connect.</li><li><b>Initial preview</b>: live decision evaluations, decision summary, offline Ed25519 dossier verification, reproducibility posture.</li></ul>"

COPY extension/metadata.json /metadata.json
COPY extension/icon.svg /icon.svg
COPY extension/decionis-logo.png /decionis-logo.png
COPY extension/compose.yaml /compose.yaml
COPY --from=ui-build /ui/build /ui
COPY --from=daemon-build /backend /backend

# Runs as root inside the extension VM: required today to bind the
# /run/guest-services extension socket; enumerated and justified in
# SECURITY.md (rules/security.rules.md Rule 4.1).
CMD ["/backend", "-socket", "/run/guest-services/backend.sock", "-data", "/data"]
