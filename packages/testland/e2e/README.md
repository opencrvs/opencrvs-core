# e2e testing

### Run against localhost

`pnpm e2e-dev`

### Run against a deployed environment

`NODE_TLS_REJECT_UNAUTHORIZED=0 DOMAIN=<your-env>.opencrvs.dev pnpm e2e`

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

Each shard uploads a `playwright-report-*` artifact, kept for 30 days. It holds the HTML report and the traces. For `develop` and for PRs to `develop`, each shard also uploads `retries-shard-<n>-attempt-<run attempt>`, kept for 7 days. It holds the `retries/retries.json` that `retry-reporter.ts` writes.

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
