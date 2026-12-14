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
import * as Hapi from '@hapi/hapi'
import * as Joi from 'joi'
import { locked, unauthorized } from '@hapi/boom'
import { TokenUserType, logger } from '@opencrvs/commons'
import { INACTIVE_OFFICE_MESSAGE } from '@auth/constants'
import { verifyRefreshToken } from '@auth/features/authenticate/service'
import {
  InactiveOfficeRefreshError,
  refreshToken
} from '@auth/features/refresh/service'

interface IRefreshPayload {
  token: string
}

export default async function refreshHandler(request: Hapi.Request) {
  const { token } = request.payload as IRefreshPayload

  const decodedOrError = verifyRefreshToken(token)
  if (decodedOrError._tag === 'Left') {
    return unauthorized()
  }

  const { sub, userType, familyId, jti, iat } = decodedOrError.right

  try {
    const tokens = await refreshToken(
      sub,
      userType as TokenUserType,
      familyId,
      jti,
      iat
    )
    return tokens
  } catch (err) {
    logger.error(`Failed to refresh token: ${err}`)
    if (err instanceof InactiveOfficeRefreshError) {
      // Login returns the same status and message for an inactive office.
      return locked(INACTIVE_OFFICE_MESSAGE)
    }
    return unauthorized()
  }
}

export const requestSchema = Joi.object({
  token: Joi.string()
})
export const responseSchma = Joi.object({
  token: Joi.string(),
  refreshToken: Joi.string()
})
