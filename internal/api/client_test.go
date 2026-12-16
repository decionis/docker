package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestNewClientEnforcesHTTPS(t *testing.T) {
	_, err := NewClient(Config{BaseURL: "http://api.decionis.com", OrgID: "o", APIKey: "k"})
	if err == nil {
		t.Fatal("non-localhost http must be rejected (rules/security.rules.md Rule 2.6)")
	}
	if _, err := NewClient(Config{BaseURL: "http://127.0.0.1:9", OrgID: "o", APIKey: "k"}); err != nil {
		t.Fatalf("localhost http must be allowed for development: %v", err)
	}
	if _, err := NewClient(Config{BaseURL: "https://user:pass@api.decionis.com", OrgID: "o", APIKey: "k"}); err == nil {
		t.Fatal("credential-bearing URLs must be rejected")
	}
}

func TestListReportsSendsBearerAndQuery(t *testing.T) {
	var gotAuth, gotQuery, gotPath string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		gotPath = r.URL.Path
		gotQuery = r.URL.RawQuery
		_ = json.NewEncoder(w).Encode(ReportsResponse{Service: "decionis-protocol", Mode: "ENFORCEMENT"})
	}))
	defer server.Close()

	client, err := NewClient(Config{BaseURL: server.URL, OrgID: "0b6f8a3e-6f2a-4c3e-9b1d-2f4a5b6c7d8e", APIKey: "sk-test"})
	if err != nil {
		t.Fatalf("new client: %v", err)
	}
	response, err := client.ListReports(context.Background(), "ENFORCEMENT", 25)
	if err != nil {
		t.Fatalf("list reports: %v", err)
	}
	if response.Service != "decionis-protocol" {
		t.Fatalf("unexpected response: %+v", response)
	}
	if gotAuth != "Bearer sk-test" {
		t.Fatalf("expected bearer auth per the published contract, got %q", gotAuth)
	}
	if gotPath != "/v1/protocol/shadow/evaluate-decision/reports" {
		t.Fatalf("unexpected path %q", gotPath)
	}
	if gotQuery != "limit=25&mode=ENFORCEMENT&org_id=0b6f8a3e-6f2a-4c3e-9b1d-2f4a5b6c7d8e" {
		t.Fatalf("unexpected query %q", gotQuery)
	}
}

func TestStatusErrorsAreSanitized(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"secret":"body content that must never surface"}`))
	}))
	defer server.Close()

	client, _ := NewClient(Config{BaseURL: server.URL, OrgID: "o", APIKey: "sk-test"})
	_, err := client.ListReports(context.Background(), "ENFORCEMENT", 1)
	if err == nil {
		t.Fatal("401 must be an error")
	}
	if !IsAuthError(err) {
		t.Fatalf("401 must classify as auth error: %v", err)
	}
	if got := err.Error(); got != "decionis api: list reports returned HTTP 401" {
		t.Fatalf("error must carry op+status only, got %q", got)
	}
}

func TestFetchJwksRequiresHTTPS(t *testing.T) {
	client, _ := NewClient(Config{BaseURL: "https://api.decionis.com", OrgID: "o", APIKey: "k"})
	if _, err := client.FetchJwks(context.Background(), "http://evil.example/jwks.json"); err == nil {
		t.Fatal("plain-http JWKS URLs must be rejected")
	}
}

// The awaiting-approval route returns amount as a number since it became an
// alias of the cases API; it used to send the numeric column as a string. Both
// must decode, or one held decision with an amount empties the whole queue.
func TestListPendingApprovalsReadsNumericAndStringAmounts(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"org_id":"o","count":3,"awaiting":[` +
			`{"evaluation_id":"e1","decision_type":"payment.release","outcome":"ESCALATE","mode":"ENFORCEMENT","policy_version":"v1","amount":2500.75,"created_at":"2026-12-16T12:00:00Z"},` +
			`{"evaluation_id":"e2","decision_type":"payment.release","outcome":"ESCALATE","mode":"ENFORCEMENT","policy_version":"v1","amount":"99.10","created_at":"2026-12-16T12:00:00Z"},` +
			`{"evaluation_id":"e3","decision_type":"deploy.prod","outcome":"REVIEW","mode":"ENFORCEMENT","policy_version":"v1","amount":null,"created_at":"2026-12-16T12:00:00Z"}]}`))
	}))
	defer server.Close()

	client, err := NewClient(Config{BaseURL: server.URL, OrgID: "0b6f8a3e-6f2a-4c3e-9b1d-2f4a5b6c7d8e", APIKey: "sk-test"})
	if err != nil {
		t.Fatalf("new client: %v", err)
	}
	approvals, err := client.ListPendingApprovals(context.Background(), 50)
	if err != nil {
		t.Fatalf("list pending approvals: %v", err)
	}
	if len(approvals) != 3 {
		t.Fatalf("expected 3 approvals, got %d", len(approvals))
	}
	if approvals[0].Amount == nil || approvals[0].Amount.String() != "2500.75" {
		t.Fatalf("numeric amount: got %v", approvals[0].Amount)
	}
	if approvals[1].Amount == nil || approvals[1].Amount.String() != "99.10" {
		t.Fatalf("string amount: got %v", approvals[1].Amount)
	}
	if approvals[2].Amount != nil {
		t.Fatalf("null amount must stay nil, got %v", approvals[2].Amount)
	}
}

func TestEvaluateDecisionSendsAModeOnlyWhenAsked(t *testing.T) {
	var bodies []map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		bodies = append(bodies, body)
		_ = json.NewEncoder(w).Encode(Verdict{Outcome: "ESCALATE", Mode: "SHADOW"})
	}))
	defer server.Close()

	client, err := NewClient(Config{BaseURL: server.URL, OrgID: "0b6f8a3e-6f2a-4c3e-9b1d-2f4a5b6c7d8e", APIKey: "sk-test"})
	if err != nil {
		t.Fatalf("new client: %v", err)
	}
	if _, err := client.EvaluateDecision(context.Background(), ActionDescriptor{DecisionType: "image.publish", Mode: "SHADOW"}); err != nil {
		t.Fatalf("evaluate with a mode: %v", err)
	}
	if _, err := client.EvaluateDecision(context.Background(), ActionDescriptor{DecisionType: "image.publish"}); err != nil {
		t.Fatalf("evaluate without a mode: %v", err)
	}
	if bodies[0]["mode"] != "SHADOW" {
		t.Fatalf("an asked-for mode must be sent: %v", bodies[0])
	}
	if _, present := bodies[1]["mode"]; present {
		t.Fatalf("no mode must be sent unless asked, so the workspace setting applies: %v", bodies[1])
	}
}
