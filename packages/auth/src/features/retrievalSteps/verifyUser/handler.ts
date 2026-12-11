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
import {
  verifyUser,
  storeRetrievalStepInformation,
  setLatestRecoveryLink,
  padRecoveryResponse,
  RetrievalSteps,
  RetrieveFlow,
  RETRIEVAL_FLOW_USER_NAME,
  RETRIEVAL_FLOW_PASSWORD
} from '@auth/features/retrievalSteps/verifyUser/service'
import { generateNonce } from '@auth/features/verifyCode/service'
import { env } from '@auth/environment'
import { coreSigningKey } from '@auth/request-signing'
import {
  logger,
  triggerUserEventNotification,
  TriggerEvent
} from '@opencrvs/commons'

interface IVerifyUserPayload {
  mobile?: string
  email?: string
  retrieveFlow: string
}

export default async function verifyUserHandler(
  request: Hapi.Request,
  h: Hapi.ResponseToolkit
) {
  const payload = request.payload as IVerifyUserPayload
  const isUserNameRetrievalFlow =
    payload.retrieveFlow.toLowerCase() === RETRIEVAL_FLOW_USER_NAME
  const retrieveFlow = isUserNameRetrievalFlow
    ? RETRIEVAL_FLOW_USER_NAME
    : RETRIEVAL_FLOW_PASSWORD

  const startedAt = Date.now()

  try {
    const result = await verifyUser({
      mobile: payload.mobile,
      email: payload.email
    })

    const token = generateNonce()

    // Two keys, because the steps find them by different values. The record is
    // keyed by the token, so a new request cannot find older records of the
    // user. The latest link is keyed by the user id. Each step rejects a
    // record whose linkId is not the latest link, so older links stop working.
    await storeRetrievalStepInformation(
      token,
      RetrievalSteps.WAITING_FOR_VERIFICATION,
      { ...result, retrieveFlow, linkId: token }
    )

    await setLatestRecoveryLink(result.userId, token)

    // Not awaited on purpose. countryconfig waits for the SMTP or SMS send,
    // which takes some time and only happens for an address that has an
    // account. Awaiting it would make it possible to determine if an account
    // exists based on the response time.
    void triggerUserEventNotification({
      event: isUserNameRetrievalFlow
        ? TriggerEvent.USERNAME_REMINDER_LINK
        : TriggerEvent.PASSWORD_RESET_LINK,
      payload: {
        token,
        recipient: {
          name: result.userFullName,
          mobile: result.mobile,
          email: result.email
        }
      },
      countryConfigUrl: env.COUNTRY_CONFIG_URL_INTERNAL,
      signingKey: coreSigningKey
    }).catch((err) => logger.error(err))
  } catch (err) {
    // Swallowed on purpose: no such user, no security questions, and events
    // being down all have to look the same from outside. A 500 for one of them
    // and a 200 for another is exactly the difference this endpoint exists to
    // remove.
    logger.error(err)
  }

  // Every response leaves at the same time whether the work above succeeded,
  // failed late, or failed immediately. The bodies are already identical; this
  // is what stops the duration from saying which happened.
  await padRecoveryResponse(startedAt)

  return h.response().code(200)
}

export const requestSchema = Joi.object({
  mobile: Joi.string(),
  email: Joi.string().email(),
  retrieveFlow: Joi.string()
    .valid(...RetrieveFlow.options)
    .required()
})
