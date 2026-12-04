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

const INTEGRATION_NAME = /^[A-Z0-9_]+$/

/** Country config calls core with this integration, so every deployment needs it */
export const COUNTRY_CONFIG_INTEGRATION = 'COUNTRYCONFIG'

/**
 * Returns `null` when a name has characters other than A-Z, 0-9 and `_`,
 * because each name becomes part of a GitHub secret name.
 */
export function parseIntegrationNames(value: string): string[] | null {
  const names = value
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '')

  if (!names.every((name) => INTEGRATION_NAME.test(name))) {
    return null
  }

  return [...new Set(names)]
}

/** The sync workflow in the infrastructure repo reads the same names. */
/** Country config always calls core with its own client, so nobody lists it. */
export function addCountryConfigIntegration(names: string[]) {
  return [
    COUNTRY_CONFIG_INTEGRATION,
    ...names.filter((name) => name !== COUNTRY_CONFIG_INTEGRATION)
  ]
}

export function getIntegrationSecretNames(name: string) {
  return {
    clientId: `${name}_INTEGRATION_CLIENT_ID`,
    clientSecret: `${name}_INTEGRATION_CLIENT_SECRET`
  }
}

/**
 * Events stores a SHA-256 hash with no salt, which is fast to brute-force.
 * So the secret must be long and random.
 */
export function generateIntegrationSecret() {
  return randomBytes(32).toString('base64url')
}
