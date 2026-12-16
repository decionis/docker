/**
 * Where the extension stands. "Checking" and "backend not responding" are
 * not "not connected": a person who sees "Not connected" reaches for Connect,
 * which cannot work while the backend is down or the workspace is still
 * being set up.
 */
export type ConnectionPhase =
  | "checking"
  | "unreachable"
  | "setting_up"
  | "not_connected"
  | "connected";

export type SetupState = "idle" | "running" | "failed";

export function connectionPhase(input: {
  /** The daemon's status has been asked for at least once. */
  checked: boolean;
  /** The last status request answered. */
  reachable: boolean;
  connected: boolean;
  setup: SetupState;
}): ConnectionPhase {
  if (!input.checked) return "checking";
  if (!input.reachable) return "unreachable";
  if (input.connected) return "connected";
  if (input.setup === "running") return "setting_up";
  return "not_connected";
}
