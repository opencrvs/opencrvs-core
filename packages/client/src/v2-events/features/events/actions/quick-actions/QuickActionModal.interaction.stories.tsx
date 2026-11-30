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
import type { Meta, StoryObj } from '@storybook/react-vite'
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
  getCurrentEventState
} from '@opencrvs/commons/client'
import { useQuickActionModal } from './useQuickActionModal'

/** The date of birth in the declaration of the record. */
const APPLICANT_DATE_OF_BIRTH = '2025-01-23'

/** Visible only when the declaration that the dialog annotates has this date of birth. */
const fieldShownByDeclaration: FieldConfig = {
  id: 'missing-document',
  type: FieldType.TEXT,
  required: true,
  label: generateTranslationConfig('Missing document'),
  conditionals: [
    {
      type: ConditionalType.SHOW,
      conditional: field('applicant.dob').isEqualTo(APPLICANT_DATE_OF_BIRTH)
    }
  ]
}

const eventConfigurationWithRegisterForm = generateEventConfig({
  id: 'quick-action-dialog-test',
  fields: [
    {
      id: 'applicant.dob',
      type: FieldType.DATE,
      label: generateTranslationConfig('Date of birth')
    }
  ],
  actions: [
    {
      type: ActionType.REGISTER,
      label: generateTranslationConfig('Register'),
      form: [fieldShownByDeclaration]
    }
  ]
})

const eventDocument = generateEventDocument({
  configuration: eventConfigurationWithRegisterForm,
  actions: [
    { type: ActionType.CREATE },
    {
      type: ActionType.DECLARE,
      declarationOverrides: { 'applicant.dob': APPLICANT_DATE_OF_BIRTH }
    }
  ]
})

/** Opens the register quick action dialog for the record. */
function RegisterQuickAction() {
  const { quickActionModal, onQuickAction } = useQuickActionModal(
    eventConfigurationWithRegisterForm,
    getCurrentEventState(eventDocument, eventConfigurationWithRegisterForm)
  )

  return (
    <>
      <button
        type="button"
        onClick={() => void onQuickAction(ActionType.REGISTER)}
      >
        {'Open dialog'}
      </button>
      {quickActionModal}
    </>
  )
}

const meta: Meta<typeof RegisterQuickAction> = {
  title: 'QuickActionModal/Interaction',
  component: RegisterQuickAction
}

export default meta

type Story = StoryObj<typeof RegisterQuickAction>

/**
 * The fields of a quick action dialog annotate the declaration.
 * The validation that enables the confirm button must also have declaration in context. Previously only annotation was available.
 */
export const ValidatesAgainstDeclaration: Story = {
  parameters: {
    chromatic: { disableSnapshot: true },
    offline: {
      configs: [eventConfigurationWithRegisterForm],
      events: [eventDocument]
    }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await userEvent.click(
      await canvas.findByRole('button', { name: 'Open dialog' })
    )
    const confirmButton = await screen.findByRole('button', {
      name: 'Confirm'
    })

    await step('The declaration makes the required field visible', async () => {
      await screen.findByText('Missing document')
    })

    await step(
      'The confirm button stays disabled until the field has a value',
      async () => {
        await expect(confirmButton).toBeDisabled()

        await userEvent.type(
          await screen.findByTestId('text__missing-document'),
          'Birth certificate'
        )
        await userEvent.tab()

        await expect(confirmButton).toBeEnabled()
      }
    )
  }
}
