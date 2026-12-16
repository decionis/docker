# Decision Dossier v1 conformance vectors

Copied unchanged from `conformance/dossier/vectors/` in
[decionis/agent-safe-pipeline](https://github.com/decionis/agent-safe-pipeline/tree/master/conformance/dossier)
at commit `ba3e6c2b`. `../../../canonicaljson/testdata/conformance-canonicalization.json` is that
directory's `canonicalization.json` at the same commit.

`TestConformanceVectors` (in `conformance_test.go`) checks every vector's
`proof_bundle_available`, `signatures_valid` and `verified_artifact_paths`.
`execution_coverage`, `execution_eligible`, `signed_verdict` and `issuer` are not checked: they
need the Protocol 1.1 authority commitments, which this port does not carry.

To refresh, copy the corpus again at a newer commit and update the commit above.
