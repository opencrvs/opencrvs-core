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
import { within } from 'storybook/test'
import {
  ActionType,
  field,
  FieldType,
  generateEventConfig,
  generateEventDocument,
  generateTranslationConfig,
  getCurrentEventState,
  PageTypes
} from '@opencrvs/commons/client'
import { getTestValidatorContext } from '../../../../../../../../.storybook/decorators'
import { CorrectionDetails } from './CorrectionDetails'

/** The date of birth in the declaration of the record. */
const APPLICANT_DATE_OF_BIRTH = '2025-01-23'

/** A correction page that shows only when the declaration has this date of birth. */
const configWithDeclarationDependentCorrectionPage = generateEventConfig({
  id: 'correction-details-test',
  fields: [
    {
      id: 'applicant.dob',
      type: FieldType.DATE,
      label: generateTranslationConfig('Date of birth')
    }
  ],
  actions: [
    {
      type: ActionType.REQUEST_CORRECTION,
      label: generateTranslationConfig('Request correction'),
      correctionForm: {
        label: generateTranslationConfig('Request correction'),
        pages: [
          {
            id: 'correction-date-of-birth',
            type: PageTypes.enum.FORM,
            title: generateTranslationConfig('Date of birth'),
            conditional: field('applicant.dob').isEqualTo(
              APPLICANT_DATE_OF_BIRTH
            ),
            fields: [
              {
                id: 'correction.dob-note',
                type: FieldType.TEXT,
                label: generateTranslationConfig('Note about the date of birth')
              }
            ]
          }
        ]
      }
    }
  ]
})

const eventDocument = generateEventDocument({
  configuration: configWithDeclarationDependentCorrectionPage,
  actions: [
    { type: ActionType.CREATE },
    {
      type: ActionType.DECLARE,
      declarationOverrides: { 'applicant.dob': APPLICANT_DATE_OF_BIRTH }
    }
  ]
})

const declaration = getCurrentEventState(
  eventDocument,
  configWithDeclarationDependentCorrectionPage
).declaration

const meta: Meta<typeof CorrectionDetails> = {
  title: 'Correction/CorrectionDetails',
  component: CorrectionDetails
}

export default meta

type Story = StoryObj<typeof CorrectionDetails>

/**
 * The visibility of a correction page reads the declaration and the annotation.
 * A page that the declaration makes visible must list its values.
 */
export const PageVisibilityReadsDeclaration: Story = {
  parameters: {
    chromatic: { disableSnapshot: true },
    offline: {
      configs: [configWithDeclarationDependentCorrectionPage],
      events: [eventDocument]
    }
  },
  render: function Component() {
    return (
      <CorrectionDetails
        requesting
        annotation={{ 'correction.dob-note': 'The year was wrong' }}
        conditionalContext={getTestValidatorContext(undefined, {
          event: eventDocument,
          eventConfig: configWithDeclarationDependentCorrectionPage
        })}
        event={eventDocument}
        form={declaration}
      />
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    await canvas.findByText('Note about the date of birth')
    await canvas.findByText('The year was wrong')
  }
}
