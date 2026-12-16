import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SummaryStrip, formatSummaryRate } from "../src/features/decisions/SummaryStrip";
import type { DecisionSummary } from "../src/services/BackendClient";

function summary(overrides: Partial<DecisionSummary> = {}): DecisionSummary {
  return {
    total_evaluations: 8,
    would_approve_count: 4,
    would_block_count: 2,
    would_escalate_count: 1,
    review_required_count: 1,
    non_approve_count: 4,
    non_approve_rate: 0.5,
    outcome_counts: {},
    ...overrides,
  };
}

describe("decision summary", () => {
  it("shows four counts, with escalations and reviews waiting together", () => {
    const html = renderToStaticMarkup(
      createElement(SummaryStrip, { mode: "ENFORCEMENT", summary: summary() }),
    );
    expect(html).toContain("Decisions");
    expect(html).toContain("Runs");
    expect(html).toContain("Waits for a person");
    expect(html).toContain("1 of them for review");
    expect(html).toContain("Stopped");
    expect(html).not.toContain("Near miss");
  });

  it("uses the shadow words in the shadow view", () => {
    const html = renderToStaticMarkup(createElement(SummaryStrip, { mode: "SHADOW", summary: summary() }));
    expect(html).toContain("Would run");
    expect(html).toContain("Would be stopped");
  });

  it("renders policy gaps as a count and a percentage", () => {
    const html = renderToStaticMarkup(
      createElement(SummaryStrip, {
        mode: "ENFORCEMENT",
        summary: summary({ policy_mismatch_count: 2, policy_mismatch_rate: 0.25 }),
      }),
    );
    expect(html).toContain("Policy gaps: 2 (25% of decisions)");
  });

  it("distinguishes a returned zero from an absent count", () => {
    expect(formatSummaryRate(0)).toBe("0%");
    expect(formatSummaryRate(undefined)).toBe("—");

    const zero = renderToStaticMarkup(
      createElement(SummaryStrip, {
        mode: "ENFORCEMENT",
        summary: summary({ policy_mismatch_count: 0, policy_mismatch_rate: 0 }),
      }),
    );
    expect(zero).toContain("Policy gaps: 0 (0% of decisions)");
    const absent = renderToStaticMarkup(createElement(SummaryStrip, { mode: "ENFORCEMENT", summary: summary() }));
    expect(absent).toContain("not reported");
  });
});
