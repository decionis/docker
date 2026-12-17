import { describe, expect, it } from "vitest";

import { caseHeadline, caseModeWords } from "../src/features/decisions/ApprovalGroups";
import { notReadyPaths } from "../src/features/decisions/ShadowReadiness";
import { dossierHeadline } from "../src/features/dossiers/DossierExport";
import { presentExecutionAction } from "../src/protocol/VerdictLabels";
import type { ShadowPath, VerifyResult } from "../src/services/BackendClient";
import { shortTime } from "../src/services/TimeWords";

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

function verification(severities: Array<"pass" | "warn" | "fail">, verified = true): VerifyResult {
  return {
    verified,
    available: true,
    key_id: "k",
    artifacts_checked: 2,
    proof_bundle_version: "2.0",
    verified_artifact_paths: [],
    checks: severities.map((severity, index) => ({
      key: `c${index}`,
      label: `Check ${index}`,
      verified: severity !== "fail",
      severity,
      detail: "",
    })),
  };
}

describe("shadow decisions say what would have happened", () => {
  it("puts execution actions in the would form in shadow only", () => {
    expect(presentExecutionAction("STOP", "SHADOW")).toBe("Would stop");
    expect(presentExecutionAction("STOP", "ENFORCEMENT")).toBe("Stops");
    expect(presentExecutionAction("CONTINUE")).toBe("Goes ahead");
    expect(presentExecutionAction("FUTURE", "SHADOW")).toBe("FUTURE");
  });

  it("never calls a shadow case held", () => {
    expect(caseHeadline({ headline: "Held: 4,200.00 USD refund", mode: "SHADOW" })).toBe(
      "Would be held: 4,200.00 USD refund",
    );
    expect(caseHeadline({ headline: "Held: 4,200.00 USD refund", mode: "ENFORCEMENT" })).toBe(
      "Held: 4,200.00 USD refund",
    );
    expect(caseHeadline({ headline: undefined, mode: "SHADOW" })).toBe("");
  });

  it("says where a case came from, and nothing when the case does not say", () => {
    expect(caseModeWords("SHADOW")).toBe("Shadow: nothing was held");
    expect(caseModeWords("ENFORCEMENT")).toMatch(/^Decided under enforcement/);
    expect(caseModeWords("")).toBeNull();
  });
});

describe("the enforcement confirmation names what is not ready", () => {
  it("lists paths to review first, then those needing traffic, and never the ready ones", () => {
    const report = {
      window_days: 30,
      since: "",
      shadow_evaluations: 30,
      paths: [
        path({ path_key: "a", recommendation: "COLLECT_MORE_TRAFFIC", total: 3 }),
        path({ path_key: "b" }),
        path({ path_key: "c", recommendation: "REVIEW_POLICY_BOUNDARY" }),
      ],
    };
    expect(notReadyPaths(report).map((p) => p.path_key)).toEqual(["c", "a"]);
    expect(notReadyPaths(null)).toEqual([]);
  });
});

describe("a verified record with warnings says so in its headline", () => {
  it("counts warnings under Verified and leaves the other states alone", () => {
    expect(dossierHeadline(verification(["pass", "pass"]))).toBe("Verified");
    expect(dossierHeadline(verification(["pass", "warn"]))).toBe("Verified, with 1 warning");
    expect(dossierHeadline(verification(["warn", "warn"]))).toBe("Verified, with 2 warnings");
    expect(dossierHeadline(verification(["warn", "fail"], false))).toBe("Verification failed");
  });
});

describe("one way to write a moment", () => {
  it("writes day, month and minute, and refuses what is not a time", () => {
    expect(shortTime("2026-12-16T15:27:00.000Z")).toMatch(/Dec/);
    expect(shortTime(new Date("2026-12-16T15:27:00.000Z"))).toBe(shortTime("2026-12-16T15:27:00.000Z"));
    expect(shortTime("not a time")).toBeNull();
  });
});
