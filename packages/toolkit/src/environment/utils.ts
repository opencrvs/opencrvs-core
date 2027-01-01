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

import { randomBytes } from 'crypto'
import fs from 'fs'
import path from 'path'
import * as yaml from 'js-yaml'

import { Secret, Variable } from './github'
import { warn, info } from './logger'

const INFRASTRUCTURE_VERSION_PLACEHOLDER = '<infrastructure version>'

// Returns the tag in the infrastructure repository that matches the toolkit version
// If the INFRASTRUCTURE_VERSION environment variable is set, it will be used instead
export function getInfrastructureTag(): string {
  if (process.env.INFRASTRUCTURE_VERSION) {
    info(
      '⚠️  Using the INFRASTRUCTURE_VERSION environment variable to determine the infrastructure version'
    )
    return process.env.INFRASTRUCTURE_VERSION
  }
  try {
    const { version } = JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf-8')
    )
    // Remove the -rc suffix from the version to get the tag, e.g. 2.2.0-rc.977cf84 -> v2.2.0
    return `v${version.replace(/^(\d+\.\d+\.\d+)-rc.*$/, '$1')}`
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw err
    }
    warn(
      '⚠️  Could not find the toolkit package.json to read the version.',
      ` Replace ${INFRASTRUCTURE_VERSION_PLACEHOLDER} in the commands`,
      ' below with the infrastructure version that you use.',
      ' Or set the INFRASTRUCTURE_VERSION environment variable to the',
      ' version you want to use. (e.g.)'
    )
    return INFRASTRUCTURE_VERSION_PLACEHOLDER
  }
}

export function generateLongPassword() {
  const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
  let result = ''
  for (let i = 16; i > 0; --i)
    result += chars[Math.floor(Math.random() * chars.length)]
  return result
}

// The `secretbox` provider of Kubernetes needs a key of 32 random bytes, encoded in base64.
export function generateEtcdEncryptionKey() {
  return randomBytes(32).toString('base64')
}

export function findExistingValue<T extends string>(
  name: string,
  type: T,
  scope: 'ENVIRONMENT' | 'REPOSITORY',
  existingValues: Array<Secret | Variable>
) {
  return existingValues.find(
    (value) =>
      value.name === name && value.type === type && value.scope === scope
  ) as
    | (T extends 'SECRET' ? Secret : T extends 'VARIABLE' ? Variable : never)
    | undefined
}

export function readYamlFile(filePath: any): any {
  const fileContent = fs.readFileSync(filePath, 'utf8')
  return yaml.load(fileContent)
}

export function writeYamlFile(filePath: string, data: any) {
  try {
    const yamlContent = yaml.dump(data, {
      indent: 2,
      lineWidth: -1,
      flowLevel: -1, // Prevent flow style for arrays/objects
      noRefs: true,
      sortKeys: false
    })

    fs.writeFileSync(filePath, yamlContent, 'utf8')
  } catch (error) {
    throw new Error(`Failed to write inventory file: ${error}`)
  }
}
