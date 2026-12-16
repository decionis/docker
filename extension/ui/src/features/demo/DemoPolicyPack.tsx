import { errorWords } from "../../services/ErrorWords";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useCallback, useEffect, useMemo, useState } from "react";

import { OutcomeChip } from "../../protocol/OutcomeChip";
import { describeOutcome } from "../../protocol/VerdictLabels";
import {
  BackendClient,
  type DemoEvaluationResult,
  type DemoScenario,
} from "../../services/BackendClient";
import { summarizeDemoResults, type DemoCounts } from "./DemoPolicyResults";

const LANES: Array<{ key: DemoScenario["lane"]; label: string }> = [
  { key: "APPROVE", label: "Benign reads" },
  { key: "REJECT", label: "Destructive actions" },
  { key: "ESCALATE", label: "High-value changes" },
];

/** Summary chips per published outcome; REVIEW appears only once it happens. */
function outcomeChipEntries(counts: DemoCounts): Array<{ outcome: string; count: number }> {
  return [
    { outcome: "APPROVE", count: counts.approve },
    { outcome: "REJECT", count: counts.reject },
    { outcome: "ESCALATE", count: counts.escalate },
    { outcome: "REVIEW", count: counts.review },
  ].filter((entry) => entry.outcome !== "REVIEW" || entry.count > 0);
}

/**
 * A bounded live test of the installed starter policy. The daemon owns every
 * action descriptor and asks for SHADOW on each, so the pack runs in any
 * workspace, claimed or not, and gates and meters nothing. This UI sends only
 * a scenario id and displays the exact returned verdict. Nothing in this
 * component executes the proposed action.
 */
export function DemoPolicyPack(props: {
  backend: BackendClient;
  onCompleted: () => void | Promise<void>;
  /**
   * Show the three lanes before a run. On a first run they show what is
   * about to be asked; once a workspace has traffic the pack is one line
   * until it runs.
   */
  expanded: boolean;
}) {
  const [scenarios, setScenarios] = useState<DemoScenario[]>([]);
  const [scenariosError, setScenariosError] = useState<string | null>(null);
  const [results, setResults] = useState<DemoEvaluationResult[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadScenarios = useCallback(() => {
    props.backend
      .demoScenarios()
      .then((payload) => {
        setScenarios(payload.scenarios);
        setScenariosError(null);
      })
      .catch((raw) => {
        setScenarios([]);
        setScenariosError(errorWords(raw));
      });
  }, [props.backend]);

  useEffect(loadScenarios, [loadScenarios]);
  const showLanes = scenarios.length > 0 && (props.expanded || running || results.length > 0);

  const byID = useMemo(() => new Map(results.map((result) => [result.scenario_id, result])), [results]);
  const counts = summarizeDemoResults(results);

  const run = async () => {
    if (running || scenarios.length === 0) return;
    setRunning(true);
    setResults([]);
    setError(null);
    try {
      const completed: DemoEvaluationResult[] = [];
      for (const scenario of scenarios) {
        const result = await props.backend.evaluateDemoScenario(scenario.id);
        completed.push(result);
        setResults([...completed]);
      }
      await props.onCompleted();
    } catch (raw) {
      setError(
        errorWords(raw),
      );
    } finally {
      setRunning(false);
    }
  };

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          justifyContent="space-between"
          alignItems={{ xs: "flex-start", sm: "center" }}
          spacing={2}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h6" component="h2">
              Try the Docker policy pack
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Runs {scenarios.length || "ten"} policy checks on fixed Docker actions, in shadow:
              your workspace&apos;s policy decides each one and Decionis records it. Nothing is
              stopped and nothing is run.
            </Typography>
          </Box>
          {scenariosError === null && (
            <Button
              variant="contained"
              sx={{ flexShrink: 0, whiteSpace: "nowrap" }}
              onClick={() => void run()}
              disabled={running || scenarios.length === 0}
            >
              {running
                ? `Evaluating ${results.length + 1} of ${scenarios.length}`
                : scenarios.length > 0
                  ? `Run ${scenarios.length} policy checks`
                  : "Policy checks unavailable"}
            </Button>
          )}
        </Stack>

        {running && (
          <LinearProgress
            variant="determinate"
            aria-label="Policy checks decided so far"
            value={(results.length / scenarios.length) * 100}
          />
        )}

        <Stack direction="row" spacing={1}>
          {results.length > 0 && (
            <Typography
              variant="caption"
              color="text.secondary"
              role="status"
              sx={{ alignSelf: "center" }}
            >
              {results.length} of {scenarios.length} decided by Decionis
            </Typography>
          )}
        </Stack>

        {scenariosError && (
          <Alert
            severity="warning"
            action={
              <Button size="small" color="inherit" onClick={loadScenarios}>
                Try again
              </Button>
            }
          >
            The policy checks could not be loaded. {scenariosError}
          </Alert>
        )}

        {showLanes && (
        <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} alignItems="stretch">
          {LANES.map((lane) => (
            <Paper key={lane.key} variant="outlined" sx={{ p: 1.25, flex: 1, minWidth: 0 }}>
              <Typography variant="subtitle2" component="h3" sx={{ mb: 0.75 }}>
                {lane.label}
              </Typography>
              <Stack spacing={0.65}>
                {scenarios
                  .filter((scenario) => scenario.lane === lane.key)
                  .map((scenario) => {
                    const result = byID.get(scenario.id);
                    return (
                      <Stack
                        key={scenario.id}
                        direction="row"
                        spacing={0.75}
                        justifyContent="space-between"
                        alignItems="center"
                      >
                        <Typography variant="caption" title={scenario.description} sx={{ minWidth: 0 }}>
                          {scenario.label}
                        </Typography>
                        {result ? (
                          <OutcomeChip outcome={result.outcome} mode={result.mode} />
                        ) : (
                          <Chip size="small" variant="outlined" label="Not run yet" sx={{ flexShrink: 0 }} />
                        )}
                      </Stack>
                    );
                  })}
              </Stack>
            </Paper>
          ))}
        </Stack>
        )}

        {results.length === scenarios.length && results.length > 0 && (
          <Alert severity="success">
            Decionis decided all {results.length}:{" "}
            {outcomeChipEntries(counts)
              .filter((entry) => entry.count > 0)
              .map((entry) => `${entry.count} ${describeOutcome(entry.outcome, "SHADOW").words.toLowerCase()}`)
              .join(", ")}
            . They are in the shadow decisions below.
          </Alert>
        )}
        {error && <Alert severity="error">Policy checks stopped. {error}</Alert>}
      </Stack>
    </Paper>
  );
}
