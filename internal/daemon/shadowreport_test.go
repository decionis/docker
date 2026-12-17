package daemon

import (
	"context"
	"errors"
	"net/http"
	"testing"

	"github.com/decionis/docker/internal/api"
)

type fakeReporter struct {
	*fakeWorkspace
	report *api.ShadowReport
	err    error
}

func (f *fakeReporter) GetShadowReport(context.Context, int, int) (*api.ShadowReport, error) {
	return f.report, f.err
}

func reporterRig(t *testing.T, reporter *fakeReporter) *testRig {
	t.Helper()
	rig := newWorkspaceRig(t, reporter.fakeWorkspace)
	// Swap the connected client for one that can also read the report.
	rig.do(t, http.MethodPut, "/api/connection", connectBody())
	rig.daemon.mu.Lock()
	rig.daemon.client = reporter
	rig.daemon.mu.Unlock()
	return rig
}

func TestShadowReportIsPassedThroughPathByPath(t *testing.T) {
	reporter := &fakeReporter{
		fakeWorkspace: &fakeWorkspace{fakeHosted: &fakeHosted{listReports: emptyReports}},
		report: &api.ShadowReport{
			WindowDays:        30,
			ShadowEvaluations: 120,
			Paths: []api.ShadowPath{{
				PathKey: "docker.container.list", DecisionType: "docker.container.list",
				Total: 80, WouldAllow: 80, Recommendation: "CANDIDATE_FOR_ENFORCEMENT",
			}},
		},
	}
	rig := reporterRig(t, reporter)

	response, body := rig.do(t, http.MethodGet, "/api/shadow-report", "")
	if response.StatusCode != http.StatusOK {
		t.Fatalf("shadow report failed: %d (%v)", response.StatusCode, body)
	}
	paths, _ := body["paths"].([]any)
	if len(paths) != 1 || body["shadow_evaluations"] != float64(120) {
		t.Fatalf("unexpected report: %v", body)
	}
	if paths[0].(map[string]any)["recommendation"] != "CANDIDATE_FOR_ENFORCEMENT" {
		t.Fatalf("the recommendation must pass through unchanged: %v", paths[0])
	}
}

func TestShadowReportFailureIsAnErrorNotAnEmptyReport(t *testing.T) {
	reporter := &fakeReporter{
		fakeWorkspace: &fakeWorkspace{fakeHosted: &fakeHosted{listReports: emptyReports}},
		err:           errors.New("down"),
	}
	rig := reporterRig(t, reporter)

	response, body := rig.do(t, http.MethodGet, "/api/shadow-report", "")
	if response.StatusCode != http.StatusBadGateway {
		t.Fatalf("expected 502, got %d (%v)", response.StatusCode, body)
	}
}

func TestShadowReportNeedsAConnection(t *testing.T) {
	rig := newWorkspaceRig(t, &fakeWorkspace{fakeHosted: &fakeHosted{listReports: emptyReports}})
	response, _ := rig.do(t, http.MethodGet, "/api/shadow-report", "")
	if response.StatusCode != http.StatusPreconditionRequired {
		t.Fatalf("expected 428 before connecting, got %d", response.StatusCode)
	}
}
