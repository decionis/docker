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
