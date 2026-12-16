import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Collapse from "@mui/material/Collapse";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useState } from "react";

import type { PendingApproval } from "../../services/BackendClient";
import { splitApprovals } from "./ApprovalGroups";

export function inspectApprovalDossier(
  approval: PendingApproval,
  onInspect: (dossierId: string) => void,
): void {
  if (approval.dossier_id) onInspect(approval.dossier_id);
}

/**
 * What is waiting on a person.
 *
 * Three states are deliberately distinct: entries waiting, nothing waiting,
 * and "we could not read the queue". Collapsing the last two would let an
 * outage read as an all-clear, which in a governance surface is the one
 * mistake that matters.
 *
 * Items the policy pack left behind are practice, not work: they are counted
 * and listed apart, collapsed, so they never read as someone waiting.
 */
export function ApprovalsPanel(props: {
  approvals: PendingApproval[] | null;
  error: string | null;
  onInspect: (dossierId: string) => void;
}) {
  const [showPractice, setShowPractice] = useState(false);

  if (props.error) {
    return (
      <Alert severity="warning">
        Pending approvals could not be read, so this list may be incomplete. {props.error}
      </Alert>
    );
  }
  if (props.approvals === null) return null;

  const { real, practice } = splitApprovals(props.approvals);

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: real.length > 0 ? 1 : 0 }}>
        <Typography variant="subtitle2" component="h2">
          Awaiting review
        </Typography>
        {real.length > 0 && <Chip size="small" label={real.length} color="warning" />}
      </Stack>

      {real.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          Nothing is waiting on a person right now.
        </Typography>
      ) : (
        <ApprovalList approvals={real} onInspect={props.onInspect} />
      )}

      {practice.length > 0 && (
        <Box sx={{ mt: 1.5 }}>
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
              {practice.length === 1
                ? "1 practice item from the policy pack. Nobody needs to act on it."
                : `${practice.length} practice items from the policy pack. Nobody needs to act on them.`}
            </Typography>
            <Button
              size="small"
              onClick={() => setShowPractice((shown) => !shown)}
              aria-expanded={showPractice}
            >
              {showPractice ? "Hide" : "Show"}
            </Button>
          </Stack>
          <Collapse in={showPractice} unmountOnExit>
            <Box sx={{ mt: 1, opacity: 0.8 }}>
              <ApprovalList approvals={practice} onInspect={props.onInspect} />
            </Box>
          </Collapse>
        </Box>
      )}
    </Paper>
  );
}

function ApprovalList(props: {
  approvals: PendingApproval[];
  onInspect: (dossierId: string) => void;
}) {
  return (
    <Stack spacing={1.25}>
      {props.approvals.map((approval) => (
        <Box key={approval.evaluation_id}>
          <Stack direction="row" spacing={1} alignItems="center">
            {/* The protocol's own outcome word, never re-labelled here. */}
            <Chip
              size="small"
              label={approval.outcome}
              color={approval.outcome === "ESCALATE" ? "error" : "warning"}
              variant={approval.outcome === "ESCALATE" ? "filled" : "outlined"}
            />
            <Typography variant="body2">{approval.decision_type || "—"}</Typography>
            {approval.override_status && (
              <Chip size="small" variant="outlined" label={`override ${approval.override_status}`} />
            )}
            <Box sx={{ flex: 1 }} />
            {approval.dossier_id && (
              <Button size="small" onClick={() => inspectApprovalDossier(approval, props.onInspect)}>
                Inspect dossier
              </Button>
            )}
          </Stack>
          <Typography variant="caption" color="text.secondary">
            {[
              approval.channel,
              approval.amount ? `amount ${approval.amount}` : null,
              approval.policy_version ? `policy ${approval.policy_version}` : null,
              approval.created_at,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Typography>
        </Box>
      ))}
    </Stack>
  );
}
