import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  ApprovalsPanel,
  inspectApprovalDossier,
} from "../src/features/decisions/ApprovalsPanel";
import { deadlineWords } from "../src/features/decisions/ApprovalGroups";
import type { PendingApproval } from "../src/services/BackendClient";

function approval(overrides: Partial<PendingApproval> = {}): PendingApproval {
  return {
    evaluation_id: "eval-approval",
    decision_type: "deploy",
    outcome: "ESCALATE",
    mode: "ENFORCEMENT",
    policy_version: "policy-v2",
    amount: null,
    channel: "mcp",
    dossier_id: "dossier-approval",
    created_at: "2026-08-20T10:00:00Z",
    override_status: null,
    ...overrides,
  };
}

describe("approval dossier investigation", () => {
  it("navigates an approval with a dossier ID through the supplied inspector callback", () => {
    const onInspect = vi.fn();
    inspectApprovalDossier(approval(), onInspect);
    expect(onInspect).toHaveBeenCalledWith("dossier-approval");
  });

  it("does not offer or trigger dossier navigation without a dossier ID", () => {
    const onInspect = vi.fn();
    const withoutDossier = approval({ evaluation_id: "eval-no-dossier", dossier_id: null });
    inspectApprovalDossier(withoutDossier, onInspect);
    expect(onInspect).not.toHaveBeenCalled();

    const html = renderToStaticMarkup(
      createElement(ApprovalsPanel, {
        approvals: [withoutDossier],
        error: null,
        onInspect,
        onOpenExternal: vi.fn(),
      }),
    );
    expect(html).not.toContain("Open record");
    expect(html).not.toContain("Approve");
    expect(html).not.toContain("Reject");
  });

  it("renders one inspect action for each approval that has a dossier", () => {
    const html = renderToStaticMarkup(
      createElement(ApprovalsPanel, {
        approvals: [approval(), approval({ evaluation_id: "eval-no-dossier", dossier_id: null })],
        error: null,
        onInspect: vi.fn(),
        onOpenExternal: vi.fn(),
      }),
    );
    expect(html.match(/Open record/g)).toHaveLength(1);
  });
});

describe("cases with deadlines", () => {
  const card = approval({
    case_id: "core:escalation:eval-approval",
    headline: "Held: production deploy",
    reason: "Deploys during a freeze need a person.",
    deadline: "2026-12-16T16:00:00.000Z",
    overdue: true,
    open_url: "https://decionis.com/workspace?view=approvals&case=core%3Aescalation%3Aeval-approval",
  });

  it("shows the card's headline, reason, deadline and where to decide", () => {
    const html = renderToStaticMarkup(
      createElement(ApprovalsPanel, { approvals: [card], error: null, onInspect: vi.fn(), onOpenExternal: vi.fn() }),
    );
    expect(html).toContain("Held: production deploy");
    expect(html).toContain("Deploys during a freeze need a person.");
    expect(html).toContain("Overdue since");
    expect(html).toContain("Decide in Decionis");
    expect(html).toContain("Earliest deadline first");
  });

  it("shows another owner's case, which has no protocol outcome, as waiting", () => {
    const html = renderToStaticMarkup(
      createElement(ApprovalsPanel, {
        approvals: [approval({ outcome: "", evaluation_id: "", case_id: "commerce:payment:p1", headline: "Held: payment" })],
        error: null,
        onInspect: vi.fn(),
        onOpenExternal: vi.fn(),
      }),
    );
    expect(html).toContain("Waits for a person");
    expect(html).toContain("Held: payment");
  });

  it("puts the deadline in words, and says nothing without one", () => {
    expect(deadlineWords({ deadline: null, overdue: false })).toBeNull();
    expect(deadlineWords({ deadline: "not a time", overdue: false })).toBeNull();
    expect(deadlineWords({ deadline: "2026-12-16T16:00:00.000Z", overdue: false })?.text).toMatch(/^Due /);
    expect(deadlineWords({ deadline: "2026-12-16T16:00:00.000Z", overdue: true })).toMatchObject({ overdue: true });
  });
});
