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
import { useTypedParams } from 'react-router-typesafe-routes/dom'
import {
  ActionType,
  getDeclaration,
  isMetaAction,
  deepMerge,
  ActionDocument,
  getAcceptedActions,
  getCurrentEventState,
  findPendingCorrectionAction
} from '@opencrvs/commons/client'
import { useEventFileUpload } from '@client/v2-events/features/files/useEventFileUpload'
import { Review as ReviewComponent } from '@client/v2-events/features/events/components/Review'
import { useEventConfigurationForRecord } from '@client/v2-events/features/events/useEventConfiguration'
import { useEvents } from '@client/v2-events/features/events/useEvents/useEvents'
import { useIntlFormatMessageWithFlattenedParams } from '@client/v2-events/messages/utils'
import { FormLayout } from '@client/v2-events/layouts'
import { recordAnchorDate } from '@client/v2-events/utils'
import { ROUTES } from '@client/v2-events/routes'
import { useActionFormConditionalContext } from '@client/v2-events/hooks/useConditionalContext'
import { ReviewCorrection } from './ReviewCorrection'

export function Review() {
  const { eventId } = useTypedParams(ROUTES.V2.EVENTS.REVIEW_CORRECTION.REVIEW)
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

  const formValuesBeforeCorrection = eventIndex.declaration

  const intlWithData = useIntlFormatMessageWithFlattenedParams()

  const actionConfig = configuration.actions.find(
    (action) => action.type === ActionType.REQUEST_CORRECTION
  )

  if (!actionConfig) {
    throw new Error(
      `Action config for ${ActionType.REQUEST_CORRECTION} was not found. This should never happen`
    )
  }
  const writeActions = getAcceptedActions(event).filter(
    (a) => !isMetaAction(a.type)
  )
  const correctionRequestAction = findPendingCorrectionAction(writeActions)
  if (!correctionRequestAction) {
    throw new Error(
      'Pending REQUEST_CORRECTION action was not found. This should never happen'
    )
  }

  const formValuesAfterCorrection = deepMerge(
    formValuesBeforeCorrection,
    correctionRequestAction.declaration
  )

  return (
    <FormLayout route={ROUTES.V2.EVENTS.REVIEW_CORRECTION}>
      <ReviewComponent.Body
        anchor={recordAnchorDate(eventIndex)}
        banner={
          <ReviewCorrection
            conditionalContext={conditionalContext}
            correctionRequestAction={correctionRequestAction}
            form={formValuesAfterCorrection}
          />
        }
        conditionalContext={conditionalContext}
        form={formValuesAfterCorrection}
        formConfig={formConfig}
        isCorrection={true}
        isReviewCorrection={true}
        previousFormValues={formValuesBeforeCorrection}
        title={intlWithData.formatMessage(
          actionConfig.label,
          formValuesBeforeCorrection
        )}
        /*
         * @todo isReviewCorrection, onEdit & readyonlyMode needs to be reviewed
         * as they there seems to be some reduntant ones among them
         */
        /* eslint-disable-next-line @typescript-eslint/no-empty-function */
        onEdit={() => {}}
        onUpload={onUpload}
      />
    </FormLayout>
  )
}
