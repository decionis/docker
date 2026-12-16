import { describe, expect, it } from "vitest";

import { BACKEND_UNREACHABLE } from "../src/services/ErrorWords";
import { signInErrorMessage } from "../src/services/SignInErrors";

/** Stands in for BackendClient's BackendError, whose module needs Docker Desktop. */
class BackendError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

describe("email and password sign-in errors", () => {
  it("points a rejected password at the browser sign-in", () => {
    const message = signInErrorMessage(
      new BackendError(401, "invalid_credentials", "that email and password did not match a Decionis account"),
    );
    expect(message).toBe(
      "That email and password did not match a Decionis account. If you sign in to Decionis with Google, GitHub or single sign-on, use Continue in browser instead.",
    );
  });

  it("offers the browser to an account with no workspace", () => {
    expect(
      signInErrorMessage(new BackendError(403, "no_workspace", "that account has no Decionis workspace yet")),
    ).toBe("That account has no Decionis workspace yet. Use Continue in browser to create one.");
  });

  it("keeps other answers as a sentence", () => {
    expect(
      signInErrorMessage(
        new BackendError(429, "account_locked", "too many failed attempts; wait a few minutes and try again"),
      ),
    ).toBe("Too many failed attempts; wait a few minutes and try again.");
    expect(signInErrorMessage(new BackendError(502, "upstream_unreachable", "Nothing was saved."))).toBe(
      "Nothing was saved.",
    );
  });

  it("says the backend is not answering and what to do", () => {
    expect(signInErrorMessage(new TypeError("fetch failed"))).toBe(BACKEND_UNREACHABLE);
  });
});
