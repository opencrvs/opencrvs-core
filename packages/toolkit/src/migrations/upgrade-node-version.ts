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

/**
 * Codemod: move the country config to the Node.js version of the country
 * config template.
 *
 * Core and the country config template use the same Node.js version. The
 * codemod reads that version from the `.nvmrc` of the template, so it needs no
 * change when the version changes.
 *
 * What it does, only where the country config uses an older major version:
 *   1. Writes the version of the template to `.nvmrc`.
 *   2. Sets `engines.node` in `package.json` to the value of the template.
 *   3. Sets the version of each `node` image in `Dockerfile`. It keeps the
 *      number of version parts and the variant of the tag, for example
 *      `node:22-alpine` becomes `node:26-alpine`.
 *   4. Node.js 25 and later do not include Corepack, and the Node.js 26
 *      images do not include Yarn. In each `Dockerfile` stage that it updates,
 *      it adds a step that installs Corepack (if the stage runs `corepack`) or
 *      Yarn (if the stage runs `yarn`).
 *
 * It does not change files that have a newer or the same major version, so it
 * is safe to run more than once.
 */

import { existsSync, readFileSync, writeFileSync } from 'fs'
import path from 'path'
import { findTemplateDir } from './template-files'

const DEFAULT_YARN_VERSION = '1.22.22'

/** The major version at the start of a version or a range, as in `22.x.x`, `v22.1.0` or `>=22`. */
export function findNodeMajor(version: string) {
  const match = /^\s*(?:[\^~]|>=?)?\s*v?(\d+)/.exec(version)
  return match ? Number(match[1]) : undefined
}

function isOlder(version: string, targetVersion: string) {
  const major = findNodeMajor(version)
  const targetMajor = findNodeMajor(targetVersion)
  return major !== undefined && targetMajor !== undefined && major < targetMajor
}

/** The `.nvmrc` text with the target version, or undefined when there is nothing to update. */
export function upgradeNvmrc(nvmrc: string, targetVersion: string) {
  return isOlder(nvmrc, targetVersion) ? `${targetVersion}\n` : undefined
}

const ENGINES_NODE_PATTERN =
  /("engines"\s*:\s*\{[^}]*?"node"\s*:\s*")([^"]*)(")/

/**
 * The `package.json` text with `engines.node` set to the range of the
 * template, or undefined when there is nothing to update. Keeps the rest of
 * the file as written.
 */
export function upgradeEngines(packageJson: string, targetRange: string) {
  const range = ENGINES_NODE_PATTERN.exec(packageJson)?.[2]

  if (range === undefined || !isOlder(range, targetRange)) {
    return undefined
  }

  return packageJson.replace(
    ENGINES_NODE_PATTERN,
    (_match, before: string, _range: string, after: string) =>
      `${before}${targetRange}${after}`
  )
}

const NODE_IMAGE_PATTERN =
  /^(\s*FROM\s+(?:--platform=\S+\s+)?(?:docker\.io\/)?(?:library\/)?node:)(\d+(?:\.\d+){0,2})(\S*)/i

const INSTALLS_COREPACK =
  /\bnpm\s+(?:install|i)\s+(?:-g|--global)\b[^\n]*\bcorepack\b/
const INSTALLS_YARN = /\bnpm\s+(?:install|i)\s+(?:-g|--global)\b[^\n]*\byarn\b/

/** True when a line of the stage that is not a COPY, ADD or comment runs `command`. */
function runsCommand(lines: string[], command: string) {
  const pattern = new RegExp(`\\b${command}(?![.\\w-])`)
  return lines.some(
    (line) => !/^\s*(?:COPY|ADD|#)/i.test(line) && pattern.test(line)
  )
}

/** Steps that install the tools that the stage runs and that the image does not include. */
function installSteps(
  stage: string[],
  {
    corepackVersion,
    yarnVersion
  }: { corepackVersion?: string; yarnVersion: string }
) {
  const stageText = stage.join('\n')

  if (runsCommand(stage, 'corepack')) {
    if (INSTALLS_COREPACK.test(stageText)) {
      return []
    }
    const corepack = corepackVersion
      ? `corepack@${corepackVersion}`
      : 'corepack'
    return [
      '# Node.js 25 and later do not include Corepack, so install it with npm.',
      `RUN npm install -g ${corepack} && npm cache clean --force`
    ]
  }

  if (runsCommand(stage, 'yarn') && !INSTALLS_YARN.test(stageText)) {
    return [
      '# The Node.js 26 images do not include Yarn, so install it with npm.',
      `RUN npm install -g yarn@${yarnVersion} && npm cache clean --force`
    ]
  }

  return []
}

/**
 * The `Dockerfile` text with each older `node` image set to the target
 * version, or undefined when there is nothing to update.
 */
export function upgradeDockerfile(
  dockerfile: string,
  targetVersion: string,
  options: { corepackVersion?: string; yarnVersion: string }
) {
  const lines = dockerfile.split('\n')
  const output: string[] = []
  let changed = false

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const match = NODE_IMAGE_PATTERN.exec(line)

    if (!match || !isOlder(match[2], targetVersion)) {
      output.push(line)
      continue
    }

    // Keep the number of version parts: `22` becomes `26`, `22.15.1` becomes `26.14.0`
    const parts = match[2].split('.').length
    const version = targetVersion.split('.').slice(0, parts).join('.')
    output.push(line.replace(NODE_IMAGE_PATTERN, `$1${version}$3`))
    changed = true

    const nextStage = lines.findIndex(
      (next, nextIndex) => nextIndex > index && /^\s*FROM\s/i.test(next)
    )
    const stage = lines.slice(
      index + 1,
      nextStage === -1 ? undefined : nextStage
    )
    output.push(...installSteps(stage, options))
  }

  return changed ? output.join('\n') : undefined
}

function updateFile(
  cwd: string,
  file: string,
  upgrade: (contents: string) => string | undefined
) {
  const target = path.join(cwd, file)

  if (!existsSync(target)) {
    return false
  }

  const updated = upgrade(readFileSync(target, 'utf8'))

  if (updated === undefined) {
    return false
  }

  writeFileSync(target, updated)
  console.log(`  ✓ updated ${file}`)
  return true
}

function upgradeNodeVersion(cwd: string, templateDir: string) {
  const templateNvmrc = path.join(templateDir, '.nvmrc')

  if (!existsSync(templateNvmrc)) {
    console.warn(
      '  ⚠️  The country config template has no .nvmrc, so the Node.js version was not updated.'
    )
    return
  }

  const targetVersion = readFileSync(templateNvmrc, 'utf8').trim()
  const targetRange: string | undefined = JSON.parse(
    readFileSync(path.join(templateDir, 'package.json'), 'utf8')
  ).engines?.node
  const corepackVersion = /\bcorepack@(\d+\.\d+\.\d+)/.exec(
    readFileSync(path.join(templateDir, 'Dockerfile'), 'utf8')
  )?.[1]

  const packageJsonPath = path.join(cwd, 'package.json')
  const packageManager: string | undefined = existsSync(packageJsonPath)
    ? JSON.parse(readFileSync(packageJsonPath, 'utf8')).packageManager
    : undefined
  const yarnVersion =
    /^yarn@(1\.\d+\.\d+)/.exec(packageManager ?? '')?.[1] ??
    DEFAULT_YARN_VERSION

  const changes = [
    updateFile(cwd, '.nvmrc', (contents) =>
      upgradeNvmrc(contents, targetVersion)
    ),
    targetRange !== undefined &&
      updateFile(cwd, 'package.json', (contents) =>
        upgradeEngines(contents, targetRange)
      ),
    updateFile(cwd, 'Dockerfile', (contents) =>
      upgradeDockerfile(contents, targetVersion, {
        corepackVersion,
        yarnVersion
      })
    )
  ]

  return changes.some(Boolean) ? targetVersion : undefined
}

async function main() {
  console.log('Upgrading the Node.js version...\n')

  const upgradedTo = upgradeNodeVersion(process.cwd(), await findTemplateDir())

  if (upgradedTo) {
    console.log(
      `\n  Use Node.js ${upgradedTo} on your computer and in your CI workflows, for example with "nvm install".` +
        '\n  Node.js 25 and later do not include Corepack. Install it with "npm install -g corepack" if you use it.\n'
    )
  }
}

export { main }
