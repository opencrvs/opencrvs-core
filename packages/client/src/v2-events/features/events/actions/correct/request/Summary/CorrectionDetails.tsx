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
import * as React from 'react'
import styled from 'styled-components'
import { defineMessages, IntlShape, useIntl } from 'react-intl'
import { useNavigate } from 'react-router-dom'
import format from 'date-fns/format'
import { Table, Text, ColumnContentAlignment, Link } from '@opencrvs/components'
import {
  Action,
  ActionType,
  ClientLocation,
  EventDocument,
  EventState,
  getCurrentEventState,
  isFieldVisible,
  isPageVisible,
  PageConfig,
  PageTypes,
  RequestedCorrectionAction,
  TranslationConfig,
  UUID,
  PlainDate,
  toPlainDate,
  ActionFormConditionalContext
} from '@opencrvs/commons/client'
import { makeFormFieldIdFormikCompatible } from '@client/v2-events/components/forms/utils'
import { messages as correctionMessages } from '@client/i18n/messages/views/correction'
import { useEventConfigurationForRecord } from '@client/v2-events/features/events/useEventConfiguration'
import {
  isEmptyValue,
  Output
} from '@client/v2-events/features/events/components/Output'
import { ROUTES } from '@client/v2-events/routes'
import { useUserDetails } from '@client/v2-events/hooks/useUserDetails'
import { useLocations } from '@client/v2-events/hooks/useLocations'
import { recordAnchorDate, resolveLocationName } from '@client/v2-events/utils'
import { DeclarationComparisonTable } from './DeclarationComparisonTable'

const messages = defineMessages({
  correctionSubmittedBy: {
    id: 'correction.submittedBy',
    defaultMessage: 'Submitter',
    description: 'Correction submitted by label'
  },
  correctionRequesterOffice: {
    id: 'correction.requesterOffice',
    defaultMessage: 'Office',
    description: 'Correction requester office label'
  },
  correctionSubmittedOn: {
    id: 'correction.submittedOn',
    defaultMessage: 'Submitted on',
    description: 'Correction submitted on label'
  }
})

const CorrectionSectionTitle = styled(Text)`
  margin: 20px 0;
`

const Label = styled.label`
  margin: 0;
  padding: 0;
  ${({ theme }) => theme.fonts.bold14}
`

/*
 * If this correction was already requested, prepend metadata about the request itself.
 * These entries (submitter, office, and submission date) are shown before the
 * field-level correction details so the reviewer immediately sees who requested it and when.
 */
function getRequestActionDetails(
  correctionRequestAction: Action,
  submitterName: string,
  locations: Map<UUID, ClientLocation>
): CorrectionDetail[] {
  const location =
    correctionRequestAction.createdAtLocation &&
    locations.get(correctionRequestAction.createdAtLocation)
  // The requester's office renders under the name it carried on the date the
  // correction was requested.
  const locationName = resolveLocationName(
    location || undefined,
    toPlainDate(correctionRequestAction.createdAt)
  )
  return [
    {
      label: messages.correctionSubmittedBy,
      id: 'correction.submitter',
      valueDisplay: submitterName
    },
    {
      label: messages.correctionRequesterOffice,
      id: 'correction.requesterOffice',
      valueDisplay: locationName
    },
    {
      label: messages.correctionSubmittedOn,
      id: 'correction.submittedOn',
      valueDisplay: format(
        new Date(correctionRequestAction.createdAt),
        'MMMM dd, yyyy'
      )
    }
  ]
}

function buildCorrectionDetails(
  correctionFormPages: PageConfig[],
  annotation: EventState,
  declaration: EventState,
  intl: IntlShape,
  submitterName: string,
  locations: Map<UUID, ClientLocation>,
  conditionalContext: ActionFormConditionalContext,
  anchor: PlainDate,
  correctionRequestAction?: Action
): CorrectionDetail[] {
  const details: CorrectionDetail[] = correctionFormPages
    .filter((page) =>
      isPageVisible(page, { declaration, annotation }, conditionalContext)
    )
    .flatMap((page) => {
      if (page.type === PageTypes.enum.VERIFICATION) {
        const value = !!annotation[page.id]
        return [
          {
            id: page.id,
            label: page.title,
            valueDisplay: value ? (
              <>{intl.formatMessage(correctionMessages.verifyIdentity)}</>
            ) : (
              <>{intl.formatMessage(correctionMessages.cancelVerifyIdentity)}</>
            ),
            pageId: page.id
          }
        ]
      }
      return page.fields
        .filter((f) =>
          isFieldVisible(f, { declaration, annotation }, conditionalContext)
        )
        .filter(
          (f) => !isEmptyValue(f, { ...declaration, ...annotation }[f.id])
        )
        .map((field) => ({
          label: field.label,
          id: field.id,
          valueDisplay: (
            <Output
              anchor={anchor}
              field={field}
              value={annotation[field.id]}
            />
          ),
          pageId: page.id
        }))
    })

  if (correctionRequestAction) {
    details.unshift(
      ...getRequestActionDetails(
        correctionRequestAction,
        submitterName,
        locations
      )
    )
  }

  return details
}

/**
 * Represents the details of a correction entry shown in the UI.
 * - `label`: i18n configuration for displaying the label
 * - `id`: unique identifier for the detail
 * - `valueDisplay`: what to render as the value (string, JSX, or nothing)
 * - `pageId`: optional page reference if detail links to another page
 */
interface CorrectionDetail {
  label: TranslationConfig
  id: string
  valueDisplay: string | React.JSX.Element | null | undefined
  pageId?: string
}

/*
 * Correction details component which is used both on the correction request summary page,
 * and the event audit history dialog/modal for 'Request correction' actions.
 *
 * This component displays a table with the correction 'annotation' details, and then
 * a table with the corrected fields.
 */
export function CorrectionDetails({
  backTo,
  event,
  form,
  annotation,
  requesting,
  editable = false,
  correctionRequestAction,
  conditionalContext
}: {
  event: EventDocument
  form: EventState
  annotation: EventState
  requesting: boolean
  correctionRequestAction?: RequestedCorrectionAction
  editable?: boolean
  backTo?: string
  conditionalContext: ActionFormConditionalContext
}) {
  const intl = useIntl()
  const { eventConfiguration } = useEventConfigurationForRecord(event)

  const navigate = useNavigate()
  const { getUserDetails } = useUserDetails()

  const { getLocations } = useLocations()
  const locations = getLocations.useSuspenseQuery()

  const correctionFormPages =
    eventConfiguration.actions.find(
      (action) => action.type === ActionType.REQUEST_CORRECTION
    )?.correctionForm.pages || []

  const submitterName = correctionRequestAction
    ? getUserDetails({
        createdByUserType: correctionRequestAction.createdByUserType,
        createdBy: correctionRequestAction.createdBy,
        type: correctionRequestAction.type,
        createdByRole: correctionRequestAction.createdByRole
      }).name
    : ''

  const eventState = getCurrentEventState(event, eventConfiguration)
  const anchor = recordAnchorDate(eventState)

  // `form` has the corrected values. The correction form (requester, reason,
  // identity check) describes the record before the correction, so its
  // conditionals use the declaration before the correction, as Onboarding does.
  const correctionDetails = buildCorrectionDetails(
    correctionFormPages,
    annotation,
    eventState.declaration,
    intl,
    submitterName,
    locations,
    conditionalContext,
    anchor,
    correctionRequestAction
  )

  return (
    <>
      <Table
        key={'correction-form-table'}
        columns={[
          {
            width: 34,
            alignment: ColumnContentAlignment.LEFT,
            key: 'firstColumn'
          },
          {
            width: editable ? 52 : 64,
            alignment: ColumnContentAlignment.LEFT,
            key: 'secondColumn'
          },
          ...(editable
            ? [
                {
                  width: 12,
                  key: 'change',
                  alignment: ColumnContentAlignment.RIGHT
                }
              ]
            : [])
        ]}
        content={correctionDetails.map(
          ({ valueDisplay, label, pageId, id }) => ({
            firstColumn: <Label>{intl.formatMessage(label)}</Label>,
            secondColumn: valueDisplay,
            // change button should not appear for details without pageId
            change: pageId && (
              <Link
                data-testid={`change-${id}`}
                font="reg14"
                onClick={(e) => {
                  e.stopPropagation()
                  navigate(
                    ROUTES.V2.EVENTS.REQUEST_CORRECTION.ONBOARDING.buildPath(
                      {
                        pageId,
                        eventId: event.id
                      },
                      { backTo },
                      id ? makeFormFieldIdFormikCompatible(id) : undefined
                    )
                  )
                }}
              >
                {intl.formatMessage(correctionMessages.change)}
              </Link>
            )
          })
        )}
        hideTableBottomBorder={true}
        hideTableHeader={true}
        noPagination={true}
      ></Table>

      <CorrectionSectionTitle element="h3" variant="h3">
        {requesting
          ? intl.formatMessage(correctionMessages.correctionSectionTitle)
          : intl.formatMessage(correctionMessages.makeCorrectionSectionTitle)}
      </CorrectionSectionTitle>
      <DeclarationComparisonTable
        action={correctionRequestAction}
        conditionalContext={conditionalContext}
        eventConfig={eventConfiguration}
        form={form}
        fullEvent={event}
        id={'corrections-table'}
      />
    </>
  )
}
