import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";

import { describeOutcome } from "./VerdictLabels";

/**
 * One outcome, everywhere it appears: plain words first, the wire verdict
 * beside them in smaller type. The value the protocol returned stays in the
 * decision details and in this chip's accessible name.
 */
export function OutcomeChip(props: { outcome: string; mode?: string | null; size?: "small" | "medium" }) {
  const described = describeOutcome(props.outcome, props.mode);
  return (
    <Chip
      size={props.size ?? "small"}
      color={described.tone}
      variant="outlined"
      sx={{ flexShrink: 0 }}
      aria-label={`${described.words}${described.verdict ? `, ${described.verdict}` : ""} (returned ${described.raw})`}
      label={
        <Box component="span" sx={{ display: "inline-flex", alignItems: "baseline", gap: 0.75 }}>
          <Box component="span">{described.words}</Box>
          {described.verdict && (
            // 11 px at full opacity in the secondary text colour: small, but
            // readable against every chip tone in both themes.
            <Box
              component="span"
              sx={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.04em", color: "text.secondary" }}
            >
              {described.verdict}
            </Box>
          )}
        </Box>
      }
    />
  );
}
