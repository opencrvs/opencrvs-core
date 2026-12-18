# AGENTS.md — OpenCRVS Core

Guidance for AI coding agents working in this Node.js monorepo.

Docs: https://github.com/opencrvs/documentation

Prefer the existing docs for key concepts instead of re-deriving:

- **`ACTIONS.md`** — actions performed on an event record (core vs custom actions, event statuses, flag configurations, and action conditionals).
- **`ADMINISTRATIVE-HIERARCHY.md`** — administrative areas (jurisdictional hierarchy) vs locations (offices/health facilities)
- **`FORWARD-MERGE.md`** — how changes move from older release lines to newer lines and `develop`, and how to handle security fixes

## Running tasks

- Run every task via `nx run`, or `lerna run` (lerna is an nx front-end). Tasks have dependencies which nx resolves, see `nx.json`.
- Root scripts (typecheck, lint, test) run across all packages via lerna.
- A checkout can be shallow. Before `git log --since`, `git log --merges` or `git bisect`, run `git fetch --shallow-since=<date> origin develop` or `git fetch --unshallow`.

```bash
pnpm typecheck                             # or lint / test
nx run @opencrvs/gateway:test              # one package, dependencies resolved
lerna run test --scope @opencrvs/gateway   # equivalent
```

## Agent sandboxes

- The checkout can be shallow (`git rev-parse --is-shallow-repository` prints `true`). Then `git log -- <file>` shows only one commit. Use `gh api 'repos/opencrvs/opencrvs-core/commits?path=<file>&sha=develop'` to get the history of a file.
- A sandbox without root access and without the Chromium system libraries (for example `libnss3` and `libnspr4`) cannot run the E2E tests. Use the `playwright-report-*` artifacts of the CI run instead. See `packages/testland/e2e/README.md`.

## Communication

Write everything a person reads (chat replies, PRs, issues, commits, code comments, docs) in Simplified Technical English (ASD-STE100):

- Use short sentences, active voice, and common words. Put one topic in each sentence.
- Keep the subject near its verb. If a sentence needs nested clauses, split it.
- Keep small words that help the reader: "the file that the script reads", not "the file the script reads". Do not make text shorter by dropping them.
- Use plain verbs for code: "isFile() catches the error and returns `false`", not "isFile() swallows that".
- Break up a run of three or more nouns with prepositions: "the error in validation of the event config", not "event config validation error". Use domain terms from `CONTEXT.md` as they are written.
- Do not use nouns as verbs. Write "open a PR for this", not "PR this". Common verbs such as "log", "test" and "merge" are fine.
- Use the common phrase, not the clever or rare one. Do not use metaphors or dash asides.

## Coding standards

`docs/coding-standards/README.md`: read it before you write or review code. It names the area page for each type of change: services, countries, database, tests, client, infrastructure.

## Pull requests
After you open a PR or push to a PR branch, do not stop.
1. Run `gh pr checks --watch` and wait until all checks complete.
2. If a check fails, read the log (`gh run view --log-failed`), fix the root cause and push.
3. Read new review comments (`gh api repos/{owner}/{repo}/pulls/<n>/comments`) and fix the clear issues.
4. Repeat until all checks pass. After 10 rounds, stop and report the status.
Do not change, skip or weaken tests to make them pass.

## Agent skills

### Domain docs

Single-context: `CONTEXT.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Related repos

Load these lazily when a task needs them:

- **`opencrvs-countryconfig`** — country configuration service, form/certificate templates
- **`opencrvs-farajaland`** — synthetic demo country for testing and E2E
- **`opencrvs-integrationland`** - demo country with integrations to 3rd party systems (e.g. MOSIP, E-Signet)
- **`mosip-api`** — MOSIP identity system integration

## Release lines and forward merges

Read `FORWARD-MERGE.md` before you work on a `release/X.Y.x` or `forward-merge/*` branch. The rules:

- Make a fix on the oldest supported release line that has the bug, not on `develop`. The forward-merge workflow carries it to the newer lines.
- Never merge `develop` or a newer line into an older line.
- On a `forward-merge/*` branch, keep the target line's code, behaviour and versions (`package.json`, Helm charts). Apply each change from the source line to the target line's code, and leave out a change that does not apply.
- Do not push a security fix under embargo to a public branch or PR. Use the advisory's private fork.
