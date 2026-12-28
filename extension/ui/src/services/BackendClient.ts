/**
 * BackendClient talks to the Decionis Docker daemon (the extension backend)
 * over the Docker Desktop extension socket. Outside Docker Desktop (vite
 * dev), it falls back to the daemon's loopback dev listener.
 *
 * Credentials pass through this client exactly once — from the settings form
 * to the daemon — and are never stored on the UI side
 * (rules/security.rules.md Rule 2.3).
 */
import { createDockerDesktopClient } from "@docker/extension-api-client";

export interface DaemonStatus {
  request_creation_contact?: boolean;
  daemon_version: string;
  connected: boolean;
  base_url?: string;
  org_id?: string;
  last_sync: string | null;
  last_error: string | null;
}

/**
 * What an automatic signup can additionally learn. A fresh mint sets none of
 * these (and an older daemon never sends them): `reused` means the control
 * plane recognized this install and reconnected its existing workspace with
 * a fresh key; `claimed` means that workspace now belongs to an account, so
 * nothing was connected and the user signs in instead (`sign_in_url` is the
 * plain-browser fallback).
 */
export interface AutoConnectStatus extends DaemonStatus {
  reused?: boolean;
  org_name?: string;
  claimed?: boolean;
  sign_in_url?: string;
}

export interface DecisionReport {
  evaluation_id: string;
  dossier_id: string;
  created_at: string;
  decision_type: string;
  decision_domain?: string | null;
  amount?: number | null;
  risk_score?: number | null;
  channel?: string | null;
  policy_version: string;
  mode: string;
  outcome: string;
  confidence: number;
  would_execute: boolean;
  execution_action: string;
  reason: string;
  policy_guard_reason?: string | null;
  policy_evaluation_resolution?: string | null;
  selected_rule_id?: string | null;
  dossier_api_path: string;
}

export interface DecisionSummary {
  total_evaluations: number;
  would_approve_count: number;
  would_block_count: number;
  would_escalate_count: number;
  review_required_count: number;
  non_approve_count: number;
  non_approve_rate: number;
  policy_mismatch_count?: number | null;
  policy_mismatch_rate?: number | null;
  near_miss_count?: number | null;
  near_miss_rate?: number | null;
  outcome_counts?: Record<string, number>;
}

export interface DecisionsPayload {
  fetched_at: string;
  response: {
    generated_at: string;
    org_id: string;
    mode: string;
    count: number;
    reports: DecisionReport[];
    summary: DecisionSummary;
  };
}

export interface VerifyCheck {
  key: string;
  label: string;
  verified: boolean;
  severity: "pass" | "warn" | "fail";
  detail: string;
}

export interface VerifyResult {
  verified: boolean;
  available: boolean;
  key_id: string | null;
  artifacts_checked: number;
  /** "2.0" or "2.1"; absent when no usable proof bundle was found. */
  proof_bundle_version?: string;
  /** JSON Pointers of the signed documents that verified, in bundle order. */
  verified_artifact_paths: string[];
  checks: VerifyCheck[];
}

export interface ReproducibilityAssessment {
  posture: "reproduction_ready" | "incomplete" | "signature_only";
  detail: string;
  inputs: Array<{ key: string; label: string; present: boolean; value: string | null }>;
}

export interface DossierPayload {
  dossier_id: string;
  jwks_url?: string;
  verification: VerifyResult;
  reproducibility: ReproducibilityAssessment;
  payload: Record<string, unknown>;
}

export interface ConnectStart {
  authorize_url: string;
}

export interface WorkspaceState {
  followup_contact_provided?: boolean;
  enforcement_enabled: boolean;
  enforcement_available: boolean;
  enforcement_reverted: boolean;
  governed_used: number;
  governed_limit: number | null;
  remaining: number | null;
  warn_at: number;
  warn: boolean;
  at_cap: boolean;
  provisional: boolean;
  subscribe_url: string;
}

export interface PendingApproval {
  evaluation_id: string;
  decision_type: string;
  outcome: string;
  mode: string;
  policy_version: string;
  /** A number from the cases-backed route; a numeric string from older daemons. */
  amount: number | string | null;
  channel: string | null;
  dossier_id: string | null;
  created_at: string;
  override_status: string | null;
  /** From the cases API (absent on the legacy route): the case and its card. */
  case_id?: string;
  headline?: string;
  reason?: string;
  deadline?: string | null;
  overdue?: boolean;
  /** Where a person decides it, in Decionis; https only. */
  open_url?: string;
}

/** One action path's shadow traffic and Decionis's recommendation for it. */
export interface ShadowPath {
  path_key: string;
  workflow_key: string | null;
  decision_type: string;
  total: number;
  would_allow: number;
  would_block: number;
  would_escalate: number;
  review_required: number;
  non_allow_rate: number;
  last_seen_at: string;
  /** CANDIDATE_FOR_ENFORCEMENT, REVIEW_POLICY_BOUNDARY or COLLECT_MORE_TRAFFIC. */
  recommendation: string;
}

export interface ShadowReportPayload {
  window_days: number;
  since: string;
  shadow_evaluations: number;
  paths: ShadowPath[];
}

export interface ApprovalsPayload {
  approvals: PendingApproval[];
  count: number;
}

export interface DemoScenario {
  id: string;
  label: string;
  description: string;
  /** The daemon's expected grouping, named in the protocol's own outcome vocabulary. */
  lane: "APPROVE" | "REJECT" | "ESCALATE";
}

export interface DemoScenariosPayload {
  scenarios: DemoScenario[];
  count: number;
  notice: string;
}

export interface DemoEvaluationResult {
  scenario_id: string;
  label: string;
  lane: DemoScenario["lane"];
  outcome: string;
  mode: string;
  policy_version: string;
  evaluation_id: string;
  dossier_id: string;
  confidence: number;
}

export interface ClaimStart {
  claim_url: string;
  expires_in: number;
}

export interface UpdateInfo {
  current_version: string;
  latest_version?: string;
  update_available: boolean;
  checked: boolean;
}

export class BackendError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface Transport {
  request(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<unknown>;
}

function parseErrorBody(status: number, body: unknown): BackendError {
  if (body && typeof body === "object" && "error" in body) {
    const inner = (body as { error: { code?: string; message?: string } }).error;
    return new BackendError(status, inner.code ?? "error", inner.message ?? `Decionis answered with an error (HTTP ${status}). Try again in a moment.`);
  }
  return new BackendError(
    status,
    "error",
    `Decionis answered with an error (HTTP ${status}). Try again in a moment.`,
  );
}

/** Runs inside Docker Desktop: requests ride the extension socket. */
function desktopTransport(): Transport | null {
  try {
    const ddClient = createDockerDesktopClient();
    const service = ddClient.extension.vm?.service;
    if (!service) return null;
    return {
      async request(method, path, body) {
        try {
          if (method === "GET") return await service.get(path);
          if (method === "POST") return await service.post(path, body);
          if (method === "PUT") return await service.put(path, body);
          return await service.delete(path);
        } catch (raw) {
          const err = raw as { statusCode?: number; message?: unknown };
          let parsed: unknown = err.message;
          if (typeof err.message === "string") {
            try {
              parsed = JSON.parse(err.message);
            } catch {
              parsed = undefined;
            }
          }
          throw parseErrorBody(err.statusCode ?? 500, parsed);
        }
      },
    };
  } catch {
    return null;
  }
}

/** vite dev fallback: same-origin /api, proxied to the daemon's loopback
 * listener by vite (see vite.config.ts). */
function devTransport(): Transport {
  const base = "";
  return {
    async request(method, path, body) {
      const response = await fetch(base + path, {
        method,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      const parsed = text ? (JSON.parse(text) as unknown) : undefined;
      if (!response.ok) throw parseErrorBody(response.status, parsed);
      return parsed;
    },
  };
}

export class BackendClient {
  private readonly transport: Transport;

  constructor() {
    this.transport = desktopTransport() ?? devTransport();
  }

  status(): Promise<DaemonStatus> {
    return this.transport.request("GET", "/api/status") as Promise<DaemonStatus>;
  }

  update(): Promise<UpdateInfo> {
    return this.transport.request("GET", "/api/update") as Promise<UpdateInfo>;
  }

  connect(
    input:
      | { email: string; password: string; base_url?: string }
      | { enrollment_token: string; base_url?: string }
      | { org_id: string; api_key: string; base_url?: string },
  ): Promise<DaemonStatus> {
    return this.transport.request("PUT", "/api/connection", input) as Promise<DaemonStatus>;
  }

  /**
   * Automatic signup: asks the daemon to create a workspace with no account
   * and no input at all. Used once, on first open. The daemon sends its
   * persisted installation id with the request, so a repeat install lands
   * back in its existing workspace (`reused`) or is told that workspace now
   * belongs to an account (`claimed`) instead of minting a new one.
   */
  connectAuto(baseUrl?: string, contactEmail?: string): Promise<AutoConnectStatus> {
    const body = {
      ...(baseUrl?.trim() ? { base_url: baseUrl.trim() } : {}),
      ...(contactEmail ? { contact_email: contactEmail } : {}),
    };
    return this.transport.request("POST", "/api/connect/auto", body) as Promise<AutoConnectStatus>;
  }

  /** Starts a one-click connect; the returned URL opens in the browser. */
  connectStart(baseUrl?: string): Promise<ConnectStart> {
    const body = baseUrl && baseUrl.trim() ? { base_url: baseUrl.trim() } : {};
    return this.transport.request("POST", "/api/connect/start", body) as Promise<ConnectStart>;
  }

  /** Opens a URL in the host browser (Docker Desktop) or a new tab (dev). */
  openExternal(url: string): void {
    try {
      createDockerDesktopClient().host.openExternal(url);
      return;
    } catch {
      // Outside Docker Desktop (vite dev): plain browser behavior.
    }
    window.open(url, "_blank", "noopener");
  }

  /** Enforcement state and the free governed-decision allowance. */
  workspace(): Promise<WorkspaceState> {
    return this.transport.request("GET", "/api/workspace") as Promise<WorkspaceState>;
  }

  saveWorkspaceContact(email: string): Promise<{ provided: boolean }> {
    return this.transport.request("PUT", "/api/workspace/contact", { email }) as Promise<{ provided: boolean }>;
  }

  /** Entries awaiting a person's review. */
  approvals(): Promise<ApprovalsPayload> {
    return this.transport.request("GET", "/api/approvals") as Promise<ApprovalsPayload>;
  }

  /** What enforcement would change on shadow traffic, path by path. */
  shadowReport(): Promise<ShadowReportPayload> {
    return this.transport.request("GET", "/api/shadow-report") as Promise<ShadowReportPayload>;
  }

  /** The daemon's fixed, non-executing policy-check proposals. */
  demoScenarios(): Promise<DemoScenariosPayload> {
    return this.transport.request("GET", "/api/demo/scenarios") as Promise<DemoScenariosPayload>;
  }

  /** Evaluates one fixed proposal against the connected workspace. */
  evaluateDemoScenario(scenarioId: string): Promise<DemoEvaluationResult> {
    return this.transport.request("POST", "/api/demo/evaluate", {
      scenario_id: scenarioId,
    }) as Promise<DemoEvaluationResult>;
  }

  /** Mints a claim URL for this workspace; the browser finishes the claim. */
  startClaim(): Promise<ClaimStart> {
    return this.transport.request("POST", "/api/workspace/claim", {}) as Promise<ClaimStart>;
  }

  /** Turns enforcement on or off. Throws BackendError on refusal. */
  setEnforcement(enabled: boolean): Promise<WorkspaceState> {
    return this.transport.request("PUT", "/api/workspace/enforcement", {
      enabled,
    }) as Promise<WorkspaceState>;
  }

  disconnect(): Promise<unknown> {
    return this.transport.request("DELETE", "/api/connection");
  }

  decisions(mode: string, limit: number): Promise<DecisionsPayload> {
    const query = new URLSearchParams({ mode, limit: String(limit) });
    return this.transport.request("GET", `/api/decisions?${query.toString()}`) as Promise<DecisionsPayload>;
  }

  dossier(dossierId: string): Promise<DossierPayload> {
    return this.transport.request("GET", `/api/dossiers/${encodeURIComponent(dossierId)}`) as Promise<DossierPayload>;
  }
}
