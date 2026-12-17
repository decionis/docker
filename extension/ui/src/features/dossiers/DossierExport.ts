import type { DossierPayload, VerifyResult } from "../../services/BackendClient";

/** Where Decionis publishes the keys that sign Decision Dossiers. */
export const DEFAULT_DOSSIER_JWKS_URL = "https://api.decionis.com/.well-known/decision-dossier-jwks.json";

export interface DossierExportFile {
  filename: string;
  json: string;
}

export interface DossierExportFeedback {
  severity: "success" | "error";
  message: string;
}

/**
 * The export is the dossier exactly as Decionis signed it, not wrapped in
 * this extension's own result, so anyone can check it independently with
 * the command from verifyCommand().
 */
export function createDossierExport(payload: DossierPayload): DossierExportFile {
  const safeId = payload.dossier_id.replace(/[^a-zA-Z0-9._-]+/g, "-") || "dossier";
  return {
    filename: `decionis-${safeId}.json`,
    json: JSON.stringify(payload.payload, null, 2),
  };
}

/** The command that verifies an exported dossier without this extension. */
export function verifyCommand(payload: DossierPayload): string {
  const jwks = payload.jwks_url || DEFAULT_DOSSIER_JWKS_URL;
  return `npx @decionis/verify --file ${createDossierExport(payload).filename} --jwks ${jwks}`;
}

export type DossierStatus = "verified" | "not_signed" | "failed";

/**
 * Three states, never two: a record that carries no signature is not the
 * same as one whose signature or content does not match.
 */
export function dossierStatus(verification: VerifyResult): DossierStatus {
  if (verification.verified) return "verified";
  if (!verification.available) return "not_signed";
  return "failed";
}

export const DOSSIER_STATUS_WORDS: Record<
  DossierStatus,
  { label: string; detail: string; tone: "success" | "warning" | "error" }
> = {
  verified: {
    label: "Verified",
    detail: "Signed by Decionis and checked on this machine against its published keys.",
    tone: "success",
  },
  not_signed: {
    label: "Not signed",
    detail: "This record carries no signature, so it cannot be checked.",
    tone: "warning",
  },
  failed: {
    label: "Verification failed",
    detail: "The signature or the signed content does not check out. Do not rely on this record.",
    tone: "error",
  },
};

/**
 * The banner's headline: the status, and the number of checks that passed
 * with a warning when the record is otherwise verified, so a warning further
 * down never sits under an unqualified "Verified".
 */
export function dossierHeadline(verification: VerifyResult): string {
  const status = dossierStatus(verification);
  const label = DOSSIER_STATUS_WORDS[status].label;
  if (status !== "verified") return label;
  const warnings = verification.checks.filter((check) => check.severity === "warn").length;
  if (warnings === 0) return label;
  return `${label}, with ${warnings} ${warnings === 1 ? "warning" : "warnings"}`;
}

export async function copyDossierExport(
  payload: DossierPayload,
  writeText: (json: string) => Promise<void>,
): Promise<DossierExportFeedback> {
  try {
    await writeText(createDossierExport(payload).json);
    return { severity: "success", message: "Dossier JSON copied." };
  } catch {
    return { severity: "error", message: "Could not copy the record to the clipboard. Use Download JSON instead." };
  }
}

export function downloadDossierExport(
  payload: DossierPayload,
  saveFile: (file: DossierExportFile) => void,
): DossierExportFeedback {
  try {
    saveFile(createDossierExport(payload));
    return { severity: "success", message: "Dossier JSON download started." };
  } catch {
    return { severity: "error", message: "Could not download the record. Use Copy JSON instead." };
  }
}
