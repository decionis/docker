import { errorWords } from "../../services/ErrorWords";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { useState } from "react";

import {
  BackendClient,
  BackendError,
  type ShadowReportPayload,
  type WorkspaceState,
} from "../../services/BackendClient";
import { ShadowReadiness, notReadyPaths, recommendationWords } from "../decisions/ShadowReadiness";
import { formatSummaryRate } from "../decisions/SummaryStrip";

/**
 * The Enforcement card: the switch, what it costs, and the evidence for
 * flipping it (Decionis's per-path reading of shadow traffic) in one place,
 * so the decision and its evidence are read together.
 *
 * Shadow is the default and stays free: Decionis watches and records, and
 * gates nothing. Turning enforcement on is the moment the product starts
 * refusing real actions, so it is a deliberate click — and the free
 * allowance it draws on is shown next to it rather than discovered when it
 * runs out.
 *
 * An unclaimed (provisional) workspace runs in shadow only: Decionis does
 * not enforce for a workspace nobody owns. The switch stays off and says
 * so, and claiming the workspace is the way forward.
 */
export function EnforcementControl(props: {
  backend: BackendClient;
  /** Null when the workspace's state could not be read. */
  workspace: WorkspaceState | null;
  readiness: { report: ShadowReportPayload | null; error: string | null };
  onChanged: (next: WorkspaceState) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const { workspace } = props;
  const shadowOnly = Boolean(workspace?.provisional && !workspace.enforcement_enabled);
  const limit = workspace?.governed_limit ?? null;
  const metered = workspace !== null && limit !== null && !workspace.provisional;
  const used = workspace?.governed_used ?? 0;
  const notReady = notReadyPaths(props.readiness.report);

  const claim = async () => {
    setBusy(true);
    setError(null);
    try {
      const started = await props.backend.startClaim();
      props.backend.openExternal(started.claim_url);
      setClaiming(true);
    } catch (raw) {
      setError(
        errorWords(raw),
      );
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (enabled: boolean) => {
    setBusy(true);
    setError(null);
    try {
      props.onChanged(await props.backend.setEnforcement(enabled));
    } catch (raw) {
      if (
        raw instanceof BackendError &&
        (raw.code === "governed_limit_reached" || raw.code === "claim_required")
      ) {
        setError(raw.message);
        // Re-read so the state shown matches what the plane just said.
        props.backend.workspace().then(props.onChanged).catch(() => {});
      } else {
        setError(
          errorWords(raw),
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const stateLine =
    workspace === null
      ? "The enforcement state could not be read. Decisions are still being recorded."
      : workspace.enforcement_enabled
        ? "Enforced: Decionis's decisions take effect. Actions its policy stops do not run, and actions that need a person wait."
        : shadowOnly
          ? "Shadow only until you claim this workspace: decisions are recorded and nothing is gated."
          : "Shadow: decisions are recorded and nothing is gated.";

  return (
    <Paper variant="outlined" sx={{ p: 2 }} component="section" aria-labelledby="enforcement-title">
      <Stack spacing={1.5}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={2}
          alignItems={{ xs: "flex-start", sm: "center" }}
        >
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h6" component="h2" id="enforcement-title">
              Enforcement
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {stateLine}
            </Typography>
          </Box>
          {/* An unclaimed workspace gets no switch at all: a control that can
              never be used is not the first thing a new user should meet. */}
          {workspace && !shadowOnly && (
            <FormControlLabel
              labelPlacement="start"
              sx={{ flexShrink: 0, ml: 0 }}
              control={
                <Switch
                  checked={workspace.enforcement_enabled}
                  disabled={busy || (!workspace.enforcement_available && !workspace.enforcement_enabled)}
                  onChange={(event) =>
                    // Turning enforcement on changes what agents can do, so it is
                    // confirmed with its consequences named; turning it off is not.
                    event.target.checked ? setConfirming(true) : void toggle(false)
                  }
                />
              }
              label="Enforce decisions"
            />
          )}
        </Stack>

        {workspace?.provisional && (
          <Alert
            severity="info"
            action={
              <Button size="small" onClick={() => void claim()} disabled={busy}>
                {claiming ? "Open the browser again" : "Claim workspace"}
              </Button>
            }
          >
            {claiming
              ? "Finish claiming in your browser. This page notices on its own when you are done."
              : "This workspace is temporary: it has no owner and is lost if this extension is removed. Claim it to keep it and to turn on enforcement."}
          </Alert>
        )}

        {claiming && workspace && !workspace.provisional && (
          <Alert severity="success" onClose={() => setClaiming(false)}>
            Workspace claimed. It belongs to your Decionis account now, with every decision already
            recorded in it, and enforcement is available.
          </Alert>
        )}

        {workspace?.enforcement_reverted && (
          <Alert severity="warning">
            Enforcement was turned off because this workspace used its {limit} free governed
            decisions. Decisions are still being recorded, but nothing is being gated.
          </Alert>
        )}

        {metered && workspace && (workspace.warn || workspace.at_cap) && (
          <Alert
            severity={workspace.at_cap ? "warning" : "info"}
            action={
              <Button
                size="small"
                variant={workspace.at_cap ? "contained" : "text"}
                onClick={() => props.backend.openExternal(workspace.subscribe_url)}
              >
                Subscribe
              </Button>
            }
          >
            {workspace.at_cap
              ? `This workspace has used all ${limit} free governed decisions.`
              : `${used} of ${limit} free governed decisions used.`}
          </Alert>
        )}

        {metered && workspace && (
          <Box>
            <LinearProgress
              variant="determinate"
              aria-label="Free governed decisions used"
              value={Math.min(100, (used / (limit || 1)) * 100)}
              color={workspace.at_cap ? "warning" : "primary"}
            />
            <Typography variant="caption" color="text.secondary">
              {used} of {limit} free governed decisions used
            </Typography>
          </Box>
        )}

        {error && <Alert severity="error">{error}</Alert>}

        {!workspace?.enforcement_enabled && (
          <ShadowReadiness
            report={props.readiness.report}
            error={props.readiness.error}
            provisional={shadowOnly}
          />
        )}
      </Stack>

      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        aria-labelledby="enforcement-confirm-title"
      >
        <DialogTitle id="enforcement-confirm-title">Turn on enforcement?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Decionis&apos;s decisions start to take effect in this workspace. Actions its policy
            stops will not run, and actions that need a person will wait until someone approves
            them. Agents that send their actions through Decionis are stopped or held to match.
          </DialogContentText>
          {notReady.length > 0 && (
            <Box sx={{ mt: 1.5 }}>
              <DialogContentText>
                Decionis does not read{" "}
                {notReady.length === 1 ? "this kind of action" : `these ${notReady.length} kinds of action`} as
                ready yet:
              </DialogContentText>
              <Box component="ul" sx={{ mt: 0.5, mb: 0, pl: 3 }}>
                {notReady.map((path) => (
                  <Typography component="li" variant="body2" key={path.path_key}>
                    {path.decision_type}: {recommendationWords(path.recommendation).words.toLowerCase()} (
                    {formatSummaryRate(path.non_allow_rate)} of {path.total.toLocaleString()} would not
                    run)
                  </Typography>
                ))}
              </Box>
            </Box>
          )}
          <DialogContentText sx={{ mt: 1.5 }}>
            You can turn enforcement off here at any time. Decisions keep being recorded either
            way.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirming(false)} autoFocus>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={() => {
              setConfirming(false);
              void toggle(true);
            }}
          >
            Turn on enforcement
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
