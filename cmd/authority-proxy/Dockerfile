# Decionis authority gate (image decionis/authority): the action-aware
# execution gate. Built from the repo root:
#   docker build -f cmd/authority-proxy/Dockerfile .
#
# Bases pinned by digest per rules/security.rules.md Rule 1.1.
ARG GO_BASE=golang:1.26-alpine@sha256:d34389256c71ba781b9caf896befc399bc5327885fe91de8d3edf449a6c04b2c
ARG ALPINE_BASE=alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f

FROM --platform=${BUILDPLATFORM} ${GO_BASE} AS build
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
    -o /authority ./cmd/authority-proxy

FROM ${ALPINE_BASE}
ARG IMAGE_VERSION=dev
LABEL org.opencontainers.image.title="Decionis authority gate" \
    org.opencontainers.image.description="Action-aware execution gate: describe an action, get a verdict from Decionis, enforce it. No traffic interception, no local policy evaluation." \
    org.opencontainers.image.vendor="Decionis" \
    org.opencontainers.image.licenses="Apache-2.0" \
    org.opencontainers.image.source="https://github.com/decionis/docker" \
    org.opencontainers.image.version="${IMAGE_VERSION}"

# Credentials arrive as environment variables (DECIONIS_ORG_ID,
# DECIONIS_API_KEY) — never baked in, never flags.
COPY --from=build /authority /authority

# Unprivileged: the gate binds a port and calls out. It needs nothing else,
# no Docker socket, no host paths (rules/security.rules.md Rule 4.2).
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/authority"]
