#!/usr/bin/env node
// Lists every operation in a published Decionis OpenAPI document as
// "METHOD path operationId", one per line, sorted. The output is the
// vendored contract internal/api/contract_test.go checks the client against.
//
//   node scripts/PublishedOperations.mjs <decionis-protocol-public.yaml> \
//     > internal/api/testdata/published-operations.txt
//
// The public document is generated and regular (two-space paths, four-space
// methods), so a line reader is enough and no YAML package is needed.
import { readFileSync } from "node:fs";

const file = process.argv[2];
if (!file) {
  console.error("usage: PublishedOperations.mjs <openapi.yaml>");
  process.exit(2);
}

const METHODS = new Set(["get", "put", "post", "delete", "patch", "head", "options"]);
const lines = readFileSync(file, "utf8").split(/\r?\n/);
const operations = [];
let inPaths = false;
let path = null;
let method = null;

for (const line of lines) {
  if (/^\S/.test(line)) {
    inPaths = line.startsWith("paths:");
    path = null;
    method = null;
    continue;
  }
  if (!inPaths) continue;
  const pathMatch = /^ {2}(\/\S*?):\s*$/.exec(line) ?? /^ {2}"(\/[^"]+)":\s*$/.exec(line);
  if (pathMatch) {
    path = pathMatch[1];
    method = null;
    continue;
  }
  const methodMatch = /^ {4}([a-z]+):\s*$/.exec(line);
  if (methodMatch && path) {
    method = METHODS.has(methodMatch[1]) ? methodMatch[1].toUpperCase() : null;
    continue;
  }
  const idMatch = /^ {6}operationId:\s*["']?([A-Za-z0-9_]+)["']?\s*$/.exec(line);
  if (idMatch && path && method) {
    operations.push(`${method} ${path} ${idMatch[1]}`);
    method = null;
  }
}

if (operations.length === 0) {
  console.error(`no operations found in ${file}`);
  process.exit(1);
}
process.stdout.write([...new Set(operations)].sort().join("\n") + "\n");
