import type { PendingApproval } from "../../services/BackendClient";

/** The channel every policy-pack proposal carries (internal/daemon/demo.go). */
export const POLICY_PACK_CHANNEL = "docker_desktop_demo";

/**
 * Splits the queue into work for a person and the policy pack's practice
 * items. Decionis keeps a shadow escalation in the queue until someone
 * settles it, so each policy-pack run leaves items behind; they must not
 * read as real work waiting on anyone.
 */
export function splitApprovals(approvals: PendingApproval[]): {
  real: PendingApproval[];
  practice: PendingApproval[];
} {
  const real: PendingApproval[] = [];
  const practice: PendingApproval[] = [];
  for (const approval of approvals) {
    (approval.channel === POLICY_PACK_CHANNEL ? practice : real).push(approval);
  }
  return { real, practice };
}

/** A short local time: "16 Dec, 16:00". */
function shortTime(value: Date): string {
  return value.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * The case's deadline in words, or null when it has none. Decionis decides
 * whether a case is overdue; this only says so.
 */
export function deadlineWords(approval: Pick<PendingApproval, "deadline" | "overdue">): {
  text: string;
  overdue: boolean;
} | null {
  if (!approval.deadline) return null;
  const due = new Date(approval.deadline);
  if (Number.isNaN(due.getTime())) return null;
  return approval.overdue
    ? { text: `Overdue since ${shortTime(due)}`, overdue: true }
    : { text: `Due ${shortTime(due)}`, overdue: false };
}

/** A stable key: the case where there is one, else the evaluation. */
export function approvalKey(approval: PendingApproval): string {
  return approval.case_id || approval.evaluation_id;
}
