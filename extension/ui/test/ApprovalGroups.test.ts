import { describe, expect, it } from "vitest";

import { POLICY_PACK_CHANNEL, splitApprovals } from "../src/features/decisions/ApprovalGroups";
import type { PendingApproval } from "../src/services/BackendClient";

const approval = (id: string, channel: string | null): PendingApproval => ({
  evaluation_id: id,
  decision_type: "deployment.promote",
  outcome: "ESCALATE",
  mode: "SHADOW",
  policy_version: "docker-desktop-starter-v1",
  amount: null,
  channel,
  dossier_id: null,
  created_at: "2026-12-16T10:00:00.000Z",
  override_status: null,
});

describe("splitting the approvals queue", () => {
  it("keeps policy-pack practice items apart from real work, in order", () => {
    const { real, practice } = splitApprovals([
      approval("a", "slack"),
      approval("b", POLICY_PACK_CHANNEL),
      approval("c", null),
      approval("d", POLICY_PACK_CHANNEL),
    ]);
    expect(real.map((item) => item.evaluation_id)).toEqual(["a", "c"]);
    expect(practice.map((item) => item.evaluation_id)).toEqual(["b", "d"]);
  });
});
