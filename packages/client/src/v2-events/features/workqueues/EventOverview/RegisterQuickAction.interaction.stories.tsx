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
import React from 'react'
import { Meta, StoryObj } from '@storybook/react-vite'
import { createTRPCMsw, httpLink } from '@vafanassieff/msw-trpc'
import superjson from 'superjson'
import { expect, fn, screen, waitFor, within, userEvent } from 'storybook/test'
import { toast } from 'react-hot-toast'
import {
  ActionType,
  ActionDocument,
  AssignmentStatus,
  TestUserRole,
  tennisClubMembershipEvent,
  generateActionDocument,
  generateActionDocuments,
  getCurrentEventState,
  getUUID,
  versionedTennisClubMembershipEvent,
  ConditionalType,
  FieldConfig,
  FieldType,
  generateEventConfig,
  generateEventDocument,
  generateTranslationConfig,
  toVersionedEventConfig,
  user
} from '@opencrvs/commons/client'
import { ROUTES, routesConfig } from '@client/v2-events/routes'
import { AppRouter, TRPCProvider } from '@client/v2-events/trpc'
import {
  setEventData,
  addLocalEventConfig
} from '@client/v2-events/features/events/useEvents/api'
import { testDataGenerator } from '@client/tests/test-data-generators'
import { getMockEvent } from './components/ActionMenuStories/ActionMenu.common'
import { EventOverviewIndex } from './EventOverview'

// A declared record, assigned to and downloaded by the local registrar, so the
// "Register" quick action is available on the event overview. Confirming it runs
// the plain register.request mutation (no UI path other than this quick action).
const eventDocument = getMockEvent(
  [
    ActionType.CREATE,
    AssignmentStatus.ASSIGNED_TO_SELF,
    ActionType.DECLARE,
    AssignmentStatus.ASSIGNED_TO_SELF
  ],
  TestUserRole.enum.LOCAL_REGISTRAR
)
const eventId = eventDocument.id

const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [
    httpLink({
      url: '/api/events'
    })
  ],
  transformer: { input: superjson, output: superjson }
})

const meta: Meta<typeof EventOverviewIndex> = {
  title: 'EventOverview/Interaction',
  component: EventOverviewIndex,
  decorators: [
    (Story) => (
      <TRPCProvider>
        <Story />
      </TRPCProvider>
    )
  ]
}

export default meta
type Story = StoryObj<typeof EventOverviewIndex>

export const ShowToastOnDuplicateDetectedOnRegisterQuickAction: Story = {
  parameters: {
    userRole: TestUserRole.enum.LOCAL_REGISTRAR,
    offline: {
      events: [eventDocument]
    },
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.EVENT.buildPath({ eventId })
    },
    chromatic: { disableSnapshot: true },
    msw: {
      handlers: {
        events: [
          tRPCMsw.event.config.get.query(() => {
            return [versionedTennisClubMembershipEvent]
          }),
          tRPCMsw.event.get.query(() => {
            return eventDocument
          }),
          tRPCMsw.event.search.query(() => {
            return {
              total: 1,
              results: [
                getCurrentEventState(eventDocument, tennisClubMembershipEvent)
              ]
            }
          }),
          // The backend detects the duplicate during register and returns the
          // DUPLICATE_DETECTED action.
          tRPCMsw.event.actions.register.request.mutation(() => {
            return {
              ...eventDocument,
              actions: [
                ...eventDocument.actions,
                ...generateActionDocuments({
                  configuration: tennisClubMembershipEvent,
                  action: ActionType.REGISTER
                }),
                generateActionDocument({
                  configuration: tennisClubMembershipEvent,
                  action: ActionType.DUPLICATE_DETECTED,
                  defaults: {
                    content: {
                      duplicates: [{ id: getUUID(), trackingId: '0R1G1NAL' }]
                    }
                  }
                })
              ] as ActionDocument[]
            }
          })
        ]
      }
    }
  },
  beforeEach: () => {
    // Clear any toast left over from a previous story so this test only asserts
    // on toasts raised by its own play function.
    toast.remove()
    addLocalEventConfig(versionedTennisClubMembershipEvent)
    setEventData(eventId, eventDocument)
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Register the record via the quick action', async () => {
      await userEvent.click(
        await canvas.findByRole('button', { name: 'Action' })
      )
      await userEvent.click(await screen.findByText('Register'))
      await userEvent.click(
        await screen.findByRole('button', { name: 'Confirm' })
      )
    })

    await step('Toast is shown with duplicate detected message', async () => {
      // The toast renders via the global Toaster, which lives outside this view
      // (the quick action navigates away on confirm), so query the whole document.
      await screen.findByText(
        '75HT9J is a potential duplicate. Record is ready for review.',
        undefined,
        { timeout: 10000 }
      )
    })
  }
}

/** A register dialog field that a conditional on the user shows. */
const registrarNoteField: FieldConfig = {
  id: 'registrar-note',
  type: FieldType.TEXT,
  label: generateTranslationConfig('Registrar note'),
  conditionals: [
    {
      type: ConditionalType.SHOW,
      conditional: user.hasRole('LOCAL_REGISTRAR')
    }
  ]
}

const eventConfigWithRegistrarNote = generateEventConfig({
  id: 'register-quick-action-test',
  fields: [],
  actions: [
    {
      type: ActionType.REGISTER,
      label: generateTranslationConfig('Register'),
      form: [registrarNoteField]
    }
  ]
})

const registrarId = testDataGenerator().user.id.localRegistrar

// A declared record, assigned to and downloaded by the local registrar, so the
// "Register" quick action is available.
const eventWithRegistrarNote = generateEventDocument({
  configuration: eventConfigWithRegistrarNote,
  actions: [
    { type: ActionType.CREATE, user: { id: registrarId } },
    {
      type: ActionType.ASSIGN,
      user: { id: registrarId, assignedTo: registrarId }
    },
    { type: ActionType.DECLARE, user: { id: registrarId } },
    {
      type: ActionType.ASSIGN,
      user: { id: registrarId, assignedTo: registrarId }
    }
  ]
})

const registerRequest = fn()

/**
 * Before the action is sent, the client removes the values of hidden annotation fields.
 * That check must know the user and the event, so a field that the user's role shows keeps its value.
 */
export const RegisterQuickActionKeepsAnnotationShownByUser: Story = {
  parameters: {
    userRole: TestUserRole.enum.LOCAL_REGISTRAR,
    offline: {
      events: [eventWithRegistrarNote],
      configs: [eventConfigWithRegistrarNote]
    },
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.EVENT.buildPath({
        eventId: eventWithRegistrarNote.id
      })
    },
    chromatic: { disableSnapshot: true },
    msw: {
      handlers: {
        events: [
          tRPCMsw.event.config.get.query(() => {
            return [toVersionedEventConfig(eventConfigWithRegistrarNote)]
          }),
          tRPCMsw.event.get.query(() => {
            return eventWithRegistrarNote
          }),
          tRPCMsw.event.search.query(() => {
            return {
              total: 1,
              results: [
                getCurrentEventState(
                  eventWithRegistrarNote,
                  eventConfigWithRegistrarNote
                )
              ]
            }
          }),
          tRPCMsw.event.actions.register.request.mutation((input) => {
            registerRequest(input)
            return {
              ...eventWithRegistrarNote,
              actions: [
                ...eventWithRegistrarNote.actions,
                ...generateActionDocuments({
                  configuration: eventConfigWithRegistrarNote,
                  action: ActionType.REGISTER
                })
              ] as ActionDocument[]
            }
          })
        ]
      }
    }
  },
  beforeEach: () => {
    toast.remove()
    registerRequest.mockClear()
    addLocalEventConfig(toVersionedEventConfig(eventConfigWithRegistrarNote))
    setEventData(eventWithRegistrarNote.id, eventWithRegistrarNote)
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Register the record with a registrar note', async () => {
      await userEvent.click(
        await canvas.findByRole('button', { name: 'Action' })
      )
      await userEvent.click(await screen.findByText('Register'))
      await userEvent.type(
        await screen.findByTestId('text__registrar-note'),
        'Checked the documents'
      )
      await userEvent.tab()
      await userEvent.click(
        await screen.findByRole('button', { name: 'Confirm' })
      )
    })

    await step('The register request keeps the registrar note', async () => {
      await waitFor(async () =>
        expect(registerRequest).toHaveBeenCalledWith(
          expect.objectContaining({
            annotation: { 'registrar-note': 'Checked the documents' }
          })
        )
      )
    })
  }
}
