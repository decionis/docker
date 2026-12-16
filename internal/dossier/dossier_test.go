package dossier

import (
	"os"
	"strings"
	"testing"

	"github.com/decionis/docker/internal/canonicaljson"
)

// loadFixture reads the conformance corpus's "allow" vector: a version 2.1
// bundle that signs the portable artifact, the inputs snapshot, the linked-data
// document and the execution binding, with the key set that verifies it.
func loadFixture(t *testing.T) (payload map[string]any, jwks *Jwks) {
	t.Helper()
	raw, err := os.ReadFile("testdata/conformance/allow.json")
	if err != nil {
		t.Fatalf("read allow vector: %v", err)
	}
	decoded, err := canonicaljson.Decode(raw)
	if err != nil {
		t.Fatalf("decode allow vector: %v", err)
	}
	vector, ok := decoded.(map[string]any)
	if !ok {
		t.Fatalf("allow vector is not an object")
	}
	payload, ok = vector["dossier_payload"].(map[string]any)
	if !ok {
		t.Fatalf("allow vector has no dossier_payload")
	}
	jwks = &Jwks{}
	if err := remarshal(vector["jwks"], jwks); err != nil {
		t.Fatalf("decode allow vector jwks: %v", err)
	}
	return payload, jwks
}

// TestVerifyFixtureEndToEnd proves the whole chain on a real dossier: each
// signed document is canonicalised under its declared profile, its SHA-256
// matches, and its Ed25519 signature verifies against the JWKS.
func TestVerifyFixtureEndToEnd(t *testing.T) {
	payload, jwks := loadFixture(t)

	result := VerifyProofBundle(payload, jwks)
	if !result.Available {
		t.Fatal("proof bundle should be available")
	}
	if !result.Verified {
		t.Fatalf("fixture must verify; checks: %+v", result.Checks)
	}
	if result.ProofBundleVersion != "2.1" {
		t.Fatalf("expected a 2.1 bundle, got %q", result.ProofBundleVersion)
	}
	want := []string{"/portable_artifact", "/inputs_snapshot", "/linked_data/document", "/execution_binding"}
	if strings.Join(result.VerifiedArtifactPaths, ",") != strings.Join(want, ",") {
		t.Fatalf("verified paths: got %v want %v", result.VerifiedArtifactPaths, want)
	}
	if result.ArtifactsChecked != len(want) {
		t.Fatalf("expected %d artifacts checked, got %d", len(want), result.ArtifactsChecked)
	}
}

func TestVerifyFailsClosedOnTamperedDocument(t *testing.T) {
	payload, jwks := loadFixture(t)
	artifact := payload["portable_artifact"].(map[string]any)
	artifact["tampered"] = true // attacker edits the signed document

	result := VerifyProofBundle(payload, jwks)
	if result.Verified {
		t.Fatal("tampered document must not verify")
	}
	foundShaFail := false
	for _, check := range result.Checks {
		if check.Key == "portable_artifact:sha256" && !check.Verified && check.Severity == "fail" {
			foundShaFail = true
		}
	}
	if !foundShaFail {
		t.Fatalf("expected sha256 fail check, got %+v", result.Checks)
	}
}

func TestVerifyFailsClosedOnTamperedSignature(t *testing.T) {
	payload, jwks := loadFixture(t)
	integrity := payload["integrity"].(map[string]any)
	bundle := integrity["proof_bundle"].(map[string]any)
	artifact := bundle["artifacts"].([]any)[0].(map[string]any)
	artifact["signature"] = "AAAA" + artifact["signature"].(string)[4:]

	result := VerifyProofBundle(payload, jwks)
	if result.Verified {
		t.Fatal("tampered signature must not verify")
	}
}

func TestVerifyFailsClosedOnUnknownKey(t *testing.T) {
	payload, _ := loadFixture(t)
	wrongJwks := &Jwks{Keys: []map[string]any{{
		"kty": "OKP", "crv": "Ed25519", "kid": "some-other-key",
		"x": "JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs",
	}}}

	result := VerifyProofBundle(payload, wrongJwks)
	if result.Verified {
		t.Fatal("unknown key must not verify")
	}
	if !result.Available {
		t.Fatal("bundle is present; available must be true")
	}
	if result.Checks[0].Key != "public_key" || result.Checks[0].Severity != "fail" {
		t.Fatalf("expected public_key fail, got %+v", result.Checks[0])
	}
}

func TestVerifyReportsMissingBundleAsUnavailable(t *testing.T) {
	result := VerifyProofBundle(map[string]any{"decision": map[string]any{}}, nil)
	if result.Verified || result.Available {
		t.Fatal("missing bundle must be unverified and unavailable")
	}
	if result.Checks[0].Severity != "warn" {
		t.Fatalf("missing bundle is a warn, got %+v", result.Checks[0])
	}
}

func TestExtractDossierPayloadUnwrapsEnvelopes(t *testing.T) {
	payload, _ := loadFixture(t)
	for _, wrapper := range []string{"dossier", "dossier_payload", "data", "result"} {
		extracted := ExtractDossierPayload(map[string]any{wrapper: payload})
		if _, ok := asRecord(extracted["integrity"])["proof_bundle"]; !ok {
			t.Fatalf("wrapper %q not unwrapped", wrapper)
		}
	}
	direct := ExtractDossierPayload(payload)
	if _, ok := asRecord(direct["integrity"])["proof_bundle"]; !ok {
		t.Fatal("raw payload not accepted")
	}

	nested := ExtractDossierPayload(map[string]any{
		"service": "decionis-protocol",
		"dossier": map[string]any{
			"dossier_id":      "11111111-1111-4111-8111-111111111111",
			"dossier_payload": payload,
		},
	})
	if _, ok := asRecord(nested["integrity"])["proof_bundle"]; !ok {
		t.Fatal("nested dossier.dossier_payload envelope not unwrapped")
	}
}

func TestResolveJwksURL(t *testing.T) {
	payload, _ := loadFixture(t)
	got := ResolveJwksURL(payload, "https://api.decionis.com/v1/protocol/dossiers/abc")
	want := "https://api.decionis.com/.well-known/decision-dossier-jwks.json"
	if got != want {
		t.Fatalf("relative resolution: got %q want %q", got, want)
	}

	integrity := payload["integrity"].(map[string]any)
	bundle := integrity["proof_bundle"].(map[string]any)
	rotation := bundle["rotation_policy"].(map[string]any)
	rotation["public_jwks_url"] = "https://keys.decionis.com/jwks.json"
	if got := ResolveJwksURL(payload, "https://api.decionis.com/x"); got != "https://keys.decionis.com/jwks.json" {
		t.Fatalf("absolute URL must win, got %q", got)
	}
}

func TestAssessReproducibilityFixtureIsReady(t *testing.T) {
	payload, _ := loadFixture(t)
	assessment := AssessReproducibility(payload)
	if assessment.Posture != "reproduction_ready" {
		t.Fatalf("fixture carries all inputs; got %s (%s)", assessment.Posture, assessment.Detail)
	}

	delete(payload, "inputs_snapshot")
	assessment = AssessReproducibility(payload)
	if assessment.Posture != "incomplete" {
		t.Fatalf("expected incomplete after dropping inputs, got %s", assessment.Posture)
	}

	empty := AssessReproducibility(map[string]any{})
	if empty.Posture != "signature_only" {
		t.Fatalf("expected signature_only for empty payload, got %s", empty.Posture)
	}
}
