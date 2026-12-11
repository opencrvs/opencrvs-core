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
import styled from 'styled-components'
import {
  EditAction,
  EventDocument,
  ActionFormConditionalContext
} from '@opencrvs/commons/client'
import { Text } from '@opencrvs/components'
import { useEventConfigurationForRecord } from '@client/v2-events/features/events/useEventConfiguration'
import { withSuspense } from '@client/v2-events/components/withSuspense'
import { DeclarationComparisonTable } from '@client/v2-events/features/events/actions/correct/request/Summary/DeclarationComparisonTable'
import { commentLabel } from '@client/v2-events/features/events/actions/edit/EditActionMenu'

const ReasonParagraph = styled(Text)`
  padding: 16px 0;
`

/** Displays reason for edit and made edits */
function EditComponent({
  action,
  fullEvent,
  conditionalContext
}: {
  action: EditAction
  fullEvent: EventDocument
  conditionalContext: ActionFormConditionalContext
}) {
  const { eventConfiguration } = useEventConfigurationForRecord(fullEvent)
  // content.comment is a deprecated field that was used on 2.0
  const comment = action.content?.comment
  const intl = useIntl()

  return (
    <>
      {comment && (
        <ReasonParagraph element="p" variant="reg16">
          <b>
            {intl.formatMessage(commentLabel)}
            {':'}
          </b>{' '}
          {comment}
        </ReasonParagraph>
      )}
      <DeclarationComparisonTable
        action={action}
        conditionalContext={conditionalContext}
        eventConfig={eventConfiguration}
        fullEvent={fullEvent}
        id={'declaration-edit'}
      />
    </>
  )
}

export const Edit = withSuspense(EditComponent)
