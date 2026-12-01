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
import { describe, expect, it, vi } from 'vitest'
import { encodeScope } from '@opencrvs/toolkit/scopes'
import { declaredIntegrationsHandler } from './declared'

// The entries in INTEGRATIONS are built from these at module load
const constants = vi.hoisted(() => ({
  COUNTRY_CONFIG_CLIENT_ID: '3c726498-2b2f-47ae-8e53-f6e406a0de13',
  COUNTRY_CONFIG_CLIENT_SECRET: '0fe62f63-657a-40fb-a406-cec6657dc0cc',
  MOSIP_INTEGRATION_CLIENT_ID: '5f10f0e9-dafa-48d6-b5e6-551809efa0ab',
  MOSIP_INTEGRATION_CLIENT_SECRET: '7514fe5f-6401-429b-8ac3-1f1c3dc40359',
  EVENTS_URL: 'http://events:5555/'
}))
vi.mock('../../constants', () => constants)

describe('declaredIntegrationsHandler', () => {
  it('returns each integration with its client id and its encoded scopes', () => {
    expect(declaredIntegrationsHandler()).toEqual([
      {
        name: 'MOSIP',
        clientId: '5f10f0e9-dafa-48d6-b5e6-551809efa0ab',
        scopes: [
          encodeScope({
            type: 'record.action.accept',
            options: { event: ['birth', 'death'] }
          }),
          encodeScope({
            type: 'record.action.reject',
            options: { event: ['birth', 'death'] }
          }),
          encodeScope({
            type: 'record.read',
            options: { event: ['birth', 'death'] }
          })
        ]
      },
      {
        name: 'Country config',
        clientId: '3c726498-2b2f-47ae-8e53-f6e406a0de13',
        scopes: [encodeScope({ type: 'organisation.read-locations' })]
      }
    ])
  })

  it('never returns a secret', () => {
    const body = JSON.stringify(declaredIntegrationsHandler())

    expect(body).not.toContain(constants.COUNTRY_CONFIG_CLIENT_SECRET)
    expect(body).not.toContain(constants.MOSIP_INTEGRATION_CLIENT_SECRET)
  })

  it('leaves out an integration that has no client id', async () => {
    vi.resetModules()
    vi.doMock('../../constants', () => ({
      ...constants,
      MOSIP_INTEGRATION_CLIENT_ID: ''
    }))
    const { declaredIntegrationsHandler: handler } = await import('./declared')

    expect(handler().map(({ name }) => name)).toEqual(['Country config'])
  })
})
