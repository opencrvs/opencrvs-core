# e2e testing

### Run against localhost

`pnpm e2e-dev`

### Run against a deployed environment

`NODE_TLS_REJECT_UNAUTHORIZED=0 DOMAIN=<your-env>.opencrvs.dev pnpm e2e`

The tests import `@opencrvs/toolkit` from its `dist` directory, and no E2E command builds it. Before you run the tests, also with `pnpm e2e` or `pnpm e2e-dev`, build it with `nx run @opencrvs/toolkit:build`. CI builds it with `pnpm --dir packages/toolkit build:all`. If you do not build it, the import fails with `Cannot find module .../@opencrvs/toolkit/dist/api/index.js`.

## How to write a test

[See how to write a test that is not flaky](./HOW-TO-WRITE-A-TEST.md)

## How E2E CI sharding works

[See how CI shards are planned and run](./SHARDING.md)

## Where E2E runs on CI

| The E2E run is for               | Workflow                                                                           | Repository                                  |
| -------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------- |
| A PR to `develop`                | `deploy-to-feature-environment.yml`. Its `run-e2e-tests` job calls `e2e-tests.yml` | `opencrvs/opencrvs-core`                    |
| A push to `develop`              | `deploy-and-e2e.yml`. `build-images-from-branch.yml` in core starts it             | `opencrvs/opencrvs-testland-infrastructure` |
| A PR to a `release/X.Y.x` branch | `deploy-and-e2e.yml`                                                               | `opencrvs/e2e`                              |

Each shard uploads a `playwright-report-*` artifact, kept for 30 days. It holds the HTML report, and the screenshots and error context of each failed attempt. It holds a trace only for the first retry of a test, because `playwright.config.ts` sets `trace: 'on-first-retry'`. Thus, the failed first attempt has no trace, and the second and third retries on CI have no trace either. To keep the trace of each failed attempt for one spec, put `test.use({ trace: 'retain-on-failure' })` at the top level of the spec file. Playwright refuses `trace` in a `test.describe`, because it is a worker-scoped option. For `develop` and for PRs to `develop`, each shard also uploads `retries-shard-<n>-attempt-<run attempt>`, kept for 7 days. It holds the `retries/retries.json` that `retry-reporter.ts` writes.

For a push to `develop`, `deploy-and-e2e.yml` in `opencrvs/opencrvs-testland-infrastructure` reads the domain of the environment from `${{ vars.DOMAIN }}`. A token without access gets HTTP 403 when it reads the variable. `deploy-and-e2e.yml` uses `concurrency: e2e` with `cancel-in-progress: true`, and it clears all data before it deploys. Do not run tests against that environment while CI uses it.

## How to debug E2E tests on CI

1. Find the failed run in the repository and the workflow that [Where E2E runs on CI](#where-e2e-runs-on-ci) gives
2. Locate the failing test(s)
3. In the artifacts of the run, download the `playwright-report-*` artifact of the shard that failed
4. Unzip the downloaded artifact

   ### CLI approach

   5. run `npx playwright show-report path-to-unzipped-report` and open the link (`Serving HTML report at http://localhost:9323.`)
   6. Select the failing test
   7. Detailed view of the case is opened
   8. Further down, you see screenshots taken during the failure and trace.
   9. Click `trace` thubmnail

   ### Click through UI approach

   5. Open the `index.html` file in browser
   6. Select the failing test
   7. Detailed view of the case is opened
   8. Further down, you see screenshots taken during the failure and trace.
   9. Download `trace`
   10. Open browser, go to https://trace.playwright.dev
   11. Open the previously downloaded trace .zip

You are now able to debug the failed test case as it would have happened on your local environment

`playwright.config.ts` sets `trace: 'on-first-retry'`. Thus, for a flaky test, the trace in the report is from the retry, not from the failed first attempt. The error and the source lines of the failed attempt are in the `data/*.md` error-context file of the report.

![alt text](e2e-debug-steps.png 'E2E debug steps')

### Read a failed attempt that has no trace

The HTML report shows the step tree, the errors and the attachments of each attempt, also when the attempt has no trace. In the detailed view of the test, select the tab of the attempt (`Run` or `Retry #1`). Each step shows its duration and its line in the spec or helper.

To read the report without a browser: `index.html` keeps the report data as a base64 zip in `<template id="playwrightReportBase64">`. Decode the zip and read its JSON files. Each spec file has one JSON file, with the results, the errors and the steps of each attempt.
