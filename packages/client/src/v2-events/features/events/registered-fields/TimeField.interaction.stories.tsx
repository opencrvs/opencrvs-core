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
/* eslint-disable max-lines */

import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import React from 'react'
import styled from 'styled-components'
import { IntlProvider } from 'react-intl'
import { FieldType } from '@opencrvs/commons/client'
import {
  FormFieldGenerator,
  FormFieldGeneratorPropsWithoutRef
} from '@client/v2-events/components/forms/FormFieldGenerator'
import { TRPCProvider } from '@client/v2-events/trpc'
import { padZero } from '@client/v2-events/utils'
import { withValidatorContext } from '../../../../../.storybook/decorators'

const messages24Hour = {
  'configuration.timeField.outputFormat': 'HH:mm',
  'storybook.time.label': 'Time input (24-hour)',
  'storybook.time.label.description': 'The title for the time input'
}

const messages12Hour = {
  'configuration.timeField.outputFormat': 'hh:mm a',
  'storybook.time.label': 'Time input (12-hour)',
  'storybook.time.label.description': 'The title for the time input'
}

function IntlDecorator(messages: Record<string, string>) {
  return (Story: React.ComponentType) => (
    <IntlProvider locale="en" messages={messages}>
      <TRPCProvider>
        <Story />
      </TRPCProvider>
    </IntlProvider>
  )
}

const meta: Meta<FormFieldGeneratorPropsWithoutRef> = {
  title: 'Inputs/TimeField',
  decorators: [withValidatorContext]
}

export default meta

const StyledFormFieldGenerator = styled(FormFieldGenerator)`
  width: 400px;
`

type Story = StoryObj<FormFieldGeneratorPropsWithoutRef>

const Container = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px;
`

const OutputDisplay = styled.div`
  background: #f5f5f5;
  padding: 8px;
  border-radius: 4px;
  font-family: monospace;
  font-size: 14px;
`

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type FormData = Record<string, any>

export const TimeInput24HourWithInitialValue: Story = {
  decorators: [IntlDecorator(messages24Hour)],
  parameters: {
    layout: 'centered'
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Verify initial value is displayed correctly', async () => {
      const hourInput = await canvas.findByDisplayValue('14')
      const minuteInput = await canvas.findByDisplayValue('30')
      await expect(hourInput).toBeInTheDocument()
      await expect(minuteInput).toBeInTheDocument()
    })

    await step('Change time value and verify output format', async () => {
      const hourInput = await canvas.findByDisplayValue('14')
      const minuteInput = await canvas.findByDisplayValue('30')

      await userEvent.clear(hourInput)
      await userEvent.type(hourInput, '23')

      await userEvent.clear(minuteInput)
      await userEvent.type(minuteInput, '45')

      const outputDisplay = await canvas.findByTestId('time-output')
      await expect(outputDisplay).toHaveTextContent('23:45')
    })
  },
  render: function Component(args) {
    const [formData, setFormData] = React.useState<FormData>({
      'storybook.time': '14:30'
    })

    return (
      <Container>
        <StyledFormFieldGenerator
          {...args}
          fields={[
            {
              id: 'storybook.time',
              type: FieldType.TIME,
              label: {
                id: 'storybook.time.label',
                defaultMessage: 'Time input (24-hour)',
                description: 'The title for the time input'
              },
              required: true
            }
          ]}
          formValues={formData}
          id="my-form-24h"
          onFormChange={(data) => setFormData(data)}
        />
        <OutputDisplay data-testid="time-output">
          {'Output (always 24-hour): '}
          {formData['storybook.time'] || 'No value'}
        </OutputDisplay>
      </Container>
    )
  }
}

export const TimeInput12HourDisplay: Story = {
  decorators: [IntlDecorator(messages12Hour)],
  parameters: {
    layout: 'centered'
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Enter afternoon time in 12-hour format', async () => {
      await userEvent.type(await canvas.findByPlaceholderText('hh'), '2')
      await userEvent.click(await canvas.findByText('Time input (12-hour)'))
      await userEvent.type(await canvas.findByPlaceholderText('mm'), '30')
    })

    await step('Verify output is in 24-hour format', async () => {
      const outputDisplay = await canvas.findByTestId('time-output-24h')
      await expect(outputDisplay).toBeInTheDocument()
      await expect(outputDisplay).toHaveTextContent('2:30')
    })
  },
  render: function Component(args) {
    const [formData, setFormData] = React.useState<FormData>({})

    return (
      <Container>
        <StyledFormFieldGenerator
          {...args}
          fields={[
            {
              id: 'storybook.time',
              type: FieldType.TIME,
              configuration: { use12HourFormat: true },
              label: {
                id: 'storybook.time.label',
                defaultMessage: 'Time input (12-hour)',
                description: 'The title for the time input'
              },
              required: true
            }
          ]}
          formValues={formData}
          id="my-form-12h"
          onFormChange={(data) => setFormData(data)}
        />
        <OutputDisplay data-testid="time-output-24h">
          {'Output (always 24-hour): '}
          {formData['storybook.time'] || 'No value'}
        </OutputDisplay>
      </Container>
    )
  }
}

export const TimeInput12HourDisplayWith24HourInitialValue: Story = {
  decorators: [IntlDecorator(messages12Hour)],
  parameters: {
    layout: 'centered'
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step(
      'Verify 24-hour initial value is correctly displayed a 24 hour value after being passed through a 12-hour format input',
      async () => {
        const outputDisplay = await canvas.findByTestId(
          'time-output-conversion'
        )
        await expect(outputDisplay).toHaveTextContent('14:30')
      }
    )

    await step('Test morning time conversion', async () => {
      const hourInput = await canvas.findByDisplayValue('02')
      await userEvent.clear(hourInput)
      await userEvent.type(hourInput, '09')
      await userEvent.tab()
    })

    await step('Test edge case: midnight and noon', async () => {
      const outputDisplay = await canvas.findByTestId('time-output-conversion')
      await expect(outputDisplay).toBeInTheDocument()
      await expect(outputDisplay).toHaveTextContent('21:30')
    })
  },
  render: function Component(args) {
    const [formData, setFormData] = React.useState<FormData>({
      'storybook.time': '14:30'
    })

    return (
      <Container>
        <StyledFormFieldGenerator
          {...args}
          fields={[
            {
              id: 'storybook.time',
              type: FieldType.TIME,
              configuration: { use12HourFormat: true },
              label: {
                id: 'storybook.time.label',
                defaultMessage: 'Time input (12-hour)',
                description:
                  'The title for the time input with 24-hour initial value'
              },
              required: true
            }
          ]}
          formValues={formData}
          id="my-form-conversion"
          onFormChange={(data) => setFormData(data)}
        />
        <OutputDisplay data-testid="time-output-conversion">
          {'Output (always 24-hour): '}
          {formData['storybook.time'] || 'No value'}
        </OutputDisplay>
      </Container>
    )
  }
}

export const TimeFieldEdgeCases: Story = {
  decorators: [IntlDecorator(messages24Hour)],
  parameters: {
    layout: 'centered'
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Test midnight (00:00)', async () => {
      await userEvent.type(await canvas.findByPlaceholderText('hh'), '00')
      await userEvent.click(await canvas.findByText('Time input (24-hour)'))
      await userEvent.type(await canvas.findByPlaceholderText('mm'), '00')

      await userEvent.click(await canvas.findByText('Time input (24-hour)'))
      const output = await canvas.findByTestId('time-output-edge')

      await expect(output).toHaveTextContent('00:00')
    })

    await step('Test end of day (23:59)', async () => {
      const hourInput = await canvas.findByPlaceholderText('hh')
      const minuteInput = await canvas.findByPlaceholderText('mm')

      await userEvent.clear(hourInput)
      await userEvent.type(hourInput, '23')

      await userEvent.clear(minuteInput)
      await userEvent.type(minuteInput, '59')

      const output = await canvas.findByTestId('time-output-edge')
      await expect(output).toHaveTextContent('23:59')
    })

    await step('Test invalid input handling', async () => {
      const hourInput = await canvas.findByDisplayValue('23')

      await userEvent.clear(hourInput)
      await userEvent.type(hourInput, '25')
    })
  },
  render: function Component(args) {
    const [formData, setFormData] = React.useState<FormData>({})

    return (
      <Container>
        <StyledFormFieldGenerator
          {...args}
          fields={[
            {
              id: 'storybook.time',
              type: FieldType.TIME,
              label: {
                id: 'storybook.time.label',
                defaultMessage: 'Time input (24-hour)',
                description: 'Test edge cases for time input'
              },
              required: true
            }
          ]}
          formValues={formData}
          id="my-form-edge"
          onFormChange={(data) => setFormData(data)}
        />
        <OutputDisplay data-testid="time-output-edge">
          {'Output: '}
          {formData['storybook.time'] || 'No value'}
        </OutputDisplay>
        <OutputDisplay>
          {'Valid format: HH:mm (24-hour format, e.g., 00:00 to 23:59)'}
        </OutputDisplay>
      </Container>
    )
  }
}

function EmptyTimeFieldForm({
  args,
  use12HourFormat,
  initialValue
}: {
  args: FormFieldGeneratorPropsWithoutRef
  use12HourFormat: boolean
  initialValue?: string
}) {
  const [formData, setFormData] = React.useState<FormData>(
    initialValue ? { 'storybook.time': initialValue } : {}
  )

  return (
    <Container>
      <StyledFormFieldGenerator
        {...args}
        fields={[
          {
            id: 'storybook.time',
            type: FieldType.TIME,
            configuration: { use12HourFormat },
            label: {
              id: 'storybook.time.label',
              defaultMessage: 'Time input',
              description: 'The title for the time input'
            },
            required: true
          }
        ]}
        formTouched={{ 'storybook.time': true }}
        formValues={formData}
        id="my-form-empty"
        onFormChange={(data) => setFormData(data)}
      />
      <OutputDisplay data-testid="time-output-empty">
        {'Output: '}
        {formData['storybook.time'] || 'No value'}
      </OutputDisplay>
    </Container>
  )
}

async function expectEmptyTimeAndRequiredError(
  canvas: ReturnType<typeof within>,
  hourInput: HTMLInputElement,
  minuteInput: HTMLInputElement
) {
  await expect(hourInput.value).toBe('')
  await expect(minuteInput.value).toBe('')
  await expect(await canvas.findByTestId('time-output-empty')).toHaveTextContent(
    'Output: No value'
  )
  await expect(await canvas.findByText('Required')).toBeInTheDocument()
}

export const TimeInput12HourEmptyOnBlur: Story = {
  decorators: [IntlDecorator(messages12Hour)],
  parameters: {
    chromatic: { disableSnapshot: true },
    layout: 'centered'
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)
    const hourInput = await canvas.findByTestId<HTMLInputElement>(
      'storybook____time-hh-twelve'
    )
    const minuteInput = await canvas.findByTestId<HTMLInputElement>(
      'storybook____time-mm-twelve'
    )

    await step('Focus and leave both boxes without typing', async () => {
      await userEvent.click(hourInput)
      await userEvent.click(minuteInput)
      await userEvent.click(await canvas.findByText('Time input (12-hour)'))
    })

    await step(
      'Boxes stay empty, no time is saved and the required error shows',
      async () => {
        await expectEmptyTimeAndRequiredError(canvas, hourInput, minuteInput)
      }
    )
  },
  render: function Component(args) {
    return <EmptyTimeFieldForm args={args} use12HourFormat={true} />
  }
}

export const TimeInput24HourEmptyOnBlur: Story = {
  decorators: [IntlDecorator(messages24Hour)],
  parameters: {
    chromatic: { disableSnapshot: true },
    layout: 'centered'
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)
    const hourInput = await canvas.findByTestId<HTMLInputElement>(
      'storybook____time-hh-twentyfour'
    )
    const minuteInput = await canvas.findByTestId<HTMLInputElement>(
      'storybook____time-mm-twentyfour'
    )

    await step('Focus and leave both boxes without typing', async () => {
      await userEvent.click(hourInput)
      await userEvent.click(minuteInput)
      await userEvent.click(await canvas.findByText('Time input (24-hour)'))
    })

    await step(
      'Boxes stay empty, no time is saved and the required error shows',
      async () => {
        await expectEmptyTimeAndRequiredError(canvas, hourInput, minuteInput)
      }
    )
  },
  render: function Component(args) {
    return <EmptyTimeFieldForm args={args} use12HourFormat={false} />
  }
}

export const TimeInput12HourZeroHourOnBlur: Story = {
  decorators: [IntlDecorator(messages12Hour)],
  parameters: {
    chromatic: { disableSnapshot: true },
    layout: 'centered'
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)
    const hourInput = await canvas.findByTestId<HTMLInputElement>(
      'storybook____time-hh-twelve'
    )
    const minuteInput = await canvas.findByTestId<HTMLInputElement>(
      'storybook____time-mm-twelve'
    )

    await step('Type 0 in the hour box and leave both boxes', async () => {
      await userEvent.type(hourInput, '0')
      await userEvent.click(minuteInput)
      await userEvent.click(await canvas.findByText('Time input (12-hour)'))
    })

    await step(
      'Hour box keeps 0, no time is saved and the required error shows',
      async () => {
        await expect(hourInput.value).toBe('0')
        await expect(minuteInput.value).toBe('')
        await expect(
          await canvas.findByTestId('time-output-empty')
        ).toHaveTextContent('Output: No value')
        await expect(await canvas.findByText('Required')).toBeInTheDocument()
      }
    )
  },
  render: function Component(args) {
    return <EmptyTimeFieldForm args={args} use12HourFormat={true} />
  }
}

async function expectPrefilledTime(
  canvas: ReturnType<typeof within>,
  hourInput: HTMLInputElement,
  minuteInput: HTMLInputElement,
  expectedHour: string
) {
  await expect(hourInput.value).toBe(expectedHour)
  await expect(minuteInput.value).toBe('30')
  await expect(await canvas.findByTestId('time-output-empty')).toHaveTextContent(
    'Output: 14:30'
  )
  await expect(canvas.queryByText('Required')).not.toBeInTheDocument()
}

export const TimeInput12HourClearPrefilledTime: Story = {
  decorators: [IntlDecorator(messages12Hour)],
  parameters: {
    chromatic: { disableSnapshot: true },
    layout: 'centered'
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)
    const hourInput = await canvas.findByTestId<HTMLInputElement>(
      'storybook____time-hh-twelve'
    )
    const minuteInput = await canvas.findByTestId<HTMLInputElement>(
      'storybook____time-mm-twelve'
    )

    await step('The prefilled time stays when the field loads', async () => {
      await expectPrefilledTime(canvas, hourInput, minuteInput, '02')
    })

    await step('Clear the hour box and leave it', async () => {
      await userEvent.clear(hourInput)
      await userEvent.click(await canvas.findByText('Time input (12-hour)'))
    })

    await step(
      'The old time is not kept and the required error shows',
      async () => {
        await expect(hourInput.value).toBe('')
        await expect(minuteInput.value).toBe('30')
        await expect(
          await canvas.findByTestId('time-output-empty')
        ).toHaveTextContent('Output: No value')
        await expect(await canvas.findByText('Required')).toBeInTheDocument()
      }
    )
  },
  render: function Component(args) {
    return (
      <EmptyTimeFieldForm
        args={args}
        initialValue="14:30"
        use12HourFormat={true}
      />
    )
  }
}

export const TimeInput24HourClearPrefilledTime: Story = {
  decorators: [IntlDecorator(messages24Hour)],
  parameters: {
    chromatic: { disableSnapshot: true },
    layout: 'centered'
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)
    const hourInput = await canvas.findByTestId<HTMLInputElement>(
      'storybook____time-hh-twentyfour'
    )
    const minuteInput = await canvas.findByTestId<HTMLInputElement>(
      'storybook____time-mm-twentyfour'
    )

    await step('The prefilled time stays when the field loads', async () => {
      await expectPrefilledTime(canvas, hourInput, minuteInput, '14')
    })

    await step('Clear the hour box and leave it', async () => {
      await userEvent.clear(hourInput)
      await userEvent.click(await canvas.findByText('Time input (24-hour)'))
    })

    await step(
      'The old time is not kept and the required error shows',
      async () => {
        await expect(hourInput.value).toBe('')
        await expect(minuteInput.value).toBe('30')
        await expect(
          await canvas.findByTestId('time-output-empty')
        ).toHaveTextContent('Output: No value')
        await expect(await canvas.findByText('Required')).toBeInTheDocument()
      }
    )
  },
  render: function Component(args) {
    return (
      <EmptyTimeFieldForm
        args={args}
        initialValue="14:30"
        use12HourFormat={false}
      />
    )
  }
}

// Original TimeInput story with 24-hour format
export const TimeInput: Story = {
  decorators: [IntlDecorator(messages24Hour)],
  parameters: {
    chromatic: { disableSnapshot: true },
    layout: 'centered'
  },
  play: async ({ canvasElement, step }) => {
    await step('Accept input time', async () => {
      const canvas = within(canvasElement)
      const today = new Date()
      const hour = padZero(today.getHours())
      const minute = padZero(today.getMinutes())

      const hourInput = (await canvas.findByTestId(
        'storybook____time-hh-twentyfour'
      )) as HTMLInputElement

      const minuteInput = (await canvas.findByTestId(
        'storybook____time-mm-twentyfour'
      )) as HTMLInputElement

      void expect(hourInput.value).toBe(hour)
      void expect(minuteInput.value).toBe(minute)

      await userEvent.clear(hourInput)
      await userEvent.clear(minuteInput)

      await userEvent.type(await canvas.findByPlaceholderText('hh'), '9')

      await userEvent.click(await canvas.findByText('Time input (24-hour)'))

      await userEvent.type(await canvas.findByPlaceholderText('mm'), '30')
    })
  },
  render: function Component(args) {
    const [formData, setFormData] = React.useState({})

    return (
      <StyledFormFieldGenerator
        {...args}
        fields={[
          {
            id: 'storybook.time',
            type: FieldType.TIME,
            // value of now() will be resolve to { $$now: true }
            defaultValue: {
              $$now: true
            },
            label: {
              id: 'storybook.time.label',
              defaultMessage: 'Time input (24-hour)',
              description: 'The title for the time input'
            },
            required: true
          }
        ]}
        formValues={formData}
        id="my-form"
        onFormChange={(data) => setFormData(data)}
      />
    )
  }
}
