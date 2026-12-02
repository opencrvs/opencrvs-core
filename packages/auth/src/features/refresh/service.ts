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
import fetch from 'node-fetch'
import { resolve } from 'url'
import { createToken, ITokenPayload } from '@auth/features/authenticate/service'
import { WEB_USER_JWT_AUDIENCES, JWT_ISSUER } from '@auth/constants'
import { env } from '@auth/environment'
import { TokenUserType } from '@opencrvs/commons/authentication'

class RefreshTokenError extends Error {}

async function getPasswordChangedAt(
  userId: string
): Promise<number | undefined> {
  const res = await fetch(
    resolve(env.USER_MANAGEMENT_URL, '/getPasswordChangedAt'),
    {
      method: 'POST',
      body: JSON.stringify({ userId }),
      headers: { 'Content-Type': 'application/json' }
    }
  )
  if (!res.ok) {
    throw new RefreshTokenError(
      `Failed to get the password change time: ${res.status}`
    )
  }
  const { passwordChangedAt } = await res.json()
  return passwordChangedAt
}

export async function refreshToken(payload: ITokenPayload): Promise<string> {
  if (payload.userType !== TokenUserType.enum.system) {
    const passwordChangedAt = await getPasswordChangedAt(payload.sub)
    // A password change ends every session that started before it. `iat` has
    // whole seconds, so a token from the same second as the change is also
    // refused, because it could come from just before the change.
    if (
      passwordChangedAt !== undefined &&
      payload.iat <= Math.floor(passwordChangedAt / 1000)
    ) {
      throw new RefreshTokenError('password changed after the token was issued')
    }
  }

  return createToken(
    payload.sub,
    payload.scope,
    WEB_USER_JWT_AUDIENCES,
    JWT_ISSUER
  )
}
