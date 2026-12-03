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
import * as jwt from 'jsonwebtoken'
import { AuthServer } from '@auth/server'
import { createProductionEnvironmentServer } from '@auth/tests/util'
import { encodeScope } from '@opencrvs/commons'
import * as fetchAny from 'jest-fetch-mock'
import { AuthenticateResponse } from '@auth/features/authenticate/handler'
import { DEFAULT_ROLES_DEFINITION } from '@auth/features/authenticate/handler.test'
const fetch = fetchAny as fetchAny.FetchMock

jest.mock('@auth/features/verifyCode/service', () => {
  const actual = jest.requireActual('@auth/features/verifyCode/service')
  return {
    ...actual,
    sendVerificationCode: jest.fn().mockResolvedValue(undefined)
  }
})

jest.mock('@auth/features/authenticate/service', () => {
  const actual = jest.requireActual('@auth/features/authenticate/service')
  return {
    ...actual,
    recordUserAuditEvent: jest.fn().mockResolvedValue(undefined),
    internalClient: { user: { getById: { query: jest.fn() } } }
  }
})

/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires */
let getUserById: jest.Mock

describe('authenticate handler receives a request', () => {
  let server: AuthServer

  beforeEach(async () => {
    server = await createProductionEnvironmentServer()
    // The server resets the modules, so read the mock after it starts.
    getUserById = require('@auth/features/authenticate/service').internalClient
      .user.getById.query
    getUserById.mockResolvedValue({
      id: '1',
      role: 'NATIONAL_SYSTEM_ADMIN',
      status: 'active',
      credentialsUpdatedAt: null
    })
  })

  describe('refresh expiring token', () => {
    it('verifies a token and generates a new token', async () => {
      fetch.mockResponseOnce(JSON.stringify(DEFAULT_ROLES_DEFINITION), {
        status: 200
      })
      /* eslint-disable @typescript-eslint/no-require-imports */
      /* eslint-disable @typescript-eslint/no-var-requires */
      const codeService = require('../verifyCode/service')

      const authService = require('../authenticate/service')
      const codeSpy = jest.spyOn(codeService, 'sendVerificationCode')
      fetch.mockResponseOnce(JSON.stringify(DEFAULT_ROLES_DEFINITION), {
        status: 200
      })
      jest.spyOn(authService, 'authenticate').mockReturnValue({
        userId: '1',
        role: 'NATIONAL_SYSTEM_ADMIN',
        mobile: '+345345343'
      })

      const authRes: { result?: AuthenticateResponse } =
        await server.server.inject({
          method: 'POST',
          url: '/authenticate',
          payload: {
            username: '+345345343',
            password: '2r23432'
          }
        })

      expect(authRes.result).toBeDefined()

      const authCode = codeSpy.mock.calls[0][0]
      const res: { result?: { token: string } } = await server.server.inject({
        method: 'POST',
        url: '/verifyCode',
        payload: {
          nonce: authRes.result!.nonce,
          code: authCode
        }
      })

      expect(res.result).toBeDefined()

      const refreshResponse: { result?: { token: string } } =
        await server.server.inject({
          method: 'POST',
          url: '/refreshToken',
          payload: {
            nonce: authRes.result!.nonce,
            token: res.result!.token
          }
        })
      expect(refreshResponse.result).toBeDefined()

      const { token } = refreshResponse.result!

      expect(token).toBeDefined()
      expect(token.split('.')).toHaveLength(3)

      const [, payload] = token.split('.')
      const body = JSON.parse(Buffer.from(payload, 'base64').toString())
      expect(body.scope).toEqual([
        encodeScope({ type: 'user.create' }),
        encodeScope({ type: 'user.read' }),
        encodeScope({ type: 'user.edit' }),
        encodeScope({ type: 'organisation.read-locations' }),
        encodeScope({ type: 'performance.read' }),
        encodeScope({ type: 'performance.read-dashboards' }),
        encodeScope({ type: 'performance.vital-statistics-export' })
      ])
      expect(body.sub).toBe('1')
    })
    it('refreshError returns a 401 to the client if the token is bad', async () => {
      fetch.mockResponseOnce(JSON.stringify(DEFAULT_ROLES_DEFINITION), {
        status: 200
      })

      const codeService = require('../verifyCode/service')
      const authService = require('../authenticate/service')
      const codeSpy = jest.spyOn(codeService, 'sendVerificationCode')
      jest.spyOn(authService, 'authenticate').mockReturnValue({
        id: '1',
        role: 'NATIONAL_SYSTEM_ADMIN',
        scope: [],
        username: '+345345343'
      })

      const authRes: { result?: AuthenticateResponse } =
        await server.server.inject({
          method: 'POST',
          url: '/authenticate',
          payload: {
            username: '+345345343',
            password: '2r23432'
          }
        })
      const smsCode = codeSpy.mock.calls[0][1]

      expect(authRes.result).toBeDefined()

      await server.server.inject({
        method: 'POST',
        url: '/verifyCode',
        payload: {
          nonce: authRes.result!.nonce,
          code: smsCode
        }
      })

      const badToken = 'ilgiglig'

      const refreshResponse: {
        result?: { token: string }
        statusCode: number
      } = await server.server.inject({
        method: 'POST',
        url: '/refreshToken',
        payload: {
          nonce: authRes.result!.nonce,
          token: badToken
        }
      })
      expect(refreshResponse.statusCode).toBe(401)
    })
  })

  describe('password change', () => {
    const issuedAt = Math.floor(Date.now() / 1000) - 60

    function refreshWithPasswordChangedAt(changedAtInSeconds: number) {
      getUserById.mockResolvedValue({
        id: '1',
        role: 'NATIONAL_SYSTEM_ADMIN',
        status: 'active',
        credentialsUpdatedAt: new Date(changedAtInSeconds * 1000).toISOString()
      })
      const token = jwt.sign(
        { scope: [], userType: 'user', iat: issuedAt },
        readFileSync(process.env.CERT_PRIVATE_KEY_PATH!),
        {
          subject: '1',
          algorithm: 'RS256',
          expiresIn: 600,
          audience: ['opencrvs:auth-user'],
          issuer: 'opencrvs:auth-service'
        }
      )
      return server.server.inject<{ token: string }>({
        method: 'POST',
        url: '/refreshToken',
        payload: { token }
      })
    }

    it('after the token was issued → 401', async () => {
      const res = await refreshWithPasswordChangedAt(issuedAt + 1)

      expect(res.statusCode).toBe(401)
    })

    it('later in the same second as the token was issued → 401', async () => {
      // The token could come from just before the change, so it is refused.
      const res = await refreshWithPasswordChangedAt(issuedAt + 0.8)

      expect(res.statusCode).toBe(401)
    })

    it('before the token was issued → returns a new token', async () => {
      const res = await refreshWithPasswordChangedAt(issuedAt - 1)

      expect(res.statusCode).toBe(200)
      expect(res.result!.token).toBeDefined()
    })
  })
})
