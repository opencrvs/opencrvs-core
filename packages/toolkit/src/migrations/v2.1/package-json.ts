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

/** Reads and writes the country config's package.json in its own style. */

import { existsSync, readFileSync, writeFileSync } from 'fs'
import path from 'path'

export const PACKAGE_JSON_FILE = 'package.json'

export interface PackageJson {
  name?: string
  version?: string
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  [key: string]: unknown
}

/**
 * The parsed package.json and its source text, or undefined when there is
 * none. Throws when it is not valid JSON.
 */
export function readPackageJson(cwd: string) {
  const file = path.join(cwd, PACKAGE_JSON_FILE)
  if (!existsSync(file)) {
    return undefined
  }

  const source = readFileSync(file, 'utf8')
  return { pkg: JSON.parse(source) as PackageJson, source }
}

/**
 * Writes `pkg` with the indentation and trailing newline of `source`.
 * Returns false, without writing, when nothing changed.
 */
export function writePackageJson(
  cwd: string,
  pkg: PackageJson,
  source: string
) {
  const indent = source.match(/^[ \t]+(?=")/m)?.[0] ?? 2
  const output =
    JSON.stringify(pkg, null, indent) + (source.endsWith('\n') ? '\n' : '')

  if (output === source) {
    return false
  }

  writeFileSync(path.join(cwd, PACKAGE_JSON_FILE), output)
  return true
}
