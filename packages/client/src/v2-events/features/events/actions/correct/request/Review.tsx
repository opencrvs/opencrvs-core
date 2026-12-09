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
import { useIntl } from 'react-intl'
import { useNavigate } from 'react-router-dom'
import {
  useTypedParams,
  useTypedSearchParams
} from 'react-router-typesafe-routes/dom'
import {
  ActionType,
  getDeclaration,
  getCurrentEventState
} from '@opencrvs/commons/client'
import { Button } from '@opencrvs/components'
import { useEventFileUpload } from '@client/v2-events/features/files/useEventFileUpload'
import { buttonMessages } from '@client/i18n/messages'
import { Review as ReviewComponent } from '@client/v2-events/features/events/components/Review'
import { useEventConfigurationForRecord } from '@client/v2-events/features/events/useEventConfiguration'
import { useEventFormData } from '@client/v2-events/features/events/useEventFormData'
import { useEvents } from '@client/v2-events/features/events/useEvents/useEvents'
import { useIntlFormatMessageWithFlattenedParams } from '@client/v2-events/messages/utils'
import { FormLayout } from '@client/v2-events/layouts'
import { recordAnchorDate } from '@client/v2-events/utils'
import { ROUTES } from '@client/v2-events/routes'
import { makeFormFieldIdFormikCompatible } from '@client/v2-events/components/forms/utils'
import { validationErrorsInActionFormExist } from '@client/v2-events/components/forms/validation'
import { useActionFormConditionalContext } from '@client/v2-events/hooks/useConditionalContext'
import { hasDeclarationFieldChanged } from '@client/v2-events/features/events/useEvents/procedures/actions/declarationDiff'

export function Review() {
  const { eventId } = useTypedParams(ROUTES.V2.EVENTS.REQUEST_CORRECTION.REVIEW)
  const [{ backTo }] = useTypedSearchParams(
    ROUTES.V2.EVENTS.REQUEST_CORRECTION.REVIEW
  )
  const intl = useIntl()
  const navigate = useNavigate()
  const events = useEvents()

  const event = events.getEvent.useGetEventFromCache(eventId)
  const onUpload = useEventFileUpload(eventId)

  const { eventConfiguration: configuration } =
    useEventConfigurationForRecord(event)
  const conditionalContext = useActionFormConditionalContext(
    event,
    configuration
  )
  const eventIndex = getCurrentEventState(event, configuration)

  const formConfig = getDeclaration(configuration)

  const getFormValues = useEventFormData((state) => state.getFormValues)
  const form = getFormValues()

  const previousFormValues = eventIndex.declaration

  const formFields = formConfig.pages.flatMap((page) => page.fields)
  const changedFields = formFields.filter((f) =>
    hasDeclarationFieldChanged(
      f,
      form,
      previousFormValues,
      configuration,
      conditionalContext
    )
  )
  const anyValuesHaveChanged = changedFields.length > 0

  const intlWithData = useIntlFormatMessageWithFlattenedParams()

  const actionConfig = configuration.actions.find(
    (action) => action.type === ActionType.REQUEST_CORRECTION
  )

  if (!actionConfig) {
    throw new Error(
      `Action config for ${ActionType.REQUEST_CORRECTION} was not found. This should never happen`
    )
  }

  const incomplete = validationErrorsInActionFormExist({
    formConfig,
    form,
    conditionalContext
  })

  return (
    <FormLayout route={ROUTES.V2.EVENTS.REQUEST_CORRECTION}>
      <ReviewComponent.Body
        anchor={recordAnchorDate(eventIndex)}
        conditionalContext={conditionalContext}
        form={form}
        formConfig={formConfig}
        isCorrection={true}
        previousFormValues={previousFormValues}
        title={intlWithData.formatMessage(
          actionConfig.label,
          previousFormValues
        )}
        treatMissingValuesAsCleared={true}
        onEdit={({ pageId, fieldId }) => {
          navigate(
            ROUTES.V2.EVENTS.REQUEST_CORRECTION.PAGES.buildPath(
              { pageId, eventId },
              {
                from: 'review',
                backTo
              },
              fieldId ? makeFormFieldIdFormikCompatible(fieldId) : undefined
            )
          )
        }}
        onUpload={onUpload}
      >
        <Button
          key="continue_button"
          disabled={!anyValuesHaveChanged || incomplete}
          id="continue_button"
          size="large"
          type="primary"
          onClick={() => {
            navigate(
              ROUTES.V2.EVENTS.REQUEST_CORRECTION.SUMMARY.buildPath(
                { eventId },
                { backTo }
              )
            )
          }}
        >
          {intl.formatMessage(buttonMessages.continueButton)}
        </Button>
      </ReviewComponent.Body>
    </FormLayout>
  )
}
