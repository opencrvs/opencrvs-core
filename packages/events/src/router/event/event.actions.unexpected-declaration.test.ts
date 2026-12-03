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
  ConfirmableActions,
  DeclarationUpdateActionType,
  EventDocument,
  getUUID
} from '@opencrvs/commons'
import {
  createCountryConfigClient,
  createEvent,
  createTestClient,
  setupTestCase
} from '@events/tests/utils'
import { mswServer } from '@events/tests/msw'
import { env } from '@events/environment'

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

async function setup(
  actions: Parameters<typeof createEvent>[2] = [ActionType.DECLARE]
) {
  const { user, generator } = await setupTestCase()
  const client = createTestClient(user)
  const event = await createEvent(client, generator, actions)
  await client.event.actions.assignment.assign(
    generator.event.actions.assign(event.id, { assignedTo: user.id })
  )

  return { client, generator, event, eventId: event.id, user }
}

type Context = Awaited<ReturnType<typeof setup>>

/** Requests the action. The country config answers 202, so the action stays pending. Returns the id of the pending action. */
async function requestPendingAction(
  type: ActionType,
  request: () => Promise<EventDocument>
) {
  mswServer.use(
    http.post(
      `${env.COUNTRY_CONFIG_URL}/trigger/events/tennis-club-membership/actions/${type}`,
      () =>
        HttpResponse.json(
          {},
          // @ts-expect-error - msw types complain about numeric status
          { status: 202 }
        )
    )
  )
  const event = await request()
  const actionId = event.actions.find(
    (action) => action.type === type && action.status === ActionStatus.Requested
  )?.id

  if (!actionId) {
    throw new Error(`Could not find a requested ${type} action`)
  }

  return actionId
}

// CREATE, DELETE and READ take no declaration in their input.
// CUSTOM actions are not covered here.
type ActionWithoutDeclaration = Exclude<
  ActionType,
  | DeclarationUpdateActionType
  | typeof ActionType.CUSTOM
  | typeof ActionType.CREATE
  | typeof ActionType.DELETE
  | typeof ActionType.READ
>

const REQUESTS = {
  [ActionType.ASSIGN]: async ({ client, generator, eventId, user }) =>
    client.event.actions.assignment.assign({
      ...generator.event.actions.assign(eventId, { assignedTo: user.id }),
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
      ...generator.event.actions.correction.reject(eventId, getUUID(), {
        content: { reason: 'Incorrect details' }
      }),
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
  (typeof ConfirmableActions)[number],
  DeclarationUpdateActionType | typeof ActionType.CUSTOM
>

const ACCEPTS = {
  [ActionType.REJECT]: {
    setup: [ActionType.DECLARE],
    accept: async ({ client, generator, eventId, user }) => {
      const payload = generator.event.actions.reject(eventId)
      const actionId = await requestPendingAction(ActionType.REJECT, async () =>
        client.event.actions.reject.request(payload)
      )
      return createCountryConfigClient(
        user,
        eventId,
        actionId
      ).event.actions.reject.accept({
        ...payload,
        transactionId: getUUID(),
        actionId,
        declaration
      })
    }
  },
  [ActionType.ARCHIVE]: {
    setup: [ActionType.DECLARE],
    accept: async ({ client, generator, eventId, user }) => {
      const payload = generator.event.actions.archive(eventId)
      const actionId = await requestPendingAction(
        ActionType.ARCHIVE,
        async () => client.event.actions.archive.request(payload)
      )
      return createCountryConfigClient(
        user,
        eventId,
        actionId
      ).event.actions.archive.accept({
        ...payload,
        transactionId: getUUID(),
        actionId,
        declaration
      })
    }
  },
  [ActionType.PRINT_CERTIFICATE]: {
    setup: [ActionType.DECLARE, ActionType.REGISTER],
    accept: async ({ client, generator, eventId, user }) => {
      const payload = generator.event.actions.printCertificate(eventId)
      const actionId = await requestPendingAction(
        ActionType.PRINT_CERTIFICATE,
        async () => client.event.actions.printCertificate.request(payload)
      )
      return createCountryConfigClient(
        user,
        eventId,
        actionId
      ).event.actions.printCertificate.accept({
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
    accept: async ({ client, generator, event, user }) => {
      const requestId = event.actions.find(
        (action) =>
          action.type === ActionType.REQUEST_CORRECTION &&
          action.status === ActionStatus.Accepted
      )?.id

      if (!requestId) {
        throw new Error('Could not find an accepted REQUEST_CORRECTION action')
      }

      const payload = generator.event.actions.correction.reject(
        event.id,
        requestId,
        { content: { reason: 'Incorrect details' } }
      )
      const actionId = await requestPendingAction(
        ActionType.REJECT_CORRECTION,
        async () => client.event.actions.correction.reject.request(payload)
      )
      return createCountryConfigClient(
        user,
        event.id,
        actionId
      ).event.actions.correction.reject.accept({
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
