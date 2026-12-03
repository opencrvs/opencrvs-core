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
import { logger } from '@opencrvs/commons'
import { SCOPES } from '@opencrvs/commons/authentication'
import User, { IUser } from '@user-mgnt/model/user'
import { createServer } from '@user-mgnt/server'
import { readFileSync } from 'fs'
import * as fetchMock from 'jest-fetch-mock'
import * as jwt from 'jsonwebtoken'
import { cloneDeep } from 'lodash'
import * as mockingoose from 'mockingoose'

const fetch = fetchMock as fetchMock.FetchMock

const createToken = (subject: string, iat?: number) =>
  jwt.sign(
    { scope: [SCOPES.USER_UPDATE], ...(iat !== undefined && { iat }) },
    readFileSync('./test/cert.key'),
    {
      subject,
      algorithm: 'RS256',
      issuer: 'opencrvs:auth-service',
      audience: 'opencrvs:user-mgnt-user'
    }
  )

const token = createToken('5d10885374be318fa7689f0b')

const mockUser: Partial<IUser> & { _id: string } = {
  _id: '5d10885374be318fa7689f0b',
  name: [
    {
      use: 'en',
      given: ['John', 'William'],
      family: 'Doe'
    }
  ],
  username: 'j.doe1',
  email: 'j.doe@gmail.com',
  mobile: '+880123445568',
  role: 'LOCAL_REGISTRAR',
  status: 'pending',
  primaryOfficeId: '321',
  device: 'D444',
  passwordHash:
    'b8be6cae5215c93784b1b9e2c06384910f754b1d66c077f1f8fdc98fbd92e6c17a0fdc790b30225986cadb9553e87a47b1d2eb7bd986f96f0da7873e1b2ddf9c',
  salt: '12345'
}

const activatePayload = {
  userId: '5d10885374be318fa7689f0b',
  password: 'new_password',
  securityQNAs: [
    { questionKey: 'HOME_TOWN', answer: 'test' },
    { questionKey: 'FIRST_SCHOOL', answer: 'test' },
    { questionKey: 'FAVORITE_COLOR', answer: 'test' }
  ]
}

describe('activateUser handler', () => {
  let server: any

  beforeEach(async () => {
    jest.restoreAllMocks()
    mockingoose.resetAll()
    server = await createServer()
    fetch.resetMocks()
  })

  it('activate existing pending user using mongoose', async () => {
    mockingoose(User).toReturn(mockUser, 'findOne')
    mockingoose(User).toReturn({}, 'update')

    const res = await server.server.inject({
      method: 'POST',
      url: '/activateUser',
      payload: activatePayload,
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    expect(res.statusCode).toBe(201)
  })
  it('returns 401 when activating an account owned by somebody else', async () => {
    const logSpy = jest.spyOn(logger, 'error')
    mockingoose(User).toReturn(mockUser, 'findOne')
    mockingoose(User).toReturn({}, 'update')
    const updateSpy = jest.spyOn(User, 'update')

    const res = await server.server.inject({
      method: 'POST',
      url: '/activateUser',
      payload: { ...activatePayload, password: 'attacker_password' },
      headers: {
        Authorization: `Bearer ${createToken('5d10885374be318fa7689f0c')}`
      }
    })

    expect(res.statusCode).toBe(401)
    expect(logSpy).toHaveBeenLastCalledWith(
      'Token owner 5d10885374be318fa7689f0c is not allowed to activate user: 5d10885374be318fa7689f0b'
    )
    // The victim's credentials were never touched
    expect(updateSpy).not.toHaveBeenCalled()
  })
  it('returns 401 when the token was issued before the password reset', async () => {
    const logSpy = jest.spyOn(logger, 'error')
    // The token is issued now, and the reset happens one minute later.
    mockingoose(User).toReturn(
      { ...mockUser, passwordChangedAt: Date.now() + 60_000 },
      'findOne'
    )
    mockingoose(User).toReturn({}, 'update')
    const updateSpy = jest.spyOn(User, 'update')

    const res = await server.server.inject({
      method: 'POST',
      url: '/activateUser',
      payload: activatePayload,
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    expect(res.statusCode).toBe(401)
    expect(logSpy).toHaveBeenLastCalledWith(
      'Token was issued before the last password change for user: 5d10885374be318fa7689f0b'
    )
    expect(updateSpy).not.toHaveBeenCalled()
  })
  it('returns 401 when the token was issued earlier in the same second as the reset', async () => {
    // The token could come from just before the reset, so it is refused.
    const issuedAt = Math.floor(Date.now() / 1000) - 60
    mockingoose(User).toReturn(
      { ...mockUser, passwordChangedAt: issuedAt * 1000 + 800 },
      'findOne'
    )
    mockingoose(User).toReturn({}, 'update')
    const updateSpy = jest.spyOn(User, 'update')

    const res = await server.server.inject({
      method: 'POST',
      url: '/activateUser',
      payload: activatePayload,
      headers: {
        Authorization: `Bearer ${createToken(mockUser._id, issuedAt)}`
      }
    })

    expect(res.statusCode).toBe(401)
    expect(updateSpy).not.toHaveBeenCalled()
  })
  it('activates the user when the token was issued after the password reset', async () => {
    mockingoose(User).toReturn(
      { ...mockUser, passwordChangedAt: Date.now() - 60_000 },
      'findOne'
    )
    mockingoose(User).toReturn({}, 'update')

    const res = await server.server.inject({
      method: 'POST',
      url: '/activateUser',
      payload: activatePayload,
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    expect(res.statusCode).toBe(201)
  })
  it('returns 401 for invalid user', async () => {
    const logSpy = jest.spyOn(logger, 'error')
    mockingoose(User).toReturn(null, 'findOne')

    const res = await server.server.inject({
      method: 'POST',
      url: '/activateUser',
      payload: activatePayload,
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    expect(logSpy).toHaveBeenLastCalledWith(
      'No user details found by given userid: 5d10885374be318fa7689f0b'
    )
    expect(res.statusCode).toBe(401)
  })
  it('returns 401 for already active user', async () => {
    const clonedUser = cloneDeep(mockUser)
    clonedUser.status = 'active'
    const logSpy = jest.spyOn(logger, 'error')
    mockingoose(User).toReturn(clonedUser, 'findOne')

    const res = await server.server.inject({
      method: 'POST',
      url: '/activateUser',
      payload: activatePayload,
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    expect(logSpy).toHaveBeenLastCalledWith(
      'User is not in pending state for given userid: 5d10885374be318fa7689f0b'
    )
    expect(res.statusCode).toBe(401)
  })
  it('returns 400 for mongo error of user update', async () => {
    const logSpy = jest.spyOn(logger, 'error')
    mockingoose(User).toReturn(mockUser, 'findOne')
    mockingoose(User).toReturn(new Error('boom'), 'update')

    const res = await server.server.inject({
      method: 'POST',
      url: '/activateUser',
      payload: activatePayload,
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    expect(logSpy).toHaveBeenLastCalledWith('boom')
    expect(res.statusCode).toBe(400)
  })
})
