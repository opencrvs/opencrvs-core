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
  ActionType,
  AddressType,
  ActionUpdate,
  ConditionalType,
  EventConfig,
  EventStatus,
  FieldConfig,
  field,
  getCurrentEventState,
  toVersionedEventConfig
} from '@opencrvs/commons'
import { tennisClubMembershipEvent } from '@opencrvs/commons/fixtures'
import { createTestClient, setupTestCase } from '@events/tests/utils'
import { CreatedUser, payloadGenerator } from '@events/tests/generators'
import { mswServer } from '@events/tests/msw'
import { env } from '@events/environment'

/*
 * `customClientValidator` code from the country configuration runs only in the
 * browser. The events service treats the check as passed and never runs the
 * code. Both validators below would block the request if the service ran them.
 */
const rejectingValidator = field('applicant.email').customClientValidator(
  () => false
)

const throwingValidator = field('applicant.email').customClientValidator(() => {
  throw new Error('customClientValidator ran on the server')
})

const validationMessage = {
  id: 'error.customClientValidator',
  defaultMessage: 'Client-only check failed',
  description: 'Error message of a client-only check'
}

function withClientValidators(pageField: FieldConfig): FieldConfig {
  if (pageField.id !== 'applicant.email') {
    return pageField
  }

  return {
    ...pageField,
    validation: [
      { validator: rejectingValidator, message: validationMessage },
      { validator: throwingValidator, message: validationMessage }
    ]
  }
}

const eventWithClientValidators = {
  ...tennisClubMembershipEvent,
  actions: tennisClubMembershipEvent.actions.map((action) => {
    if (action.type === ActionType.REGISTER) {
      return {
        ...action,
        conditionals: [
          { type: ConditionalType.SHOW, conditional: throwingValidator },
          { type: ConditionalType.ENABLE, conditional: rejectingValidator }
        ]
      }
    }

    if (action.type === ActionType.DECLARE) {
      return {
        ...action,
        declaration: {
          ...action.declaration,
          pages: action.declaration.pages.map((page) => ({
            ...page,
            fields: page.fields.map(withClientValidators)
          }))
        }
      }
    }

    return action
  })
}

const email = 'jane@example.com'

const declaration = {
  'applicant.dob': '2024-02-01',
  'applicant.dobUnknown': false,
  'applicant.name': { firstname: 'John', surname: 'Doe' },
  'recommender.none': true,
  'applicant.address': {
    country: 'FAR',
    addressType: AddressType.DOMESTIC,
    administrativeArea: '27160bbd-32d1-4625-812f-860226bfb92a',
    streetLevelDetails: { state: 'state', district2: 'district2' }
  },
  'applicant.email': email
} satisfies ActionUpdate

describe('customClientValidator in the events service', () => {
  let user: CreatedUser
  let generator: ReturnType<typeof payloadGenerator>

  beforeEach(async () => {
    const testCase = await setupTestCase()
    user = testCase.user
    generator = testCase.generator

    mswServer.use(
      http.get(`${env.COUNTRY_CONFIG_URL}/config/events`, () =>
        HttpResponse.json([toVersionedEventConfig(eventWithClientValidators)])
      )
    )
  })

  test('DECLARE accepts a field value that client validators reject or throw on', async () => {
    const client = createTestClient(user)
    const event = await client.event.create(generator.event.create())

    const response = await client.event.actions.declare.request(
      generator.event.actions.declare(event.id, { declaration })
    )

    const state = getCurrentEventState(
      response,
      eventWithClientValidators as EventConfig
    )

    expect(state.declaration['applicant.email']).toBe(email)
  })

  test('REGISTER is allowed when its action conditionals use client validators', async () => {
    const client = createTestClient(user)
    const event = await client.event.create(generator.event.create())

    await client.event.actions.declare.request(
      generator.event.actions.declare(event.id, { declaration })
    )
    // DECLARE releases the assignment; REGISTER needs it back.
    await client.event.actions.assignment.assign(
      generator.event.actions.assign(event.id, {
        assignedTo: event.actions[0].createdBy
      })
    )

    const response = await client.event.actions.register.request(
      generator.event.actions.register(event.id, { declaration })
    )

    const state = getCurrentEventState(
      response,
      eventWithClientValidators as EventConfig
    )

    expect(state.status).toBe(EventStatus.enum.REGISTERED)
  })
})
