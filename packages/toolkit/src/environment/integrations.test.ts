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
import { describe, expect, it } from 'vitest'
import {
  addCountryConfigIntegration,
  generateIntegrationSecret,
  getIntegrationSecretNames,
  parseIntegrationNames
} from './integrations'

describe('addCountryConfigIntegration', () => {
  it('puts COUNTRYCONFIG first, once', () => {
    expect(addCountryConfigIntegration([])).toEqual(['COUNTRYCONFIG'])
    expect(addCountryConfigIntegration(['MOSIP', 'COUNTRYCONFIG'])).toEqual([
      'COUNTRYCONFIG',
      'MOSIP'
    ])
  })
})

describe('parseIntegrationNames', () => {
  it('returns the names without spaces, empty items and duplicates', () => {
    expect(parseIntegrationNames(' MOSIP, DHIS2,,MOSIP ')).toEqual([
      'MOSIP',
      'DHIS2'
    ])
  })

  it('returns null when a name cannot be part of a GitHub secret name', () => {
    expect(parseIntegrationNames('MOSIP,dhis-2')).toBeNull()
  })
})

describe('getIntegrationSecretNames', () => {
  it('returns the secret names that the sync workflow reads', () => {
    expect(getIntegrationSecretNames('MOSIP')).toEqual({
      clientId: 'MOSIP_INTEGRATION_CLIENT_ID',
      clientSecret: 'MOSIP_INTEGRATION_CLIENT_SECRET'
    })
  })
})

describe('generateIntegrationSecret', () => {
  it('makes a different secret from 32 random bytes each time', () => {
    const secret = generateIntegrationSecret()

    expect(Buffer.from(secret, 'base64url')).toHaveLength(32)
    expect(generateIntegrationSecret()).not.toBe(secret)
  })
})
