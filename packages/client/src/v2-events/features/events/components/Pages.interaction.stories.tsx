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
import { expect, fn, userEvent, within } from 'storybook/test'
import React, { useState } from 'react'
import { noop } from 'lodash'
import {
  eventAttachmentPath,
  EventState,
  FieldType,
  generateTranslationConfig,
  getUUID,
  PageConfig,
  PageTypes
} from '@opencrvs/commons/client'
import { getTestValidatorContext } from '../../../../../.storybook/decorators'
import { Pages } from './Pages'

const formPages: PageConfig[] = [
  {
    id: 'first-page',
    type: PageTypes.enum.FORM,
    title: generateTranslationConfig('First page'),
    requireCompletionToContinue: true,
    fields: [
      {
        id: 'storybook.code',
        type: FieldType.TEXT,
        required: true,
        label: generateTranslationConfig('Code')
      }
    ]
  },
  {
    id: 'second-page',
    type: PageTypes.enum.FORM,
    title: generateTranslationConfig('Second page'),
    requireCompletionToContinue: false,
    fields: [
      {
        id: 'storybook.note',
        type: FieldType.TEXT,
        label: generateTranslationConfig('Note')
      }
    ]
  }
]

const onPageChange = fn<(nextPageId: string) => void>()

/** The pages have no file fields, so any record id works for the attachment path. */
const attachmentPath = eventAttachmentPath(getUUID())

/** The pages of a form, with the form values and the current page in state. */
function PagesWithState() {
  const [formData, setFormData] = useState<EventState>({})
  const [pageId, setPageId] = useState(formPages[0].id)

  return (
    <Pages
      hideBackToReview
      annotates={null}
      attachmentPath={attachmentPath}
      conditionalContext={getTestValidatorContext()}
      formData={formData}
      formPages={formPages}
      pageId={pageId}
      setFormData={setFormData}
      onPageChange={(nextPageId) => {
        onPageChange(nextPageId)
        setPageId(nextPageId)
      }}
      onSubmit={noop}
    />
  )
}

const meta: Meta<typeof PagesWithState> = {
  title: 'Components/Pages/Interaction',
  component: PagesWithState
}

export default meta

type Story = StoryObj<typeof PagesWithState>

/**
 * On a page that must be complete, Continue uses the errors of the values on the page.
 * It must not use the Formik errors from the last render, which can be empty or old.
 */
export const ContinueChecksTheCurrentValues: Story = {
  parameters: { chromatic: { disableSnapshot: true } },
  beforeEach: () => {
    onPageChange.mockClear()
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step(
      'An empty required field keeps the user on the page',
      async () => {
        await userEvent.click(
          await canvas.findByRole('button', { name: 'Continue' })
        )

        await expect(onPageChange).not.toHaveBeenCalled()
        await canvas.findByText('Code')
      }
    )

    await step('A filled required field lets the user continue', async () => {
      await userEvent.type(
        await canvas.findByTestId('text__storybook____code'),
        'ABC'
      )
      // A text field saves its value when it loses focus.
      await userEvent.tab()
      await userEvent.click(
        await canvas.findByRole('button', { name: 'Continue' })
      )

      await expect(onPageChange).toHaveBeenCalledWith('second-page')
      await canvas.findByText('Note')
    })
  }
}
