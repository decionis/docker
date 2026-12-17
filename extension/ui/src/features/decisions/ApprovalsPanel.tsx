import { Schedule as ScheduleIcon } from "@mui/icons-material";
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
import { OutcomeChip } from "../../protocol/OutcomeChip";
import { shortTime } from "../../services/TimeWords";
import {
  POLICY_PACK_CHANNEL,
  approvalKey,
  caseHeadline,
  caseModeWords,
  deadlineWords,
  splitApprovals,
} from "./ApprovalGroups";

/** An override's status in words; an unknown status is shown as returned. */
function overrideWords(status: string): string {
  const words: Record<string, string> = {
    REQUESTED: "Override requested",
    requested: "Override requested",
    PENDING: "Override pending",
    pending: "Override pending",
  };
  return words[status] ?? `Override ${status.toLowerCase()}`;
}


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
  onOpenExternal: (url: string) => void;
  onRetry?: () => void;
}) {
  const [showPractice, setShowPractice] = useState(false);

  if (props.error) {
    return (
      <Alert
        severity="warning"
        action={
          props.onRetry && (
            <Button size="small" color="inherit" onClick={props.onRetry}>
              Try again
            </Button>
          )
        }
      >
        What is waiting on a person could not be read, so nothing here says the queue is empty.{" "}
        {props.error}
      </Alert>
    );
  }
  if (props.approvals === null) return null;

  const { real, practice } = splitApprovals(props.approvals);

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: real.length > 0 ? 1 : 0 }}>
        <Typography variant="h6" component="h2">
          Waiting on a person
        </Typography>
        {real.length > 0 && (
          <Chip size="small" label={real.length} color="warning" aria-label={`${real.length} waiting`} />
        )}
      </Stack>
      {real.length > 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Earliest deadline first. The people your workspace names decide these in Decionis; this
          extension shows them and cannot approve anything.
        </Typography>
      )}

      {real.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          Nothing is waiting on a person right now.
        </Typography>
      ) : (
        <ApprovalList approvals={real} onInspect={props.onInspect} onOpenExternal={props.onOpenExternal} />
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
              <ApprovalList
                approvals={practice}
                onInspect={props.onInspect}
                onOpenExternal={props.onOpenExternal}
              />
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
  onOpenExternal: (url: string) => void;
}) {
  return (
    <Stack spacing={1.75}>
      {props.approvals.map((approval) => {
        const due = deadlineWords(approval);
        const title = caseHeadline(approval) || approval.decision_type || "—";
        const modeWords = caseModeWords(approval.mode);
        return (
          <Box key={approvalKey(approval)}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
              {approval.outcome ? (
                <OutcomeChip outcome={approval.outcome} mode={approval.mode} />
              ) : (
                <Chip size="small" variant="outlined" color="warning" label="Waits for a person" />
              )}
              <Typography variant="body2" sx={{ minWidth: 0 }}>
                {title}
              </Typography>
              {approval.override_status && (
                <Chip size="small" variant="outlined" label={overrideWords(approval.override_status)} />
              )}
              {due && (
                <Chip
                  size="small"
                  variant="outlined"
                  color={due.overdue ? "error" : "default"}
                  icon={due.overdue ? <ScheduleIcon /> : undefined}
                  label={due.text}
                />
              )}
              <Box sx={{ flex: 1 }} />
              {approval.dossier_id && (
                <Button size="small" onClick={() => inspectApprovalDossier(approval, props.onInspect)}>
                  Open record
                </Button>
              )}
              {approval.open_url && (
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => props.onOpenExternal(approval.open_url as string)}
                  aria-label={`Decide ${title} in Decionis`}
                >
                  Decide in Decionis
                </Button>
              )}
            </Stack>
            {approval.reason && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                {approval.reason}
              </Typography>
            )}
            <Typography variant="caption" color="text.secondary">
              {[
                modeWords,
                approval.headline && approval.decision_type ? approval.decision_type : null,
                approval.channel && approval.channel !== POLICY_PACK_CHANNEL
                  ? `from ${approval.channel}`
                  : null,
                // A card's headline already states the money.
                approval.amount && !approval.headline ? `amount ${approval.amount}` : null,
                approval.policy_version ? `policy ${approval.policy_version}` : null,
                shortTime(approval.created_at),
              ]
                .filter(Boolean)
                .join(" · ")}
            </Typography>
          </Box>
        );
      })}
    </Stack>
  );
}
