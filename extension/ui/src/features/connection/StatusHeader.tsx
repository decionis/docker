import { HelpOutline as HelpIcon } from "@mui/icons-material";
import { Refresh as RefreshIcon } from "@mui/icons-material";
import { Settings as SettingsIcon } from "@mui/icons-material";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";

import type { DaemonStatus } from "../../services/BackendClient";
import type { ConnectionPhase } from "../../services/ConnectionPhase";

/** The extension's own guide: first run, shadow and enforcement, troubleshooting. */
export const HELP_URL = "https://github.com/decionis/docker/blob/master/extension/overview.md";

const PHASE_CHIPS: Record<
  Exclude<ConnectionPhase, "connected">,
  { label: string; color: "default" | "error" | "info" }
> = {
  checking: { label: "Checking…", color: "default" },
  unreachable: { label: "Backend not responding", color: "error" },
  setting_up: { label: "Setting up…", color: "info" },
  not_connected: { label: "Not connected", color: "default" },
};

export function StatusHeader(props: {
  status: DaemonStatus | null;
  phase: ConnectionPhase;
  /** False when the workspace is connected but its reads are failing. */
  syncing: boolean;
  onOpenSettings: () => void;
  onRefresh: () => void;
  onOpenHelp: () => void;
}) {
  const { status, phase } = props;

  return (
    <Stack direction="row" alignItems="center" spacing={2}>
      <Box sx={{ flex: 1 }}>
        <Typography variant="h3" component="h1">
          Decionis
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Decides what your AI agents may do before they act, and keeps a signed record of each decision.
        </Typography>
      </Box>
      <Box role="status" aria-live="polite">
        {phase === "connected" ? (
          <Tooltip title={`Workspace ${status?.org_id ?? ""} · ${status?.base_url ?? ""}`}>
            <Chip
              color={props.syncing ? "success" : "warning"}
              label={props.syncing ? "Connected" : "Connected, not syncing"}
              size="small"
            />
          </Tooltip>
        ) : (
          <Chip label={PHASE_CHIPS[phase].label} color={PHASE_CHIPS[phase].color} size="small" />
        )}
      </Box>
      <Tooltip title="Help: first run, shadow and enforcement, troubleshooting">
        <IconButton onClick={props.onOpenHelp} size="small" aria-label="Help">
          <HelpIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title="Refresh">
        <IconButton onClick={props.onRefresh} size="small" aria-label="Refresh">
          <RefreshIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Button variant="outlined" size="small" startIcon={<SettingsIcon />} onClick={props.onOpenSettings}>
        Settings
      </Button>
    </Stack>
  );
}
