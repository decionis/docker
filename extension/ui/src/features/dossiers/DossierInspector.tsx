import { Close as CloseIcon } from "@mui/icons-material";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemText from "@mui/material/ListItemText";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useEffect, useState } from "react";

import { BackendClient, type DossierPayload } from "../../services/BackendClient";
import { errorWords } from "../../services/ErrorWords";
import {
  DOSSIER_STATUS_WORDS,
  copyDossierExport,
  dossierHeadline,
  dossierStatus,
  downloadDossierExport,
  verifyCommand,
  type DossierExportFeedback,
} from "./DossierExport";

const CHECK_WORDS: Record<"pass" | "warn" | "fail", { label: string; tone: "success" | "warning" | "error" }> = {
  pass: { label: "Passed", tone: "success" },
  warn: { label: "Warning", tone: "warning" },
  fail: { label: "Failed", tone: "error" },
};

const POSTURE_WORDS: Record<string, string> = {
  reproduction_ready: "Can be re-run: every input is in the record",
  incomplete: "Some inputs are missing, so it cannot be fully re-run",
  signature_only: "Signature only: the inputs are not in the record",
};

/**
 * Verification status renders strictly from the daemon's offline Ed25519
 * result: "Verified" appears only when every check passed. A record with no
 * signature and a record that fails its checks are told apart, and neither
 * reads as verified (rules/security.rules.md Rule 0.3).
 */
export function DossierInspector(props: {
  backend: BackendClient;
  dossierId: string | null;
  onClose: () => void;
}) {
  const [payload, setPayload] = useState<DossierPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [exportFeedback, setExportFeedback] = useState<DossierExportFeedback | null>(null);

  useEffect(() => {
    if (!props.dossierId) {
      setPayload(null);
      setError(null);
      setExportFeedback(null);
      return;
    }
    let cancelled = false;
    setPayload(null);
    setLoading(true);
    setError(null);
    setExportFeedback(null);
    props.backend
      .dossier(props.dossierId)
      .then((next) => {
        if (!cancelled) setPayload(next);
      })
      .catch((raw) => {
        if (!cancelled) {
          setPayload(null);
          setError(errorWords(raw));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [props.backend, props.dossierId]);

  const verification = payload?.verification;
  const status = verification ? dossierStatus(verification) : null;

  async function handleCopy() {
    if (!payload) return;
    const feedback = await copyDossierExport(payload, async (json) => {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(json);
    });
    setExportFeedback(feedback);
  }

  function handleDownload() {
    if (!payload) return;
    const feedback = downloadDossierExport(payload, (exported) => {
      const url = URL.createObjectURL(new Blob([exported.json], { type: "application/json" }));
      const anchor = document.createElement("a");
      try {
        anchor.href = url;
        anchor.download = exported.filename;
        anchor.style.display = "none";
        document.body.appendChild(anchor);
        anchor.click();
      } finally {
        anchor.remove();
        URL.revokeObjectURL(url);
      }
    });
    setExportFeedback(feedback);
  }

  return (
    <Drawer anchor="right" open={props.dossierId !== null} onClose={props.onClose}>
      <Box
        sx={{ width: 560, maxWidth: "100vw", p: 3, boxSizing: "border-box" }}
        role="region"
        aria-labelledby="dossier-title"
      >
        <Stack direction="row" alignItems="flex-start" spacing={1} sx={{ mb: 2 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h5" component="h2" id="dossier-title">
              Signed record
            </Typography>
            <Typography variant="body2" color="text.secondary">
              The Decision Dossier: what was decided, under which policy, signed by Decionis.
            </Typography>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: "block", mt: 0.5, fontFamily: "monospace", overflowWrap: "anywhere" }}
            >
              {props.dossierId}
            </Typography>
          </Box>
          <IconButton aria-label="Close the signed record" onClick={props.onClose}>
            <CloseIcon />
          </IconButton>
        </Stack>

        {loading && (
          <Stack direction="row" spacing={1.5} alignItems="center" aria-busy="true">
            <CircularProgress size={20} />
            <Typography variant="body2" color="text.secondary">
              Fetching the record and checking its signature…
            </Typography>
          </Stack>
        )}
        {error && <Alert severity="error">{error}</Alert>}

        {verification && status && (
          <Stack spacing={2}>
            <Alert severity={DOSSIER_STATUS_WORDS[status].tone} icon={false}>
              <Typography variant="subtitle2" component="p">
                {dossierHeadline(verification)}
              </Typography>
              <Typography variant="body2">{DOSSIER_STATUS_WORDS[status].detail}</Typography>
              {verification.key_id && (
                <Typography variant="caption" sx={{ display: "block", mt: 0.5, overflowWrap: "anywhere" }}>
                  Signing key {verification.key_id}
                </Typography>
              )}
            </Alert>

            {payload && (
              <Box>
                <Typography variant="subtitle2" component="h3" gutterBottom>
                  Check it yourself
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                  Download the record, then verify it without this extension:
                </Typography>
                <Box
                  component="code"
                  sx={{
                    display: "block",
                    p: 1.25,
                    borderRadius: 1,
                    border: 1,
                    borderColor: "divider",
                    fontFamily: "monospace",
                    fontSize: 12,
                    overflowWrap: "anywhere",
                  }}
                >
                  {verifyCommand(payload)}
                </Box>
                <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                  <Button size="small" variant="outlined" onClick={handleDownload}>
                    Download JSON
                  </Button>
                  <Button size="small" variant="outlined" onClick={() => void handleCopy()}>
                    Copy JSON
                  </Button>
                </Stack>
                {exportFeedback && (
                  <Alert severity={exportFeedback.severity} aria-live="polite" sx={{ mt: 1 }}>
                    {exportFeedback.message}
                  </Alert>
                )}
              </Box>
            )}

            <Divider />
            <Typography variant="subtitle2" component="h3">
              What was checked
            </Typography>
            <List dense disablePadding>
              {verification.checks.map((check) => (
                <ListItem key={check.key} disableGutters alignItems="flex-start">
                  <Chip
                    size="small"
                    variant="outlined"
                    sx={{ mr: 1, mt: 0.5, minWidth: 72 }}
                    color={CHECK_WORDS[check.severity].tone}
                    label={CHECK_WORDS[check.severity].label}
                  />
                  <ListItemText
                    primary={check.label}
                    secondary={check.detail}
                    secondaryTypographyProps={{ sx: { overflowWrap: "anywhere" } }}
                  />
                </ListItem>
              ))}
            </List>

            {payload && (
              <>
                <Divider />
                <Typography variant="subtitle2" component="h3">
                  Can the decision be re-run?
                </Typography>
                <Typography variant="body2">
                  {POSTURE_WORDS[payload.reproducibility.posture] ?? payload.reproducibility.posture}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {payload.reproducibility.detail}
                </Typography>

                <Divider />
                <Typography variant="subtitle2" component="h3">
                  The record as signed
                </Typography>
                <Box
                  component="pre"
                  tabIndex={0}
                  aria-label="The signed record as JSON"
                  sx={{
                    fontSize: 12,
                    p: 1.5,
                    m: 0,
                    borderRadius: 1,
                    bgcolor: "action.hover",
                    overflow: "auto",
                    maxHeight: 320,
                  }}
                >
                  {JSON.stringify(payload.payload, null, 2)}
                </Box>
              </>
            )}
          </Stack>
        )}
      </Box>
    </Drawer>
  );
}
