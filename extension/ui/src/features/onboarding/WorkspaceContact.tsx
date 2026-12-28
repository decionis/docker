import { useState, type FormEvent } from "react";
import { Alert, Button, Stack, TextField } from "@mui/material";

interface Props {
  baseUrl?: string;
  mode: "create" | "save";
  provided?: boolean;
  onSave: (email: string) => Promise<boolean>;
}

export function WorkspaceContact({ baseUrl, mode, provided, onSave }: Props) {
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      if (await onSave(email.trim())) {
        setEmail("");
        setSaved(true);
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  if (saved) return <Alert severity="success" role="status">Contact email saved.</Alert>;
  if (provided) return null;
  return (
    <Stack component="form" onSubmit={submit} spacing={1} alignItems="flex-start">
      <TextField label="Email for workspace follow-up" type="email" autoComplete="email"
        value={email} onChange={(event) => setEmail(event.target.value)} required size="small" fullWidth
        inputProps={{ maxLength: 254 }}
        helperText={baseUrl ? `Send your address to ${baseUrl} so the team can follow up about this workspace.` : "The team can follow up about this workspace."} />
      {failed && <Alert severity="error">{mode === "create" ? "Could not create your workspace. Try again." : "Could not save your email. Check the address and try again."}</Alert>}
      <Button type="submit" variant="outlined" size="small" disabled={saving || !email.trim()}>
        {saving ? "Saving…" : mode === "create" ? "Create workspace" : "Save email"}
      </Button>
    </Stack>
  );
}
