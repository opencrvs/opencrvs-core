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
 * Upgrade step: Point the country config's `@opencrvs/toolkit` dependency, its
 * `@opencrvs/mosip` dependency and its own `version` at the toolkit running the
 * upgrade.
 *
 * Why:
 *   The upgrade checks which version it upgrades from by the toolkit version
 *   the country config depends on. Updating it here, rather than by hand before
 *   upgrading, keeps that version the one the country config was on until its
 *   steps have run. `@opencrvs/mosip` is the client of the mosip-api of core,
 *   and is released together with the toolkit, so it must be on the same
 *   version.
 *
 * What it does:
 *   - Rewrites the version of `@opencrvs/toolkit`, and of `@opencrvs/mosip` when
 *     the country config depends on it, in `package.json`, keeping a `^` or `~`
 *     in front of it and the rest of the file as written
 *   - Sets the country config's `version` to the same version. On a released
 *     country config the two always match
 *   - Leaves a version without a major.minor alone, as in `workspace:*`, and
 *     then leaves `version` alone too
 */

import fs from 'fs'
import path from 'path'
import { findMajorMinor, TOOLKIT_PACKAGE_NAME } from './check-upgrade-path'

/** The packages that are released together with the toolkit, at its version. */
const RELEASED_WITH_TOOLKIT = [TOOLKIT_PACKAGE_NAME, '@opencrvs/mosip']

/** A dependency on one of `RELEASED_WITH_TOOLKIT`, as in `"@opencrvs/mosip": "2.1.0"` */
const DEPENDENCY_PATTERN =
  /("(@opencrvs\/toolkit|@opencrvs\/mosip)"\s*:\s*")([^"]*)(")/g

/** The `^` or `~` in front of a version, if any */
const RANGE_PATTERN = /^[\^~]?/

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Sets the top-level `version` of the `package.json` text, leaving the rest as
 * written.
 */
function setPackageVersion(packageJson: string, version: string) {
  const current: unknown = (JSON.parse(packageJson) as { version?: unknown })
    .version
  if (typeof current !== 'string' || current === version) {
    return packageJson
  }

  // The top-level `version` comes before any nested one in a package.json
  return packageJson.replace(
    new RegExp(`("version"\\s*:\\s*")${escapeRegExp(current)}(")`),
    `$1${version}$2`
  )
}

/**
 * Returns the `package.json` text with its toolkit dependency and `version` set
 * to the version, or undefined when there is nothing to update.
 */
export function updateToolkitDependency(
  packageJson: string,
  toolkitVersion: string
): string | undefined {
  let toolkitUpdated = false
  const updated = packageJson.replace(
    DEPENDENCY_PATTERN,
    (match, before: string, name: string, version: string, after: string) => {
      if (!findMajorMinor(version)) {
        return match
      }

      if (name === TOOLKIT_PACKAGE_NAME) {
        toolkitUpdated = true
      }
      const range = RANGE_PATTERN.exec(version)?.[0] ?? ''

      return `${before}${range}${toolkitVersion}${after}`
    }
  )

  // Only the toolkit version tells which version the country config is on
  const withVersion = toolkitUpdated
    ? setPackageVersion(updated, toolkitVersion)
    : updated

  return withVersion === packageJson ? undefined : withVersion
}

export async function main(toolkitVersion: string) {
  const packageJsonPath = path.join(process.cwd(), 'package.json')

  if (!fs.existsSync(packageJsonPath)) {
    console.log(`No package.json found. Skipping ${TOOLKIT_PACKAGE_NAME}.`)
    return
  }

  let updated: string | undefined

  try {
    updated = updateToolkitDependency(
      fs.readFileSync(packageJsonPath, 'utf-8'),
      toolkitVersion
    )

    if (updated) {
      fs.writeFileSync(packageJsonPath, updated)
    }
  } catch (error) {
    console.warn(
      `  ⚠️  [package.json] Could not update ${RELEASED_WITH_TOOLKIT.join(' and ')}: ${error instanceof Error ? error.message : String(error)}. Set them and "version" to ${toolkitVersion}.`
    )
    return
  }

  if (!updated) {
    console.log(
      `${RELEASED_WITH_TOOLKIT.join(' and ')} in package.json need no update. Nothing to do.`
    )
    return
  }

  console.log(
    `Updated ${RELEASED_WITH_TOOLKIT.join(', ')} and version to ${toolkitVersion} in package.json. Install the dependencies again to use them.`
  )
}
