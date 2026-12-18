# Auth Rev

Auth Rev is an [Agent Skill](https://agentskills.io/specification) that helps
coding agents review authentication and authorization. It traces a request
from the client to the server code that grants access, then checks the
decision with local tests.

A user requests a private report and leaves the workspace before the report
is ready. **Should the worker still send it?** Auth Rev follows the request
through the queue, checks when the project requires membership, and tests
what reaches the recipient.

[Quick start](#quick-start) · [Example report](#example-report) ·
[Review guides](#review-guides) · [Installation options](#installation-options) ·
[Supported agents](#supported-agents) · [Troubleshooting](#troubleshooting)

## Quick start

Install [Auth Rev from npm](https://www.npmjs.com/package/auth-rev) in the
project you want to review. Choose one of the following methods.

### Install with npx skills

In a project with a `package.json`, install the package and use the
[Skills CLI](https://github.com/vercel-labs/skills/blob/main/docs/commands.md#skills-sync)
to sync the bundled skill. Use Node.js 22.20 or later.

```sh
npm install --save-dev auth-rev@latest
npx skills sync --include auth-rev --no-remote
```

The CLI reads the skill from `node_modules/auth-rev`. To choose agents
explicitly, see [Skills CLI options](#skills-cli). For OMP or the Auth Rev
selection menu, use the interactive installer below.

### Choose agents interactively

Run the npm installer in your target directory. This option works without a
`package.json` and leaves project dependencies unchanged.

```sh
npx auth-rev@latest
```

1. **Choose agents.** Type to filter the list. Move with ↑ and ↓, press
   Space to select or deselect an agent, then press Enter to continue.
   Selections stay checked while you search for other agents.
2. **Choose a scope.** Select Project for the current directory or Global
   for your user account. Project-only agents require Project.
3. **Review the folders.** Agents that share a folder need just one copy.
   Press Enter to install, Esc to go back, or Ctrl+C to cancel.

```text
  AUTH REV     1 / 3   Choose agents

  Search  Type to filter
  2 selected   2 of 80
    [x] Claude Code              claude-code
  > [x] Codex                    codex
    [ ] Antigravity              antigravity
    [ ] OMP (Oh My Pi)           omp
    [ ] Cursor                   cursor
```

On the first screen, Ctrl+A toggles all matching agents. Esc clears the
search, then cancels if the search is empty. No skill files are written
until you confirm the installation.

### Start a review

Open the project in your coding agent and ask for a review. In
[Codex](https://developers.openai.com/codex/skills/), use `$auth-rev`. In
[Claude Code](https://code.claude.com/docs/en/skills), use `/auth-rev`.
You can also select the skill by name in agents that offer a skill picker.

```text
Use auth-rev to review login, registration, and API permissions.
Reproduce issues in local tests, fix confirmed defects, and show
which tests passed before and after each change.
```

Installation only copies or links the skill files. **By default, a review
includes code changes.** For a report without edits, ask for a read-only review.

```text
Use auth-rev in read-only mode. Trace how the app issues and revokes
sessions. Cite the relevant code and list any behavior you couldn't verify.
```

## Example report

This example comes from a local test project. Its policy requires workspace
membership both when a user requests a report and when the worker delivers it.

### Former members received queued reports

The scheduler checked membership when it accepted a request. The worker
later sent the report without checking whether the recipient still belonged
to the workspace.

| Test case | Before the fix | After the fix |
| --- | --- | --- |
| A current member requests a report | Delivered once | Delivered once |
| A member leaves before delivery | Delivered once | No delivery |
| Another eligible report follows the skipped job | Delivered once | Delivered once |
| A user requests a report from another workspace | Request denied | Request denied |

**Fix.** The worker now checks membership immediately before delivery. If a
recipient has lost access, the worker skips that job and continues processing
the queue.

**Test scope.** The tests used an in-memory queue and outbox. They verified
delivery permissions. The fixture supplied the user's identity directly, so
these tests say nothing about how the application authenticates users.

For your project, the agent reports the affected files and lines, the expected
rule, observed behavior, changes, test commands, and gaps in coverage.

## How a review works

1. **Establish the rule.** Who can perform the action, on which resource,
   in which workspace, and at what point in time? If the product rules are
   unclear, the agent flags the ambiguity.
2. **Trace the request.** The agent follows client calls through registered
   routes, middleware, and services to the code that returns data, issues a
   credential, or changes a record.
3. **Check the decision over time.** The agent follows session renewal,
   account recovery, membership changes, cached permissions, and delayed jobs.
4. **Test both outcomes.** An authorized request must succeed. A denied
   request must leave protected data unchanged and trigger no unauthorized
   work. The agent checks stored state and outgoing events alongside the response.
5. **Fix and retest.** Unless you requested a read-only review, the agent
   updates the shared control, keeps a regression test, and reruns related tests.

### Can a client flag grant access?

A client can use `isLoggedIn` to decide whether to show a button. The server
still has to verify the session and check permission for the specific action.
A server policy can return a boolean once it has checked those facts.

For a private document that only its owner may read, the expected results
look like this.

| Server session | What the client shows | Expected response |
| --- | --- | --- |
| Owner, active | Signed in | Document returned |
| Owner, active | Signed out | Document returned |
| Another user, active | Signed in | No private content |
| Expired or revoked | Signed in | No private content |

The second row represents a stale display. The test calls the server with a
valid owner session. If the flag exists only in the UI, the test leaves it
out of the request.

## Review guides

The [skill instructions](skills/auth-rev/SKILL.md) link to five guides.
A full review uses all five. A focused review uses the sections relevant to
your question.

| Guide | Questions it helps answer |
| --- | --- |
| [Trace a request](skills/auth-rev/references/trace.md) | Which component supplies each field? Which middleware runs before the protected operation? What can a browser, desktop, mobile, or offline client establish? |
| [Accounts and credentials](skills/auth-rev/references/identity.md) | When do registration, invitations, recovery, MFA, or passkeys grant access? How do sessions, JWTs, OAuth, OpenID Connect, and SAML fit together? |
| [Permissions across services](skills/auth-rev/references/access.md) | Do ownership, role, and tenant rules hold across REST, GraphQL, WebSockets, storage, webhooks, caches, and workers? |
| [Acceptance tests](skills/auth-rev/references/checks.md) | Which allowed and denied cases should the project cover? What should each test assert? |
| [Verification and reporting](skills/auth-rev/references/verification.md) | Did the test reach the intended control? What changed after the fix? What remains unverified? |

### Focused prompts

**Account recovery**

```text
Use auth-rev to trace password resets and MFA recovery. Check when
each flow issues a session and what happens to existing sessions.
```

**Workspace permissions**

```text
Use auth-rev to review this membership change. Check private documents,
active subscriptions, and scheduled exports after a member leaves.
Verify that owners and authorized collaborators retain access.
```

**Desktop client and API**

```text
Use auth-rev to trace entitlement checks from the desktop UI to the API.
Test what happens when the client still shows access after the server
revokes it.
```

**Frontend-only repository**

```text
Use auth-rev to document the authentication behavior this client expects
from the backend. List the server checks you can't verify and propose
acceptance tests for the backend team.
```

## Installation options

Choose one installer. The standalone installer provides the menu above.
The [Skills CLI](https://github.com/vercel-labs/skills) manages its own
selection prompts, links, and updates.

### Skills CLI

After installing the npm dependency, sync Auth Rev for selected agents in
the current project.

```sh
npx skills sync --include auth-rev --no-remote -a claude-code codex antigravity
```

If you prefer the Skills CLI's `add` command, point it at the installed
npm package instead of running `sync`.

```sh
npx skills add ./node_modules/auth-rev --skill auth-rev --project
```

Add `--copy` if your environment restricts symbolic links. The Skills CLI
uses its own agent list. For [OMP (Oh My Pi)](https://github.com/can1357/oh-my-pi/blob/main/docs/config-usage.md),
use `npx auth-rev@latest -a omp`.

### Standalone installer

The standalone installer requires Node.js 22 or later and has no runtime
dependencies. To list all supported agents or install for the first four
without opening the menu, run the corresponding command.

```sh
npx auth-rev@latest --list
npx auth-rev@latest -a claude-code -a codex -a antigravity -a omp
```

To install for every supported agent, preview the destinations first.
`--all` creates directories even for agents you don't use.

```sh
npx auth-rev@latest --all --dry-run
npx auth-rev@latest --all
```

| Option | Behavior |
| --- | --- |
| No options | Open the interactive agent picker, scope selector, and installation preview. |
| `-a ID`, `--agent ID` | Select an agent. Repeat the flag for each additional ID. |
| `--all` | Select every supported directory for the chosen scope. |
| `-g`, `--global` | Install under your home directory. Used alone, this targets `~/.agents/skills/auth-rev`. |
| `--dir PATH` | Use a custom skills directory. The installer appends `auth-rev`. |
| `--dry-run` | Preview destinations without writing files. |
| `--list` | Show all agent IDs and their project and user paths. |
| `--print` | Print the skill and all five guides without installing them. |
| `-h`, `--help` | Show command help. |

For scripts and CI, specify `--agent`, `--all`, or `--dir` to skip the menu.
Running without arguments requires an interactive terminal. A standalone
`--dry-run` previews the shared project folder, `.agents/skills/auth-rev`.

Use `--dir` on its own or with `--dry-run`. Choose either `--all` or individual
`--agent` flags. The installer validates the IDs before writing and copies
shared directories only once.

**Existing files are preserved.** If a destination already exists, the
installer skips it and continues with the remaining paths. An install exits
with status 1 if it skipped an existing path or encountered an error. Check
the output before retrying.

### Local and offline installation

From your target project, run the script from a local checkout. Replace the
example path with the location of this repository.

```sh
node /path/to/auth-rev-skill/bin/auth-rev.mjs --agent codex
```

Omit `--agent codex` to open the menu.

If you have a local npm archive, you can install from it offline.

```sh
npx --offline --yes --package=/path/to/auth-rev-0.3.0.tgz auth-rev --agent codex
```

For manual installation, copy the entire [auth-rev folder](skills/auth-rev)
into your agent's skills directory. Keep the `references/` folder alongside
`SKILL.md`. The optional `agents/openai.yaml` file supplies Codex UI metadata.

### Agents that accept plain text

Print the instructions and attach the output to your prompt.

```sh
node /path/to/auth-rev-skill/bin/auth-rev.mjs --print
```

If the agent has limited context, include the main instructions and only
the guides relevant to your task. If it cannot read your repository,
provide sanitized source excerpts and ask for a review and test plan.

## Supported agents

The standalone installer includes [80 agent IDs](bin/agents.json). It uses
the default paths from `skills@1.11.0` and adds native OMP support.
Several agents read the same directory.
The installer tests cover 53 project directories and 65 user directories.
They verify file placement. Individual agent interfaces and custom profiles
may behave differently.

| Agent ID | Project directory | User directory |
| --- | --- | --- |
| `claude-code` | `.claude/skills` | `~/.claude/skills` |
| `codex` | `.agents/skills` | `~/.agents/skills` |
| `antigravity` | `.agents/skills` | `~/.gemini/config/skills` |
| `omp` | `.omp/skills` | `~/.omp/agent/skills` |
| `cline` | `.agents/skills` | `~/.agents/skills` |
| `cursor` | `.agents/skills` | `~/.cursor/skills` |
| `gemini-cli` | `.agents/skills` | `~/.gemini/skills` |
| `github-copilot` | `.agents/skills` | `~/.copilot/skills` |
| `openclaw` | `skills` | `~/.openclaw/skills` |
| `opencode` | `.agents/skills` | `~/.config/opencode/skills` |
| `roo` | `.roo/skills` | `~/.roo/skills` |
| `windsurf` | `.windsurf/skills` | `~/.codeium/windsurf/skills` |

Use `--list` for the full list on your platform. The IDs `eve` and
`promptscript` support project installation only. The standalone installer
skips them when you combine `--all` and `--global`.

## Scope and privacy

Use Auth Rev on code you have permission to review. The skill directs the
agent to use local fixtures, temporary storage, and simulated providers.
Live probing, real credentials, binary patching, and production changes
are outside the review.

The installer runs locally. Your coding agent controls access to files,
commands, and external services. Check its permissions and the project's
test configuration before running unfamiliar code.

If the backend, a provider, or a deployment setting is unavailable, the
agent should identify the missing evidence. A passing test covers only
the components and conditions it exercised.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| The menu doesn't open | Run the standalone installer without arguments in a terminal. If you redirect input or output, specify the target with `--agent`. |
| The skill doesn't appear | Check the project root and confirm that the selected directory contains `auth-rev/SKILL.md`. Refresh the skill list or start a new session. |
| A guide is missing | Copy the full skill folder, including `references/`, or use `--print`. |
| The skill appears twice | Check for both project and user installations. Look for old symlinks before removing a duplicate. |
| The installer skipped a path | Back up local edits, move the old copy aside, and reinstall only the affected target. |
| Your agent uses a custom profile | Pass the actual skills directory to `--dir`. For a symlink, use its resolved path. |
| PowerShell blocks `npx` | Use `npx.cmd` and quote paths that contain spaces. |
| The agent can't run tests | Ask for a source review and a list of the missing dependencies, fixtures, or permissions. |

### Updates and removal

For npm installations managed by `skills sync`, update the dependency and
sync again. Use the same agent options as the original installation.

```sh
npm install --save-dev auth-rev@latest
npx skills sync --include auth-rev --no-remote
```

Use `npx skills list` to check the installation. For copies created with
`skills add`, use `npx skills remove auth-rev` before reinstalling.

For standalone copies, save any local edits before replacing the folder.
To uninstall, remove only the relevant `auth-rev` folder. Check whether
other agents share it first.

## Development

Run the installer tests and inspect the package contents from the repository root.

```sh
npm test
npm pack --dry-run
node bin/auth-rev.mjs
node bin/auth-rev.mjs --all --dry-run
npx skills add ./skills/auth-rev --list
```

The tests use temporary project and home directories. They cover shared
paths, existing installations, invalid arguments, custom directories, and
plain-text output. The [CI workflow](.github/workflows/test.yml) runs on
Windows and Linux and compares the installed package with the source files.

When adding an agent to [the path registry](bin/agents.json), supply its
project directory, user directory, and display name in that order.
Keep both paths relative to their respective roots. Use
`null` for a project-only agent. Run the tests and check the output of
`node bin/auth-rev.mjs --list` before submitting a change.

## License

All rights reserved. This project has no open-source license.
