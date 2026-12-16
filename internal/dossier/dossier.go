// Package dossier is a Go port of @decionis/verify: offline Ed25519
// verification of a Decision Dossier's proof bundle (versions 2.0 and 2.1, each
// artifact under its declared canonicalization profile) against a public JWKS,
// plus the reproducibility posture assessment. The Decision Dossier v1
// conformance corpus is its test oracle (testdata/conformance). Verification only —
// signing material never exists in this repository
// (rules/security.rules.md Rule 0.4).
//
// All payload values must come from canonicaljson.Decode (number literals and
// lone surrogates preserved) or verification would hash different bytes than
// were signed.
package dossier

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/decionis/docker/internal/canonicaljson"
)

// ProofArtifact mirrors @decionis/verify's ProofArtifact.
type ProofArtifact struct {
	ArtifactKind            string `json:"artifact_kind"`
	MediaType               string `json:"media_type"`
	DocumentPath            string `json:"document_path"`
	CanonicalDocumentSHA256 string `json:"canonical_document_sha256"`
	// CanonicalizationProfile is empty for the legacy default
	// (DECIONIS_SORTED_JSON_V1) and "RFC8785/JCS" for an execution binding.
	CanonicalizationProfile string `json:"canonicalization_profile,omitempty"`
	Signature               string `json:"signature"`
}

// KeyRotationPolicy mirrors @decionis/verify's KeyRotationPolicy.
type KeyRotationPolicy struct {
	Strategy                    string   `json:"strategy"`
	ActiveKeyID                 string   `json:"active_key_id"`
	PreviousKeyIDs              []string `json:"previous_key_ids"`
	VerificationGracePeriodDays int      `json:"verification_grace_period_days"`
	RotatedAt                   *string  `json:"rotated_at"`
	PublicJwksPath              string   `json:"public_jwks_path"`
	PublicJwksURL               string   `json:"public_jwks_url,omitempty"`
}

// ProofBundle mirrors @decionis/verify's DecisionDossierProofBundle.
type ProofBundle struct {
	BundleType     string            `json:"bundle_type"`
	Version        string            `json:"version"`
	IssuedAt       string            `json:"issued_at"`
	Algorithm      string            `json:"algorithm"`
	KeyID          string            `json:"key_id"`
	RotationPolicy KeyRotationPolicy `json:"rotation_policy"`
	Artifacts      []ProofArtifact   `json:"artifacts"`
}

// Jwks is a public JWKS document.
type Jwks struct {
	Keys []map[string]any `json:"keys"`
}

// VerifyCheck mirrors @decionis/verify's VerifyCheck.
type VerifyCheck struct {
	Key      string `json:"key"`
	Label    string `json:"label"`
	Verified bool   `json:"verified"`
	Severity string `json:"severity"` // pass | warn | fail
	Detail   string `json:"detail"`
}

// VerifyResult mirrors @decionis/verify's VerifyResult. Verified is true only
// when every check passed; any error path yields Verified=false (fail closed).
//
// Verified covers the signatures only. Whether the bundle also covers every
// document an execution claim needs (@decionis/verify's
// required_artifact_coverage_verified) is not reported here: that check runs
// the Protocol 1.1 authority commitments, which this port does not carry, and
// the extension makes no execution-eligibility claim.
type VerifyResult struct {
	Verified              bool          `json:"verified"`
	Available             bool          `json:"available"`
	KeyID                 *string       `json:"key_id"`
	ArtifactsChecked      int           `json:"artifacts_checked"`
	ProofBundleVersion    string        `json:"proof_bundle_version,omitempty"`
	VerifiedArtifactPaths []string      `json:"verified_artifact_paths"`
	Checks                []VerifyCheck `json:"checks"`
}

func asRecord(value any) map[string]any {
	record, ok := value.(map[string]any)
	if !ok {
		return map[string]any{}
	}
	return record
}

func asString(value any) (string, bool) {
	s, ok := value.(string)
	return s, ok
}

// resolveJSONPointer mirrors the upstream RFC 6901 resolution (objects only).
func resolveJSONPointer(root any, pointer string) (any, bool) {
	if !strings.HasPrefix(pointer, "/") {
		return nil, false
	}
	current := root
	for _, rawSegment := range strings.Split(pointer, "/")[1:] {
		segment := strings.ReplaceAll(strings.ReplaceAll(rawSegment, "~1", "/"), "~0", "~")
		record, ok := current.(map[string]any)
		if !ok {
			return nil, false
		}
		current, ok = record[segment]
		if !ok {
			return nil, false
		}
	}
	return current, true
}

// Limits and fixed values from @decionis/verify.
const (
	dossierJwksPath      = "/.well-known/decision-dossier-jwks.json"
	maxProofKeyIDLength  = 128
	maxRetainedProofKeys = 32
	maxPublicJwksKeys    = 128
)

// proofArtifactShapes fixes each artifact kind's document path and media type:
// the manifest is unsigned, so a kind pointing anywhere else is refused.
var proofArtifactShapes = map[string]struct{ path, mediaType string }{
	"portable_artifact": {"/portable_artifact", "application/json"},
	"inputs_snapshot":   {"/inputs_snapshot", "application/json"},
	"json_ld":           {"/linked_data/document", "application/ld+json"},
	"execution_binding": {"/execution_binding", "application/json"},
}

// privateJwkMembers are the private parameters of RFC 7518 §6. A key set that
// carries any of them is not a verification key set and is refused whole.
var privateJwkMembers = []string{"d", "p", "q", "dp", "dq", "qi", "oth", "k"}

var (
	dateTimePattern  = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$`)
	sha256HexPattern = regexp.MustCompile(`^[0-9a-f]{64}$`)
	signaturePattern = regexp.MustCompile(`^[A-Za-z0-9_-]{86}$`)
	coordPattern     = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
)

// boundedString mirrors upstream boundedString: non-empty, at most maxLength
// UTF-16 code units, no surrounding whitespace, no control characters.
func boundedString(value any, maxLength int) (string, bool) {
	text, ok := value.(string)
	if !ok || text == "" || text != strings.TrimSpace(text) {
		return "", false
	}
	units := 0
	for _, r := range text {
		if r <= 0x1f || r == 0x7f {
			return "", false
		}
		units++
		if r >= 0x10000 {
			units++
		}
	}
	if units > maxLength {
		return "", false
	}
	return text, true
}

func validDateTime(value any) bool {
	text, ok := value.(string)
	if !ok || !dateTimePattern.MatchString(text) {
		return false
	}
	_, err := time.Parse(time.RFC3339Nano, text)
	return err == nil
}

func validEd25519Signature(value any) bool {
	text, ok := value.(string)
	if !ok || !signaturePattern.MatchString(text) {
		return false
	}
	raw, err := base64.RawURLEncoding.DecodeString(text)
	return err == nil && len(raw) == ed25519.SignatureSize
}

func isInteger(value any) (int64, bool) {
	number, ok := value.(json.Number)
	if !ok {
		return 0, false
	}
	parsed, err := strconv.ParseFloat(string(number), 64)
	if err != nil || parsed != math.Trunc(parsed) || math.Abs(parsed) > 1<<53 {
		return 0, false
	}
	return int64(parsed), true
}

// normalizedPublicJwksURL returns ("", true) when absent, the URL when it is a
// credential-free https URL, and ok=false otherwise.
func normalizedPublicJwksURL(value any, present bool) (string, bool) {
	if !present {
		return "", true
	}
	text, ok := boundedString(value, 2048)
	if !ok {
		return "", false
	}
	parsed, err := url.Parse(text)
	if err != nil || parsed.Scheme != "https" || parsed.User != nil || parsed.Host == "" {
		return "", false
	}
	return parsed.String(), true
}

// ParseProofBundle validates and normalizes a persisted proof bundle, a port
// of upstream parseProofBundle: versions 2.0 and 2.1, Ed25519, the JWKS
// overlap rotation policy, and an artifact manifest in which every kind has
// its fixed path and media type, appears once, and declares only a known
// canonicalization profile (an execution binding: JCS, in a 2.1 bundle).
// Anything else returns nil: the manifest routes unsigned metadata to signed
// documents and keys, so ambiguity fails closed.
func ParseProofBundle(value any) *ProofBundle {
	record, ok := value.(map[string]any)
	if !ok {
		return nil
	}
	version, _ := record["version"].(string)
	keyID, okKey := boundedString(record["key_id"], maxProofKeyIDLength)
	if record["bundle_type"] != "decionis.decision_dossier.proof_bundle" ||
		(version != "2.0" && version != "2.1") ||
		record["algorithm"] != "Ed25519" ||
		!validDateTime(record["issued_at"]) ||
		!okKey {
		return nil
	}

	rotation, ok := record["rotation_policy"].(map[string]any)
	if !ok {
		return nil
	}
	activeKeyID, _ := boundedString(rotation["active_key_id"], maxProofKeyIDLength)
	previousRaw, okPrevious := rotation["previous_key_ids"].([]any)
	grace, okGrace := isInteger(rotation["verification_grace_period_days"])
	rotatedAt, hasRotatedAt := rotation["rotated_at"]
	if rotation["strategy"] != "JWKS_OVERLAP" ||
		activeKeyID != keyID ||
		rotation["public_jwks_path"] != dossierJwksPath ||
		!okPrevious || len(previousRaw) > maxRetainedProofKeys ||
		!okGrace || grace < 1 || grace > 3650 ||
		!hasRotatedAt || !(rotatedAt == nil || validDateTime(rotatedAt)) {
		return nil
	}
	previousKeyIDs := make([]string, 0, len(previousRaw))
	seenPrevious := map[string]bool{}
	for _, entry := range previousRaw {
		previous, ok := boundedString(entry, maxProofKeyIDLength)
		if !ok || seenPrevious[previous] || previous == keyID {
			return nil
		}
		seenPrevious[previous] = true
		previousKeyIDs = append(previousKeyIDs, previous)
	}
	rawJwksURL, hasJwksURL := rotation["public_jwks_url"]
	publicJwksURL, ok := normalizedPublicJwksURL(rawJwksURL, hasJwksURL)
	if !ok {
		return nil
	}

	rawArtifacts, _ := record["artifacts"].([]any)
	if len(rawArtifacts) < 1 || len(rawArtifacts) > len(proofArtifactShapes) {
		return nil
	}
	artifacts := make([]ProofArtifact, 0, len(rawArtifacts))
	seenKinds, seenPaths := map[string]bool{}, map[string]bool{}
	for _, entry := range rawArtifacts {
		item, ok := entry.(map[string]any)
		if !ok {
			return nil
		}
		kind, _ := boundedString(item["artifact_kind"], 500)
		shape, known := proofArtifactShapes[kind]
		if !known {
			return nil
		}
		rawProfile, hasProfile := item["canonicalization_profile"]
		profile := ""
		if hasProfile {
			profile, _ = boundedString(rawProfile, 500)
		}
		digest, _ := item["canonical_document_sha256"].(string)
		signature, _ := item["signature"].(string)
		if item["document_path"] != shape.path ||
			item["media_type"] != shape.mediaType ||
			!sha256HexPattern.MatchString(digest) ||
			!validEd25519Signature(signature) ||
			(hasProfile && profile != string(canonicaljson.JCS) && profile != string(canonicaljson.SortedJSONV1)) ||
			(kind == "execution_binding" && profile != string(canonicaljson.JCS)) ||
			(kind == "execution_binding" && version != "2.1") {
			return nil
		}
		if seenKinds[kind] || seenPaths[shape.path] {
			return nil
		}
		seenKinds[kind], seenPaths[shape.path] = true, true
		artifacts = append(artifacts, ProofArtifact{
			ArtifactKind:            kind,
			MediaType:               shape.mediaType,
			DocumentPath:            shape.path,
			CanonicalDocumentSHA256: digest,
			CanonicalizationProfile: profile,
			Signature:               signature,
		})
	}

	var rotatedAtText *string
	if text, ok := rotatedAt.(string); ok {
		rotatedAtText = &text
	}
	return &ProofBundle{
		BundleType: "decionis.decision_dossier.proof_bundle",
		Version:    version,
		IssuedAt:   record["issued_at"].(string),
		Algorithm:  "Ed25519",
		KeyID:      keyID,
		RotationPolicy: KeyRotationPolicy{
			Strategy:                    "JWKS_OVERLAP",
			ActiveKeyID:                 keyID,
			PreviousKeyIDs:              previousKeyIDs,
			VerificationGracePeriodDays: int(grace),
			RotatedAt:                   rotatedAtText,
			PublicJwksPath:              dossierJwksPath,
			PublicJwksURL:               publicJwksURL,
		},
		Artifacts: artifacts,
	}
}

// validatePublicJwks mirrors upstream validatePublicJwks. A nil key set is
// valid (it simply matches no key); a malformed one, or one that carries any
// private key member, is refused whole.
func validatePublicJwks(jwks *Jwks) (string, bool) {
	if jwks == nil {
		return "", true
	}
	if jwks.Keys == nil {
		return "The public JWKS must contain a keys array.", false
	}
	if len(jwks.Keys) > maxPublicJwksKeys {
		return fmt.Sprintf("The public JWKS exceeds the %d-key verification limit.", maxPublicJwksKeys), false
	}
	for _, key := range jwks.Keys {
		if key == nil {
			return "Every public JWKS key must be a JSON object.", false
		}
		if kid, present := key["kid"]; present {
			if _, ok := boundedString(kid, maxProofKeyIDLength); !ok {
				return "A public JWKS key has an invalid key identifier.", false
			}
		}
		for _, field := range []string{"kty", "crv", "alg", "use", "x"} {
			if value, present := key[field]; present {
				if _, ok := boundedString(value, 512); !ok {
					return fmt.Sprintf("A public JWKS key has an invalid %s field.", field), false
				}
			}
		}
		for _, member := range privateJwkMembers {
			if _, present := key[member]; present {
				return fmt.Sprintf("JWKS_PRIVATE_KEY_MATERIAL: a key in the public JWKS carries the private member %q, so the whole key set is refused.", member), false
			}
		}
	}
	return "", true
}

// findJwk selects the one Ed25519 signing key whose kid is the bundle's key
// id. Zero or several matches select nothing: key order is never semantics.
func findJwk(jwks *Jwks, keyID string) map[string]any {
	if jwks == nil || strings.TrimSpace(keyID) == "" {
		return nil
	}
	var match map[string]any
	matches := 0
	for _, key := range jwks.Keys {
		kty, _ := asString(key["kty"])
		crv, _ := asString(key["crv"])
		kid, _ := asString(key["kid"])
		x, _ := asString(key["x"])
		alg, hasAlg := key["alg"]
		use, hasUse := key["use"]
		if kty != "OKP" || crv != "Ed25519" || kid != keyID ||
			(hasAlg && alg != "EdDSA") || (hasUse && use != "sig") ||
			!validPublicCoordinate(x) {
			continue
		}
		match = key
		matches++
	}
	if matches != 1 {
		return nil
	}
	return match
}

func validPublicCoordinate(x string) bool {
	if !coordPattern.MatchString(x) {
		return false
	}
	raw, err := base64.RawURLEncoding.DecodeString(x)
	return err == nil && len(raw) == ed25519.PublicKeySize
}

func publicKeyFromJwk(jwk map[string]any) (ed25519.PublicKey, error) {
	x, _ := asString(jwk["x"])
	raw, err := base64.RawURLEncoding.DecodeString(x)
	if err != nil {
		return nil, fmt.Errorf("invalid JWK x coordinate: %w", err)
	}
	if len(raw) != ed25519.PublicKeySize {
		return nil, fmt.Errorf("invalid Ed25519 public key length %d", len(raw))
	}
	return ed25519.PublicKey(raw), nil
}

func failed(available bool, keyID *string, check VerifyCheck) VerifyResult {
	return VerifyResult{
		Verified:              false,
		Available:             available,
		KeyID:                 keyID,
		VerifiedArtifactPaths: []string{},
		Checks:                []VerifyCheck{check},
	}
}

// VerifyProofBundle independently verifies a dossier payload's Ed25519 proof
// bundle against a public JWKS, a port of upstream verifyDossierProofBundle.
// Each artifact is canonicalized under its declared profile; every failure
// resolves to Verified=false.
func VerifyProofBundle(payload map[string]any, jwks *Jwks) VerifyResult {
	rawBundle, hasBundle := asRecord(payload["integrity"])["proof_bundle"]
	presented := hasBundle && rawBundle != nil
	bundle := ParseProofBundle(rawBundle)
	if bundle == nil {
		detail := "No persisted Ed25519 proof bundle was available for verification."
		severity := "warn"
		if presented {
			detail = "A proof bundle was presented but its version, manifest, or cryptographic profile is malformed or unsupported."
			severity = "fail"
		}
		return failed(presented, nil, VerifyCheck{
			Key: "proof_bundle", Label: "Proof Bundle", Verified: false, Severity: severity, Detail: detail,
		})
	}

	if detail, ok := validatePublicJwks(jwks); !ok {
		return failed(true, &bundle.KeyID, VerifyCheck{
			Key: "public_jwks", Label: "Public JWKS", Verified: false, Severity: "fail", Detail: detail,
		})
	}
	jwk := findJwk(jwks, bundle.KeyID)
	if jwk == nil {
		return failed(true, &bundle.KeyID, VerifyCheck{
			Key: "public_key", Label: "Public Key", Verified: false, Severity: "fail",
			Detail: fmt.Sprintf("No Ed25519 public key matched proof bundle key %s.", bundle.KeyID),
		})
	}
	publicKey, err := publicKeyFromJwk(jwk)
	if err != nil {
		return failed(true, &bundle.KeyID, VerifyCheck{
			Key: "public_key", Label: "Public Key", Verified: false, Severity: "fail", Detail: err.Error(),
		})
	}

	kid, _ := asString(jwk["kid"])
	checks := []VerifyCheck{{
		Key:      "public_key",
		Label:    "Public Key",
		Verified: true,
		Severity: "pass",
		Detail:   fmt.Sprintf("Loaded Ed25519 public key %s.", kid),
	}}
	artifactsChecked := 0
	verifiedPaths := []string{}

	for _, artifact := range bundle.Artifacts {
		document, found := resolveJSONPointer(payload, artifact.DocumentPath)
		if !found {
			checks = append(checks, VerifyCheck{
				Key:      artifact.ArtifactKind + ":document",
				Label:    artifact.ArtifactKind + " Document",
				Verified: false,
				Severity: "fail",
				Detail:   fmt.Sprintf("Signed document path %s was not present in the dossier payload.", artifact.DocumentPath),
			})
			continue
		}

		profile := canonicaljson.SortedJSONV1
		if artifact.CanonicalizationProfile == string(canonicaljson.JCS) {
			profile = canonicaljson.JCS
		}
		canonicalDocument, err := canonicaljson.StringifyProfile(document, profile)
		if err != nil {
			reason := err.Error()
			if code, refused := canonicaljson.IsRefused(err); refused {
				reason = code
			}
			checks = append(checks,
				VerifyCheck{
					Key:      artifact.ArtifactKind + ":sha256",
					Label:    artifact.ArtifactKind + " SHA-256",
					Verified: false,
					Severity: "fail",
					Detail:   fmt.Sprintf("Signed document path %s is not valid for %s canonicalization: CANONICALIZATION_REFUSED (%s).", artifact.DocumentPath, profile, reason),
				},
				VerifyCheck{
					Key:      artifact.ArtifactKind + ":signature",
					Label:    artifact.ArtifactKind + " Signature",
					Verified: false,
					Severity: "fail",
					Detail:   "The document could not be canonicalized, so its Ed25519 signature was not verified.",
				})
			artifactsChecked++
			continue
		}

		digest := sha256.Sum256([]byte(canonicalDocument))
		actualSha := hex.EncodeToString(digest[:])
		hashVerified := strings.EqualFold(actualSha, artifact.CanonicalDocumentSHA256)
		hashDetail := fmt.Sprintf("Canonical digest %s.", actualSha)
		if !hashVerified {
			hashDetail = fmt.Sprintf("Expected %s, computed %s.", artifact.CanonicalDocumentSHA256, actualSha)
		}
		checks = append(checks, VerifyCheck{
			Key:      artifact.ArtifactKind + ":sha256",
			Label:    artifact.ArtifactKind + " SHA-256",
			Verified: hashVerified,
			Severity: severityFor(hashVerified),
			Detail:   hashDetail,
		})

		signatureVerified := false
		if signature, err := base64.RawURLEncoding.DecodeString(artifact.Signature); err == nil {
			signatureVerified = ed25519.Verify(publicKey, []byte(canonicalDocument), signature)
		}
		signatureDetail := "Ed25519 signature verified against the public JWKS."
		if !signatureVerified {
			signatureDetail = "Ed25519 signature did not verify against the public JWKS."
		}
		checks = append(checks, VerifyCheck{
			Key:      artifact.ArtifactKind + ":signature",
			Label:    artifact.ArtifactKind + " Signature",
			Verified: signatureVerified,
			Severity: severityFor(signatureVerified),
			Detail:   signatureDetail,
		})
		if hashVerified && signatureVerified {
			verifiedPaths = append(verifiedPaths, artifact.DocumentPath)
		}
		artifactsChecked++
	}

	verified := true
	for _, check := range checks {
		if !check.Verified {
			verified = false
			break
		}
	}
	return VerifyResult{
		Verified:              verified,
		Available:             true,
		KeyID:                 &bundle.KeyID,
		ArtifactsChecked:      artifactsChecked,
		ProofBundleVersion:    bundle.Version,
		VerifiedArtifactPaths: verifiedPaths,
		Checks:                checks,
	}
}

func severityFor(ok bool) string {
	if ok {
		return "pass"
	}
	return "fail"
}

// ExtractDossierPayload pulls the signed payload out of whatever envelope a
// public endpoint returned, mirroring upstream extractDossierPayload.
func ExtractDossierPayload(body any) map[string]any {
	record := asRecord(body)
	if payload, ok := findDossierPayload(record, 0); ok {
		return payload
	}
	return record
}

// findDossierPayload follows only the bounded public API envelope keys. The
// dossier read route returns dossier.dossier_payload, while direct protocol
// callers can receive dossier_payload (or the payload itself).
func findDossierPayload(record map[string]any, depth int) (map[string]any, bool) {
	if _, ok := asRecord(record["integrity"])["proof_bundle"]; ok {
		return record, true
	}
	if depth >= 4 {
		return nil, false
	}
	for _, key := range []string{"dossier", "dossier_payload", "data", "result"} {
		candidate := asRecord(record[key])
		if len(candidate) == 0 {
			continue
		}
		if payload, ok := findDossierPayload(candidate, depth+1); ok {
			return payload, true
		}
	}
	return nil, false
}

// ResolveJwksURL works out where to fetch the public JWKS for a dossier,
// mirroring upstream resolveJwksUrl: prefer the absolute URL the public API
// embeds; otherwise resolve the relative path against the dossier's URL.
func ResolveJwksURL(payload map[string]any, dossierURL string) string {
	bundle := ParseProofBundle(asRecord(payload["integrity"])["proof_bundle"])
	if bundle == nil {
		return ""
	}
	absolute := bundle.RotationPolicy.PublicJwksURL
	if strings.HasPrefix(strings.ToLower(absolute), "http://") ||
		strings.HasPrefix(strings.ToLower(absolute), "https://") {
		return absolute
	}
	base, err := url.Parse(dossierURL)
	if err != nil {
		return ""
	}
	relative, err := url.Parse(bundle.RotationPolicy.PublicJwksPath)
	if err != nil {
		return ""
	}
	return base.ResolveReference(relative).String()
}
