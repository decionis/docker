/**
 * The single verdict-vocabulary module (rules/discovery.rules.md Rule 2.6).
 *
 * People read plain words first ("Runs", "Waits for a person", "Stopped"),
 * with the wire verdict they correspond to (ALLOW, ESCALATE, BLOCK) beside
 * them, and the value the protocol returned (APPROVE, REJECT, ESCALATE,
 * REVIEW) kept in the decision details. Every one of those comes from this
 * module, and test/VerdictLabels.test.ts is the drift gate against the enums
 * recorded from the published OpenAPI contract.
 */

export const PROTOCOL_OUTCOMES = ["APPROVE", "ESCALATE", "REJECT", "REVIEW"] as const;
export const EXECUTION_ACTIONS = ["CONTINUE", "STOP", "HAND_OFF", "REVIEW"] as const;
export const REPORT_MODES = ["SHADOW", "PARALLEL", "ENFORCEMENT"] as const;

export type ProtocolOutcome = (typeof PROTOCOL_OUTCOMES)[number];
export type ExecutionAction = (typeof EXECUTION_ACTIONS)[number];
export type ReportMode = (typeof REPORT_MODES)[number];

export type OutcomeTone = "success" | "error" | "warning" | "info";

/** The three verdicts an agent's action meets at the boundary. */
export type WireVerdict = "ALLOW" | "ESCALATE" | "BLOCK";

export interface OutcomePresentation {
  /** The value the protocol returned, verbatim. */
  label: ProtocolOutcome;
  tone: OutcomeTone;
  /** The protocol's own execution phrasing for this outcome. */
  execution: string;
  /** What happens to the action, in plain words, when decisions take effect. */
  plain: string;
  /** The same, for a decision recorded in shadow, where nothing was gated. */
  shadowPlain: string;
  verdict: WireVerdict;
}

const OUTCOME_PRESENTATIONS: Record<ProtocolOutcome, OutcomePresentation> = {
  APPROVE: {
    label: "APPROVE",
    tone: "success",
    execution: "continue",
    plain: "Runs",
    shadowPlain: "Would run",
    verdict: "ALLOW",
  },
  REJECT: {
    label: "REJECT",
    tone: "error",
    execution: "stop",
    plain: "Stopped",
    shadowPlain: "Would be stopped",
    verdict: "BLOCK",
  },
  ESCALATE: {
    label: "ESCALATE",
    tone: "warning",
    execution: "hand off",
    plain: "Waits for a person",
    shadowPlain: "Would wait for a person",
    verdict: "ESCALATE",
  },
  REVIEW: {
    label: "REVIEW",
    tone: "warning",
    execution: "review",
    plain: "Waits for review",
    shadowPlain: "Would wait for review",
    verdict: "ESCALATE",
  },
};

export function isProtocolOutcome(value: string): value is ProtocolOutcome {
  return (PROTOCOL_OUTCOMES as readonly string[]).includes(value);
}

/**
 * Presentation for an outcome. Unknown values (a newer control plane than
 * this build) render verbatim with a neutral tone rather than being guessed.
 */
export function presentOutcome(outcome: string): {
  label: string;
  tone: OutcomeTone;
  execution: string;
  plain: string;
  shadowPlain: string;
  verdict: WireVerdict | null;
} {
  if (isProtocolOutcome(outcome)) return OUTCOME_PRESENTATIONS[outcome];
  return { label: outcome, tone: "info", execution: "", plain: outcome, shadowPlain: outcome, verdict: null };
}

/**
 * What to show for an outcome: plain words first (the "would" form when the
 * decision was recorded in shadow), then the wire verdict. An unknown value
 * is shown as returned, with no verdict guessed for it.
 */
export function describeOutcome(
  outcome: string,
  mode: string | null | undefined,
): { words: string; verdict: WireVerdict | null; tone: OutcomeTone; raw: string } {
  const presentation = presentOutcome(outcome);
  return {
    words: mode === "SHADOW" ? presentation.shadowPlain : presentation.plain,
    verdict: presentation.verdict,
    tone: presentation.tone,
    raw: outcome,
  };
}

const EXECUTION_WORDS: Record<ExecutionAction, { plain: string; shadow: string }> = {
  CONTINUE: { plain: "Goes ahead", shadow: "Would go ahead" },
  STOP: { plain: "Stops", shadow: "Would stop" },
  HAND_OFF: { plain: "Handed to a person", shadow: "Would be handed to a person" },
  REVIEW: { plain: "Sent for review", shadow: "Would be sent for review" },
};

/**
 * The execution action in plain words, in the "would" form for a decision
 * recorded in shadow, where nothing took effect. An unknown value is shown
 * as returned.
 */
export function presentExecutionAction(action: string, mode?: string | null): string {
  const words = (EXECUTION_WORDS as Record<string, { plain: string; shadow: string }>)[action];
  if (!words) return action;
  return mode === "SHADOW" ? words.shadow : words.plain;
}

const MODE_WORDS: Record<ReportMode, string> = {
  SHADOW: "Shadow: recorded, nothing gated",
  PARALLEL: "Parallel: compared, nothing gated",
  ENFORCEMENT: "Enforced: decisions took effect",
};

/** A report mode in plain words, for the feed's view selector. */
export function presentMode(mode: string): string {
  return (MODE_WORDS as Record<string, string>)[mode] ?? mode;
}
