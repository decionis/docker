package dossier

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/decionis/docker/internal/canonicaljson"
)

// TestConformanceVectors runs the Decision Dossier v1 conformance corpus
// (testdata/conformance, see its README) through VerifyProofBundle and
// compares what this port reports with each vector's expectation: whether a
// usable proof bundle was found, whether every signature verified, and which
// signed documents verified, in bundle order.
func TestConformanceVectors(t *testing.T) {
	files, err := filepath.Glob("testdata/conformance/*.json")
	if err != nil || len(files) == 0 {
		t.Fatalf("no conformance vectors: %v", err)
	}
	for _, file := range files {
		name := strings.TrimSuffix(filepath.Base(file), ".json")
		t.Run(name, func(t *testing.T) {
			raw, err := os.ReadFile(file)
			if err != nil {
				t.Fatalf("read: %v", err)
			}
			decoded, err := canonicaljson.Decode(raw)
			if err != nil {
				t.Fatalf("decode: %v", err)
			}
			vector := decoded.(map[string]any)
			payload, _ := vector["dossier_payload"].(map[string]any)

			var expect struct {
				ProofBundleAvailable  bool     `json:"proof_bundle_available"`
				SignaturesValid       bool     `json:"signatures_valid"`
				VerifiedArtifactPaths []string `json:"verified_artifact_paths"`
			}
			if err := remarshal(vector["expect"], &expect); err != nil {
				t.Fatalf("expect: %v", err)
			}

			// The daemon and the CLI decode a fetched key set with encoding/json
			// and fail closed when it does not decode.
			var jwks *Jwks
			if rawJwks, present := vector["jwks"]; present && rawJwks != nil {
				jwks = &Jwks{}
				if err := remarshal(rawJwks, jwks); err != nil {
					if expect.SignaturesValid {
						t.Fatalf("key set does not decode (%v) but the vector expects valid signatures", err)
					}
					return
				}
			}

			result := VerifyProofBundle(payload, jwks)
			if result.Available != expect.ProofBundleAvailable {
				t.Errorf("available: got %v, want %v", result.Available, expect.ProofBundleAvailable)
			}
			if result.Verified != expect.SignaturesValid {
				t.Errorf("signatures valid: got %v, want %v (checks %+v)", result.Verified, expect.SignaturesValid, result.Checks)
			}
			want := expect.VerifiedArtifactPaths
			if want == nil {
				want = []string{}
			}
			if !reflect.DeepEqual(result.VerifiedArtifactPaths, want) {
				t.Errorf("verified paths: got %v, want %v", result.VerifiedArtifactPaths, want)
			}
		})
	}
}

func remarshal(value any, out any) error {
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, out)
}
