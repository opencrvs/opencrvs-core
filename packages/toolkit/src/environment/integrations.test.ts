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
import os from 'os'
import path from 'path'
import { describe, expect, it } from 'vitest'
import {
  getIntegrationSecretName,
  parseIntegrationNames,
  readIntegrationNames
} from './integrations'

describe('parseIntegrationNames', () => {
  it('returns the names without spaces, empty items, duplicates and COUNTRYCONFIG', () => {
    expect(
      parseIntegrationNames(' MOSIP, DHIS2,,MOSIP,COUNTRYCONFIG ')
    ).toEqual(['MOSIP', 'DHIS2'])
  })

  it('returns an empty list for an empty value', () => {
    expect(parseIntegrationNames('')).toEqual([])
  })

  it('returns null when a name cannot be part of an environment variable name', () => {
    expect(parseIntegrationNames('MOSIP,dhis-2')).toBeNull()
  })
})

describe('getIntegrationSecretName', () => {
  it('returns the Secret name that the chart makes', () => {
    expect(getIntegrationSecretName('MOSIP')).toBe('mosip-integration-client')
    expect(getIntegrationSecretName('MY_APP')).toBe('my-app-integration-client')
  })
})

describe('readIntegrationNames', () => {
  function writeValues(content: string) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'integrations-'))
    const file = path.join(dir, 'values.yaml')
    fs.writeFileSync(file, content)
    return file
  }

  it('returns the names in the integrations list', () => {
    const file = writeValues(
      'integrations:\n  - name: MOSIP\n    secretName: mosip-integration-client\n'
    )
    expect(readIntegrationNames(file)).toEqual(['MOSIP'])
  })

  it('returns an empty list when the file or the list does not exist', () => {
    expect(readIntegrationNames('/does/not/exist/values.yaml')).toEqual([])
    expect(readIntegrationNames(writeValues('hostname: x\n'))).toEqual([])
  })
})
