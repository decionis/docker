/**
 * Error copy in one place: every message names what went wrong and what to
 * do next. The daemon's own answers pass through as sentences; anything that
 * is not a daemon answer means the extension's backend did not reply at all.
 */

/** Shown when the extension's backend did not answer the UI at all. */
export const BACKEND_UNREACHABLE =
  "The extension's background service is not answering. Restart Docker Desktop, then try again.";

/** The shape of a BackendError: what the daemon answered, by code. */
export interface DaemonAnswer {
  code: string;
  message: string;
}

export function isDaemonAnswer(raw: unknown): raw is DaemonAnswer {
  return (
    raw instanceof Error &&
    typeof (raw as Partial<DaemonAnswer>).code === "string" &&
    typeof raw.message === "string"
  );
}

/** The daemon answers in fragments ("that account has no …"); show sentences. */
export function sentence(text: string, fallback: string): string {
  const trimmed = text.trim();
  if (trimmed === "") return fallback;
  const capitalised = trimmed[0].toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capitalised) ? capitalised : `${capitalised}.`;
}

/** What to show for a failed call to the extension's backend. */
export function errorWords(raw: unknown): string {
  if (!isDaemonAnswer(raw)) return BACKEND_UNREACHABLE;
  return sentence(raw.message, "Decionis did not say what went wrong. Try again in a moment.");
}
