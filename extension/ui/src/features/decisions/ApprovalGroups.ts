import type { PendingApproval } from "../../services/BackendClient";
import { shortTime } from "../../services/TimeWords";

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

/**
 * A case's headline as Decionis wrote it, except that a shadow case held
 * nothing: its "Held: …" headline reads "Would be held: …" to match the
 * "Would wait for a person" chip beside it.
 */
export function caseHeadline(approval: Pick<PendingApproval, "headline" | "mode">): string {
  const headline = approval.headline ?? "";
  if (approval.mode === "SHADOW" && /^Held:\s*/.test(headline)) {
    return headline.replace(/^Held:\s*/, "Would be held: ");
  }
  return headline;
}

/**
 * Where a case came from, in words, from the mode it was decided in. Empty
 * when the case does not say (a Commerce payment case, for one).
 */
export function caseModeWords(mode: string | null | undefined): string | null {
  if (mode === "SHADOW") return "Shadow: nothing was held";
  if (mode === "ENFORCEMENT") return "Decided under enforcement: the action waits for a person";
  if (mode === "PARALLEL") return "Parallel: nothing was held";
  return null;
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
  const due = shortTime(approval.deadline);
  if (due === null) return null;
  return approval.overdue
    ? { text: `Overdue since ${due}`, overdue: true }
    : { text: `Due ${due}`, overdue: false };
}

/** A stable key: the case where there is one, else the evaluation. */
export function approvalKey(approval: PendingApproval): string {
  return approval.case_id || approval.evaluation_id;
}
