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

// Sets the status of the issues that a pull request closes, on one GitHub
// project of the organization. The workflow issue-status.yml runs it.
//
// The script moves an issue only forward. It changes the status only when the
// new status comes after the current status in the options of the Status
// field. For example, an issue that is "Ready for QA" stays there when a
// forward-merge pull request that closes it merges. An issue that is not on
// the project does not change.
//
// Usage: node set-issue-status.mjs <pr-number> <status> [--dry-run]
// Env:   GH_TOKEN: read and write access to the projects of the organization
//        GITHUB_REPOSITORY: owner/repo of the pull request
//        PROJECT_OWNER, PROJECT_NUMBER: the project, for example opencrvs and 4
// With --dry-run, the script tells what it would change, and changes nothing.

import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const STATUS_FIELD = 'Status'

const PROJECT_QUERY = `
  query ($owner: String!, $number: Int!) {
    organization(login: $owner) {
      projectV2(number: $number) {
        id
        title
        field(name: "${STATUS_FIELD}") {
          ... on ProjectV2SingleSelectField {
            id
            options {
              id
              name
            }
          }
        }
      }
    }
  }`

const ISSUES_QUERY = `
  query ($owner: String!, $repo: String!, $number: Int!) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        closingIssuesReferences(first: 25) {
          nodes {
            number
            repository {
              nameWithOwner
            }
            projectItems(first: 20) {
              nodes {
                id
                project {
                  id
                }
                status: fieldValueByName(name: "${STATUS_FIELD}") {
                  ... on ProjectV2ItemFieldSingleSelectValue {
                    name
                  }
                }
              }
            }
          }
        }
      }
    }
  }`

const SET_STATUS_MUTATION = `
  mutation ($project: ID!, $item: ID!, $field: ID!, $option: String!) {
    updateProjectV2ItemFieldValue(
      input: {
        projectId: $project
        itemId: $item
        fieldId: $field
        value: { singleSelectOptionId: $option }
      }
    ) {
      projectV2Item {
        id
      }
    }
  }`

/**
 * Runs a GraphQL query with gh. gh reads the token from GH_TOKEN. A number
 * goes with -F, so that GraphQL gets an Int. A string goes with -f, so that
 * gh does not change it.
 */
async function graphql(query, variables) {
  const args = ['api', 'graphql', '-f', `query=${query}`]
  for (const [name, value] of Object.entries(variables)) {
    args.push(typeof value === 'number' ? '-F' : '-f', `${name}=${value}`)
  }
  const { stdout } = await execFileAsync('gh', args, {
    maxBuffer: 10 * 1024 * 1024
  })
  return JSON.parse(stdout).data
}

/**
 * Returns the reason not to change the status, or null when the issue must
 * move. `options` are the names of the status options, in the order of the
 * project.
 */
function reasonToKeep(options, current, target) {
  if (current === target) return `is already "${target}"`
  const currentIndex = current ? options.indexOf(current) : -1
  if (currentIndex > options.indexOf(target)) {
    return `is at "${current}", which comes after "${target}"`
  }
  return null
}

async function main() {
  const [prNumber, target, ...flags] = process.argv.slice(2)
  const dryRun = flags.includes('--dry-run')
  const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? '').split('/')
  const projectOwner = process.env.PROJECT_OWNER
  const projectNumber = Number(process.env.PROJECT_NUMBER)
  if (
    !/^\d+$/.test(prNumber ?? '') ||
    !target ||
    !owner ||
    !repo ||
    !projectOwner ||
    !Number.isInteger(projectNumber)
  ) {
    console.error(
      'usage: set-issue-status.mjs <pr-number> <status> [--dry-run], with GITHUB_REPOSITORY, PROJECT_OWNER and PROJECT_NUMBER'
    )
    process.exit(2)
  }

  const project = (
    await graphql(PROJECT_QUERY, {
      owner: projectOwner,
      number: projectNumber
    })
  ).organization?.projectV2
  const options = project?.field?.options ?? []
  const option = options.find(({ name }) => name === target)
  if (!project || !option) {
    throw new Error(
      `The project ${projectOwner}/${projectNumber} has no "${target}" option in its ${STATUS_FIELD} field.`
    )
  }
  const optionNames = options.map(({ name }) => name)

  const issues =
    (await graphql(ISSUES_QUERY, { owner, repo, number: Number(prNumber) }))
      .repository?.pullRequest?.closingIssuesReferences?.nodes ?? []
  if (issues.length === 0) {
    console.log(`#${prNumber} does not close an issue. Nothing to change.`)
    return
  }

  for (const issue of issues) {
    const name = `${issue.repository.nameWithOwner}#${issue.number}`
    const item = issue.projectItems.nodes.find(
      ({ project: { id } }) => id === project.id
    )
    if (!item) {
      console.log(`${name} is not on the project "${project.title}".`)
      continue
    }
    const current = item.status?.name ?? null
    const reason = reasonToKeep(optionNames, current, target)
    if (reason) {
      console.log(`${name} ${reason}. It stays there.`)
      continue
    }
    const move = `${name}: "${current ?? 'no status'}" to "${target}"`
    if (dryRun) {
      console.log(`Would move ${move}.`)
      continue
    }
    await graphql(SET_STATUS_MUTATION, {
      project: project.id,
      item: item.id,
      field: project.field.id,
      option: option.id
    })
    console.log(`Moved ${move}.`)
  }
}

await main()
