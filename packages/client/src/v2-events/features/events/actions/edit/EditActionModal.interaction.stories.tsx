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
import superjson from 'superjson'
import { expect, screen, userEvent, within } from 'storybook/test'
import {
  ActionType,
  ConditionalType,
  field,
  FieldConfig,
  FieldType,
  generateEventConfig,
  generateEventDocument,
  generateTranslationConfig,
  getCurrentEventState,
  TENNIS_CLUB_MEMBERSHIP,
  TestUserRole,
  toVersionedEventConfig
} from '@opencrvs/commons/client'
import { ROUTES, routesConfig } from '@client/v2-events/routes'
import { useEventFormData } from '@client/v2-events/features/events/useEventFormData'
import { AppRouter } from '@client/v2-events/trpc'
import { testDataGenerator } from '@client/tests/test-data-generators'
import { Review as ReviewIndex } from './index'

const generator = testDataGenerator()

/** Visible only when the edited declaration has this first name. */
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
        .isEqualTo('Editedfirst')
    }
  ]
}

const eventConfigurationWithRegisterForm = generateEventConfig({
  id: TENNIS_CLUB_MEMBERSHIP,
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

// A declared record that can be edited and (by a registrar) directly registered.
const eventDocument = generateEventDocument({
  configuration: eventConfigurationWithRegisterForm,
  actions: [{ type: ActionType.CREATE }, { type: ActionType.DECLARE }]
})
const eventId = eventDocument.id

// The changed first name enables the "with edits" actions, and the dialog field reads it.
const editedDeclaration = {
  ...getCurrentEventState(eventDocument, eventConfigurationWithRegisterForm)
    .declaration,
  'applicant.name': { firstname: 'Editedfirst', surname: 'Editedlast' }
}

const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [httpLink({ url: '/api/events' })],
  transformer: { input: superjson, output: superjson }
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
    // A registrar can register with edits.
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
      // The edit page loads the declaration into the form on mount, so wait for
      // it to render, then apply the edited values.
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
