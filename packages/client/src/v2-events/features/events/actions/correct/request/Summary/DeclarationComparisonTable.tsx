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
import styled from 'styled-components'
import { defineMessages, useIntl } from 'react-intl'
import {
  ActionDocument,
  applyDeclarationToEventIndex,
  EventConfig,
  EventDocument,
  EventState,
  FieldTypesToHideInReview,
  getAcceptedActions,
  getCurrentEventState,
  getDeclaration,
  getDeclarationFields,
  isFieldDisplayedOnReview,
  ActionFormConditionalContext
} from '@opencrvs/commons/client'
import { Table } from '@opencrvs/components'
import { useEventConfigurationForRecord } from '@client/v2-events/features/events/useEventConfiguration'
import { messages as correctionMessages } from '@client/i18n/messages/views/correction'
import { withSuspense } from '@client/v2-events/components/withSuspense'
import { Output } from '@client/v2-events/features/events/components/Output'
import { recordAnchorDate } from '@client/v2-events/utils'
import {
  getAnnotationComparisonForField,
  getReviewFormFields
} from '@client/v2-events/features/events/actions/annotationUtils'
import {
  getChangedDeclarationDiff,
  hasFieldChanged
} from '@client/v2-events/features/events/useEvents/procedures/actions/declarationDiff'

const TableHeader = styled.th`
  text-transform: uppercase;
  ${({ theme }) => theme.fonts.bold12}
  display: inline-block;
`
interface BaseDeclarationComparisonTableProps {
  fullEvent: EventDocument
  eventConfig: EventConfig
  conditionalContext: ActionFormConditionalContext
  id: string
}

type DeclarationComparisonTableProps =
  | (BaseDeclarationComparisonTableProps & {
      /** When action is provided, the comparison is done between the state before the action and the state after it. */
      action: ActionDocument
      form?: EventState
    })
  | (BaseDeclarationComparisonTableProps & {
      /** When form is provided, form is applied on top of the latest state and compared to the previous one. */
      form: EventState
      action?: ActionDocument
    })

const messages = defineMessages({
  reviewForm: {
    defaultMessage: 'Review form',
    description: 'Review form label for update action',
    id: 'review.form.title'
  }
})

/**
 * When action is not found or provided, we compare the full event
 * Needed when action is not provided as props e.g. - correction summary
 */
function sliceEventAt(
  fullEvent: EventDocument,
  actionId: string,
  includeCurrent = false
): EventDocument {
  const index = fullEvent.actions.findIndex((a) => a.id === actionId)

  if (index === -1) {
    return fullEvent
  }

  const sliceEnd = includeCurrent ? index + 1 : index
  return {
    ...fullEvent,
    actions: fullEvent.actions.slice(0, sliceEnd)
  }
}

/**
 *
 * @param action - action with the latest correction/update. Compares state before (exclusive) the action with the corrected one
 * @returns Display of differences between declaration before and after the correction/update.
 */
function DeclarationComparisonTableComponent({
  action,
  form,
  fullEvent,
  eventConfig,
  id,
  conditionalContext
}: DeclarationComparisonTableProps) {
  const acceptedActions = getAcceptedActions(fullEvent)
  // The audit history passes the Requested action. Its Accepted confirmation has another id.
  const index = action
    ? acceptedActions.findIndex(
        (a) => a.id === action.id || a.originalActionId === action.id
      )
    : -1

  const declarationConfig = getDeclaration(eventConfig)
  const reviewFormFields = getReviewFormFields(eventConfig)

  const intl = useIntl()
  const { eventConfiguration } = useEventConfigurationForRecord(fullEvent)

  const eventBeforeUpdate = action
    ? sliceEventAt(fullEvent, action.id, false)
    : fullEvent

  const currentEvent = action
    ? sliceEventAt(fullEvent, action.id, true)
    : fullEvent

  const currentState = getCurrentEventState(currentEvent, eventConfiguration)
  const anchor = recordAnchorDate(currentState)

  const previousDeclaration = getCurrentEventState(
    eventBeforeUpdate,
    eventConfiguration
  ).declaration

  // When `form` is provided (live correction summary), compute a clean diff and spread it over
  // previousDeclaration. We avoid applyDeclarationToEventIndex here because it uses deepMerge
  // internally: deepMerge skips `undefined` (cleared NUMBER fields) and cannot clear nested
  // object sub-keys when the incoming value is an empty object (cleared ADDRESS street fields).
  // Spreading the diff replaces each changed field wholesale, which handles both cases correctly.
  const latestDeclaration = form
    ? {
        ...previousDeclaration,
        ...getChangedDeclarationDiff(
          getDeclarationFields(eventConfiguration),
          form,
          previousDeclaration,
          eventConfiguration,
          conditionalContext
        )
      }
    : applyDeclarationToEventIndex(
        currentState,
        action?.declaration ?? {},
        eventConfiguration
      ).declaration

  // Collect all changed review fields once
  const changedAnnotationFields = reviewFormFields
    .map((f) => {
      const comparison = getAnnotationComparisonForField(
        f,
        acceptedActions,
        index,
        conditionalContext
      )

      const { currentAnnotations, previousAnnotations, valueHasChanged } =
        comparison

      const previous = (
        <Output
          anchor={anchor}
          eventConfig={eventConfig}
          field={f}
          formConfig={declarationConfig}
          previousForm={previousAnnotations}
          value={previousAnnotations[f.id]}
        />
      )

      const latest = (
        <Output
          anchor={anchor}
          eventConfig={eventConfig}
          field={f}
          value={currentAnnotations[f.id]}
        />
      )

      return {
        fieldLabel: intl.formatMessage(f.label),
        latest,
        previous,
        valueHasChanged
      }
    })
    .filter((item) => item.valueHasChanged)

  return (
    <>
      {declarationConfig.pages.map((page) => {
        const changedFields = page.fields
          .filter(
            ({ type }) =>
              !FieldTypesToHideInReview.some(
                (typeToHide) => type === typeToHide
              )
          )
          .filter((field) =>
            isFieldDisplayedOnReview(
              field,
              { declaration: latestDeclaration },
              conditionalContext
            )
          )
          .filter((f) =>
            hasFieldChanged(
              f,
              latestDeclaration,
              previousDeclaration,
              conditionalContext
            )
          )
          .map((f) => {
            const previous = (
              <Output
                displayEmptyAsDash
                anchor={anchor}
                eventConfig={eventConfig}
                field={f}
                formConfig={declarationConfig}
                previousForm={previousDeclaration}
                value={previousDeclaration[f.id]}
              />
            )

            const latest = (
              <Output
                displayEmptyAsDash
                anchor={anchor}
                eventConfig={eventConfig}
                field={f}
                value={latestDeclaration[f.id]}
              />
            )

            return {
              fieldLabel: intl.formatMessage(f.label),
              latest,
              previous
            }
          })

        if (changedFields.length === 0) {
          return null
        }

        return (
          <Table
            key={`${id}-${page.id}`}
            columns={[
              {
                label: (
                  <TableHeader>{intl.formatMessage(page.title)}</TableHeader>
                ),
                width: 34,
                key: 'fieldLabel'
              },
              {
                label: (
                  <TableHeader>
                    {intl.formatMessage(
                      correctionMessages.correctionSummaryOriginal
                    )}
                  </TableHeader>
                ),
                width: 33,
                key: 'previous'
              },
              {
                label: (
                  <TableHeader>
                    {intl.formatMessage(
                      correctionMessages.correctionSummaryCorrection
                    )}
                  </TableHeader>
                ),
                width: 33,
                key: 'latest'
              }
            ]}
            content={changedFields}
            hideTableBottomBorder={true}
            id={`${id}-${page.id}`}
          />
        )
      })}
      {changedAnnotationFields.length > 0 && (
        <Table
          key={`${id}-review-fields`}
          columns={[
            {
              label: (
                <TableHeader>
                  {intl.formatMessage(messages.reviewForm)}
                </TableHeader>
              ),
              width: 34,
              key: 'fieldLabel'
            },
            {
              label: (
                <TableHeader>
                  {intl.formatMessage(
                    correctionMessages.correctionSummaryOriginal
                  )}
                </TableHeader>
              ),
              width: 33,
              key: 'previous'
            },
            {
              label: (
                <TableHeader>
                  {intl.formatMessage(
                    correctionMessages.correctionSummaryCorrection
                  )}
                </TableHeader>
              ),
              width: 33,
              key: 'latest'
            }
          ]}
          content={changedAnnotationFields}
          hideTableBottomBorder={true}
          id={`${id}-review-fields`}
        />
      )}
    </>
  )
}

export const DeclarationComparisonTable = withSuspense(
  DeclarationComparisonTableComponent
)
