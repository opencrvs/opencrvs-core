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
import { http, HttpResponse } from 'msw'
import {
  ActionStatus,
  ActionType,
  AddressType,
  DeclarationUpdateActionType,
  EventDocument,
  getOrThrow,
  getUUID,
  TENNIS_CLUB_MEMBERSHIP
} from '@opencrvs/commons'
import { ConfirmableActionType } from '@events/router/event/actions'
import {
  CONFIRMATION_SCOPES,
  createEvent,
  createSystemTestClient,
  createTestClient,
  setupTestCase,
  TEST_SYSTEM_ID,
  TEST_USER_DEFAULT_SCOPES
} from '@events/tests/utils'
import { mswServer } from '@events/tests/msw'
import { env } from '@events/environment'

const CUSTOM_ACTION_TYPE = 'CONFIRM_SENIOR_MEMBERSHIP'

// The input types of these actions only allow an empty declaration. The cast lets the tests send one.
const declaration = {
  'applicant.name': { firstname: 'Changed', surname: 'Name' }
} as unknown as Record<string, never>

const UNEXPECTED_DECLARATION_ERROR = {
  code: 'BAD_REQUEST',
  cause: {
    issues: [
      expect.objectContaining({
        code: 'unrecognized_keys',
        path: ['declaration'],
        keys: Object.keys(declaration)
      })
    ]
  }
}

const confirmer = createSystemTestClient(TEST_SYSTEM_ID, CONFIRMATION_SCOPES)

async function setup(
  actions: Parameters<typeof createEvent>[2] = [ActionType.DECLARE]
) {
  const { user, generator } = await setupTestCase()
  const client = createTestClient(user, [
    ...TEST_USER_DEFAULT_SCOPES,
    `type=record.custom-action&event=${TENNIS_CLUB_MEMBERSHIP}&customActionTypes=${CUSTOM_ACTION_TYPE}`
  ])
  const event = await createEvent(client, generator, actions)
  await client.event.actions.assignment.assign(
    generator.event.actions.assign(event.id, { assignedTo: user.id })
  )

  return { client, generator, event, eventId: event.id, userId: user.id }
}

type Context = Awaited<ReturnType<typeof setup>>

/** Requests the action. The country config answers 202, so the action stays pending. Returns the id of the pending action. */
async function requestPendingAction(
  type: ActionType,
  request: () => Promise<EventDocument>
) {
  mswServer.use(
    http.post(
      `${env.COUNTRY_CONFIG_URL}/trigger/events/${TENNIS_CLUB_MEMBERSHIP}/actions/${type}`,
      () => HttpResponse.json({}, { status: 202 })
    )
  )
  const event = await request()

  return getOrThrow(
    event.actions.find(
      (action) =>
        action.type === type && action.status === ActionStatus.Requested
    )?.id,
    `Could not find a requested ${type} action`
  )
}

// CREATE, DELETE and READ take no declaration in their input.
type ActionWithoutDeclaration = Exclude<
  ActionType,
  | DeclarationUpdateActionType
  | typeof ActionType.CREATE
  | typeof ActionType.DELETE
  | typeof ActionType.READ
>

const REQUESTS = {
  [ActionType.ASSIGN]: async ({ client, generator, eventId, userId }) =>
    client.event.actions.assignment.assign({
      ...generator.event.actions.assign(eventId, { assignedTo: userId }),
      declaration
    }),
  [ActionType.UNASSIGN]: async ({ client, generator, eventId }) =>
    client.event.actions.assignment.unassign({
      ...generator.event.actions.unassign(eventId),
      declaration
    }),
  [ActionType.ARCHIVE]: async ({ client, generator, eventId }) =>
    client.event.actions.archive.request({
      ...generator.event.actions.archive(eventId),
      declaration
    }),
  [ActionType.UNARCHIVE]: async ({ client, generator, eventId }) =>
    client.event.actions.unarchive.request({
      ...generator.event.actions.unarchive(eventId),
      declaration
    }),
  [ActionType.REJECT]: async ({ client, generator, eventId }) =>
    client.event.actions.reject.request({
      ...generator.event.actions.reject(eventId),
      declaration
    }),
  [ActionType.PRINT_CERTIFICATE]: async ({ client, generator, eventId }) =>
    client.event.actions.printCertificate.request({
      ...generator.event.actions.printCertificate(eventId),
      declaration
    }),
  [ActionType.REJECT_CORRECTION]: async ({ client, generator, eventId }) =>
    client.event.actions.correction.reject.request({
      ...generator.event.actions.correction.reject(eventId, getUUID(), {}),
      declaration
    }),
  [ActionType.REVOKE_REGISTRATION]: async ({ client, generator, eventId }) =>
    client.event.actions.revocation.revoke.request({
      ...generator.event.actions.revokeRegistration(eventId),
      declaration
    }),
  [ActionType.REINSTATE_REGISTRATION]: async ({ client, generator, eventId }) =>
    client.event.actions.revocation.reinstate.request({
      ...generator.event.actions.reinstateRegistration(eventId),
      declaration
    }),
  [ActionType.MARK_AS_DUPLICATE]: async ({ client, generator, eventId }) =>
    client.event.actions.duplicate.markAsDuplicate({
      ...generator.event.actions.duplicate.markAsDuplicate(eventId),
      declaration
    }),
  [ActionType.MARK_AS_NOT_DUPLICATE]: async ({ client, generator, eventId }) =>
    client.event.actions.duplicate.markNotDuplicate({
      ...generator.event.actions.duplicate.markNotDuplicate(eventId),
      declaration
    }),
  [ActionType.CUSTOM]: async ({ client, eventId }) =>
    client.event.actions.custom.request({
      type: ActionType.CUSTOM,
      eventId,
      transactionId: getUUID(),
      customActionType: CUSTOM_ACTION_TYPE,
      annotation: {},
      declaration
    })
} satisfies Record<
  ActionWithoutDeclaration,
  (context: Context) => Promise<unknown>
>

test.each(Object.entries(REQUESTS))(
  '%s refuses a declaration',
  async (_, request) => {
    const context = await setup()

    await expect(request(context)).rejects.toMatchObject(
      UNEXPECTED_DECLARATION_ERROR
    )
  }
)

type ConfirmableActionWithoutDeclaration = Exclude<
  ConfirmableActionType,
  DeclarationUpdateActionType
>

const ACCEPTS = {
  [ActionType.REJECT]: {
    setup: [ActionType.DECLARE],
    accept: async ({ client, generator, eventId }) => {
      const payload = generator.event.actions.reject(eventId)
      const actionId = await requestPendingAction(ActionType.REJECT, async () =>
        client.event.actions.reject.request(payload)
      )
      return confirmer.event.actions.reject.accept({
        ...payload,
        transactionId: getUUID(),
        actionId,
        declaration
      })
    }
  },
  [ActionType.ARCHIVE]: {
    setup: [ActionType.DECLARE],
    accept: async ({ client, generator, eventId }) => {
      const payload = generator.event.actions.archive(eventId)
      const actionId = await requestPendingAction(
        ActionType.ARCHIVE,
        async () => client.event.actions.archive.request(payload)
      )
      return confirmer.event.actions.archive.accept({
        ...payload,
        transactionId: getUUID(),
        actionId,
        declaration
      })
    }
  },
  [ActionType.UNARCHIVE]: {
    setup: [ActionType.DECLARE, ActionType.ARCHIVE],
    accept: async ({ client, generator, eventId }) => {
      const payload = generator.event.actions.unarchive(eventId)
      const actionId = await requestPendingAction(
        ActionType.UNARCHIVE,
        async () => client.event.actions.unarchive.request(payload)
      )
      return confirmer.event.actions.unarchive.accept({
        ...payload,
        transactionId: getUUID(),
        actionId,
        declaration
      })
    }
  },
  [ActionType.PRINT_CERTIFICATE]: {
    setup: [ActionType.DECLARE, ActionType.REGISTER],
    accept: async ({ client, generator, eventId }) => {
      const payload = generator.event.actions.printCertificate(eventId)
      const actionId = await requestPendingAction(
        ActionType.PRINT_CERTIFICATE,
        async () => client.event.actions.printCertificate.request(payload)
      )
      return confirmer.event.actions.printCertificate.accept({
        ...payload,
        transactionId: getUUID(),
        actionId,
        declaration
      })
    }
  },
  [ActionType.REJECT_CORRECTION]: {
    setup: [
      ActionType.DECLARE,
      ActionType.REGISTER,
      ActionType.REQUEST_CORRECTION
    ],
    accept: async ({ client, generator, event }) => {
      const requestId = getOrThrow(
        event.actions.find(
          (action) =>
            action.type === ActionType.REQUEST_CORRECTION &&
            action.status === ActionStatus.Accepted
        )?.id,
        'Could not find an accepted REQUEST_CORRECTION action'
      )
      const payload = generator.event.actions.correction.reject(
        event.id,
        requestId,
        {}
      )
      const actionId = await requestPendingAction(
        ActionType.REJECT_CORRECTION,
        async () => client.event.actions.correction.reject.request(payload)
      )
      return confirmer.event.actions.correction.reject.accept({
        ...payload,
        transactionId: getUUID(),
        actionId,
        declaration
      })
    }
  },
  [ActionType.REVOKE_REGISTRATION]: {
    setup: [ActionType.DECLARE, ActionType.REGISTER],
    accept: async ({ client, generator, eventId }) => {
      const payload = generator.event.actions.revokeRegistration(eventId)
      const actionId = await requestPendingAction(
        ActionType.REVOKE_REGISTRATION,
        async () => client.event.actions.revocation.revoke.request(payload)
      )
      return confirmer.event.actions.revocation.revoke.accept({
        ...payload,
        transactionId: getUUID(),
        actionId,
        declaration
      })
    }
  },
  [ActionType.REINSTATE_REGISTRATION]: {
    setup: [
      ActionType.DECLARE,
      ActionType.REGISTER,
      ActionType.REVOKE_REGISTRATION
    ],
    accept: async ({ client, generator, eventId }) => {
      const payload = generator.event.actions.reinstateRegistration(eventId)
      const actionId = await requestPendingAction(
        ActionType.REINSTATE_REGISTRATION,
        async () => client.event.actions.revocation.reinstate.request(payload)
      )
      return confirmer.event.actions.revocation.reinstate.accept({
        ...payload,
        transactionId: getUUID(),
        actionId,
        declaration
      })
    }
  },
  [ActionType.CUSTOM]: {
    // The custom action shows only for an applicant born before 1950, so the test declares one.
    setup: [],
    accept: async ({ client, generator, eventId }) => {
      await client.event.actions.declare.request(
        generator.event.actions.declare(eventId, {
          keepAssignment: true,
          declaration: {
            'applicant.dob': '1949-05-10',
            'applicant.dobUnknown': false,
            'applicant.name': { firstname: 'John', surname: 'Doe' },
            'senior-pass.id': 'SP-123456',
            'senior-pass.recommender': false,
            'recommender.none': true,
            'applicant.address': {
              country: 'FAR',
              addressType: AddressType.DOMESTIC,
              administrativeArea: '27160bbd-32d1-4625-812f-860226bfb92a',
              streetLevelDetails: { state: 'state', district2: 'district2' }
            }
          }
        })
      )
      const payload = {
        type: ActionType.CUSTOM,
        eventId,
        transactionId: getUUID(),
        customActionType: CUSTOM_ACTION_TYPE,
        annotation: { notes: 'Confirmed membership' }
      }
      const actionId = await requestPendingAction(ActionType.CUSTOM, async () =>
        client.event.actions.custom.request(payload)
      )
      return confirmer.event.actions.custom.accept({
        ...payload,
        transactionId: getUUID(),
        actionId,
        declaration
      })
    }
  }
} satisfies Record<
  ConfirmableActionWithoutDeclaration,
  {
    setup: Parameters<typeof setup>[0]
    accept: (context: Context) => Promise<unknown>
  }
>

test.each(Object.entries(ACCEPTS))(
  '%s accept refuses a declaration',
  async (_, { setup: actions, accept }) => {
    const context = await setup(actions)

    await expect(accept(context)).rejects.toMatchObject(
      UNEXPECTED_DECLARATION_ERROR
    )
  }
)
