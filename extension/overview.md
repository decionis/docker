<!--
  Docker Hub overview for decionis/desktop-extension. This committed file is
  the source of truth (rules/discovery.rules.md Rule 2.1): CI pushes it to
  Hub on every release; never edit only in the Hub UI.

  Link sweep 2026-12-17:
    - https://docs.decionis.com/quickstart -> HTTP 200
    - https://docs.decionis.com/agentsafe -> HTTP 200
    - https://docs.decionis.com/decision-dossier -> HTTP 200
    - https://decionis.com/shadow-mode -> HTTP 200
    - https://decionis.ai/mcp -> HTTP 200
    - https://github.com/decionis/docker -> HTTP 200
    - the review and readiness capture is pinned to e16931fd
    - the four decision and dossier captures are pinned to a0eebba4
-->

# Decionis for Docker Desktop

Decide what your AI agents may do before they act, and keep a signed record
of every decision.

![Cases waiting on a person, earliest deadline first, above the Enforcement card with Decionis's reading of which kinds of action are ready to enforce](https://raw.githubusercontent.com/decionis/docker/e16931fd6727030cec94b61f30989f3f9ddcb7e5/docs/screenshots/0.2.0-1-review-and-readiness.png)

An agent with a valid credential can still do something nobody meant it to
do. Decionis sits between the agent's intent and the action: it checks each
proposed action against your workspace's published policy, says whether it
may go ahead, must wait for a person, or must not run, and signs a Decision
Dossier you can verify yourself, offline.

This extension is the Decionis console inside Docker Desktop. It installs in
one step, creates a workspace on first run, and starts in shadow: every
decision is recorded and nothing is gated.

## What you can do

- **See every decision in plain words.** Each one says what happens ("Runs",
  "Waits for a person", "Stopped", or "Would …" in shadow), with the wire
  verdict beside it and the policy version and reason in the details.
- **Watch what is waiting on a person.** Cases are listed earliest deadline
  first, overdue ones marked, each saying whether it was decided under
  enforcement or in shadow, with a link to decide it in Decionis. The people your workspace names make that call; the extension
  shows the queue and cannot approve anything.
- **Know when shadow is ready to enforce.** The Enforcement card puts the
  switch next to Decionis's reading of your recent shadow decisions, per kind
  of action: which are ready, which need a policy review first, and which
  need more traffic. Turning enforcement on stays your call, and the
  extension names what is not ready before it does.
- **Check a signed record yourself.** Open any decision's Decision Dossier;
  the extension verifies its Ed25519 signatures on this machine against
  Decionis's published keys, says what each check found, and gives you the
  command to verify the downloaded file without the extension.
- **Try a policy in one click.** The Docker policy pack asks your workspace's
  policy about ten fixed actions (reads, destructive actions, high-value
  changes) in shadow. Nothing is run and nothing is gated; the results land
  in the decision feed.

## Decision records in Docker Desktop

The Docker policy pack recorded ten shadow decisions. Three actions would
run, four would wait for a person and three would be stopped.

![Decision records in Docker Desktop showing all ten actions, their verdicts and the policy rules that decided them](https://raw.githubusercontent.com/decionis/docker/a0eebba43d96e98eb2bad6af90ca05bf9013c9a0/docs/screenshots/desktop-decision-records.jpg)

**ESCALATE.** Open **Details** on `deployment.promote` to see which rule
would send the deployment to a person for approval.

![Deployment promotion details showing ESCALATE and the high-value rule in the Docker Desktop starter policy](https://raw.githubusercontent.com/decionis/docker/a0eebba43d96e98eb2bad6af90ca05bf9013c9a0/docs/screenshots/desktop-escalate-details.jpg)

**ALLOW.** The details for `container.list` show that the read-only rule
would let the agent list containers.

![Container listing details showing ALLOW and the read-only rule in the same policy](https://raw.githubusercontent.com/decionis/docker/a0eebba43d96e98eb2bad6af90ca05bf9013c9a0/docs/screenshots/desktop-allow-details.jpg)

**Signed Decision Dossier.** Open **Record** on the deployment decision to see
its signature checks. **Download JSON** saves the dossier, and the command in
the panel verifies the saved file against Decionis's published signing keys.

![Verified signed deployment dossier in Docker Desktop with the signing key, download button and independent verification command](https://raw.githubusercontent.com/decionis/docker/a0eebba43d96e98eb2bad6af90ca05bf9013c9a0/docs/screenshots/desktop-signed-dossier.jpg)

## Install

Until the extension is listed in the Docker Desktop Extensions Marketplace,
allow non-marketplace extensions (Docker Desktop → Settings → Extensions),
then install it:

```bash
docker extension install decionis/desktop-extension:0.2.1
```

Open the **Decionis** tab, enter the email where the team can follow up, and
select **Create workspace**. Returning installations reconnect to their workspace.

## First run

1. **Run the policy pack.** Ten decisions appear in the feed, each with a
   signed record.
2. **Put your own agent in front of Decionis.** AgentSafe, the open-source
   runtime for Decionis Control, sits between an agent and the APIs it
   calls. `npx @decionis/agentsafe test` tries it on your machine first: it
   sends the same requests directly, in shadow and under enforcement to a
   synthetic target, and installs nothing. See the
   [AgentSafe guide](https://docs.decionis.com/agentsafe).
3. **Claim the workspace** to keep it. The first-run workspace has no owner,
   runs in shadow only, and is lost if the extension is removed. **Claim
   workspace** makes it yours in the browser and keeps every decision
   already recorded.

Already have a Decionis account? Open **Settings** and choose **Continue in
browser**. It works for Google, GitHub and single sign-on accounts, and the
extension gets its own credential: there is no workspace ID or API key to
copy.

## What the words mean

The extension leads with what happens to the action. The wire verdict sits
beside it, and the outcome Decionis returned is in the decision details.

| Shown | In shadow | Verdict | Returned outcome |
| ----- | --------- | ------- | ---------------- |
| Runs | Would run | `ALLOW` | `APPROVE` |
| Waits for a person | Would wait for a person | `ESCALATE` | `ESCALATE` |
| Waits for review | Would wait for review | `ESCALATE` | `REVIEW` |
| Stopped | Would be stopped | `BLOCK` | `REJECT` |

An outcome this version does not know is shown exactly as returned, with no
verdict guessed for it.

## Shadow and enforcement

In shadow, Decionis decides and records every action and gates nothing, so
you can see what your policy would do to real traffic before it does
anything. When the Enforcement card says a kind of action is ready, turn on
**Enforce decisions** in the same card; the extension asks first, names what
changes, and lists any kind of action Decionis does not read as ready yet.
Enforcement needs a claimed workspace. Read more about
[shadow mode](https://decionis.com/shadow-mode).

## Security

- The workspace credential is held by the extension's backend only, never
  the UI.
- The extension mounts no Docker Engine socket and no host paths, and ships
  no host binaries.
- Dossier verification runs locally against the published keys. A record
  that fails is labelled "Verification failed" and should not be relied on.
- Apart from calls to Decionis, the extension reads only its own public
  Docker Hub tags, anonymously, to tell you when a newer version is out.

## Troubleshooting

- **"Backend not responding".** The extension's backend did not answer.
  Choose **Try again**; if that does not help, restart Docker Desktop.
- **Workspace setup failed.** Choose **Try again**, or **Connect another
  way** to sign in through the browser or paste an enrollment token.
- **Email and password rejected.** That route knows only accounts with a
  Decionis password. Use **Continue in browser** instead.
- **"Not signed" on a record.** The decision carries no signature, so it
  cannot be checked. "Verification failed" means the signature or the
  signed content does not check out.
- **No Enforce decisions switch.** The workspace is not claimed yet, so it
  runs in shadow only. Claim it from the Enforcement card, then turn
  enforcement on.
- **"Connected, not syncing".** The workspace is connected but Decionis did
  not answer the last reads. Each section says what it could not read and
  offers **Try again**.

## The local evaluator (no account)

The [`decionis/mcp`](https://hub.docker.com/r/decionis/mcp) image is the
Decionis MCP server for AI coding agents: it evaluates candidate actions
against a repository's `DECIONIS_POLICY.md` with zero network, zero
credentials, nothing recorded. See [decionis.ai/mcp](https://decionis.ai/mcp).

## Support and license

- Quickstart: https://docs.decionis.com/quickstart
- Decision Dossier: https://docs.decionis.com/decision-dossier
- Source and issues: https://github.com/decionis/docker
- License: Apache-2.0
