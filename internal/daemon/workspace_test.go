package daemon

import (
	"bytes"
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/decionis/docker/internal/api"
	"github.com/decionis/docker/internal/store"
)

// fakeWorkspace is a hosted API that can also read and change the
// workspace's enforcement state.
type fakeWorkspace struct {
	*fakeHosted
	state        api.WorkspaceState
	setCalls     int
	lastSetValue bool
}

func (f *fakeWorkspace) GetWorkspaceState(context.Context) (*api.WorkspaceState, error) {
	state := f.state
	return &state, nil
}

func (f *fakeWorkspace) SetEnforcement(_ context.Context, enabled bool) (*api.WorkspaceState, error) {
	f.setCalls++
	f.lastSetValue = enabled
	f.state.EnforcementEnabled = enabled
	state := f.state
	return &state, nil
}

func (f *fakeWorkspace) StartClaim(context.Context) (*api.ClaimStart, error) {
	return &api.ClaimStart{}, nil
}

func (f *fakeWorkspace) ListPendingApprovals(context.Context, int) ([]api.PendingApproval, error) {
	return nil, nil
}

func newWorkspaceRig(t *testing.T, fake *fakeWorkspace) *testRig {
	t.Helper()
	logs := &bytes.Buffer{}
	st := store.New(filepath.Join(t.TempDir(), "data"))
	d := New("test", st, slog.New(slog.NewTextHandler(logs, nil)), func(config api.Config) (HostedAPI, error) {
		if _, err := api.NewClient(config); err != nil {
			return nil, err
		}
		return fake, nil
	})
	server := httptest.NewServer(d.Handler())
	t.Cleanup(server.Close)
	return &testRig{daemon: d, server: server, logs: logs, store: st, fake: fake.fakeHosted}
}

func allowance(n int) *int { return &n }

// An older control plane reports a provisional workspace as able to enforce,
// with a governed allowance. Decionis evaluates provisional workspaces in
// shadow only, so the daemon must not offer what the plane will not do.
func TestProvisionalWorkspaceIsReportedShadowOnly(t *testing.T) {
	fake := &fakeWorkspace{
		fakeHosted: &fakeHosted{listReports: emptyReports},
		state: api.WorkspaceState{
			EnforcementAvailable: true,
			GovernedLimit:        allowance(25),
			Remaining:            allowance(25),
			Provisional:          true,
		},
	}
	rig := newWorkspaceRig(t, fake)
	rig.do(t, http.MethodPut, "/api/connection", connectBody())

	response, body := rig.do(t, http.MethodGet, "/api/workspace", "")
	if response.StatusCode != http.StatusOK {
		t.Fatalf("workspace read failed: %d (%v)", response.StatusCode, body)
	}
	if body["enforcement_available"] != false {
		t.Fatalf("a provisional workspace cannot enforce: %v", body)
	}
	if body["governed_limit"] != nil || body["remaining"] != nil {
		t.Fatalf("no governed allowance applies to a provisional workspace: %v", body)
	}
	if body["provisional"] != true {
		t.Fatalf("provisional must still be reported: %v", body)
	}
}

func TestEnablingEnforcementOnAProvisionalWorkspaceIsRefused(t *testing.T) {
	fake := &fakeWorkspace{
		fakeHosted: &fakeHosted{listReports: emptyReports},
		state:      api.WorkspaceState{EnforcementAvailable: true, Provisional: true},
	}
	rig := newWorkspaceRig(t, fake)
	rig.do(t, http.MethodPut, "/api/connection", connectBody())

	response, body := rig.do(t, http.MethodPut, "/api/workspace/enforcement", `{"enabled":true}`)
	errorBody, _ := body["error"].(map[string]any)
	if response.StatusCode != http.StatusConflict || errorBody["code"] != "claim_required" {
		t.Fatalf("expected 409 claim_required, got %d (%v)", response.StatusCode, body)
	}
	if fake.setCalls != 0 {
		t.Fatal("the control plane must not be asked to enforce a provisional workspace")
	}

	// Turning enforcement off is always allowed.
	response, body = rig.do(t, http.MethodPut, "/api/workspace/enforcement", `{"enabled":false}`)
	if response.StatusCode != http.StatusOK || fake.setCalls != 1 || fake.lastSetValue {
		t.Fatalf("disabling must pass through: %d (%v)", response.StatusCode, body)
	}
}

func TestClaimedWorkspaceEnforcesNormally(t *testing.T) {
	fake := &fakeWorkspace{
		fakeHosted: &fakeHosted{listReports: emptyReports},
		state:      api.WorkspaceState{EnforcementAvailable: true, GovernedLimit: allowance(25)},
	}
	rig := newWorkspaceRig(t, fake)
	rig.do(t, http.MethodPut, "/api/connection", connectBody())

	response, body := rig.do(t, http.MethodPut, "/api/workspace/enforcement", `{"enabled":true}`)
	if response.StatusCode != http.StatusOK || body["enforcement_enabled"] != true {
		t.Fatalf("a claimed workspace must enforce: %d (%v)", response.StatusCode, body)
	}
	if body["governed_limit"] == nil {
		t.Fatalf("a claimed workspace keeps its allowance: %v", body)
	}
}
