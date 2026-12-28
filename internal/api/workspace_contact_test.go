package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
)

func TestRecordWorkspaceContact(t *testing.T) {
	const org = "0b6f8a3e-6f2a-4c3e-9b1d-2f4a5b6c7d8e"
	for _, status := range []int{http.StatusNoContent, http.StatusNotFound, http.StatusTemporaryRedirect} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/v1/public/connect/docker-desktop/contact" || r.Method != http.MethodPost {
					t.Errorf("unexpected method/path %s %s", r.Method, r.URL.Path)
					return
				}
				if r.Header.Get("Authorization") != "" || r.Header.Get("Content-Type") != "application/json" {
					t.Error("unexpected contact request headers")
				}
				var payload map[string]string
				if err := json.NewDecoder(r.Body).Decode(&payload); err != nil || !reflect.DeepEqual(payload, map[string]string{
					"org_id": org, "installation_id": "test-installation", "contact_email": "contact@studio.test",
				}) {
					t.Error("incorrect contact payload")
				}
				if status == http.StatusTemporaryRedirect {
					w.Header().Set("Location", "/sensitive-body")
				}
				w.WriteHeader(status)
			}))
			defer server.Close()
			client, err := NewClient(Config{BaseURL: server.URL, OrgID: org, APIKey: "test-key"})
			if err != nil {
				t.Fatal(err)
			}
			err = client.RecordWorkspaceContact(context.Background(), "test-installation", "contact@studio.test")
			var upstream *StatusError
			if status == http.StatusNoContent && err != nil {
				t.Fatal(err)
			}
			if status != http.StatusNoContent && (!errors.As(err, &upstream) || upstream.StatusCode != status) {
				t.Fatalf("expected HTTP %d", status)
			}
		})
	}
}
