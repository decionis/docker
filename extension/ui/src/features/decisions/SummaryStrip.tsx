import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

import { describeOutcome } from "../../protocol/VerdictLabels";
import type { DecisionSummary } from "../../services/BackendClient";

function Figure(props: { label: string; value: number; detail?: string }) {
  return (
    // dt before dd for a valid description list; CSS order puts the number first.
    <Box component="div" sx={{ minWidth: 0 }}>
      <Typography component="dt" variant="body2" color="text.secondary" sx={{ order: 2 }}>
        {props.label}
        {props.detail && (
          <Box component="span" sx={{ display: "block", fontSize: "0.85em" }}>
            {props.detail}
          </Box>
        )}
      </Typography>
      <Typography
        component="dd"
        variant="h5"
        sx={{ m: 0, fontVariantNumeric: "tabular-nums", order: 1 }}
      >
        {props.value.toLocaleString()}
      </Typography>
    </Box>
  );
}

export function formatSummaryRate(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(rate);
}

/**
 * Four counts straight from the published report summary, in the plain words
 * of the vocabulary module for the view on screen ("Would be stopped" for
 * shadow, "Stopped" for enforced). Escalations and reviews both wait for a
 * person, so they share one count.
 *
 * The protocol's near_miss_count is its non-approve count under another
 * name, so it is not shown: it would repeat the stopped and waiting counts.
 */
export function SummaryStrip(props: { summary: DecisionSummary; mode: string }) {
  const { summary } = props;
  const words = (outcome: string) => describeOutcome(outcome, props.mode).words;
  const waiting = summary.would_escalate_count + summary.review_required_count;
  const gaps = summary.policy_mismatch_count;
  return (
    <Box>
      <Box
        component="dl"
        sx={{
          m: 0,
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
          columnGap: 3,
          rowGap: 1.5,
          "& > div": { display: "flex", flexDirection: "column" },
        }}
      >
        <Figure label="Decisions" value={summary.total_evaluations} />
        <Figure label={words("APPROVE")} value={summary.would_approve_count} />
        <Figure
          label={words("ESCALATE")}
          value={waiting}
          detail={summary.review_required_count > 0 ? `${summary.review_required_count} of them for review` : undefined}
        />
        <Figure label={words("REJECT")} value={summary.would_block_count} />
      </Box>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
        {gaps === null || gaps === undefined
          ? "Policy gaps: not reported by this workspace."
          : `Policy gaps: ${gaps.toLocaleString()} (${formatSummaryRate(summary.policy_mismatch_rate)} of decisions) matched no policy rule or were caught by a policy guard.`}
      </Typography>
    </Box>
  );
}
