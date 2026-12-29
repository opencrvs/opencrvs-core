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
import * as jwt from 'jsonwebtoken'
import { AuthServer } from '@auth/server'
import { createProductionEnvironmentServer } from '@auth/tests/util'
import { signRefreshToken } from '@auth/features/authenticate/service'
import { TokenUserType } from '@opencrvs/commons'
import * as fetchAny from 'jest-fetch-mock'
import { DEFAULT_ROLES_DEFINITION } from '@auth/features/authenticate/handler.test'

const fetch = fetchAny as fetchAny.FetchMock

jest.mock('@auth/features/refresh/family', () => ({
  consume: jest.fn(),
  revokeFamily: jest.fn().mockResolvedValue(undefined),
  createFamily: jest.fn().mockResolvedValue({ familyId: 'fam-1', jti: 'jti-1' })
}))

jest.mock('@auth/features/authenticate/service', () => {
  const actual = jest.requireActual('@auth/features/authenticate/service')
  return {
    __esModule: true,
    ...actual,
    internalClient: { user: { getById: { query: jest.fn() } } },
    isOfficeActive: jest.fn().mockResolvedValue(true)
  }
})

/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires */
let internalClient: { user: { getById: { query: jest.Mock } } }
let family: { consume: jest.Mock; revokeFamily: jest.Mock }
let isOfficeActive: jest.Mock

function makeRefreshToken(familyId = 'fam-1', jti = 'jti-1') {
  return signRefreshToken('1', TokenUserType.enum.user, familyId, jti)
}

describe('refresh token rotation', () => {
  let server: AuthServer

  beforeEach(async () => {
    server = await createProductionEnvironmentServer()
    jest.clearAllMocks()
    internalClient =
      require('@auth/features/authenticate/service').internalClient
    family = require('@auth/features/refresh/family')
    isOfficeActive =
      require('@auth/features/authenticate/service').isOfficeActive
    isOfficeActive.mockResolvedValue(true)
  })

  it('rotates: returns a new access token and a new refresh token', async () => {
    family.consume.mockResolvedValue({
      status: 'rotate',
      userId: '1',
      newJti: 'jti-2'
    })
    internalClient.user.getById.query.mockResolvedValue({
      id: '1',
      role: 'NATIONAL_SYSTEM_ADMIN',
      status: 'active'
    })
    fetch.mockResponseOnce(JSON.stringify(DEFAULT_ROLES_DEFINITION), {
      status: 200
    })

    const token = await makeRefreshToken()
    const res: {
      result?: { token: string; refreshToken: string }
      statusCode: number
    } = await server.server.inject({
      method: 'POST',
      url: '/refreshToken',
      payload: { token }
    })

    expect(res.statusCode).toBe(200)
    expect(res.result!.token).toBeDefined()
    expect((jwt.decode(res.result!.token) as jwt.JwtPayload).scope).toContain(
      'type=user.create'
    )
    expect(res.result!.refreshToken).toBeDefined()
    // the new refresh token carries the rotated jti
    const [, payload] = res.result!.refreshToken.split('.')
    const body = JSON.parse(Buffer.from(payload, 'base64').toString())
    expect(body.familyId).toBe('fam-1')
    expect(body.jti).toBe('jti-2')
  })

  it('grace replay also returns a new pair', async () => {
    family.consume.mockResolvedValue({
      status: 'grace',
      userId: '1',
      newJti: 'jti-3'
    })
    internalClient.user.getById.query.mockResolvedValue({
      id: '1',
      role: 'NATIONAL_SYSTEM_ADMIN',
      status: 'active'
    })
    fetch.mockResponseOnce(JSON.stringify(DEFAULT_ROLES_DEFINITION), {
      status: 200
    })

    const res: { statusCode: number } = await server.server.inject({
      method: 'POST',
      url: '/refreshToken',
      payload: { token: await makeRefreshToken() }
    })
    expect(res.statusCode).toBe(200)
  })

  it('reuse → 401 (family already revoked by consume)', async () => {
    family.consume.mockResolvedValue({ status: 'reuse', userId: '1' })
    const res: { statusCode: number } = await server.server.inject({
      method: 'POST',
      url: '/refreshToken',
      payload: { token: await makeRefreshToken() }
    })
    expect(res.statusCode).toBe(401)
  })

  it('missing family → 401', async () => {
    family.consume.mockResolvedValue({ status: 'missing' })
    const res: { statusCode: number } = await server.server.inject({
      method: 'POST',
      url: '/refreshToken',
      payload: { token: await makeRefreshToken() }
    })
    expect(res.statusCode).toBe(401)
  })

  it('deactivated user → revokes family + 401', async () => {
    family.consume.mockResolvedValue({
      status: 'rotate',
      userId: '1',
      newJti: 'jti-2'
    })
    internalClient.user.getById.query.mockResolvedValue({
      id: '1',
      role: 'NATIONAL_SYSTEM_ADMIN',
      status: 'deactivated'
    })
    const res: { statusCode: number } = await server.server.inject({
      method: 'POST',
      url: '/refreshToken',
      payload: { token: await makeRefreshToken('fam-9', 'jti-9') }
    })
    expect(res.statusCode).toBe(401)
    expect(family.revokeFamily).toHaveBeenCalledWith('fam-9')
  })

  // https://github.com/opencrvs/opencrvs-core/issues/14727
  // Login refuses a user whose primary office is inactive. Refresh must apply
  // the same rule, or a session that started before the office was
  // deactivated keeps working for as long as the user keeps refreshing.
  it('user whose primary office is inactive → revokes family + 423', async () => {
    family.consume.mockResolvedValue({
      status: 'rotate',
      userId: '1',
      newJti: 'jti-2'
    })
    internalClient.user.getById.query.mockResolvedValue({
      id: '1',
      role: 'NATIONAL_SYSTEM_ADMIN',
      status: 'active',
      primaryOfficeId: 'office-1',
      credentialsUpdatedAt: null
    })
    isOfficeActive.mockResolvedValue(false)
    fetch.mockResponseOnce(JSON.stringify(DEFAULT_ROLES_DEFINITION), {
      status: 200
    })

    const res: { statusCode: number } = await server.server.inject({
      method: 'POST',
      url: '/refreshToken',
      payload: { token: await makeRefreshToken('fam-7', 'jti-7') }
    })

    expect(isOfficeActive).toHaveBeenCalledWith('office-1')
    // 423, not 401: the client uses it to tell the user why the session ended.
    expect(res.statusCode).toBe(423)
    expect(family.revokeFamily).toHaveBeenCalledWith('fam-7')
  })

  it('pending user (mid-onboarding) → rotates, not revoked', async () => {
    family.consume.mockResolvedValue({
      status: 'rotate',
      userId: '1',
      newJti: 'jti-2'
    })
    internalClient.user.getById.query.mockResolvedValue({
      id: '1',
      role: 'NATIONAL_SYSTEM_ADMIN',
      status: 'pending'
    })

    const res: {
      result?: { token: string; refreshToken: string }
      statusCode: number
    } = await server.server.inject({
      method: 'POST',
      url: '/refreshToken',
      payload: { token: await makeRefreshToken('fam-5', 'jti-5') }
    })

    expect(res.statusCode).toBe(200)
    expect(res.result!.token).toBeDefined()
    expect(res.result!.refreshToken).toBeDefined()
    expect(family.revokeFamily).not.toHaveBeenCalled()
    expect((jwt.decode(res.result!.token) as jwt.JwtPayload).scope).toEqual([])
  })

  describe('password change', () => {
    async function refreshWithPasswordChangedAt(secondsAfterIssue: number) {
      const token = await makeRefreshToken('fam-3', 'jti-3')
      const { iat } = jwt.decode(token) as { iat: number }
      family.consume.mockResolvedValue({
        status: 'rotate',
        userId: '1',
        newJti: 'jti-2'
      })
      internalClient.user.getById.query.mockResolvedValue({
        id: '1',
        role: 'NATIONAL_SYSTEM_ADMIN',
        status: 'active',
        credentialsUpdatedAt: new Date(
          (iat + secondsAfterIssue) * 1000
        ).toISOString()
      })
      fetch.mockResponseOnce(JSON.stringify(DEFAULT_ROLES_DEFINITION), {
        status: 200
      })
      const res: { statusCode: number } = await server.server.inject({
        method: 'POST',
        url: '/refreshToken',
        payload: { token }
      })
      return res
    }

    it('after the refresh token was issued → revokes family + 401', async () => {
      const res = await refreshWithPasswordChangedAt(60)

      expect(res.statusCode).toBe(401)
      expect(family.revokeFamily).toHaveBeenCalledWith('fam-3')
    })

    it('later in the same second as the refresh token → revokes family + 401', async () => {
      // The token could come from just before the change, so it is refused.
      const res = await refreshWithPasswordChangedAt(0.8)

      expect(res.statusCode).toBe(401)
      expect(family.revokeFamily).toHaveBeenCalledWith('fam-3')
    })

    it('before the refresh token was issued → rotates', async () => {
      const res = await refreshWithPasswordChangedAt(-60)

      expect(res.statusCode).toBe(200)
      expect(family.revokeFamily).not.toHaveBeenCalled()
    })
  })

  it('malformed token → 401', async () => {
    const res: { statusCode: number } = await server.server.inject({
      method: 'POST',
      url: '/refreshToken',
      payload: { token: 'not-a-jwt' }
    })
    expect(res.statusCode).toBe(401)
  })
})
