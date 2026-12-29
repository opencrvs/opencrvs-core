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

import React, { PropsWithChildren, useEffect, useMemo } from 'react'
import { useTypedParams } from 'react-router-typesafe-routes/dom'
import { useNavigate } from 'react-router-dom'
import { findLast } from 'lodash'
import {
  createEmptyDraft,
  findActiveDraftForEvent,
  findPendingCorrectionAction,
  getActionAnnotation,
  ActionType,
  deepMerge,
  getUUID,
  deepDropNulls,
  isMetaAction,
  mergeDrafts,
  EventDocument,
  EventConfig,
  getActionConfig,
  getAvailableActionsForEvent,
  getCurrentEventState,
  isActionAvailable,
  applyDraftToEventIndex
} from '@opencrvs/commons/client'
import { withSuspense } from '@client/v2-events/components/withSuspense'
import { useEventFormData } from '@client/v2-events/features/events/useEventFormData'
import { useActionAnnotation } from '@client/v2-events/features/events/useActionAnnotation'
import { useDrafts } from '@client/v2-events/features/drafts/useDrafts'
import { createTemporaryId } from '@client/v2-events/utils'
import { useEvents } from '@client/v2-events/features/events/useEvents/useEvents'
import { ROUTES } from '@client/v2-events/routes'
import { NavigationStack } from '@client/v2-events/components/NavigationStack'
import { useUserAllowedActions } from '@client/v2-events/features/workqueues/Actions/useUserAllowedActions'
import { useToastAndRedirect } from '@client/v2-events/features/events/useToastAndRedirect'
import { useActionConditionalContext } from '@client/v2-events/hooks/useConditionalContext'
import { useEventConfigurationForRecord } from '../../useEventConfiguration'
import {
  AvailableActionTypes,
  getAnnotationForActionType,
  getPreviousDeclarationActionType,
  pickReviewFieldValues
} from './utils'

function isLastActionCorrectionRequest(event: EventDocument) {
  const writeActions = event.actions.filter((a) => !isMetaAction(a.type))
  const lastWriteAction = writeActions[writeActions.length - 1]
  return lastWriteAction.type === ActionType.REQUEST_CORRECTION
}

/**
 * `getActionAnnotation` prefills a form from the last action of the same
 * type, ignoring which correction cycle it belongs to. Correction actions
 * can repeat per cycle, so that prefill may be from an earlier, resolved
 * cycle. Returns false when it is — caller should discard it then.
 */
function shouldReuseHistoricalAnnotation(
  event: EventDocument,
  actionType: ActionType
) {
  if (actionType === ActionType.REQUEST_CORRECTION) {
    return isLastActionCorrectionRequest(event)
  }

  if (
    actionType === ActionType.APPROVE_CORRECTION ||
    actionType === ActionType.REJECT_CORRECTION
  ) {
    const pendingCorrectionRequest = findPendingCorrectionAction(event.actions)
    const lastActionOfType = findLast(
      event.actions,
      (a) => a.type === actionType
    ) as { requestId?: string } | undefined

    return (
      !!pendingCorrectionRequest &&
      lastActionOfType?.requestId === pendingCorrectionRequest.id
    )
  }

  return true
}

/**
 *
 * @param actionType Action type of the declaration action
 * @param event Event document
 * @param eventConfiguration Event configuration
 * @param anyOfActions The actions that the page serves. At least one of them must be available.
 *
 * If none of the actions is available for the event, redirect the user to overview page.
 * Or throws an error if the user does not have permission to perform the action.
 */
function useActionGuard(
  actionType: AvailableActionTypes,
  event: EventDocument,
  eventConfiguration: EventConfig,
  anyOfActions: AvailableActionTypes[]
) {
  const eventState = getCurrentEventState(event, eventConfiguration)
  const availableActions = getAvailableActionsForEvent(eventState)
  const { isActionAllowed } = useUserAllowedActions(eventState)
  const { redirectToEventOverviewPage } = useToastAndRedirect()
  const actionContext = useActionConditionalContext({
    eventDocument: event,
    eventConfig: eventConfiguration
  })

  const isAvailable = (type: AvailableActionTypes) => {
    const actionConfig = getActionConfig({
      eventConfiguration,
      actionType: type
    })

    return (
      availableActions.includes(type) &&
      (!actionConfig ||
        isActionAvailable(
          actionConfig,
          { declaration: eventState.declaration },
          actionContext
        ))
    )
  }

  // If none of the actions is available for the event, redirect to the overview page
  if (!anyOfActions.some(isAvailable)) {
    const isProd = import.meta.env.PROD

    // Some Storybook tests expect the action guard to throw errors.
    // In the actual app, we want explicit failures in development but silent handling in production.
    // Storybook verifies behavior based on these development-mode failures.
    const isStory = import.meta.env.STORYBOOK

    if (isProd && !isStory) {
      // In prod mode, show a toast explaining why the action is not available
      // and then redirect to the overview page
      return redirectToEventOverviewPage({
        toastId: `${actionType}-no-available-for-${event.id}`,
        message: {
          id: 'event.action.notAvailableForEvent',
          defaultMessage:
            "The action you're trying to perform is not available for this event anymore.",
          description:
            'Shown when user tries to perform an action that is not available for the event'
        },
        eventId: event.id
      })
    }

    throw new Error(
      `Action ${actionType} not available for the event ${event.id} with status ${eventState.status} ${eventState.flags.length > 0 ? `(flags: ${eventState.flags.join(', ')})` : ''}`
    )
  }

  // Notifiers have their own notify flow, so permission is strictly by action type.
  if (!isActionAllowed(actionType)) {
    throw new Error(
      `User does not have permission to perform action ${actionType} on event ${event.id}`
    )
  }
}

/**
 * Creates a wrapper component for the declaration action.
 * Manages the state of the declaration action and its local draft.
 *
 * Declaration action modifies the declaration. The action can add annotation to the declaration.
 * Declaration action is triggered only once. Declaration state is generated from series of declaration actions and drafts.
 *
 * This differs from AnnotationAction, which modify the annotation, and can be triggered multiple times.
 */
function DeclarationActionComponent({
  children,
  actionType,
  anyOfActions,
  event
}: PropsWithChildren<{
  actionType: AvailableActionTypes
  anyOfActions: AvailableActionTypes[]
  event: EventDocument
}>) {
  const eventId = event.id
  const { setLocalDraft, getLocalDraftOrDefault, useRemoteDraftByEventId } =
    useDrafts()

  const { eventConfiguration } = useEventConfigurationForRecord(event)

  useActionGuard(actionType, event, eventConfiguration, anyOfActions)

  const remoteDraft = useRemoteDraftByEventId(event.id)

  const activeRemoteDraft = remoteDraft
    ? findActiveDraftForEvent(event, remoteDraft)
    : undefined

  const localDraft = getLocalDraftOrDefault(
    activeRemoteDraft
      ? // new transactionId must be generated for the draft to be saved. Otherwise it will hit the "idempotency wall"
        { ...activeRemoteDraft, transactionId: getUUID() }
      : createEmptyDraft(eventId, createTemporaryId(), actionType)
  )

  /*
   * Keep the local draft updated as per the form changes
   */
  const currentDeclaration = useEventFormData((state) => state.formValues)
  const currentAnnotation = useActionAnnotation((state) => state.annotation)

  useEffect(() => {
    if (!currentDeclaration || !currentAnnotation) {
      return
    }

    setLocalDraft({
      ...localDraft,
      eventId: event.id,
      action: {
        ...localDraft.action,
        declaration: currentDeclaration,
        annotation: currentAnnotation
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentDeclaration, currentAnnotation])

  /*
   * Initialize the form state
   */
  const setFormValues = useEventFormData((state) => state.setFormValues)
  const setAnnotation = useActionAnnotation((state) => state.setAnnotation)

  const localDraftWithAdjustedTimestamp = {
    ...localDraft,
    /*
     * Force the local draft always to be the latest
     * This is to prevent a situation where the local draft gets created,
     * then a CREATE action request finishes in the background and is stored with a later
     * timestamp
     */
    createdAt: new Date().toISOString(),
    /*
     * If params.eventId changes (from tmp id to concrete id) then change the local draft id
     */
    eventId: event.id,
    action: {
      ...localDraft.action,
      createdAt: new Date().toISOString()
    }
  }

  const mergedDraft = activeRemoteDraft
    ? mergeDrafts(activeRemoteDraft, localDraftWithAdjustedTimestamp)
    : localDraftWithAdjustedTimestamp

  const eventStateWithDraftApplied = applyDraftToEventIndex(
    getCurrentEventState(event, eventConfiguration),
    mergedDraft,
    eventConfiguration
  )

  const actionAnnotation = useMemo(() => {
    if (!shouldReuseHistoricalAnnotation(event, actionType)) {
      return deepDropNulls(mergedDraft.action.annotation || {})
    }

    return getActionAnnotation({
      event,
      actionType,
      draft: mergedDraft
    })
  }, [mergedDraft, event, actionType])

  const previousActionAnnotation = useMemo(() => {
    const previousActionType = getPreviousDeclarationActionType(
      event.actions,
      actionType
    )

    if (!previousActionType) {
      return {}
    }

    return getAnnotationForActionType({
      event,
      eventConfiguration,
      actionType: previousActionType
    })
  }, [event, eventConfiguration, actionType])

  useEffect(() => {
    // Use the form values from the zustand state, so that filled form state is not lost
    // If user e.g. enters the 'screen lock' flow while filling form.
    // Then use form values from drafts.
    const initialFormValues = deepMerge(
      currentDeclaration || {},
      eventStateWithDraftApplied.declaration
    )

    setFormValues(initialFormValues)

    const initialAnnotation = deepMerge(
      deepMerge(currentAnnotation || {}, previousActionAnnotation),
      actionAnnotation
    )

    // EDIT reuses the NOTIFY or DECLARE annotation, so drop their dialog values.
    setAnnotation(
      actionType === ActionType.EDIT
        ? pickReviewFieldValues(initialAnnotation, eventConfiguration)
        : initialAnnotation
    )

    /*
     * This is fine to only run once on mount and unmount as
     * At the point of this code being run, there absolutely must be an event that has already been
     * fetched of which data can be used to initialise the form
     */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <NavigationStack>{children}</NavigationStack>
}

/**
 * Container for Declaration Action. Interacts with router state and cache.
 * Having all the logic in single component breaks the rules of hooks.
 *
 */
function DeclarationActionContainer({
  children,
  actionType,
  anyOfActions = [actionType]
}: PropsWithChildren<{
  actionType: AvailableActionTypes
  /** Set this when the page serves more than one action. The page opens if any of them is available. */
  anyOfActions?: AvailableActionTypes[]
}>) {
  const { eventId } = useTypedParams(ROUTES.V2.EVENTS.DECLARE.PAGES)
  const events = useEvents()

  const navigate = useNavigate()
  const { redirectToEventOverviewPage } = useToastAndRedirect()
  const event = events.getEvent.useFindEventFromCache(eventId).data

  // Missing event should not happen in "regular" application flow.
  // 1. User clicks browser 'back' button after completing flow.
  // 2. User comes directly through the URL to the flow.
  useEffect(() => {
    if (!event) {
      // eslint-disable-next-line no-console
      console.warn(`Event with id ${eventId} not found in cache.`)

      const reduxHistoryIndex = window.history.state?.idx
      const appHasHistory =
        typeof reduxHistoryIndex === 'number' && reduxHistoryIndex > 0

      // As long as there is a page, go back to it.
      if (appHasHistory) {
        navigate(-1)

        return
      }

      // Technically, user can end up within <NavigationStack> from any page. At least from workqueue and overview pages.
      redirectToEventOverviewPage({
        toastId: `${eventId}-not-found`,
        message: {
          id: 'event.not.downloaded',
          defaultMessage:
            'Please ensure the event is first assigned and downloaded to the browser.',
          description:
            'Shown when user tries to perform an action on event that is not available '
        },
        eventId
      })
    }
  }, [event, eventId, redirectToEventOverviewPage, navigate])

  if (!event) {
    return <div />
  }

  return (
    <DeclarationActionComponent
      actionType={actionType}
      anyOfActions={anyOfActions}
      event={event}
    >
      {children}
    </DeclarationActionComponent>
  )
}

export const DeclarationAction = withSuspense(DeclarationActionContainer)
