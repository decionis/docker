import { errorWords } from "../../services/ErrorWords";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useState } from "react";

import { BackendClient, BackendError, type WorkspaceState } from "../../services/BackendClient";

/**
 * The enforcement switch and what it costs.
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
  workspace: WorkspaceState;
  onChanged: (next: WorkspaceState) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const { workspace } = props;
  const shadowOnly = workspace.provisional && !workspace.enforcement_enabled;
  const limit = workspace.governed_limit;
  const metered = limit !== null && !workspace.provisional;
  const used = workspace.governed_used;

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

  return (
    <Stack spacing={1.5}>
      <FormControlLabel
        control={
          <Checkbox
            checked={workspace.enforcement_enabled}
            disabled={
              busy ||
              shadowOnly ||
              (!workspace.enforcement_available && !workspace.enforcement_enabled)
            }
            onChange={(event) =>
              // Turning enforcement on changes what agents can do, so it is
              // confirmed with its consequences named; turning it off is not.
              event.target.checked ? setConfirming(true) : void toggle(false)
            }
          />
        }
        label={
          <Box>
            <Typography variant="body2">Enforce decisions</Typography>
            <Typography variant="caption" color="text.secondary">
              {workspace.enforcement_enabled
                ? "Decionis is gating governed actions in this workspace."
                : shadowOnly
                  ? "Shadow only until you claim this workspace: decisions are recorded and nothing is gated."
                  : "Shadow mode: decisions are recorded and nothing is gated."}
            </Typography>
          </Box>
        }
      />

      {workspace.provisional && (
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
            : "This workspace is temporary: it has no owner, runs in shadow only, and is lost if this extension is removed. Claim it to keep it and to turn on enforcement."}
        </Alert>
      )}

      {claiming && !workspace.provisional && (
        <Alert severity="success" onClose={() => setClaiming(false)}>
          Workspace claimed. It belongs to your Decionis account now, with every decision already
          recorded in it, and enforcement is available.
        </Alert>
      )}

      {workspace.enforcement_reverted && (
        <Alert severity="warning">
          Enforcement was turned off because this workspace used its {limit} free governed
          decisions. Decisions are still being recorded, but nothing is being gated.
        </Alert>
      )}

      {metered && (workspace.warn || workspace.at_cap) && (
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

      {metered && (
        <Box>
          <LinearProgress
            variant="determinate"
            value={Math.min(100, (used / (limit || 1)) * 100)}
            color={workspace.at_cap ? "warning" : "primary"}
          />
          <Typography variant="caption" color="text.secondary">
            {used} of {limit} free governed decisions · shadow evaluations are unlimited
          </Typography>
        </Box>
      )}

      {error && <Alert severity="error">{error}</Alert>}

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
    </Stack>
  );
}
