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
import { createServer } from '@user-mgnt/server'
import * as jwt from 'jsonwebtoken'
import { readFileSync } from 'fs'
import * as fetchMock from 'jest-fetch-mock'
import User, { IUser } from '@user-mgnt/model/user'
import * as mockingoose from 'mockingoose'
import { SCOPES } from '@opencrvs/commons/authentication'

const fetch = fetchMock as fetchMock.FetchMock

const createToken = (subject: string) =>
  jwt.sign({ scope: [SCOPES.USER_UPDATE] }, readFileSync('./test/cert.key'), {
    subject,
    algorithm: 'RS256',
    issuer: 'opencrvs:auth-service',
    audience: 'opencrvs:user-mgnt-user'
  })

const token = createToken('5d10885374be318fa7689f0b')

const mockUser: Partial<IUser & { _id: string }> = {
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
  status: 'pending',
  primaryOfficeId: '321',
  device: 'D444',
  passwordHash: '$2a$10$fyVfYYctO8oqs9euSvtgVeNyezpOy486VHmvQJgSg/qD81xpr1f.i',
  salt: '$2a$10$fyVfYYctO8oqs9euSvtgVe'
}

const mockExistingUser: Partial<IUser & { _id: string }> = {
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
  status: 'active',
  primaryOfficeId: '321',
  device: 'D444',
  passwordHash: '$2a$10$fyVfYYctO8oqs9euSvtgVeNyezpOy486VHmvQJgSg/qD81xpr1f.i',
  salt: '$2a$10$fyVfYYctO8oqs9euSvtgVe'
}

describe('changePassword handler', () => {
  let server: any

  beforeEach(async () => {
    mockingoose.resetAll()
    server = await createServer()
    fetch.resetMocks()
  })

  it('change password for new users', async () => {
    mockingoose(User).toReturn(mockUser, 'findOne')
    mockingoose(User).toReturn({}, 'updateOne')

    const res = await server.server.inject({
      method: 'POST',
      url: '/changePassword',
      payload: {
        userId: '5d10885374be318fa7689f0b',
        password: 'test'
      },
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    expect(res.statusCode).toBe(200)
  })
  it('records when the password changed', async () => {
    mockingoose(User).toReturn(mockUser, 'findOne')
    mockingoose(User).toReturn({}, 'updateOne')
    const write = jest.spyOn(User, 'updateOne')
    const before = Date.now()

    const res = await server.server.inject({
      method: 'POST',
      url: '/changePassword',
      payload: {
        userId: '5d10885374be318fa7689f0b',
        password: 'test'
      }
    })

    expect(res.statusCode).toBe(200)
    const [, written] = write.mock.calls[0] as [unknown, IUser]
    expect(written.passwordChangedAt).toBeGreaterThanOrEqual(before)
  })
  it('returns 401 for invalid user', async () => {
    mockingoose(User).toReturn(null, 'findOne')

    const res = await server.server.inject({
      method: 'POST',
      url: '/changePassword',
      payload: {
        userId: '5d10885374be318fa7689f0b',
        password: 'new_password'
      },
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    expect(res.statusCode).toBe(401)
  })
  it('returns 400 for unable to update password', async () => {
    mockingoose(User).toReturn(mockUser, 'findOne')
    mockingoose(User).toReturn(new Error('boom'), 'updateOne')

    const res = await server.server.inject({
      method: 'POST',
      url: '/changePassword',
      payload: {
        userId: '5d10885374be318fa7689f0b',
        password: 'new_password'
      },
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    expect(res.statusCode).toBe(400)
  })
})

describe('changeUserPassword handler', () => {
  let server: any
  beforeEach(async () => {
    mockUser.status = 'active'
    jest.restoreAllMocks()
    mockingoose.resetAll()
    server = await createServer()
    fetch.resetMocks()
  })

  it('Change password for logged-in user', async () => {
    mockingoose(User).toReturn(mockExistingUser, 'findOne')
    mockingoose(User).toReturn({}, 'updateOne')

    const res = await server.server.inject({
      method: 'POST',
      url: '/changeUserPassword',
      payload: {
        userId: '5d10885374be318fa7689f0b',
        existingPassword: 'test',
        password: 'new_password'
      },
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    expect(res.statusCode).toBe(200)
  })
  it('Returns 401 for wrong existing password of logged-in user', async () => {
    mockingoose(User).toReturn(mockUser, 'findOne')
    mockingoose(User).toReturn({}, 'updateOne')

    const res = await server.server.inject({
      method: 'POST',
      url: '/changeUserPassword',
      payload: {
        userId: '5d10885374be318fa7689f0b',
        existingPassword: 'wrong_password',
        password: 'new_password'
      },
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    expect(res.statusCode).toBe(401)
  })
  it('Returns 401 when changing the password of another user', async () => {
    mockingoose(User).toReturn(mockExistingUser, 'findOne')
    mockingoose(User).toReturn({}, 'updateOne')
    const updateSpy = jest.spyOn(User, 'updateOne')

    const res = await server.server.inject({
      method: 'POST',
      url: '/changeUserPassword',
      payload: {
        userId: '5d10885374be318fa7689f0b',
        existingPassword: 'test',
        password: 'attacker_password'
      },
      headers: {
        Authorization: `Bearer ${createToken('5d10885374be318fa7689f0c')}`
      }
    })

    expect(res.statusCode).toBe(401)
    // The victim's password was never touched
    expect(updateSpy).not.toHaveBeenCalled()
  })
  it('Returns 400 when the existing password is not supplied', async () => {
    mockingoose(User).toReturn(mockExistingUser, 'findOne')
    mockingoose(User).toReturn({}, 'updateOne')
    const updateSpy = jest.spyOn(User, 'updateOne')

    const res = await server.server.inject({
      method: 'POST',
      url: '/changeUserPassword',
      payload: {
        userId: '5d10885374be318fa7689f0b',
        password: 'new_password'
      },
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    expect(res.statusCode).toBe(400)
    expect(updateSpy).not.toHaveBeenCalled()
  })
  it('Returns 401 for non-active user', async () => {
    mockUser.status = 'pending'
    mockingoose(User).toReturn(mockUser, 'findOne')
    mockingoose(User).toReturn({}, 'update')

    const res = await server.server.inject({
      method: 'POST',
      url: '/changeUserPassword',
      payload: {
        userId: '5d10885374be318fa7689f0b',
        existingPassword: 'test',
        password: 'new_password'
      },
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    expect(res.statusCode).toBe(401)
  })
})
