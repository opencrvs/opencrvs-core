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
import { useSelector } from 'react-redux'
import {
  ActionType,
  canUserNotifyEvent,
  EventDocument,
  getActionForm,
  getActionReview
} from '@opencrvs/commons/client'
import { getScope } from '@client/profile/profileSelectors'
import { useEventConfigurationForRecord } from '../../useEventConfiguration'

/**
 * Action that the Edit action is done against. A user who can notify the event type
 * edits against NOTIFY, since their edit ends in a NOTIFY. Others edit against DECLARE.
 * A role is not expected to both notify and declare an event type.
 */
export function useEditTargetActionType(event: EventDocument) {
  const scopes = useSelector(getScope) ?? []
  return canUserNotifyEvent(scopes, event.type)
    ? ActionType.NOTIFY
    : ActionType.DECLARE
}

/** Form and review the Edit action is done against, see `useEditTargetActionType`. */
export function useEditForm(event: EventDocument) {
  const { eventConfiguration } = useEventConfigurationForRecord(event)
  const actionType = useEditTargetActionType(event)
  const formConfig = getActionForm(eventConfiguration, actionType)
  const reviewConfig = getActionReview(eventConfiguration, actionType)

  if (!reviewConfig) {
    throw new Error('Review config not found')
  }

  return { eventConfiguration, formConfig, reviewConfig }
}
