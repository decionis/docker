package daemon

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/decionis/docker/internal/updatecheck"
)

// The UI reaches the daemon by method and path strings in BackendClient.ts.
// Every one of them must be a route the daemon registers, or the UI calls
// "Unknown route." and shows an error the user cannot fix.
func TestEveryRouteTheUICallsIsRegistered(t *testing.T) {
	source, err := os.ReadFile(filepath.Join("..", "..", "extension", "ui", "src", "services", "BackendClient.ts"))
	if err != nil {
		t.Fatal(err)
	}
	call := regexp.MustCompile("request\\(\\s*\"(GET|POST|PUT|DELETE)\",\\s*[`\"](/api/[^`\"?]*)")
	matches := call.FindAllStringSubmatch(string(source), -1)
	if len(matches) < 10 {
		t.Fatalf("found only %d daemon calls in BackendClient.ts; the pattern no longer matches the source", len(matches))
	}

	// No test reaches Docker Hub: the update route answers from a stub.
	original := checkUpdate
	checkUpdate = func(context.Context, string, string) updatecheck.Result { return updatecheck.Result{} }
	t.Cleanup(func() { checkUpdate = original })

	rig := newRig(t, &fakeHosted{listReports: emptyReports})
	for _, match := range matches {
		method := match[1]
		// A template segment (`${encodeURIComponent(id)}`) becomes a sample value.
		path := regexp.MustCompile(`\$\{[^}]*\}`).ReplaceAllString(match[2], "sample")
		request, _ := http.NewRequest(method, rig.server.URL+path, strings.NewReader("{}"))
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		raw, _ := io.ReadAll(response.Body)
		response.Body.Close()
		var body errorBody
		_ = json.Unmarshal(raw, &body)
		if response.StatusCode == http.StatusNotFound && body.Error.Code == "not_found" {
			t.Errorf("the UI calls %s %s, which the daemon does not register", method, match[2])
		}
		if response.StatusCode == http.StatusMethodNotAllowed {
			t.Errorf("the UI calls %s %s, but the daemon registers that path for another method", method, match[2])
		}
	}
}
