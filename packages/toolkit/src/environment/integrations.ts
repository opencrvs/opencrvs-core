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
import fs from 'fs'
import * as yaml from 'js-yaml'

const INTEGRATION_NAME = /^[A-Z0-9_]+$/

/** The chart always makes the client of country config, so nobody lists it. */
const COUNTRY_CONFIG_INTEGRATION = 'COUNTRYCONFIG'

/**
 * Returns `null` when a name has characters other than A-Z, 0-9 and `_`,
 * because each name becomes part of an environment variable name.
 */
export function parseIntegrationNames(value: string): string[] | null {
  const names = value
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '' && name !== COUNTRY_CONFIG_INTEGRATION)

  if (!names.every((name) => INTEGRATION_NAME.test(name))) {
    return null
  }

  return [...new Set(names)]
}

/** A Kubernetes name allows only lower-case letters, digits and `-`. */
export function getIntegrationSecretName(name: string) {
  return `${name.toLowerCase().replaceAll('_', '-')}-integration-client`
}

/** The names in the `integrations` list of a values file that an earlier run wrote. */
export function readIntegrationNames(valuesPath: string): string[] {
  if (!fs.existsSync(valuesPath)) {
    return []
  }
  const values = yaml.load(fs.readFileSync(valuesPath, 'utf8')) as {
    integrations?: Array<{ name?: unknown }>
  } | null

  return (values?.integrations ?? []).flatMap(({ name }) =>
    typeof name === 'string' ? [name] : []
  )
}
