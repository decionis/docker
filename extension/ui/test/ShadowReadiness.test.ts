import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  ShadowReadiness,
  orderPaths,
  recommendationWords,
} from "../src/features/decisions/ShadowReadiness";
import type { ShadowPath } from "../src/services/BackendClient";

function path(overrides: Partial<ShadowPath>): ShadowPath {
  return {
    path_key: "p",
    workflow_key: null,
    decision_type: "docker.container.list",
    total: 10,
    would_allow: 10,
    would_block: 0,
    would_escalate: 0,
    review_required: 0,
    non_allow_rate: 0,
    last_seen_at: "2026-12-16T12:00:00.000Z",
    recommendation: "CANDIDATE_FOR_ENFORCEMENT",
    ...overrides,
  };
}

describe("shadow readiness", () => {
  it("puts each recommendation in words and passes an unknown one through", () => {
    expect(recommendationWords("CANDIDATE_FOR_ENFORCEMENT").words).toBe("Ready to enforce");
    expect(recommendationWords("REVIEW_POLICY_BOUNDARY").words).toBe("Review the policy first");
    expect(recommendationWords("COLLECT_MORE_TRAFFIC").words).toBe("Needs more traffic");
    expect(recommendationWords("SOMETHING_NEW").words).toBe("SOMETHING_NEW");
  });

  it("lists ready paths first, then by traffic", () => {
    const ordered = orderPaths([
      path({ path_key: "more", recommendation: "COLLECT_MORE_TRAFFIC", total: 2 }),
      path({ path_key: "review", recommendation: "REVIEW_POLICY_BOUNDARY", total: 50 }),
      path({ path_key: "small", total: 5 }),
      path({ path_key: "big", total: 80 }),
    ]);
    expect(ordered.map((p) => p.path_key)).toEqual(["big", "small", "review", "more"]);
  });

  it("renders nothing without paths, and an error rather than nothing when unreadable", () => {
    expect(
      renderToStaticMarkup(
        createElement(ShadowReadiness, {
          report: { window_days: 30, since: "", shadow_evaluations: 0, paths: [] },
          error: null,
        }),
      ),
    ).toBe("");
    expect(
      renderToStaticMarkup(createElement(ShadowReadiness, { report: null, error: "Decionis is down." })),
    ).toContain("could not be read");
  });

  it("says it only reports", () => {
    const html = renderToStaticMarkup(
      createElement(ShadowReadiness, {
        report: { window_days: 30, since: "", shadow_evaluations: 120, paths: [path({})] },
        error: null,
      }),
    );
    expect(html).toContain("Ready to enforce?");
    expect(html).toContain("stays your call");
    expect(html).toContain("120");
  });
});
