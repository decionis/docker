package api

import (
	"bufio"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

// clientCalls is every Decionis operation the extension calls, keyed by the
// path literal its source builds the URL from. The contract tests below keep
// this table, the source, and the published OpenAPI document in agreement.
var clientCalls = []struct {
	literal     string // as it appears in the Go source
	method      string
	path        string // as the published document names it
	operationID string
}{
	{"/v1/cases", "GET", "/v1/cases", "listCases"},
	{"/v1/health", "GET", "/v1/health", "getHealth"},
	{"/v1/protocol/shadow/evaluate-decision/reports", "GET", "/v1/protocol/shadow/evaluate-decision/reports", "listShadowEvaluateDecisionReports"},
	{"/v1/protocol/shadow-reports", "GET", "/v1/protocol/shadow-reports", "listShadowReports"},
	{"/v1/protocol/dossiers/", "GET", "/v1/protocol/dossiers/{dossier_id}", "getDecisionDossier"},
	{"/v1/protocol/evaluate-decision", "POST", "/v1/protocol/evaluate-decision", "evaluateDecision"},
	{"/v1/connectors/enrollments/exchange", "POST", "/v1/connectors/enrollments/exchange", "exchangeConnectorEnrollment"},
	{"/v1/public/connect/docker-desktop/provision", "POST", "/v1/public/connect/docker-desktop/provision", "provisionDockerDesktopWorkspace"},
	{"/v1/public/connect/docker-desktop/credentials", "POST", "/v1/public/connect/docker-desktop/credentials", "connectDockerDesktopWithCredentials"},
	{"/v1/public/connect/docker-desktop/contact", "POST", "/v1/public/connect/docker-desktop/contact", "recordDockerDesktopWorkspaceContact"},
	{"/v1/public/connect/docker-desktop/start", "GET", "/v1/public/connect/docker-desktop/start", "startDockerDesktopConnect"},
	{"/v1/docker-desktop/workspace", "GET", "/v1/docker-desktop/workspace", "getDockerDesktopWorkspace"},
	{"/v1/docker-desktop/workspace/enforcement", "PUT", "/v1/docker-desktop/workspace/enforcement", "setDockerDesktopWorkspaceEnforcement"},
	{"/v1/docker-desktop/workspace/claim-token", "POST", "/v1/docker-desktop/workspace/claim-token", "createDockerDesktopClaimToken"},
}

// unpublished are paths the client may call that the public document leaves
// out on purpose, each with the reason.
var unpublished = map[string]string{
	// The deprecated alias of listCases, read only when a control plane
	// answers 404 for /v1/cases (approvals.go).
	"/v1/protocol/decisions/awaiting-approval": "deprecated alias, 404 fallback only",
}

// The packages that build Decionis URLs. internal/authority serves its own
// routes (/v1/gate, /v1/mcp/before-tool-call) and calls Decionis through
// this package, so it is not scanned.
var scannedDirs = []string{".", filepath.Join("..", "daemon")}

var pathLiteral = regexp.MustCompile(`"(/v1/[^"?%]*)`)

func publishedOperations(t *testing.T) map[string]bool {
	t.Helper()
	file, err := os.Open(filepath.Join("testdata", "published-operations.txt"))
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	operations := map[string]bool{}
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		operations[line] = true
	}
	if err := scanner.Err(); err != nil {
		t.Fatal(err)
	}
	if len(operations) == 0 {
		t.Fatal("testdata/published-operations.txt lists no operations")
	}
	return operations
}

// Every operation the client calls is in the published document, with the
// method and operationId the client's comments and this table name.
func TestEveryCalledOperationIsPublished(t *testing.T) {
	published := publishedOperations(t)
	for _, call := range clientCalls {
		entry := call.method + " " + call.path + " " + call.operationID
		if !published[entry] {
			t.Errorf("%s is not in the published Decionis OpenAPI document", entry)
		}
	}
}

// Every Decionis path literal in the source is in the table above (or listed
// as deliberately unpublished), so a new call cannot skip the contract.
func TestEveryPathInTheSourceIsAccountedFor(t *testing.T) {
	known := map[string]bool{}
	for _, call := range clientCalls {
		known[call.literal] = true
	}
	var stray []string
	for _, dir := range scannedDirs {
		files, err := filepath.Glob(filepath.Join(dir, "*.go"))
		if err != nil {
			t.Fatal(err)
		}
		for _, name := range files {
			if strings.HasSuffix(name, "_test.go") {
				continue
			}
			source, err := os.ReadFile(name)
			if err != nil {
				t.Fatal(err)
			}
			for _, match := range pathLiteral.FindAllStringSubmatch(string(source), -1) {
				literal := match[1]
				if !known[literal] && unpublished[literal] == "" {
					stray = append(stray, name+": "+literal)
				}
			}
		}
	}
	sort.Strings(stray)
	if len(stray) > 0 {
		t.Fatalf("Decionis paths with no contract entry (add them to clientCalls):\n%s", strings.Join(stray, "\n"))
	}
}
