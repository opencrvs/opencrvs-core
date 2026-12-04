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
import { expect, userEvent, waitFor, within } from 'storybook/test'
import React, { useState } from 'react'
import {
  ActionType,
  AddressType,
  ConditionalType,
  evaluate,
  EventState,
  EventStatus,
  field,
  FieldConfig,
  FieldType,
  FormConditionalContext,
  generateEventConfig,
  generateEventDocument,
  generateTranslationConfig
} from '@opencrvs/commons/client'
import { FormFieldGenerator } from '@client/v2-events/components/forms/FormFieldGenerator'
import { getTestValidatorContext } from '../../../../../.storybook/decorators'

const OTHER_PAGE_VALUE = 'From another page'
const RURAL = 'RURAL'
const URBAN = 'URBAN'
const INTERNATIONAL_COUNTRY = 'ALB'
const APPLICANT_NAME = 'Riku'

/** A form that keeps all its values in state, like a form with several pages. */
function FormWithState({
  fields,
  initialValues,
  conditionalContext = getTestValidatorContext()
}: {
  fields: FieldConfig[]
  initialValues: EventState
  conditionalContext?: FormConditionalContext
}) {
  const [formValues, setFormValues] = useState<EventState>(initialValues)

  return (
    <FormFieldGenerator
      annotates={null}
      attachmentPath={null}
      conditionalContext={conditionalContext}
      fields={fields}
      formValues={formValues}
      id="form-with-state"
      siblingValues={null}
      onFormChange={setFormValues}
    />
  )
}

/** A text field saves its value when it loses focus. */
async function typeAndLeave(input: HTMLElement, text: string) {
  await userEvent.type(input, text)
  await userEvent.tab()
}

const meta: Meta<typeof FormWithState> = {
  title: 'FormFieldGenerator/Interaction/Conditionals',
  component: FormWithState
}

export default meta

type Story = StoryObj<typeof FormWithState>

const syncedValueFields: FieldConfig[] = [
  {
    id: 'storybook.trigger',
    type: FieldType.TEXT,
    label: generateTranslationConfig('Trigger')
  },
  {
    id: 'storybook.copy',
    type: FieldType.TEXT,
    label: generateTranslationConfig('Copied value'),
    parent: field('storybook.trigger'),
    value: field('storybook.other-page')
  }
]

/** A synced value can read a field that is not on the page. */
export const SyncedValueReadsAnotherPage: Story = {
  parameters: { chromatic: { disableSnapshot: true } },
  args: {
    fields: syncedValueFields,
    initialValues: { 'storybook.other-page': OTHER_PAGE_VALUE }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    await typeAndLeave(
      await canvas.findByTestId('text__storybook____trigger'),
      'Go'
    )

    await waitFor(async () =>
      expect(await canvas.findByTestId('text__storybook____copy')).toHaveValue(
        OTHER_PAGE_VALUE
      )
    )
  }
}

const addressWithOuterConditionalFields: FieldConfig[] = [
  {
    id: 'storybook.residence',
    type: FieldType.TEXT,
    label: generateTranslationConfig('Residence type')
  },
  {
    id: 'storybook.address',
    type: FieldType.ADDRESS,
    label: generateTranslationConfig('Address'),
    configuration: {
      streetAddressForm: [
        {
          id: 'village',
          required: false,
          type: FieldType.TEXT,
          label: generateTranslationConfig('Village'),
          conditionals: [
            {
              type: ConditionalType.SHOW,
              conditional: field('storybook.residence').isEqualTo(RURAL)
            }
          ]
        }
      ]
    }
  }
]

/** A street field of an address can show or hide because of a field outside the address. */
export const AddressFieldReadsOuterForm: Story = {
  parameters: { chromatic: { disableSnapshot: true } },
  args: {
    fields: addressWithOuterConditionalFields,
    initialValues: {
      'storybook.residence': RURAL,
      'storybook.address': {
        addressType: AddressType.INTERNATIONAL,
        country: INTERNATIONAL_COUNTRY
      }
    }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('The outer value shows the street field', async () => {
      await canvas.findByText('Village')
    })

    await step('A new outer value hides the street field', async () => {
      const residenceInput = await canvas.findByTestId(
        'text__storybook____residence'
      )
      await userEvent.clear(residenceInput)
      await typeAndLeave(residenceInput, URBAN)

      await waitFor(async () =>
        expect(canvas.queryByText('Village')).not.toBeInTheDocument()
      )
    })
  }
}

const codeDefaultValueFields: FieldConfig[] = [
  {
    id: 'storybook.greeting',
    type: FieldType.TEXT,
    label: generateTranslationConfig('Greeting'),
    // The function is serialised, so it cannot read constants of this file.
    defaultValue: evaluate(
      (_, ctx) => `Hello ${String(ctx.$form['storybook.name'])}`
    )
  }
]

/** A `$$code` default value can read a field that is not on the page. */
export const CodeDefaultValueReadsAnotherPage: Story = {
  parameters: { chromatic: { disableSnapshot: true } },
  args: {
    fields: codeDefaultValueFields,
    initialValues: { 'storybook.name': APPLICANT_NAME }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    await waitFor(async () =>
      expect(
        await canvas.findByTestId('text__storybook____greeting')
      ).toHaveValue(`Hello ${APPLICANT_NAME}`)
    )
  }
}

const syncedStatusFields: FieldConfig[] = [
  {
    id: 'storybook.trigger',
    type: FieldType.TEXT,
    label: generateTranslationConfig('Trigger')
  },
  {
    id: 'storybook.status',
    type: FieldType.TEXT,
    label: generateTranslationConfig('Record status'),
    parent: field('storybook.trigger'),
    value: field('storybook.trigger').customClientEvaluation(
      (_, ctx) => ctx.$status
    )
  }
]

const registeredEventConfig = generateEventConfig({
  id: 'synced-status-test',
  fields: [],
  actions: [
    { type: ActionType.REGISTER, label: generateTranslationConfig('Register') }
  ]
})

const registeredEvent = generateEventDocument({
  configuration: registeredEventConfig,
  actions: [
    { type: ActionType.CREATE },
    { type: ActionType.DECLARE },
    { type: ActionType.REGISTER }
  ]
})

/** A synced `$$code` value in a form with an event gets the status of the record. */
export const SyncedCodeValueGetsStatus: Story = {
  parameters: { chromatic: { disableSnapshot: true } },
  args: {
    fields: syncedStatusFields,
    initialValues: {},
    conditionalContext: getTestValidatorContext(undefined, {
      event: registeredEvent,
      eventConfig: registeredEventConfig
    })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    await typeAndLeave(
      await canvas.findByTestId('text__storybook____trigger'),
      'Go'
    )

    await waitFor(async () =>
      expect(
        await canvas.findByTestId('text__storybook____status')
      ).toHaveValue(EventStatus.enum.REGISTERED)
    )
  }
}
