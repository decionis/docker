import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useState } from "react";

export const AGENTSAFE_TEST_COMMAND = "npx @decionis/agentsafe test";
export const AGENTSAFE_QUICKSTART_URL =
  "https://github.com/decionis/agent-safe-pipeline/blob/master/docs/quickstart/README.md";

/**
 * The empty decision feed, the first time someone opens the extension.
 *
 * It says what will appear here and offers the two ways to make something
 * appear: the policy pack shown just above (Decionis deciding real proposals
 * in shadow, in this workspace) and AgentSafe, the open-source runtime for
 * Decionis Control, which is how an agent's own actions reach Decionis.
 */
export function FirstRunGuide(props: { onOpenExternal: (url: string) => void }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(AGENTSAFE_TEST_COMMAND);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false); // the command stays on screen to copy by hand
    }
  };

  return (
    <Stack spacing={2} sx={{ p: 3, maxWidth: "68ch" }}>
      <Box>
        <Typography variant="h6" component="h3" gutterBottom>
          No decisions yet
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Each action an agent asks Decionis about appears here: what it wanted to do, what
          Decionis decided, and a signed record you can verify.
        </Typography>
      </Box>

      <Box>
        <Typography variant="subtitle2" component="h4">
          See it decide now
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Run the Docker policy pack above. Decionis decides ten fixed actions in shadow, and the
          results land here.
        </Typography>
      </Box>

      <Box>
        <Typography variant="subtitle2" component="h4">
          Put your own agent in front of Decionis
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          AgentSafe, the open-source runtime for Decionis Control, sits between an agent and the
          APIs it calls. Try it on your machine first. It sends the same requests directly, in
          shadow and under enforcement to a synthetic target, and installs nothing.
        </Typography>
        <Stack direction="row" spacing={1} alignItems="center">
          <Box
            component="code"
            sx={{
              flex: 1,
              px: 1.5,
              py: 1,
              borderRadius: 1,
              border: 1,
              borderColor: "divider",
              fontFamily: "monospace",
              fontSize: "0.875rem",
              overflowX: "auto",
              whiteSpace: "nowrap",
            }}
          >
            {AGENTSAFE_TEST_COMMAND}
          </Box>
          <Button size="small" variant="outlined" onClick={() => void copy()}>
            {copied ? "Copied" : "Copy"}
          </Button>
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          To send your agent&apos;s decisions to this workspace, claim the workspace, create an API
          key for it in Decionis, and run <code>agentsafe login</code>.{" "}
          <Link
            component="button"
            variant="body2"
            onClick={() => props.onOpenExternal(AGENTSAFE_QUICKSTART_URL)}
          >
            AgentSafe quickstart
          </Link>
        </Typography>
      </Box>
    </Stack>
  );
}
