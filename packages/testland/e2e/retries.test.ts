/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * OpenCRVS is also distributed under the terms of the Civil Registration
 * & Healthcare Disclaimer located at http://opencrvs.org/license.
 *
 * Copyright (C) The OpenCRVS Authors located at https://github.com/opencrvs/opencrvs-core/blob/master/AUTHORS.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const REPORTER = path.join(__dirname, 'retry-reporter.ts')
const SUMMARISER = path.join(__dirname, 'summarise-retries.mjs')
const PLAYWRIGHT = path.join(__dirname, '../node_modules/@playwright/test')

const FLAKY_TITLE = 'passes on the second attempt'

/**
 * Two tests start a real Playwright process. Playwright compiles the reporter
 * and runs a test two times. On a slow CI runner, this can take more than the
 * 5 seconds that vitest gives a test by default.
 */
const TEST_TIMEOUT_MS = 60_000
/** Stops a child process that hangs, so that the test fails with a clear error. */
const CHILD_TIMEOUT_MS = 30_000

const FAILED_TEST = {
  file: 'packages/testland/e2e/testcases/team/user-office-change.spec.ts',
  line: 191,
  title: 'user loses access when the office changes',
  outcome: 'unexpected',
  attempts: [
    { status: 'failed', durationMs: 80860, error: 'Error: expect failed' },
    { status: 'failed', durationMs: 51016, error: 'Error: expect failed' }
  ],
  retryCostMs: 80860,
  firstError: 'Error: expect failed'
}

const FLAKY_TEST = {
  file: 'packages/testland/e2e/testcases/birth/declaration.spec.ts',
  line: 42,
  title: 'declaration is sent for approval',
  outcome: 'flaky',
  attempts: [
    { status: 'timedOut', durationMs: 180026, error: 'Test timeout' },
    { status: 'passed', durationMs: 51016, error: '' }
  ],
  retryCostMs: 180026,
  firstError: 'Test timeout'
}

let workDir: string

beforeEach(() => {
  workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'retries-test-'))
})

afterEach(() => {
  fs.rmSync(workDir, { recursive: true, force: true })
})

/** The environment of a child process, without the GitHub Actions variables of the CI job. */
function childEnv(extra: Record<string, string> = {}) {
  const env = { ...process.env }
  delete env.GITHUB_ACTIONS
  delete env.GITHUB_WORKSPACE
  delete env.GITHUB_STEP_SUMMARY
  delete env.GITHUB_OUTPUT
  return { ...env, ...extra }
}

/** Runs Playwright with the retry reporter on one test that fails on its first attempt. */
function runFlakyTest() {
  const runDir = path.join(workDir, 'run')
  fs.mkdirSync(runDir)
  fs.writeFileSync(
    path.join(runDir, 'flaky.spec.mjs'),
    [
      `import { test, expect } from '${path.join(PLAYWRIGHT, 'index.mjs')}'`,
      `test('${FLAKY_TITLE}', ({}, testInfo) => {`,
      '  expect(testInfo.retry).toBe(1)',
      '})',
      "test('passes on the first attempt', () => {})"
    ].join('\n')
  )
  const result = spawnSync(
    process.execPath,
    [
      path.join(PLAYWRIGHT, 'cli.js'),
      'test',
      `--reporter=${REPORTER}`,
      '--retries=1',
      '--workers=1'
    ],
    {
      cwd: runDir,
      env: childEnv(),
      encoding: 'utf8',
      timeout: CHILD_TIMEOUT_MS
    }
  )
  expect(result.status, result.error?.message ?? result.stderr).toBe(0)
  return JSON.parse(
    fs.readFileSync(path.join(runDir, 'retries', 'retries.json'), 'utf8')
  )
}

/** Puts a retries.json in the folder of a shard artifact, as download-artifact does. */
function writeArtifact(shard: number, content: unknown) {
  const dir = path.join(
    workDir,
    'artifacts',
    `retries-shard-${shard}-attempt-1`
  )
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'retries.json'), JSON.stringify(content))
}

function summarise() {
  const summaryFile = path.join(workDir, 'summary.md')
  const result = spawnSync(
    process.execPath,
    [SUMMARISER, path.join(workDir, 'artifacts')],
    {
      env: childEnv({ GITHUB_STEP_SUMMARY: summaryFile }),
      encoding: 'utf8',
      timeout: CHILD_TIMEOUT_MS
    }
  )
  const summary = fs.existsSync(summaryFile)
    ? fs.readFileSync(summaryFile, 'utf8')
    : ''
  return { status: result.status, stderr: result.stderr, summary }
}

describe('retries.json', { timeout: TEST_TIMEOUT_MS }, () => {
  it('records only the retried tests, in schema version 1', () => {
    const retries = runFlakyTest()

    expect(retries).toEqual({
      schemaVersion: 1,
      tests: [
        expect.objectContaining({
          file: 'flaky.spec.mjs',
          title: FLAKY_TITLE,
          outcome: 'flaky',
          attempts: [
            expect.objectContaining({ status: 'failed' }),
            expect.objectContaining({ status: 'passed', error: '' })
          ]
        })
      ]
    })
  })

  it('summarises a version 0 file and a version 1 file from the same run', () => {
    // The release lines write version 0: a bare array.
    writeArtifact(1, [FAILED_TEST])
    writeArtifact(2, { schemaVersion: 1, tests: [FLAKY_TEST] })

    const { status, stderr, summary } = summarise()

    expect(status, stderr).toBe(0)
    expect(summary).toContain('2 test(s) needed a retry (1 flaky)')
    expect(summary).toContain(`${FAILED_TEST.title} | failed`)
    expect(summary).toContain(`${FLAKY_TEST.title} | flaky`)
  })

  it('summarises the file that the reporter writes', () => {
    writeArtifact(1, runFlakyTest())

    const { status, stderr, summary } = summarise()

    expect(status, stderr).toBe(0)
    expect(summary).toContain(`flaky.spec.mjs:2 › ${FLAKY_TITLE} | flaky`)
  })

  it('fails on a schema version that it cannot read', () => {
    writeArtifact(1, { schemaVersion: 2, tests: [FLAKY_TEST] })

    const { status, stderr } = summarise()

    expect(status).not.toBe(0)
    expect(stderr).toContain(
      'has a format that this script cannot read (schemaVersion: 2)'
    )
  })
})
