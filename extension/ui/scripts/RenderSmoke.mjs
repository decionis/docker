// Render smoke test for the production build.
//
// Unit tests and the type check never load the built page, so a bundle that
// renders nothing passes both: the Vite 8 upgrade did exactly that, because
// default imports from "@mui/icons-material/<Name>" resolved to the CommonJS
// module object and React refused to render it. This script serves build/
// the way the extension does (base "./"), answers the UI's /api routes from
// the fixtures below (the vite dev transport: no Docker Desktop client), and
// asks headless Chrome for the DOM once the page has settled. It fails when
// #root is empty or the connected console's landmarks are missing.
//
// Usage (from extension/ui, after `npm run build`):
//   node scripts/RenderSmoke.mjs
// Chrome is found from CHROME_BIN, then the usual install paths.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)), "build");
const now = "2026-12-16T12:00:00.000Z";
const orgId = "00000000-0000-4000-8000-000000000001";

/** Responses for a connected, claimed workspace with one decision. */
const api = {
  "GET /api/status": {
    daemon_version: "smoke",
    connected: true,
    base_url: "https://api.decionis.com",
    org_id: orgId,
    last_sync: now,
    last_error: null,
  },
  "GET /api/update": { current: "smoke", latest: "smoke", update_available: false },
  "GET /api/workspace": {
    enforcement_enabled: false,
    enforcement_available: true,
    enforcement_reverted: false,
    governed_used: 0,
    governed_limit: null,
    remaining: null,
    warn_at: 0,
    warn: false,
    at_cap: false,
    provisional: false,
    subscribe_url: "https://decionis.com/pricing",
  },
  "GET /api/approvals": { approvals: [], count: 0 },
  "GET /api/demo/scenarios": {
    scenarios: [
      {
        id: "read-container-logs",
        label: "Read container logs",
        description: "A benign read.",
        lane: "APPROVE",
      },
    ],
    count: 1,
    notice: "Nothing these proposals describe is executed.",
  },
  "GET /api/decisions": {
    fetched_at: now,
    response: {
      reports: [
        {
          evaluation_id: "00000000-0000-4000-8000-0000000000e1",
          dossier_id: "00000000-0000-4000-8000-0000000000d1",
          created_at: now,
          decision_type: "smoke.render_check",
          decision_domain: "docker",
          policy_version: "starter-v4",
          mode: "SHADOW",
          outcome: "APPROVE",
          confidence: 1,
          would_execute: true,
          execution_action: "PROCEED",
          reason: "Smoke fixture.",
          dossier_api_path: "/v1/protocol/dossiers/00000000-0000-4000-8000-0000000000d1",
        },
      ],
      summary: {
        total_evaluations: 1,
        would_approve_count: 1,
        would_block_count: 0,
        would_escalate_count: 0,
        review_required_count: 0,
        non_approve_count: 0,
        non_approve_rate: 0,
      },
    },
  },
};

/** Text the connected console must show once it has rendered. */
const landmarks = ["Decionis", "smoke.render_check"];

const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

function chromeBinary() {
  const candidates = [
    process.env.CHROME_BIN,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ];
  const found = candidates.find((path) => path && existsSync(path));
  if (!found) throw new Error("render smoke: no Chrome found; set CHROME_BIN");
  return found;
}

function serve(request, response) {
  const url = new URL(request.url ?? "/", "http://smoke");
  if (url.pathname.startsWith("/api/")) {
    const body = api[`${request.method} ${url.pathname}`];
    response.writeHead(body === undefined ? 404 : 200, { "content-type": "application/json" });
    response.end(JSON.stringify(body ?? { error: { code: "not_found", message: "No fixture." } }));
    return;
  }
  const path = normalize(join(root, url.pathname === "/" ? "index.html" : url.pathname));
  if (!path.startsWith(root + sep) || !existsSync(path)) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" });
  response.end(readFileSync(path));
}

function dumpDom(binary, url) {
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--no-first-run",
    "--virtual-time-budget=10000",
    "--dump-dom",
    url,
  ];
  return new Promise((resolveDom, reject) => {
    execFile(binary, args, { timeout: 60_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) =>
      error ? reject(error) : resolveDom(stdout),
    );
  });
}

if (!existsSync(join(root, "index.html"))) {
  console.error("render smoke: build/index.html is missing; run `npm run build` first");
  process.exit(1);
}

const server = createServer(serve);
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const { port } = server.address();
try {
  const dom = await dumpDom(chromeBinary(), `http://127.0.0.1:${port}/`);
  const empty = /<div id="root">\s*<\/div>/.test(dom);
  const missing = landmarks.filter((text) => !dom.includes(text));
  if (empty || missing.length > 0) {
    console.error(
      empty
        ? "render smoke: #root is empty; the built page renders nothing"
        : `render smoke: rendered, but missing ${missing.map((text) => JSON.stringify(text)).join(", ")}`,
    );
    process.exitCode = 1;
  } else {
    console.log(`render smoke: the built page renders (${dom.length} characters of DOM)`);
  }
} finally {
  server.close();
}
