import { errorWords } from "./services/ErrorWords";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ConnectionSettings } from "./features/connection/ConnectionSettings";
import { HELP_URL, StatusHeader } from "./features/connection/StatusHeader";
import { DecisionFeed } from "./features/decisions/DecisionFeed";
import { SummaryStrip } from "./features/decisions/SummaryStrip";
import { DossierInspector } from "./features/dossiers/DossierInspector";
import { EnforcementControl } from "./features/connection/EnforcementControl";
import { WorkspaceContact } from "./features/onboarding/WorkspaceContact";
import { ApprovalsPanel } from "./features/decisions/ApprovalsPanel";
import { DemoPolicyPack } from "./features/demo/DemoPolicyPack";
import { FirstRunGuide } from "./features/onboarding/FirstRunGuide";
import type { ReportMode } from "./protocol/VerdictLabels";
import {
  BackendClient,
  BackendError,
  type DaemonStatus,
  type DecisionsPayload,
  type UpdateInfo,
  type PendingApproval,
  type ShadowReportPayload,
  type WorkspaceState,
} from "./services/BackendClient";
import { interpretAutoConnect, type AutoConnectOutcome } from "./services/AutoConnect";
import { connectionPhase, type SetupState } from "./services/ConnectionPhase";
import { shortTime } from "./services/TimeWords";
import {
  dismissUpdateVersion,
  readDismissedVersion,
  shouldShowUpdateBanner,
} from "./services/UpdateBanner";

const POLL_INTERVAL_MS = 10_000;

export function App() {
  const backend = useMemo(() => new BackendClient(), []);
  const [status, setStatus] = useState<DaemonStatus | null>(null);
  const [statusChecked, setStatusChecked] = useState(false);
  const [reachable, setReachable] = useState(false);
  const [setup, setSetup] = useState<SetupState>("idle");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [decisions, setDecisions] = useState<DecisionsPayload | null>(null);
  const [mode, setMode] = useState<ReportMode>("ENFORCEMENT");
  const [feedError, setFeedError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inspectedDossierId, setInspectedDossierId] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [workspaceFailed, setWorkspaceFailed] = useState(false);
  const [approvals, setApprovals] = useState<PendingApproval[] | null>(null);
  const [approvalsError, setApprovalsError] = useState<string | null>(null);
  const [shadowReport, setShadowReport] = useState<ShadowReportPayload | null>(null);
  const [shadowReportError, setShadowReportError] = useState<string | null>(null);
  const [dismissedUpdate, setDismissedUpdate] = useState<string | null>(() => readDismissedVersion());
  const [autoConnectOutcome, setAutoConnectOutcome] = useState<AutoConnectOutcome | null>(null);
  const pollRef = useRef<number | null>(null);
  const autoSignupTried = useRef(false);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await backend.status());
      setReachable(true);
    } catch {
      // Keep the last status: a backend that stops answering is shown as
      // unreachable, never as a workspace that was disconnected.
      setReachable(false);
    } finally {
      setStatusChecked(true);
    }
  }, [backend]);

  const loadApprovals = useCallback(() => {
    backend
      .approvals()
      .then((payload) => {
        setApprovals(payload.approvals ?? []);
        setApprovalsError(null);
      })
      .catch((raw) => {
        // Never fall back to an empty list: an unreadable queue must not
        // look like an empty one.
        setApprovals(null);
        setApprovalsError(errorWords(raw));
      });
  }, [backend]);

  const refreshDecisions = useCallback(async () => {
    try {
      const payload = await backend.decisions(mode, 100);
      setDecisions(payload);
      setFeedError(null);
      setLastUpdated(new Date());
    } catch (raw) {
      // A failed refresh keeps the list already on screen and says it is
      // stale; only a list that never loaded is replaced by the error.
      if (raw instanceof BackendError && raw.code === "not_connected") {
        setFeedError(null); // the disconnected state renders instead
      } else {
        setFeedError(errorWords(raw));
      }
    }
  }, [backend, mode]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  // New interactive installs submit a contact with the mint. Known installs
  // reconnect automatically using their original installation ID.
  const runSetup = useCallback(async (email?: string): Promise<boolean> => {
    autoSignupTried.current = true;
    setSetup("running");
    try {
      const next = await backend.connectAuto(undefined, email);
      setStatus(next);
      setSetup("idle");
      const outcome = interpretAutoConnect(next);
      if (outcome.kind !== "fresh") setAutoConnectOutcome(outcome);
      return true;
    } catch {
      setSetup("failed");
      return false;
    }
  }, [backend]);

  useEffect(() => {
    if (status === null || status.connected || status.request_creation_contact || autoSignupTried.current) return;
    void runSetup();
  }, [status, runSetup]);

  useEffect(() => {
    backend
      .update()
      .then(setUpdateInfo)
      .catch(() => setUpdateInfo(null)); // no banner when the daemon can't say
  }, [backend]);

  useEffect(() => {
    if (!status?.connected) {
      setWorkspace(null);
      return;
    }
    backend
      .workspace()
      .then((next) => {
        setWorkspace(next);
        setWorkspaceFailed(false);
      })
      .catch(() => {
        setWorkspace(null);
        setWorkspaceFailed(true);
      });

    loadApprovals();
  }, [status?.connected, backend, decisions, loadApprovals]);

  // The shadow report is the evidence for turning enforcement on, so it is
  // wanted while the workspace is not enforcing, whichever view the feed
  // shows. It changes only when shadow traffic does, so it is read when the
  // shadow count moves; in another view the last reading stays.
  const readinessWanted = Boolean(status?.connected) && workspace?.enforcement_enabled !== true;
  const shadowCount = mode === "SHADOW" ? decisions?.response.summary.total_evaluations : undefined;
  useEffect(() => {
    if (!readinessWanted || shadowCount === 0) {
      setShadowReport(null);
      setShadowReportError(null);
      return;
    }
    if (shadowCount === undefined) return;
    backend
      .shadowReport()
      .then((report) => {
        setShadowReport(report);
        setShadowReportError(null);
      })
      .catch((raw) => {
        setShadowReport(null);
        setShadowReportError(errorWords(raw));
      });
  }, [backend, readinessWanted, shadowCount]);

  // Follow the workspace's enforcement state into the report-mode selector
  // only when that state actually flips (or first loads). Keying on the
  // boolean — not the workspace object — keeps the 10-second poll from
  // stamping over a mode the user picked by hand.
  const enforcementEnabled = workspace?.enforcement_enabled;
  useEffect(() => {
    if (enforcementEnabled === undefined) return;
    setMode(enforcementEnabled ? "ENFORCEMENT" : "SHADOW");
  }, [enforcementEnabled]);

  // A list from another mode must never be shown under this one.
  useEffect(() => {
    setDecisions(null);
    setFeedError(null);
  }, [mode]);

  useEffect(() => {
    if (!status?.connected) {
      setDecisions(null);
      return;
    }
    void refreshDecisions();
    pollRef.current = window.setInterval(() => void refreshDecisions(), POLL_INTERVAL_MS);
    return () => {
      if (pollRef.current !== null) window.clearInterval(pollRef.current);
    };
  }, [status?.connected, refreshDecisions]);

  const phase = connectionPhase({
    checked: statusChecked,
    reachable,
    connected: Boolean(status?.connected),
    setup,
  });
  const connected = phase === "connected";
  // First run: the shadow feed is empty. Shadow is where every workspace
  // starts and where the policy pack writes, so an empty enforcement feed in a
  // workspace that has shadow history is not a first run.
  const firstRun =
    connected && mode === "SHADOW" && decisions !== null && decisions.response.reports.length === 0;

  // Reads are failing while the connection itself stands: say so in the
  // header rather than showing a plain "Connected".
  const syncing =
    !(feedError !== null && decisions === null) && approvalsError === null;

  const policyPack = connected && (
    <DemoPolicyPack
      backend={backend}
      expanded={firstRun}
      onCompleted={async () => {
        setMode("SHADOW");
        const [nextWorkspace, nextApprovals, nextDecisions] = await Promise.all([
          backend.workspace(),
          backend.approvals(),
          backend.decisions("SHADOW", 100),
        ]);
        setWorkspace(nextWorkspace);
        setApprovals(nextApprovals.approvals ?? []);
        setApprovalsError(null);
        setDecisions(nextDecisions);
        setFeedError(null);
        setLastUpdated(new Date());
      }}
    />
  );

  return (
    <Box sx={{ p: 3, maxWidth: 1200, mx: "auto" }}>
      <Stack spacing={2}>
        <StatusHeader
          status={status}
          phase={phase}
          syncing={syncing}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenHelp={() => backend.openExternal(HELP_URL)}
          onRefresh={() => {
            void refreshStatus();
            if (status?.connected) void refreshDecisions();
          }}
        />

        {shouldShowUpdateBanner(updateInfo, dismissedUpdate) && (
          <Alert
            severity="info"
            onClose={() => {
              dismissUpdateVersion(updateInfo!.latest_version!);
              setDismissedUpdate(updateInfo!.latest_version!);
            }}
          >
            Version {updateInfo!.latest_version} is available (you have {updateInfo!.current_version}).
            Update with <code>docker extension update decionis/desktop-extension:{updateInfo!.latest_version}</code>.
          </Alert>
        )}

        {phase === "unreachable" && (
          <Alert
            severity="error"
            action={
              <Button size="small" color="inherit" onClick={() => void refreshStatus()}>
                Try again
              </Button>
            }
          >
            The extension&apos;s backend is not responding, so nothing here is current. If trying
            again does not help, restart Docker Desktop.
          </Alert>
        )}

        {status?.request_creation_contact && !status.connected && reachable && (
          <WorkspaceContact mode="create" baseUrl="https://api.decionis.com" onSave={runSetup} />
        )}

        {phase === "not_connected" && setup === "failed" && !status?.request_creation_contact && (
          <Alert
            severity="warning"
            action={
              <Stack direction="row" spacing={1}>
                <Button size="small" color="inherit" onClick={() => void runSetup()}>
                  Try again
                </Button>
                <Button size="small" color="inherit" onClick={() => setSettingsOpen(true)}>
                  Connect another way
                </Button>
              </Stack>
            }
          >
            Your workspace could not be set up. Decionis may be unreachable from this machine.
          </Alert>
        )}

        {connected && status?.last_error && (
          <Alert severity="warning">
            The last sync with Decionis failed: {status.last_error}
          </Alert>
        )}

        {autoConnectOutcome?.kind === "reconnected" && (
          <Alert severity="success" onClose={() => setAutoConnectOutcome(null)}>
            {autoConnectOutcome.notice} Its decisions are all still there.
          </Alert>
        )}

        {autoConnectOutcome?.kind === "claimed" && !status?.connected && (
          <Alert
            severity="info"
            action={
              <Stack direction="row" spacing={1}>
                <Button size="small" variant="contained" onClick={() => setSettingsOpen(true)}>
                  Sign in
                </Button>
                {autoConnectOutcome.signInUrl && (
                  <Button
                    size="small"
                    onClick={() => backend.openExternal(autoConnectOutcome.signInUrl!)}
                  >
                    Open sign-in page
                  </Button>
                )}
              </Stack>
            }
          >
            This workspace belongs to an account — sign in to reconnect it.
          </Alert>
        )}

        {connected && decisions && feedError && (
          <Alert severity="warning">
            Decisions could not be refreshed
            {lastUpdated ? `, so this list is from ${shortTime(lastUpdated)}` : ""}.{" "}
            {feedError}
          </Alert>
        )}

        {/* What is waiting on a person leads: it is the only part of the page
            with a deadline. A workspace with no decisions yet has nothing to
            wait on, so its queue stays out of the way of the first run. */}
        {connected && !firstRun && (approvals !== null || approvalsError) && (
          <ApprovalsPanel
            approvals={approvals}
            error={approvalsError}
            onInspect={setInspectedDossierId}
            onOpenExternal={(url) => backend.openExternal(url)}
            onRetry={loadApprovals}
          />
        )}

        {connected && workspace?.provisional && workspace.followup_contact_provided !== undefined && (
          <WorkspaceContact key={status?.org_id} mode="save" baseUrl={status?.base_url} provided={workspace.followup_contact_provided}
            onSave={async (email) => (await backend.saveWorkspaceContact(email)).provided} />
        )}

        {connected && (workspace !== null || workspaceFailed) && (
          <EnforcementControl
            backend={backend}
            workspace={workspace}
            readiness={{
              // One signal for both: a first run has no readiness to report.
              report: firstRun ? null : shadowReport,
              error: firstRun ? null : shadowReportError,
            }}
            onChanged={setWorkspace}
          />
        )}

        {firstRun && policyPack}

        {phase === "setting_up" && (
          <Card variant="outlined" sx={{ p: 4 }} aria-busy="true">
            <Typography variant="h6" component="h2" align="center" gutterBottom>
              Setting up your workspace
            </Typography>
            <Typography variant="body2" color="text.secondary" align="center" sx={{ mb: 2 }}>
              The extension is creating a Decionis workspace for this machine. It takes a few
              seconds and needs no account.
            </Typography>
            <LinearProgress />
          </Card>
        )}

        {(phase === "connected" || phase === "not_connected") && (
          <DecisionFeed
            connected={connected}
            decisions={decisions}
            loading={connected && decisions === null && feedError === null}
            error={feedError}
            lastUpdated={lastUpdated}
            onRetry={() => void refreshDecisions()}
            emptyGuide={
              firstRun ? <FirstRunGuide onOpenExternal={(url) => backend.openExternal(url)} /> : undefined
            }
            summary={
              decisions && decisions.response.reports.length > 0 ? (
                <SummaryStrip summary={decisions.response.summary} mode={mode} />
              ) : undefined
            }
            mode={mode}
            onModeChange={setMode}
            onInspect={setInspectedDossierId}
            onConnect={() => setSettingsOpen(true)}
          />
        )}

        {!firstRun && policyPack}
      </Stack>

      <ConnectionSettings
        open={settingsOpen}
        backend={backend}
        status={status}
        provisional={Boolean(workspace?.provisional)}
        onClose={() => setSettingsOpen(false)}
        onChanged={(next) => {
          setStatus(next);
          setFeedError(null);
        }}
      />

      <DossierInspector
        backend={backend}
        dossierId={inspectedDossierId}
        onClose={() => setInspectedDossierId(null)}
      />
    </Box>
  );
}
