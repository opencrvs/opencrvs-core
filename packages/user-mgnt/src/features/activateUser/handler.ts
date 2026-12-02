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
import User, { IUserModel } from '@user-mgnt/model/user'
import { generateSaltedHash, generateHash } from '@user-mgnt/utils/hash'
import { logger } from '@opencrvs/commons'
import { statuses } from '@user-mgnt/utils/userUtils'

interface ISecurityQNA {
  questionKey: string
  answer: string
}

interface IActivateUserPayload {
  userId: string
  password: string
  securityQNAs: [ISecurityQNA]
}

export default async function activateUser(
  request: Hapi.Request,
  h: Hapi.ResponseToolkit
) {
  const userUpdateData = request.payload as IActivateUserPayload

  // Ensure the user is activating their own account. Activation sets the
  // password and security answers, so activating somebody else's pending
  // account would mean taking it over.
  const tokenOwnerId = request.auth.credentials?.sub
  if (tokenOwnerId !== userUpdateData.userId) {
    logger.error(
      `Token owner ${tokenOwnerId} is not allowed to activate user: ${userUpdateData.userId}`
    )
    // Don't return a 403 as this gives away that this user account exists
    throw unauthorized()
  }

  const user: IUserModel | null = await User.findById(userUpdateData.userId)
  if (!user) {
    logger.error(
      `No user details found by given userid: ${userUpdateData.userId}`
    )
    // Don't return a 404 as this gives away that this user account exists
    throw unauthorized()
  }
  if (user.status !== statuses.PENDING) {
    logger.error(
      `User is not in pending state for given userid: ${userUpdateData.userId}`
    )
    // Don't return a 404 as this gives away that this user account exists
    throw unauthorized()
  }

  // A password reset ends every session that started before it. Without this
  // check, such a session could still activate the account and take it over.
  // `iat` has whole seconds, so a token from the same second as the reset is
  // also refused, because it could come from just before the reset. The
  // refresh check in auth uses the same rule.
  const issuedAt = request.auth.credentials?.iat
  if (
    user.passwordChangedAt &&
    (typeof issuedAt !== 'number' ||
      issuedAt <= Math.floor(user.passwordChangedAt / 1000))
  ) {
    logger.error(
      `Token was issued before the last password change for user: ${userUpdateData.userId}`
    )
    throw unauthorized()
  }

  const { hash, salt } = generateSaltedHash(userUpdateData.password)
  user.salt = salt
  user.passwordHash = hash
  user.status = statuses.ACTIVE
  user.securityQuestionAnswers = userUpdateData.securityQNAs.map(
    (securityQNA) => {
      return {
        questionKey: securityQNA.questionKey,
        answerHash: generateHash(securityQNA.answer.toLowerCase(), salt)
      }
    }
  )

  try {
    await User.update({ _id: user._id }, user)
  } catch (err) {
    logger.error(err.message)
    // return 400 if there is a validation error when updating to mongo
    return h.response().code(400)
  }
  return h.response({ userId: user._id }).code(201)
}
const securityQNASchema = Joi.object({
  questionKey: Joi.string().required(),
  answer: Joi.string().required()
})

export const requestSchema = Joi.object({
  userId: Joi.string().required(),
  password: Joi.string().required(),
  securityQNAs: Joi.array().items(securityQNASchema).required()
})
