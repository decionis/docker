/** The shape of a BackendError: what the daemon answered, by code. */
interface DaemonAnswer {
  code: string;
  message: string;
}

function isDaemonAnswer(raw: unknown): raw is DaemonAnswer {
  return (
    raw instanceof Error &&
    typeof (raw as Partial<DaemonAnswer>).code === "string" &&
    typeof raw.message === "string"
  );
}

/**
 * What to tell someone whose email-and-password sign-in did not connect.
 *
 * The password route only knows accounts that set a Decionis password. People
 * who sign in with Google, GitHub or single sign-on have no password there,
 * so a rejected password is most often the wrong door rather than a typo:
 * point them at the browser sign-in, which works for every account.
 */
export function signInErrorMessage(raw: unknown): string {
  if (!isDaemonAnswer(raw)) return "The Decionis daemon is not reachable.";
  const said = sentence(raw.message);
  if (raw.code === "invalid_credentials") {
    return `${said} If you sign in to Decionis with Google, GitHub or single sign-on, use Continue in browser instead.`;
  }
  if (raw.code === "no_workspace") {
    return `${said} Use Continue in browser to create one.`;
  }
  return said;
}

/** The daemon answers in fragments ("that account has no …"); show sentences. */
function sentence(text: string): string {
  const trimmed = text.trim();
  if (trimmed === "") return "Sign-in did not complete.";
  const capitalised = trimmed[0].toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capitalised) ? capitalised : `${capitalised}.`;
}
