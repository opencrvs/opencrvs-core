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
import { eventConfigs } from '@countryconfig/events'
import { sendInformantNotification } from '../notification/informantNotification'
import {
  ActionConfirmationRefs,
  ActionConfirmationRequest
} from '../registration'
import { createMosipInteropClient } from '@opencrvs/mosip/api'
import {
  Action,
  ActionType,
  AgeValue,
  DeclarationUpdateActions,
  EventDocument,
  EventState,
  getDeclarationWithPendingAction,
  getPendingAction,
  RegisterAction,
  NameFieldValue
} from '@opencrvs/toolkit/events'
import { MOSIP_INTEROP_URL } from '@countryconfig/constants'
import {
  getBirthInformantSection,
  getInformantPsut,
  shouldForwardBirthRegistrationToMosip
} from '../../events/mosip'
import { logger } from '@countryconfig/logger'

export function getEventsHandler(_: Hapi.Request, h: Hapi.ResponseToolkit) {
  return h.response(eventConfigs).code(200)
}

export async function onCustomActionHandler(
  _: ActionConfirmationRequest,
  h: Hapi.ResponseToolkit<ActionConfirmationRefs>
) {
  return h.response().code(200)
}

/**
 * This catch-all action route will receive event actions with `Content-Type: application/json`
 */
export async function onAnyActionHandler(
  request: ActionConfirmationRequest,
  h: Hapi.ResponseToolkit<ActionConfirmationRefs>
) {
  const token = request.auth.artifacts.token as string
  const event = request.payload

  await sendInformantNotification({ event, token })

  return h.response().code(200)
}

/** Only an action that can change the declaration needs a new check with MOSIP. */
function canChangeDeclaration(event: EventDocument) {
  return DeclarationUpdateActions.safeParse(
    getPendingAction(event.actions).type
  ).success
}

/**
 * Returns `undefined` when the person is already authenticated, or when the
 * declaration does not have enough data for MOSIP to check the National ID.
 *
 * Age 0 is sent too, although MOSIP 1.2.1.3 and later reject it. The status is
 * then "Unverified ID". Without a check it would stay "Pending verification".
 */
function getIdentityToVerify(declaration: EventState, person: string) {
  const nid = declaration[`${person}.nid`]
  const name = declaration[`${person}.name`]
  const dob = declaration[`${person}.dob`]
  const age = declaration[`${person}.age`] as AgeValue | undefined

  if (declaration[`${person}.verified`] === 'authenticated') {
    return undefined
  }

  if (!nid || !name || !(dob || age)) {
    return undefined
  }

  return dob ? { nid, name, dob } : { nid, name, age }
}

export async function onBirthActionHandler(
  request: ActionConfirmationRequest,
  h: Hapi.ResponseToolkit<ActionConfirmationRefs>
) {
  const token = request.auth.artifacts.token as string
  const event = request.payload
  await sendInformantNotification({ event, token })

  if (!canChangeDeclaration(event)) {
    return h.response().code(200)
  }

  const declaration = getDeclarationWithPendingAction(event)

  const mosipInteropClient = createMosipInteropClient(
    MOSIP_INTEROP_URL,
    `Bearer ${token}`
  )

  const updatedFields: Record<string, 'verified' | 'failed'> = {}

  const mother = getIdentityToVerify(declaration, 'mother')
  if (mother) {
    updatedFields['mother.verified'] = await mosipInteropClient.verifyNid({
      ...mother,
      gender: 'female',
      transactionId: `mother-${event.id}`
    })
  }

  const father = getIdentityToVerify(declaration, 'father')
  if (father) {
    updatedFields['father.verified'] = await mosipInteropClient.verifyNid({
      ...father,
      gender: 'male',
      transactionId: `father-${event.id}`
    })
  }

  const informant = getIdentityToVerify(declaration, 'informant')
  if (informant) {
    updatedFields['informant.verified'] = await mosipInteropClient.verifyNid({
      ...informant,
      transactionId: `informant-${event.id}`
    })
  }

  return h.response({ declaration: updatedFields }).code(200)
}

const getAcceptedBirthRegistrationNumber = (actions: Action[]) => {
  const acceptedRegisterAction = actions.find(
    ({ type, status }) => type === ActionType.REGISTER && status === 'Accepted'
  ) as RegisterAction | undefined

  // `APPROVE_CORRECTION` is only available when the event has been registered
  return acceptedRegisterAction!.registrationNumber!
}

export async function onBirthCorrectionActionHandler(
  request: ActionConfirmationRequest,
  h: Hapi.ResponseToolkit<ActionConfirmationRefs>
) {
  const token = request.auth.artifacts.token as string
  const event = request.payload
  await sendInformantNotification({ event, token })

  // The correction's changed values (e.g. a newly verified parent ID that must
  // trigger child UIN creation) live on the pending APPROVE_CORRECTION's linked
  // REQUEST_CORRECTION. `getDeclarationWithPendingAction` resolves them the same
  // way `aggregateActionDeclarations` does for an already-accepted approval.
  const declaration = getDeclarationWithPendingAction(event)

  const childHasNid = Boolean(declaration['child.nid'])
  const shouldForwardToMosip =
    shouldForwardBirthRegistrationToMosip(declaration)

  if (!shouldForwardToMosip) {
    logger.info(
      'Birth registration correction will not be forwarded to MOSIP based on custom logic.'
    )

    return h.response({}).code(200)
  }

  logger.info(
    'Passed country specified custom logic check for birth correction. Forwarding to MOSIP...'
  )
  const birthCertificateNumber = getAcceptedBirthRegistrationNumber(
    event.actions
  )
  const mosipInteropClient = createMosipInteropClient(
    MOSIP_INTEROP_URL,
    `Bearer ${token}`
  )
  const childName = declaration['child.name'] as NameFieldValue

  const childIdentifier = declaration['child.nid'] as string | undefined
  const birthInformantSection = getBirthInformantSection(
    declaration['informant.relation'] as string
  )
  const introducerInfoToken = getInformantPsut(
    declaration,
    birthInformantSection
  )

  try {
    if (!childHasNid) {
      await mosipInteropClient.register({
        eventId: event.id,
        trackingId: event.trackingId,
        requestFields: {
          birthCertificateNumber,
          fullName: [
            childName.firstname,
            childName.middlename,
            childName.surname
          ]
            .filter(Boolean)
            .join(' '),
          dateOfBirth: declaration['child.dob'],
          gender: declaration['child.gender']
        },
        notification: {
          recipientEmail: '@TODO',
          recipientFullName: '@TODO',
          recipientPhone: '@TODO'
        },
        metaInfo: {},
        audit: {}
      })
      return h.response({}).code(202)
    }

    await mosipInteropClient
      .updateBiographics({
        trackingId: event.trackingId,
        requestFields: {
          VID: childIdentifier!,
          fullName: [
            childName.firstname,
            childName.middlename,
            childName.surname
          ]
            .filter(Boolean)
            .join(' '),
          dateOfBirth: declaration['child.dob'] as string,
          gender: declaration['child.gender'] as string,
          introducerInfoToken
        },
        notification: {
          recipientEmail: '@TODO',
          recipientFullName: '@TODO',
          recipientPhone: '@TODO'
        },
        metaInfo: {},
        audit: {}
      })
      .catch((error) => {
        logger.error(
          { eventId: event.id, err: error },
          'Failed to send birth correction biographic update to MOSIP'
        )
      })

    return h.response({}).code(200)
  } catch (error) {
    logger.error(
      { eventId: event.id, err: error },
      'Failed to forward birth correction approval to MOSIP'
    )

    return h
      .response({
        reason: 'Unexpected error in OpenCRVS-MOSIP interoperability layer'
      })
      .code(400)
  }
}

export async function onDeathActionHandler(
  request: ActionConfirmationRequest,
  h: Hapi.ResponseToolkit<ActionConfirmationRefs>
) {
  const token = request.auth.artifacts.token as string
  const event = request.payload
  await sendInformantNotification({ event, token })

  if (!canChangeDeclaration(event)) {
    return h.response().code(200)
  }

  const declaration = getDeclarationWithPendingAction(event)

  const mosipInteropClient = createMosipInteropClient(
    MOSIP_INTEROP_URL,
    `Bearer ${token}`
  )

  const updatedFields: Record<string, 'verified' | 'failed'> = {}

  const deceased = getIdentityToVerify(declaration, 'deceased')
  if (deceased) {
    updatedFields['deceased.verified'] = await mosipInteropClient.verifyNid({
      ...deceased,
      gender: declaration['deceased.gender']
    })
  }

  const informant = getIdentityToVerify(declaration, 'informant')
  if (informant) {
    updatedFields['informant.verified'] =
      await mosipInteropClient.verifyNid(informant)
  }

  const spouse = getIdentityToVerify(declaration, 'spouse')
  if (spouse) {
    updatedFields['spouse.verified'] =
      await mosipInteropClient.verifyNid(spouse)
  }

  return h.response({ declaration: updatedFields }).code(200)
}
