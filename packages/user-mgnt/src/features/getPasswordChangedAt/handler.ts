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
import { unauthorized } from '@hapi/boom'
import User from '@user-mgnt/model/user'

interface IGetPasswordChangedAtPayload {
  userId: string
}

/**
 * Serves the unauthenticated `/getPasswordChangedAt`, which the auth service
 * calls when it refreshes a token. Auth refuses to refresh a token that was
 * issued before the last password change.
 */
export default async function getPasswordChangedAtHandler(
  request: Hapi.Request
) {
  const { userId } = request.payload as IGetPasswordChangedAtPayload
  const user = await User.findById(userId)

  if (!user) {
    throw unauthorized()
  }

  return { passwordChangedAt: user.passwordChangedAt }
}

export const requestSchema = Joi.object({
  userId: Joi.string().required()
})

export const responseSchema = Joi.object({
  passwordChangedAt: Joi.number()
})
