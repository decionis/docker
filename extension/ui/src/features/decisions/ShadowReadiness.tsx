import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

import type { ShadowPath, ShadowReportPayload } from "../../services/BackendClient";
import { formatSummaryRate } from "./SummaryStrip";

type Tone = "success" | "warning" | "default";

const RECOMMENDATIONS: Record<string, { words: string; detail: string; tone: Tone; order: number }> = {
  CANDIDATE_FOR_ENFORCEMENT: {
    words: "Ready to enforce",
    detail: "At least 9 in 10 would run, with few close calls, so enforcing changes little.",
    tone: "success",
    order: 0,
  },
  REVIEW_POLICY_BOUNDARY: {
    words: "Review the policy first",
    detail:
      "More than 1 in 10 would be stopped or held, or many were close calls. Check the policy does what you mean before it takes effect.",
    tone: "warning",
    order: 1,
  },
  COLLECT_MORE_TRAFFIC: {
    words: "Needs more traffic",
    detail: "Fewer than 5 shadow decisions so far.",
    tone: "default",
    order: 2,
  },
};

/** A recommendation in words; an unknown one is shown as returned. */
export function recommendationWords(recommendation: string) {
  return (
    RECOMMENDATIONS[recommendation] ?? {
      words: recommendation,
      detail: "",
      tone: "default" as Tone,
      order: 3,
    }
  );
}

/** Ready paths first, then the ones to review, then the ones still collecting. */
export function orderPaths(paths: ShadowPath[]): ShadowPath[] {
  return [...paths].sort(
    (a, b) =>
      recommendationWords(a.recommendation).order - recommendationWords(b.recommendation).order ||
      b.total - a.total,
  );
}

/** The paths Decionis does not read as ready to enforce, in display order. */
export function notReadyPaths(report: ShadowReportPayload | null): ShadowPath[] {
  if (!report) return [];
  return orderPaths(report.paths).filter((path) => path.recommendation !== "CANDIDATE_FOR_ENFORCEMENT");
}

/**
 * Decionis's shadow report, path by path, inside the Enforcement card: which actions look ready to
 * enforce, which need the policy reviewed first, and which need more
 * traffic. It reports; turning enforcement on stays the user's call.
 *
 * The details restate Decionis's own rule (ProtocolShadowReportsRepo
 * `recommendation`): fewer than 5 decisions collects more traffic; at most
 * 10% not allowed and at most 20% near misses is a candidate; anything
 * else is a policy boundary to review.
 */
export function ShadowReadiness(props: {
  report: ShadowReportPayload | null;
  error: string | null;
  /** An unclaimed workspace: the reading still helps, but enforcing needs a claim first. */
  provisional?: boolean;
}) {
  if (props.error) {
    return (
      <Typography variant="body2" color="text.secondary">
        The shadow report could not be read: {props.error}
      </Typography>
    );
  }
  if (!props.report || props.report.paths.length === 0) return null;
  const { report } = props;
  return (
    <Box>
      <Divider sx={{ mb: 1.5 }} />
      <Typography variant="subtitle1" component="h3">
        Ready to enforce?
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        Decionis's reading of the last {report.window_days} days of shadow decisions (
        {report.shadow_evaluations.toLocaleString()} in all), one line per kind of action. It only
        reports: turning enforcement on stays your call.
        {props.provisional ? " Enforcing needs a claimed workspace." : ""}
      </Typography>
      <Stack component="ul" spacing={1.25} sx={{ m: 0, p: 0, listStyle: "none" }}>
        {orderPaths(report.paths).map((path) => {
          const words = recommendationWords(path.recommendation);
          return (
            <Box component="li" key={path.path_key}>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                <Chip size="small" variant="outlined" color={words.tone} label={words.words} />
                <Typography variant="body2">{path.decision_type}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {path.total.toLocaleString()} shadow decisions ·{" "}
                  {formatSummaryRate(path.non_allow_rate)} would not run
                </Typography>
              </Stack>
              {words.detail && (
                <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.25 }}>
                  {words.detail}
                </Typography>
              )}
            </Box>
          );
        })}
      </Stack>
    </Box>
  );
}
