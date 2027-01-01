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
import { readFileSync } from 'fs'
import path from 'path'
import type { IncomingMessage } from 'http'
import * as jwt from 'jsonwebtoken'
import { encodeScope } from '@opencrvs/commons'
import { createContext } from '@events/context'

const cert = readFileSync(path.resolve(__dirname, 'tests/cert.key'))

const SYSTEM_CLIENT_ID = '5f10f0e9-dafa-48d6-b5e6-551809efa0ab'

function mintSystemToken(subject: string, audience: string[]) {
  return jwt.sign(
    {
      scope: [encodeScope({ type: 'integration.create' })],
      userType: 'system'
    },
    cert,
    {
      subject,
      algorithm: 'RS256',
      expiresIn: 60,
      audience,
      issuer: 'opencrvs:auth-service'
    }
  )
}

// eslint-disable-next-line no-restricted-syntax
const asRequest = (token: string) =>
  ({ headers: { authorization: `Bearer ${token}` } }) as IncomingMessage

describe('system token', () => {
  test('a token for events resolves as a system context', async () => {
    const ctx = await createContext({
      req: asRequest(
        mintSystemToken(SYSTEM_CLIENT_ID, [
          'opencrvs:countryconfig-user',
          'opencrvs:events-user'
        ])
      )
    })

    expect(ctx.user).toEqual({
      type: 'system',
      id: SYSTEM_CLIENT_ID
    })
  })

  test('a token without the events audience is rejected', async () => {
    const ctx = await createContext({
      req: asRequest(
        mintSystemToken(SYSTEM_CLIENT_ID, [
          'opencrvs:countryconfig-user',
          'opencrvs:user-mgnt-user'
        ])
      )
    })

    expect(ctx.user).toBeUndefined()
  })

  test('a subject that is not a UUID is rejected', async () => {
    const ctx = await createContext({
      req: asRequest(
        mintSystemToken('opencrvs:countryconfig-service', [
          'opencrvs:countryconfig-user',
          'opencrvs:events-user'
        ])
      )
    })

    expect(ctx.user).toBeUndefined()
  })
})
