import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Divider from "@mui/material/Divider";
import LinearProgress from "@mui/material/LinearProgress";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useMemo, useState, type ReactNode } from "react";

import { OutcomeChip } from "../../protocol/OutcomeChip";
import {
  REPORT_MODES,
  describeOutcome,
  presentExecutionAction,
  presentMode,
  type ReportMode,
} from "../../protocol/VerdictLabels";
import type {
  DecisionReport,
  DecisionsPayload,
} from "../../services/BackendClient";
import { shortTime as formatShortTime } from "../../services/TimeWords";
import {
  domainOrTypeOptions,
  EMPTY_DECISION_FILTERS,
  filterDecisionReports,
  uniqueReportValues,
  type DecisionFilters,
} from "./DecisionFilters";

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

/**
 * Columns that give way on narrower windows, so the table fits Docker
 * Desktop's extension pane. Everything hidden here is in the decision
 * details. "What happens" is not a column: it restated the Decision chip.
 */
const FROM_MD = { display: { xs: "none", md: "table-cell" } } as const;
const FROM_LG = { display: { xs: "none", lg: "table-cell" } } as const;

/**
 * Details and Record stay pinned to the right edge at every width, so the
 * signed record is always in reach even when the table scrolls sideways.
 */
const STICKY_ACTIONS = {
  whiteSpace: "nowrap",
  position: "sticky",
  right: 0,
  bgcolor: "background.paper",
} as const;

/** The table's time; the details and the tooltip keep the full stamp. */
function shortTime(value: string): string {
  return formatShortTime(value) ?? displayValue(value);
}

function displayTime(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? displayValue(value) : parsed.toLocaleString();
}

function DetailField(props: { label: string; value: unknown; wide?: boolean }) {
  return (
    <Box sx={{ minWidth: 0, gridColumn: props.wide ? "1 / -1" : undefined }}>
      <Typography variant="caption" color="text.secondary">
        {props.label}
      </Typography>
      <Typography variant="body2" sx={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
        {displayValue(props.value)}
      </Typography>
    </Box>
  );
}

function DetailSection(props: { title: string; children: ReactNode }) {
  return (
    <Box component="section">
      <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
        {props.title}
      </Typography>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" },
          gap: 2,
        }}
      >
        {props.children}
      </Box>
    </Box>
  );
}

function DecisionDetails(props: {
  report: DecisionReport | null;
  onClose: () => void;
  onInspect: (dossierId: string) => void;
}) {
  const report = props.report;
  return (
    <Dialog
      open={report !== null}
      onClose={props.onClose}
      fullWidth
      maxWidth="md"
      aria-labelledby="decision-details-title"
    >
      <DialogTitle id="decision-details-title">Decision details</DialogTitle>
      {report && (
        <>
          <DialogContent dividers>
            <Stack spacing={2.5}>
              <DetailSection title="What Decionis decided">
                <Box sx={{ gridColumn: "1 / -1" }}>
                  <OutcomeChip outcome={report.outcome} mode={report.mode} size="medium" />
                </Box>
                <DetailField
                  label="What happens to the action"
                  value={presentExecutionAction(report.execution_action, report.mode)}
                />
                <DetailField
                  label="Recorded"
                  value={`${displayTime(report.created_at)} · ${presentMode(report.mode)}`}
                />
                <DetailField label="Why" value={report.reason} wide />
              </DetailSection>

              <DetailSection title="The action">
                <DetailField label="Action" value={report.decision_type} />
                <DetailField label="Area" value={report.decision_domain} />
                <DetailField label="Came from" value={report.channel} />
                <DetailField label="Amount" value={report.amount} />
              </DetailSection>

              <DetailSection title="The policy">
                <DetailField label="Policy version" value={report.policy_version} />
                <DetailField label="Rule that decided" value={report.selected_rule_id} />
                <DetailField label="Policy check" value={report.policy_guard_reason} wide />
                <DetailField
                  label="How the policy resolved"
                  value={report.policy_evaluation_resolution}
                  wide
                />
              </DetailSection>

              <DetailSection title="Record">
                <DetailField label="Returned outcome" value={report.outcome} />
                <DetailField label="Returned execution action" value={report.execution_action} />
                <DetailField label="Risk score" value={report.risk_score} />
                <DetailField label="Confidence" value={report.confidence} />
                <DetailField label="Evaluation ID" value={report.evaluation_id} />
                <DetailField label="Dossier ID" value={report.dossier_id} />
              </DetailSection>
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={props.onClose}>Close</Button>
            {report.dossier_id && (
              <Button
                variant="contained"
                onClick={() => {
                  props.onClose();
                  props.onInspect(report.dossier_id);
                }}
              >
                Open record
              </Button>
            )}
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}

export function DecisionFeed(props: {
  connected: boolean;
  decisions: DecisionsPayload | null;
  /** The first load has not answered yet. */
  loading: boolean;
  /** Why the latest load failed; null when it worked. */
  error: string | null;
  lastUpdated: Date | null;
  onRetry: () => void;
  /** Shown instead of the bare empty message when this mode has no decisions. */
  emptyGuide?: ReactNode;
  /** The counts for the view on screen, shown under the view control. */
  summary?: ReactNode;
  mode: ReportMode;
  onModeChange: (mode: ReportMode) => void;
  onInspect: (dossierId: string) => void;
  onConnect: () => void;
}) {
  const [filters, setFilters] = useState<DecisionFilters>(EMPTY_DECISION_FILTERS);
  const [selectedReport, setSelectedReport] = useState<DecisionReport | null>(null);

  const reports = props.decisions?.response.reports ?? [];
  const totalInView = props.decisions?.response.summary.total_evaluations ?? reports.length;
  const filteredReports = useMemo(() => filterDecisionReports(reports, filters), [reports, filters]);
  const outcomes = useMemo(() => uniqueReportValues(reports, (report) => report.outcome), [reports]);
  const executionActions = useMemo(
    () => uniqueReportValues(reports, (report) => report.execution_action),
    [reports],
  );
  const policyVersions = useMemo(
    () => uniqueReportValues(reports, (report) => report.policy_version),
    [reports],
  );
  const domainsAndTypes = useMemo(() => domainOrTypeOptions(reports), [reports]);
  const filtersActive = Object.values(filters).some((value) => value !== "");
  const [moreFilters, setMoreFilters] = useState(false);
  // A filter in use is never hidden behind the toggle.
  const showMoreFilters =
    moreFilters || filters.executionAction !== "" || filters.policyVersion !== "" || filters.domainOrType !== "";

  function setFilter<Key extends keyof DecisionFilters>(key: Key, value: DecisionFilters[Key]) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  if (!props.connected) {
    return (
      <Card variant="outlined" sx={{ p: 4, textAlign: "center" }}>
        <Typography variant="h6" component="h2" gutterBottom>
          Connect a Decionis workspace
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2, mx: "auto", maxWidth: "60ch" }}>
          Decisions and their signed records appear here once a workspace is connected. Sign in
          with your browser and the extension gets its own key, which never reaches this page.
        </Typography>
        <Button variant="contained" onClick={props.onConnect}>
          Connect
        </Button>
      </Card>
    );
  }

  return (
    <>
      <Card variant="outlined">
        <Stack
          direction={{ xs: "column", sm: "row" }}
          alignItems={{ xs: "stretch", sm: "center" }}
          spacing={2}
          sx={{ p: 2, pb: 1 }}
        >
          <Box sx={{ flex: 1 }}>
            <Typography variant="h6" component="h2">
              Decisions
            </Typography>
            {props.lastUpdated && (
              <Typography variant="caption" color="text.secondary" aria-live="polite">
                Updated {formatShortTime(props.lastUpdated)}
              </Typography>
            )}
          </Box>
          <TextField
            select
            size="small"
            label="Show decisions recorded in"
            value={props.mode}
            onChange={(event) => props.onModeChange(event.target.value as ReportMode)}
            sx={{ width: { xs: "100%", sm: 300 } }}
          >
            {REPORT_MODES.map((mode) => (
              <MenuItem key={mode} value={mode}>
                {presentMode(mode)}
              </MenuItem>
            ))}
          </TextField>
        </Stack>

        {props.summary && <Box sx={{ px: 2, pt: 1, pb: 2 }}>{props.summary}</Box>}

        {reports.length > 0 && (
          <Box
            sx={{
              px: 2,
              pb: 1.5,
              display: "flex",
              flexWrap: "wrap",
              gap: 1,
              alignItems: "center",
              "& > .MuiTextField-root": { flex: "1 1 170px", minWidth: 0 },
              "& > .MuiTextField-root:first-of-type": { flex: "2 1 240px" },
            }}
          >
            <TextField
              size="small"
              label="Search loaded decisions"
              placeholder="Type, reason, rule or ID"
              value={filters.search}
              onChange={(event) => setFilter("search", event.target.value)}
            />
            <TextField
              select
              size="small"
              label="Decision"
              value={filters.outcome}
              onChange={(event) => setFilter("outcome", event.target.value)}
            >
              <MenuItem value="">All decisions</MenuItem>
              {outcomes.map((outcome) => (
                <MenuItem key={outcome} value={outcome}>
                  {describeOutcome(outcome, props.mode).words}
                </MenuItem>
              ))}
            </TextField>
            <Button
              size="small"
              aria-expanded={showMoreFilters}
              aria-controls="more-decision-filters"
              onClick={() => setMoreFilters((open) => !open)}
            >
              {showMoreFilters ? "Fewer filters" : "More filters"}
            </Button>
            <Button
              size="small"
              disabled={!filtersActive}
              onClick={() => setFilters(EMPTY_DECISION_FILTERS)}
            >
              Clear filters
            </Button>
          </Box>
        )}

        {reports.length > 0 && showMoreFilters && (
          <Box
            id="more-decision-filters"
            sx={{
              px: 2,
              pb: 1.5,
              display: "flex",
              flexWrap: "wrap",
              gap: 1,
              "& > .MuiTextField-root": { flex: "1 1 170px", minWidth: 0 },
            }}
          >
            <TextField
              select
              size="small"
              label="What happens"
              value={filters.executionAction}
              onChange={(event) => setFilter("executionAction", event.target.value)}
            >
              <MenuItem value="">Anything</MenuItem>
              {executionActions.map((action) => (
                <MenuItem key={action} value={action}>
                  {presentExecutionAction(action, props.mode)}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              size="small"
              label="Policy version"
              value={filters.policyVersion}
              onChange={(event) => setFilter("policyVersion", event.target.value)}
            >
              <MenuItem value="">All policies</MenuItem>
              {policyVersions.map((version) => (
                <MenuItem key={version} value={version}>
                  {version}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              size="small"
              label="Domain or type"
              value={filters.domainOrType}
              onChange={(event) => setFilter("domainOrType", event.target.value)}
            >
              <MenuItem value="">All domains and types</MenuItem>
              {domainsAndTypes.map((option) => (
                <MenuItem key={option.value} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>
          </Box>
        )}

        {reports.length > 0 && (
          <Typography
            variant="caption"
            color="text.secondary"
            role="status"
            sx={{ display: "block", px: 2, pb: 1 }}
          >
            Showing {filteredReports.length} of the latest {reports.length} decisions
            {totalInView > reports.length ? ` (${totalInView.toLocaleString()} in this view)` : ""}.
            Search and filters cover these.
          </Typography>
        )}
        <Divider />

        {!props.decisions && props.error ? (
          <Box sx={{ p: 4, textAlign: "center" }} role="alert">
            <Typography variant="body2" gutterBottom>
              Decisions could not be loaded, so this list says nothing about what happened.
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              {props.error}
            </Typography>
            <Button variant="outlined" size="small" onClick={props.onRetry}>
              Try again
            </Button>
          </Box>
        ) : !props.decisions ? (
          <Box sx={{ p: 4 }} aria-busy="true">
            <LinearProgress sx={{ mb: 1.5 }} />
            <Typography variant="body2" color="text.secondary" align="center">
              Loading decisions…
            </Typography>
          </Box>
        ) : reports.length === 0 ? (
          (props.emptyGuide ?? (
            <Box sx={{ p: 4, textAlign: "center" }}>
              <Typography variant="body2" color="text.secondary">
                No decisions in this view yet. Try another view.
              </Typography>
            </Box>
          ))
        ) : filteredReports.length === 0 ? (
          <Box sx={{ p: 4, textAlign: "center" }}>
            <Typography variant="body2" color="text.secondary">
              No loaded decisions match these filters.
            </Typography>
          </Box>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Time</TableCell>
                  <TableCell>Action</TableCell>
                  <TableCell>Decision</TableCell>
                  <TableCell sx={FROM_LG}>Policy version</TableCell>
                  <TableCell sx={{ ...FROM_MD, width: "100%" }}>Reason</TableCell>
                  <TableCell align="right" sx={{ ...STICKY_ACTIONS, zIndex: 3 }}>
                    Actions
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredReports.map((report) => (
                  // A click anywhere on the row opens the details. Keyboard and
                  // screen-reader users reach the same view through the row's
                  // own Details button, so the row itself is not a focus stop
                  // wrapped around other buttons.
                  <TableRow
                    key={report.evaluation_id}
                    hover
                    sx={{ cursor: "pointer" }}
                    onClick={() => setSelectedReport(report)}
                  >
                    <TableCell
                      sx={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}
                      title={displayTime(report.created_at)}
                    >
                      {shortTime(report.created_at)}
                    </TableCell>
                    <TableCell>{displayValue(report.decision_type)}</TableCell>
                    <TableCell>
                      <OutcomeChip outcome={report.outcome} mode={report.mode} />
                    </TableCell>
                    <TableCell sx={{ ...FROM_LG, whiteSpace: "nowrap" }}>
                      {displayValue(report.policy_version)}
                    </TableCell>
                    {/* The reason takes whatever width is left and truncates; the full
                        text is in the tooltip and the details. */}
                    <TableCell sx={{ ...FROM_MD, maxWidth: 0 }}>
                      <Typography variant="body2" noWrap title={report.reason}>
                        {displayValue(report.reason)}
                      </Typography>
                    </TableCell>
                    <TableCell align="right" sx={STICKY_ACTIONS}>
                      <Button
                        size="small"
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedReport(report);
                        }}
                        aria-label={`Details for ${report.decision_type}`}
                      >
                        Details
                      </Button>
                      {report.dossier_id && (
                        <Button
                          size="small"
                          onClick={(event) => {
                            event.stopPropagation();
                            props.onInspect(report.dossier_id);
                          }}
                          aria-label={`Open the signed record for ${report.decision_type}`}
                        >
                          Record
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>

      <DecisionDetails
        report={selectedReport}
        onClose={() => setSelectedReport(null)}
        onInspect={props.onInspect}
      />
    </>
  );
}
