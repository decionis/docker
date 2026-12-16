import { describe, expect, it } from "vitest";
import { BACKEND_UNREACHABLE, errorWords } from "../src/services/ErrorWords";

class Answer extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

describe("error words", () => {
  it("passes the daemon's answer through as a sentence", () => {
    expect(errorWords(new Answer("not_found", "that dossier does not exist"))).toBe(
      "That dossier does not exist.",
    );
  });

  it("names the cause and a next step when the backend does not answer", () => {
    expect(errorWords(new TypeError("fetch failed"))).toBe(BACKEND_UNREACHABLE);
    expect(BACKEND_UNREACHABLE).toMatch(/Restart Docker Desktop/);
  });

  it("never shows an empty message", () => {
    expect(errorWords(new Answer("error", "  "))).toMatch(/Try again/);
  });
});
