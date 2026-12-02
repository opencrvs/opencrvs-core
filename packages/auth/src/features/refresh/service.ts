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
import {
  createToken,
  internalClient,
  ITokenPayload
} from '@auth/features/authenticate/service'
import { WEB_USER_JWT_AUDIENCES, JWT_ISSUER } from '@auth/constants'
import { UUID } from '@opencrvs/commons'
import { TokenUserType } from '@opencrvs/commons/authentication'

export class RefreshTokenError extends Error {}

async function getPasswordChangedAt(userId: string): Promise<number> {
  try {
    const { passwordChangedAt } =
      await internalClient.user.getPasswordChangedAt.query({
        userId: userId as UUID
      })
    return passwordChangedAt
  } catch (err) {
    throw new RefreshTokenError(
      `Failed to get the password change time: ${err}`
    )
  }
}

export async function refreshToken(payload: ITokenPayload) {
  if (payload.userType !== TokenUserType.enum.system) {
    const passwordChangedAt = await getPasswordChangedAt(payload.sub)
    // A password change ends every session that started before it. `iat` has
    // whole seconds, so a token from the same second as the change is also
    // refused, because it could come from just before the change.
    if (payload.iat <= Math.floor(passwordChangedAt / 1000)) {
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
