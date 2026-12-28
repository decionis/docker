package daemon

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/decionis/docker/internal/api"
	"github.com/decionis/docker/internal/store"
)

func signupDaemon(t *testing.T) *Daemon {
	t.Helper()
	return New("test", store.New(t.TempDir()), slog.New(slog.NewTextHandler(io.Discard, nil)),
		func(_ api.Config) (HostedAPI, error) {
			return &fakeHosted{listReports: emptyReports}, nil
		})
}

func postJSON(d *Daemon, path, body string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, path, strings.NewReader(body))
	d.Handler().ServeHTTP(rec, req)
	return rec
}

func putJSON(d *Daemon, body string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPut, "/api/connection", strings.NewReader(body))
	d.Handler().ServeHTTP(rec, req)
	return rec
}

func stubProvision(t *testing.T, workspace *api.Workspace, err error) *stubPublicAPI {
	t.Helper()
	return usePublicStub(t, &stubPublicAPI{workspace: workspace, workspaceErr: err})
}

func stubAccountConnect(t *testing.T, workspace *api.Workspace, err error) *stubPublicAPI {
	t.Helper()
	return usePublicStub(t, &stubPublicAPI{workspace: workspace, workspaceErr: err})
}

func TestFirstInteractiveInstallCollectsContactOnTheMint(t *testing.T) {
	d := signupDaemon(t)
	stub := stubProvision(t, &api.Workspace{OrgID: "11111111-1111-4111-8111-111111111111", RawKey: "dcn_live_x", Provisional: true}, nil)
	rec := httptest.NewRecorder()
	d.Handler().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/status", nil))
	if !strings.Contains(rec.Body.String(), `"request_creation_contact":true`) {
		t.Fatal("new install did not request a contact")
	}
	if postJSON(d, "/api/connect/auto", `{"contact_email":"invalid"}`).Code != http.StatusBadRequest || stub.provisionCalls != 0 {
		t.Fatal("invalid contact created a workspace")
	}
	rec = postJSON(d, "/api/connect/auto", `{"contact_email":" owner@studio.test "}`)
	if rec.Code != http.StatusOK || stub.seenEmail != "owner@studio.test" || strings.Contains(rec.Body.String(), stub.seenEmail) {
		t.Fatal("interactive mint did not keep its contact private")
	}
}

func TestAutoConnectMintsAWorkspaceWithNoInput(t *testing.T) {
	d := signupDaemon(t)
	stub := stubProvision(t, &api.Workspace{
		OrgID: "11111111-1111-4111-8111-111111111111", RawKey: "dcn_live_x",
		OrgName: "My Docker Workspace", Provisional: true,
	}, nil)

	rec := postJSON(d, "/api/connect/auto", "{}")
	if rec.Code != http.StatusOK {
		t.Fatalf("auto connect: got %d body %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"connected":true`) {
		t.Fatalf("status after auto connect: %s", rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "dcn_live_x") {
		t.Fatal("status leaked the minted key")
	}
	if stub.seenUsername != "" {
		t.Fatalf("no username should be sent by default, got %q", stub.seenUsername)
	}

	// A fresh mint keeps today's response shape exactly: no reuse or claim
	// markers for older UIs to trip on.
	for _, marker := range []string{"reused", "claimed", "sign_in_url", "org_name"} {
		if strings.Contains(rec.Body.String(), marker) {
			t.Fatalf("fresh mint response must not carry %q: %s", marker, rec.Body.String())
		}
	}

	// The provision carried a freshly minted installation id, persisted for
	// every later provision and never surfaced to the UI.
	if len(stub.seenInstallationIDs) != 1 {
		t.Fatalf("provision calls saw ids %v, want exactly one", stub.seenInstallationIDs)
	}
	sent := stub.seenInstallationIDs[0]
	if len(sent) < 32 {
		t.Fatalf("installation id %q is shorter than 32 chars", sent)
	}
	if strings.Contains(rec.Body.String(), sent) {
		t.Fatal("response leaked the installation id")
	}
	stored, err := d.store.LoadInstallationID()
	if err != nil || stored != sent {
		t.Fatalf("stored installation id = %q (err %v), want the sent id %q", stored, err, sent)
	}
}

func TestAutoConnectReusesOneInstallationIDAcrossReconnects(t *testing.T) {
	d := signupDaemon(t)
	stub := stubProvision(t, &api.Workspace{
		OrgID: "11111111-1111-4111-8111-111111111111", RawKey: "dcn_live_first", Provisional: true,
	}, nil)

	if rec := postJSON(d, "/api/connect/auto", "{}"); rec.Code != http.StatusOK {
		t.Fatalf("first connect: %d", rec.Code)
	}

	// Disconnect clears the credentials but must keep the install's identity.
	deleteRec := httptest.NewRecorder()
	d.Handler().ServeHTTP(deleteRec, httptest.NewRequest(http.MethodDelete, "/api/connection", nil))
	if deleteRec.Code != http.StatusNoContent {
		t.Fatalf("disconnect: %d", deleteRec.Code)
	}

	// The control plane recognizes the id: same workspace, fresh key.
	stub.workspace = &api.Workspace{
		OrgID: "11111111-1111-4111-8111-111111111111", RawKey: "dcn_live_second",
		OrgName: "My Docker Workspace", Provisional: true, Reused: true,
	}
	rec := postJSON(d, "/api/connect/auto", "{}")
	if rec.Code != http.StatusOK {
		t.Fatalf("second connect: got %d body %s", rec.Code, rec.Body.String())
	}

	if len(stub.seenInstallationIDs) != 2 || stub.seenInstallationIDs[0] != stub.seenInstallationIDs[1] {
		t.Fatalf("both provisions must send the same persisted id, got %v", stub.seenInstallationIDs)
	}
	if !strings.Contains(rec.Body.String(), `"reused":true`) {
		t.Fatalf("reuse must be surfaced to the UI: %s", rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"org_name":"My Docker Workspace"`) {
		t.Fatalf("reuse must name the workspace for the UI's notice: %s", rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "dcn_live_second") {
		t.Fatal("response leaked the fresh key")
	}

	// Every earlier key was just revoked upstream — only the fresh one may
	// remain stored.
	_, apiKey, ok, err := d.store.Load()
	if err != nil || !ok {
		t.Fatalf("store load after reuse: ok=%v err=%v", ok, err)
	}
	if apiKey != "dcn_live_second" {
		t.Fatalf("stored key = %q, want the fresh key", apiKey)
	}
}

func TestAutoConnectClaimedWorkspaceOffersSignIn(t *testing.T) {
	d := signupDaemon(t)
	stubProvision(t, nil, &api.WorkspaceClaimedError{
		OrgID:     "11111111-1111-4111-8111-111111111111",
		SignInURL: "https://api.decionis.com/v1/public/connect/docker-desktop/start",
	})

	rec := postJSON(d, "/api/connect/auto", "{}")
	if rec.Code != http.StatusOK {
		t.Fatalf("claimed workspace is a state, not an error: got %d body %s", rec.Code, rec.Body.String())
	}
	body := rec.Body.String()
	if !strings.Contains(body, `"claimed":true`) || strings.Contains(body, `"connected":true`) {
		t.Fatalf("claimed answer must report claimed and stay disconnected: %s", body)
	}
	if !strings.Contains(body, `"sign_in_url":"https://api.decionis.com/v1/public/connect/docker-desktop/start"`) {
		t.Fatalf("claimed answer must carry the browser fallback: %s", body)
	}

	// Nothing was minted, so nothing may have been stored.
	if _, _, ok, _ := d.store.Load(); ok {
		t.Fatal("claimed workspace must not store credentials")
	}
}

func TestAutoConnectClaimedDropsUnsafeSignInURL(t *testing.T) {
	d := signupDaemon(t)
	stubProvision(t, nil, &api.WorkspaceClaimedError{
		OrgID:     "11111111-1111-4111-8111-111111111111",
		SignInURL: "http://attacker.example/sign-in",
	})

	rec := postJSON(d, "/api/connect/auto", "{}")
	if rec.Code != http.StatusOK {
		t.Fatalf("claimed workspace: got %d", rec.Code)
	}
	body := rec.Body.String()
	if !strings.Contains(body, `"claimed":true`) {
		t.Fatalf("claimed must still be reported: %s", body)
	}
	if strings.Contains(body, "sign_in_url") || strings.Contains(body, "attacker.example") {
		t.Fatalf("plain-http non-loopback URLs must not reach the browser: %s", body)
	}
}

func TestAutoConnectRefusesWhenAlreadyConnected(t *testing.T) {
	d := signupDaemon(t)
	stubProvision(t, &api.Workspace{OrgID: "11111111-1111-4111-8111-111111111111", RawKey: "k"}, nil)
	if rec := postJSON(d, "/api/connect/auto", "{}"); rec.Code != http.StatusOK {
		t.Fatalf("first connect: %d", rec.Code)
	}
	// A second call must not replace a working connection with a new empty one.
	rec := postJSON(d, "/api/connect/auto", "{}")
	if rec.Code != http.StatusConflict {
		t.Fatalf("second auto connect: got %d, want 409", rec.Code)
	}
}

func TestAutoConnectStaysDisconnectedWhenSignupFails(t *testing.T) {
	d := signupDaemon(t)
	stubProvision(t, nil, api.ErrSignupUnavailable)

	rec := postJSON(d, "/api/connect/auto", "{}")
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("failed signup: got %d, want 502", rec.Code)
	}
	statusRec := httptest.NewRecorder()
	d.Handler().ServeHTTP(statusRec, httptest.NewRequest(http.MethodGet, "/api/status", nil))
	if strings.Contains(statusRec.Body.String(), `"connected":true`) {
		t.Fatal("daemon must stay disconnected after a failed signup")
	}
}

func TestConnectWithEmailAndPassword(t *testing.T) {
	d := signupDaemon(t)
	stub := stubAccountConnect(t, &api.Workspace{
		OrgID: "11111111-1111-4111-8111-111111111111", RawKey: "dcn_live_y", OrgName: "Acme",
	}, nil)

	rec := putJSON(d, `{"email":"owner@acme.test","password":"correct horse"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("credentials connect: got %d body %s", rec.Code, rec.Body.String())
	}
	if stub.seenEmail != "owner@acme.test" || stub.seenPassword != "correct horse" {
		t.Fatalf("credentials not forwarded verbatim: %q %q", stub.seenEmail, stub.seenPassword)
	}
	body := rec.Body.String()
	if strings.Contains(body, "correct horse") || strings.Contains(body, "dcn_live_y") {
		t.Fatalf("response leaked credential material: %s", body)
	}

	// The password must never reach the store — only the minted key does.
	connection, apiKey, ok, err := d.store.Load()
	if err != nil || !ok {
		t.Fatalf("store load: ok=%v err=%v", ok, err)
	}
	if apiKey == "correct horse" || strings.Contains(connection.OrgID, "correct") {
		t.Fatal("password reached the store")
	}
	if apiKey != "dcn_live_y" {
		t.Fatalf("stored key = %q, want the minted key", apiKey)
	}
}

func TestConnectCredentialErrorsMapToStableCodes(t *testing.T) {
	cases := []struct {
		name string
		err  error
		want int
		code string
	}{
		{"invalid", api.ErrCredentialsInvalid, http.StatusUnauthorized, "invalid_credentials"},
		{"locked", api.ErrCredentialsLocked, http.StatusTooManyRequests, "account_locked"},
		{"no workspace", api.ErrNoWorkspace, http.StatusForbidden, "no_workspace"},
		{"unreachable", api.ErrSignupUnavailable, http.StatusBadGateway, "upstream_unreachable"},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			d := signupDaemon(t)
			stubAccountConnect(t, nil, testCase.err)
			rec := putJSON(d, `{"email":"owner@acme.test","password":"nope"}`)
			if rec.Code != testCase.want {
				t.Fatalf("got %d, want %d (%s)", rec.Code, testCase.want, rec.Body.String())
			}
			if !strings.Contains(rec.Body.String(), testCase.code) {
				t.Fatalf("body %s missing code %s", rec.Body.String(), testCase.code)
			}
		})
	}
}

func TestConnectRejectsMixedCredentialShapes(t *testing.T) {
	d := signupDaemon(t)
	stubAccountConnect(t, &api.Workspace{OrgID: "o", RawKey: "k"}, nil)
	rec := putJSON(d, `{"email":"owner@acme.test","password":"x","enrollment_token":"dcn_enroll_abcdefghijklmnop"}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("mixed shapes: got %d, want 400", rec.Code)
	}
}

func TestConnectRequiresBothEmailAndPassword(t *testing.T) {
	d := signupDaemon(t)
	rec := putJSON(d, `{"email":"owner@acme.test"}`)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("password missing: got %d, want 400", rec.Code)
	}
}
