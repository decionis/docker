import { describe, expect, it } from "vitest";

import {
  EXECUTION_ACTIONS,
  PROTOCOL_OUTCOMES,
  REPORT_MODES,
  describeOutcome,
  presentExecutionAction,
  presentMode,
  presentOutcome,
} from "../src/protocol/VerdictLabels";
import enums from "./fixtures/ProtocolEnums.json";

// The drift gate of rules/discovery.rules.md Rules 1.4 and 2.6: the UI's
// vocabulary module must cover exactly the enums recorded from the published
// OpenAPI contract — no repo-local synonyms, nothing missing, nothing extra.
describe("VerdictLabels drift gate", () => {
  it("covers exactly the protocol outcome enum", () => {
    expect([...PROTOCOL_OUTCOMES].sort()).toEqual([...enums.outcomes].sort());
  });

  it("covers exactly the execution action enum", () => {
    expect([...EXECUTION_ACTIONS].sort()).toEqual([...enums.execution_actions].sort());
  });

  it("covers exactly the report mode enum", () => {
    expect([...REPORT_MODES].sort()).toEqual([...enums.modes].sort());
  });

  it("renders every known outcome verbatim", () => {
    for (const outcome of enums.outcomes) {
      expect(presentOutcome(outcome).label).toBe(outcome);
    }
  });

  it("renders unknown outcomes verbatim with a neutral tone instead of guessing", () => {
    const presentation = presentOutcome("FUTURE_OUTCOME");
    expect(presentation.label).toBe("FUTURE_OUTCOME");
    expect(presentation.tone).toBe("info");
  });
});

describe("plain words for outcomes", () => {
  it("gives every known outcome plain words, a shadow form and a wire verdict", () => {
    for (const outcome of enums.outcomes) {
      const presentation = presentOutcome(outcome);
      expect(presentation.plain).not.toBe(outcome);
      expect(presentation.shadowPlain.startsWith("Would ")).toBe(true);
      expect(["ALLOW", "ESCALATE", "BLOCK"]).toContain(presentation.verdict);
    }
  });

  it("maps the protocol's outcomes onto the three wire verdicts", () => {
    expect(describeOutcome("APPROVE", "ENFORCEMENT")).toMatchObject({ words: "Runs", verdict: "ALLOW" });
    expect(describeOutcome("REJECT", "ENFORCEMENT")).toMatchObject({ words: "Stopped", verdict: "BLOCK" });
    expect(describeOutcome("ESCALATE", "ENFORCEMENT")).toMatchObject({
      words: "Waits for a person",
      verdict: "ESCALATE",
    });
    expect(describeOutcome("REVIEW", "ENFORCEMENT").verdict).toBe("ESCALATE");
  });

  it("uses the would form for a decision recorded in shadow", () => {
    expect(describeOutcome("REJECT", "SHADOW").words).toBe("Would be stopped");
  });

  it("keeps the returned value and guesses no verdict for an unknown outcome", () => {
    expect(describeOutcome("FUTURE_OUTCOME", "SHADOW")).toMatchObject({
      words: "FUTURE_OUTCOME",
      verdict: null,
      raw: "FUTURE_OUTCOME",
    });
  });

  it("gives every execution action and mode plain words", () => {
    for (const action of enums.execution_actions) expect(presentExecutionAction(action)).not.toBe(action);
    for (const mode of enums.modes) expect(presentMode(mode)).not.toBe(mode);
    expect(presentExecutionAction("FUTURE")).toBe("FUTURE");
  });
});
