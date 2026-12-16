import { describe, expect, it, vi } from "vitest";

import {
  copyDossierExport,
  createDossierExport,
  downloadDossierExport,
  DEFAULT_DOSSIER_JWKS_URL,
  dossierStatus,
  verifyCommand,
} from "../src/features/dossiers/DossierExport";
import type { DossierPayload } from "../src/services/BackendClient";

const payload: DossierPayload = {
  dossier_id: "dossier/with spaces",
  jwks_url: "https://api.decionis.com/.well-known/jwks.json",
  verification: {
    verified: true,
    available: true,
    key_id: "key-1",
    artifacts_checked: 2,
    proof_bundle_version: "2.1",
    verified_artifact_paths: ["/portable_artifact", "/execution_binding"],
    checks: [
      { key: "signature", label: "Signature", verified: true, severity: "pass", detail: "valid" },
    ],
  },
  reproducibility: {
    posture: "reproduction_ready",
    detail: "All inputs are present.",
    inputs: [{ key: "policy", label: "Policy", present: true, value: "v2" }],
  },
  payload: { outcome: "ESCALATE", nested: { evidence_hash: "abc123" } },
};

describe("local dossier export", () => {
  it("copies the dossier exactly as signed, without this extension's own result", async () => {
    const writeText = vi.fn(async (_json: string) => undefined);
    const feedback = await copyDossierExport(payload, writeText);

    expect(feedback.severity).toBe("success");
    expect(writeText).toHaveBeenCalledOnce();
    expect(JSON.parse(writeText.mock.calls[0][0])).toEqual(payload.payload);
  });

  it("downloads the same JSON under a safe filename", () => {
    const saveFile = vi.fn();
    const feedback = downloadDossierExport(payload, saveFile);
    const exported = createDossierExport(payload);

    expect(feedback.severity).toBe("success");
    expect(saveFile).toHaveBeenCalledWith(exported);
    expect(exported.filename).toBe("decionis-dossier-with-spaces.json");
    expect(JSON.parse(exported.json)).toEqual(payload.payload);
  });

  it("names the command that verifies the export independently", () => {
    expect(verifyCommand(payload)).toBe(
      "npx @decionis/verify --file decionis-dossier-with-spaces.json --jwks https://api.decionis.com/.well-known/jwks.json",
    );
    expect(verifyCommand({ ...payload, jwks_url: undefined })).toContain(DEFAULT_DOSSIER_JWKS_URL);
  });

  it("tells an unsigned record apart from a failed one", () => {
    const base = payload.verification;
    expect(dossierStatus(base)).toBe("verified");
    expect(dossierStatus({ ...base, verified: false, available: false })).toBe("not_signed");
    expect(dossierStatus({ ...base, verified: false, available: true })).toBe("failed");
  });

  it("returns accessible error feedback when the clipboard write fails", async () => {
    const feedback = await copyDossierExport(payload, async () => {
      throw new Error("permission denied");
    });

    expect(feedback).toEqual({
      severity: "error",
      message: "Could not copy the record to the clipboard. Use Download JSON instead.",
    });
  });
});
