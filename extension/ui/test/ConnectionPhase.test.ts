import { describe, expect, it } from "vitest";

import { connectionPhase } from "../src/services/ConnectionPhase";

const base = { checked: true, reachable: true, connected: false, setup: "idle" as const };

describe("the connection phase shown in the header", () => {
  it("says checking before the backend has answered once", () => {
    expect(connectionPhase({ ...base, checked: false, reachable: false })).toBe("checking");
  });

  it("never shows a backend that does not answer as merely not connected", () => {
    expect(connectionPhase({ ...base, reachable: false })).toBe("unreachable");
    expect(connectionPhase({ ...base, reachable: false, setup: "running" })).toBe("unreachable");
  });

  it("shows setting up while the first workspace is being created", () => {
    expect(connectionPhase({ ...base, setup: "running" })).toBe("setting_up");
  });

  it("falls back to not connected when setup is idle or failed", () => {
    expect(connectionPhase(base)).toBe("not_connected");
    expect(connectionPhase({ ...base, setup: "failed" })).toBe("not_connected");
  });

  it("is connected once the daemon says so", () => {
    expect(connectionPhase({ ...base, connected: true, setup: "running" })).toBe("connected");
  });
});
