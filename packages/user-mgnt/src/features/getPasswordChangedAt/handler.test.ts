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
import User from '@user-mgnt/model/user'
import * as mockingoose from 'mockingoose'

const USER_ID = '5d10885374be318fa7689f0b'

describe('getPasswordChangedAt handler', () => {
  let server: any

  beforeEach(async () => {
    mockingoose.resetAll()
    server = await createServer()
  })

  it('returns when the password last changed', async () => {
    mockingoose(User).toReturn(
      { _id: USER_ID, passwordChangedAt: 1700000000000 },
      'findOne'
    )

    const res = await server.server.inject({
      method: 'POST',
      url: '/getPasswordChangedAt',
      payload: { userId: USER_ID }
    })

    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.payload)).toEqual({
      passwordChangedAt: 1700000000000
    })
  })

  it('returns no time for a password that never changed', async () => {
    mockingoose(User).toReturn({ _id: USER_ID }, 'findOne')

    const res = await server.server.inject({
      method: 'POST',
      url: '/getPasswordChangedAt',
      payload: { userId: USER_ID }
    })

    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.payload)).toEqual({})
  })

  it('returns 401 for an unknown user', async () => {
    mockingoose(User).toReturn(null, 'findOne')

    const res = await server.server.inject({
      method: 'POST',
      url: '/getPasswordChangedAt',
      payload: { userId: USER_ID }
    })

    expect(res.statusCode).toBe(401)
  })
})
