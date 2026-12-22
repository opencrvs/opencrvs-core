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
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createTRPCMsw, httpLink } from '@vafanassieff/msw-trpc'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'
import {
  ActionType,
  ConditionalType,
  EventConfig,
  EventDocument,
  field,
  FieldConfig,
  FieldType,
  generateActionDocument,
  generateEventConfig,
  generateEventDocument,
  generateTranslationConfig,
  getCurrentEventState,
  jsonTransformer,
  tennisClubMembershipEvent,
  TestUserRole,
  toVersionedEventConfig
} from '@opencrvs/commons/client'
import { ROUTES, routesConfig } from '@client/v2-events/routes'
import { useEventFormData } from '@client/v2-events/features/events/useEventFormData'
import { AppRouter } from '@client/v2-events/trpc'
import { testDataGenerator } from '@client/tests/test-data-generators'
import { Review as ReviewIndex } from './index'

const generator = testDataGenerator()

const ORIGINAL_NAME = { firstname: 'Original', surname: 'Applicant' }
const EDITED_NAME = { firstname: 'Edited', surname: 'Applicant' }

const fieldShownByEditedDeclaration: FieldConfig = {
  id: 'edit-reason',
  type: FieldType.TEXT,
  required: true,
  label: generateTranslationConfig('Reason for the edit'),
  conditionals: [
    {
      type: ConditionalType.SHOW,
      conditional: field('applicant.name')
        .get('firstname')
        .isEqualTo(EDITED_NAME.firstname)
    }
  ]
}

const eventConfigurationWithRegisterForm = generateEventConfig({
  id: 'edit-dialog-test',
  fields: [
    {
      id: 'applicant.name',
      type: FieldType.NAME,
      label: generateTranslationConfig('Applicant name')
    }
  ],
  actions: [
    {
      type: ActionType.EDIT,
      label: generateTranslationConfig('Edit'),
      dialogCopy: {
        notify: generateTranslationConfig('Notify with edits?'),
        declare: generateTranslationConfig('Declare with edits?'),
        register: generateTranslationConfig('Register with edits?')
      }
    },
    {
      type: ActionType.REGISTER,
      label: generateTranslationConfig('Register'),
      form: [fieldShownByEditedDeclaration]
    }
  ]
})

const eventDocument = generateEventDocument({
  configuration: eventConfigurationWithRegisterForm,
  actions: [
    { type: ActionType.CREATE },
    {
      type: ActionType.DECLARE,
      declarationOverrides: { 'applicant.name': ORIGINAL_NAME }
    }
  ]
})
const eventId = eventDocument.id

const editedDeclaration = { 'applicant.name': EDITED_NAME }

const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [httpLink({ url: '/api/events' })],
  transformer: { input: jsonTransformer, output: jsonTransformer }
})

const meta: Meta<typeof ReviewIndex> = {
  title: 'Edit/Interaction/Dialog'
}

export default meta

type Story = StoryObj<typeof ReviewIndex>

/**
 * The fields of the edit dialog annotate the edited declaration.
 * The validation that enables the confirm button must also read the declaration.
 */
export const DialogValidatesAgainstEditedDeclaration: Story = {
  parameters: {
    chromatic: { disableSnapshot: true },
    userRole: TestUserRole.enum.LOCAL_REGISTRAR,
    offline: {
      configs: [eventConfigurationWithRegisterForm],
      events: [eventDocument]
    },
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.EDIT.REVIEW.buildPath({ eventId })
    },
    msw: {
      handlers: {
        events: [
          tRPCMsw.event.config.get.query(() => [
            toVersionedEventConfig(eventConfigurationWithRegisterForm)
          ]),
          tRPCMsw.event.get.query(() => eventDocument)
        ],
        user: [
          tRPCMsw.user.list.query(() => [
            generator.user.localRegistrar().summary
          ]),
          tRPCMsw.user.get.query(() => generator.user.localRegistrar().v2)
        ]
      }
    }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Open the dialog of "Register with edits"', async () => {
      // The edit page loads the record into the form on mount, so set the edited values after it renders.
      const actionButton = await canvas.findByRole('button', { name: 'Action' })
      useEventFormData.setState({ formValues: editedDeclaration })
      await userEvent.click(actionButton)
      await userEvent.click(await canvas.findByText('Register with edits'))
    })

    const confirmButton = await screen.findByRole('button', {
      name: 'Confirm'
    })

    await step(
      'The edited declaration makes the required field visible',
      async () => {
        await screen.findByText('Reason for the edit')
      }
    )

    await step(
      'The confirm button stays disabled until the field has a value',
      async () => {
        await expect(confirmButton).toBeDisabled()

        await userEvent.type(
          await screen.findByTestId('text__edit-reason'),
          'Name was misspelled'
        )
        await userEvent.tab()

        await expect(confirmButton).toBeEnabled()
      }
    )
  }
}

const commentsField: FieldConfig = {
  id: 'comments',
  type: FieldType.TEXTAREA,
  label: generateTranslationConfig('Additional comments')
}

// Country configs give the NOTIFY and DECLARE dialogs the same comment field.
const eventConfigurationWithCommentDialogs: EventConfig = {
  ...tennisClubMembershipEvent,
  id: 'edit-dialog-comments',
  actions: tennisClubMembershipEvent.actions.map((action) =>
    action.type === ActionType.NOTIFY || action.type === ActionType.DECLARE
      ? { ...action, form: [commentsField] }
      : action
  )
}

const notifyAnnotation = {
  comments: 'Comment given during notify',
  'review.comment': 'Review comment given during notify'
}

const createdEvent = generateEventDocument({
  configuration: eventConfigurationWithCommentDialogs,
  actions: [{ type: ActionType.CREATE }]
})

const notifiedEventWithComment: EventDocument = {
  ...createdEvent,
  actions: [
    ...createdEvent.actions,
    generateActionDocument({
      configuration: eventConfigurationWithCommentDialogs,
      action: ActionType.NOTIFY,
      defaults: { annotation: notifyAnnotation }
    })
  ]
}

const completeEditedDeclaration = {
  ...getCurrentEventState(
    generateEventDocument({
      configuration: eventConfigurationWithCommentDialogs,
      actions: [{ type: ActionType.CREATE }, { type: ActionType.DECLARE }]
    }),
    eventConfigurationWithCommentDialogs
  ).declaration,
  'applicant.name': { firstname: 'Editedfirst', surname: 'Editedlast' }
}

const declaredAnnotations: Record<string, unknown>[] = []

/**
 * A value of a dialog field belongs to the action that collected it. "Declare with edits"
 * with an empty comment must not send the comment given during notify, but keeps its review values.
 */
export const DeclareWithEditsDoesNotReuseNotifyComment: Story = {
  parameters: {
    chromatic: { disableSnapshot: true },
    userRole: TestUserRole.enum.LOCAL_REGISTRAR,
    offline: {
      configs: [eventConfigurationWithCommentDialogs],
      events: [notifiedEventWithComment]
    },
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.EDIT.REVIEW.buildPath({
        eventId: notifiedEventWithComment.id
      })
    },
    msw: {
      handlers: {
        events: [
          tRPCMsw.event.config.get.query(() => [
            toVersionedEventConfig(eventConfigurationWithCommentDialogs)
          ]),
          tRPCMsw.event.get.query(() => notifiedEventWithComment),
          tRPCMsw.event.actions.edit.request.mutation(
            () => notifiedEventWithComment
          ),
          tRPCMsw.event.actions.declare.request.mutation((payload) => {
            declaredAnnotations.push(payload.annotation ?? {})
            return notifiedEventWithComment
          })
        ],
        user: [
          tRPCMsw.user.list.query(() => [
            generator.user.localRegistrar().summary
          ]),
          tRPCMsw.user.get.query(() => generator.user.localRegistrar().v2)
        ]
      }
    }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)
    declaredAnnotations.length = 0

    await step('Declare with edits and leave the comment empty', async () => {
      const actionButton = await canvas.findByRole('button', { name: 'Action' })
      useEventFormData.setState({ formValues: completeEditedDeclaration })
      await userEvent.click(actionButton)
      await userEvent.click(await canvas.findByText('Declare with edits'))
      await userEvent.click(
        await screen.findByRole('button', { name: 'Confirm' })
      )
    })

    await step('DECLARE carries only the review values of NOTIFY', async () => {
      await waitFor(async () => expect(declaredAnnotations).toHaveLength(1), {
        timeout: 10000
      })
      await expect(declaredAnnotations[0]).not.toHaveProperty('comments')
      await expect(declaredAnnotations[0]).toMatchObject({
        'review.comment': notifyAnnotation['review.comment']
      })
    })
  }
}
