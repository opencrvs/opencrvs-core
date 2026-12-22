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
import React, { PropsWithChildren, Suspense } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { createTRPCMsw, httpLink } from '@vafanassieff/msw-trpc'
import { setupServer } from 'msw/node'
import { Provider } from 'react-redux'
import { IntlProvider } from 'react-intl'
import { createStore } from 'redux'
import {
  ActionConfig,
  ActionType,
  ConditionalType,
  defineConditional,
  event,
  EventConfig,
  EventState,
  field,
  flag,
  generateEventConfig,
  generateEventDocument,
  generateTranslationConfig,
  ITokenPayload,
  not,
  TENNIS_CLUB_MEMBERSHIP,
  toVersionedEventConfig,
  jsonTransformer
} from '@opencrvs/commons/client'
import { AppRouter, queryClient, TRPCProvider } from '@client/v2-events/trpc'
import { userDetails } from '@client/tests/util'
import { useCanDirectlyRegister } from './useCanDirectlyRegister'

/**
 * A public posting period: a declaration must be on display for 10 days before it can be registered.
 * True while the DECLARE action is less than 10 days old. The rule from https://github.com/opencrvs/opencrvs-core/issues/13953
 */
const withinPostingPeriod = defineConditional({
  type: 'object',
  properties: {
    $event: {
      type: 'object',
      properties: {
        actions: {
          type: 'array',
          contains: {
            type: 'object',
            properties: {
              type: { const: ActionType.DECLARE },
              createdAt: {
                type: 'string',
                daysFromDate: { clause: 'after', days: -10 }
              }
            },
            required: ['type', 'createdAt']
          }
        }
      },
      required: ['actions']
    }
  },
  required: ['$event']
})

function withRegisterConditionals(
  conditionals: ActionConfig['conditionals']
): EventConfig {
  return generateEventConfig({
    id: TENNIS_CLUB_MEMBERSHIP,
    fields: [],
    actions: [
      {
        type: ActionType.REGISTER,
        label: generateTranslationConfig('Register'),
        conditionals
      }
    ]
  })
}

/** DECLARE adds the 'late' flag when the declaration is late. EDIT removes it. The flag blocks REGISTER. */
function withLateFlag(): EventConfig {
  const config = withRegisterConditionals([
    { type: ConditionalType.ENABLE, conditional: not(flag('late')) }
  ])

  // generateEventConfig does not accept custom flags, so they are added afterwards.
  return {
    ...config,
    flags: [
      {
        id: 'late',
        label: generateTranslationConfig('Late'),
        requiresAction: true
      }
    ],
    actions: [
      ...config.actions.map((action) =>
        action.type === ActionType.DECLARE
          ? {
              ...action,
              flags: [
                {
                  id: 'late',
                  operation: 'add' as const,
                  conditional: field('late').isEqualTo('yes')
                }
              ]
            }
          : action
      ),
      {
        type: ActionType.EDIT,
        label: generateTranslationConfig('Edit'),
        flags: [{ id: 'late', operation: 'remove' }],
        dialogCopy: {
          notify: generateTranslationConfig('Notify with edits'),
          declare: generateTranslationConfig('Declare with edits'),
          register: generateTranslationConfig('Register with edits')
        }
      }
    ]
  }
}

const lateRecord = [
  { type: ActionType.CREATE },
  { type: ActionType.DECLARE, declarationOverrides: { late: 'yes' } }
]

const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [httpLink({ url: '/api/events' })],
  transformer: { input: jsonTransformer, output: jsonTransformer }
})

const server = setupServer()

beforeAll(() => server.listen())
afterAll(() => server.close())
beforeEach(() => queryClient.clear())
afterEach(() => server.resetHandlers())

const tokenPayload: ITokenPayload = {
  sub: userDetails.id,
  exp: '9999999999',
  algorithm: 'RS256',
  scope: [],
  userType: 'user',
  role: userDetails.role
}

const store = createStore(() => ({ profile: { userDetails, tokenPayload } }))

function wrapper({ children }: PropsWithChildren) {
  return (
    <Provider store={store}>
      <TRPCProvider waitForClientRestored={false}>
        <IntlProvider locale="en">
          <Suspense fallback={null}>{children}</Suspense>
        </IntlProvider>
      </TRPCProvider>
    </Provider>
  )
}

async function canDirectlyRegister(
  config: EventConfig,
  {
    actions = [{ type: ActionType.CREATE }],
    editDeclaration
  }: {
    actions?: Parameters<typeof generateEventDocument>[0]['actions']
    editDeclaration?: EventState
  } = {}
) {
  server.use(
    tRPCMsw.event.config.get.query(() => [toVersionedEventConfig(config)]),
    tRPCMsw.administrativeAreas.list.query(() => [])
  )

  const record = generateEventDocument({ configuration: config, actions })

  const { result } = renderHook(
    () => useCanDirectlyRegister(record, editDeclaration),
    { wrapper }
  )
  await waitFor(() => expect(result.current).not.toBeNull())

  return result.current
}

describe('useCanDirectlyRegister', () => {
  test('allows direct register when register has no conditionals', async () => {
    expect(await canDirectlyRegister(withRegisterConditionals([]))).toBe(true)
  })

  // https://github.com/opencrvs/opencrvs-core/issues/13953
  test('does not allow direct register while the declaration is in its posting period', async () => {
    const config = withRegisterConditionals([
      { type: ConditionalType.ENABLE, conditional: not(withinPostingPeriod) }
    ])

    // Declaring now starts the posting period, so register must stay disabled.
    // The backend evaluates the same conditional against the event document and rejects the register.
    expect(await canDirectlyRegister(config)).toBe(false)
  })

  test('allows direct register when register requires a declare action', async () => {
    const config = withRegisterConditionals([
      {
        type: ConditionalType.ENABLE,
        conditional: event.hasAction(ActionType.DECLARE)
      }
    ])

    // The declare is not stored yet, so only the simulated one can satisfy the rule.
    expect(await canDirectlyRegister(config)).toBe(true)
  })

  test('allows register with edits when the edit removes the flag that blocks register', async () => {
    // The edit clears the field, so the declare does not add the flag again.
    expect(
      await canDirectlyRegister(withLateFlag(), { actions: lateRecord })
    ).toBe(false)
    expect(
      await canDirectlyRegister(withLateFlag(), {
        actions: lateRecord,
        editDeclaration: { late: null }
      })
    ).toBe(true)
  })

  test('checks the declare conditionals after the edit', async () => {
    const config = withLateFlag()
    const declareBlockedByLateFlag = {
      ...config,
      actions: config.actions.map((action) =>
        action.type === ActionType.DECLARE
          ? {
              ...action,
              conditionals: [
                {
                  type: ConditionalType.ENABLE,
                  conditional: not(flag('late'))
                }
              ]
            }
          : action
      )
    }

    expect(
      await canDirectlyRegister(declareBlockedByLateFlag, {
        actions: lateRecord,
        editDeclaration: { late: null }
      })
    ).toBe(true)
  })
})
