import { BACKEND_UNREACHABLE, isDaemonAnswer, sentence } from "./ErrorWords";

/**
 * What to tell someone whose email-and-password sign-in did not connect.
 *
 * The password route only knows accounts that set a Decionis password. People
 * who sign in with Google, GitHub or single sign-on have no password there,
 * so a rejected password is most often the wrong door rather than a typo:
 * point them at the browser sign-in, which works for every account.
 */
export function signInErrorMessage(raw: unknown): string {
  if (!isDaemonAnswer(raw)) return BACKEND_UNREACHABLE;
  const said = sentence(raw.message, "Sign-in did not complete.");
  if (raw.code === "invalid_credentials") {
    return `${said} If you sign in to Decionis with Google, GitHub or single sign-on, use Continue in browser instead.`;
  }
  if (raw.code === "no_workspace") {
    return `${said} Use Continue in browser to create one.`;
  }
  return said;
}
