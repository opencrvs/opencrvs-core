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
  isActionAvailable,
  ActionType,
  TokenUserType,
  getCurrentEventState,
  getActionConfig,
  EventDocument,
  EventState,
  UUID
} from '@opencrvs/commons/client'
import { getUserDetails } from '@client/profile/profileSelectors'
import { useActionConditionalContext } from '@client/v2-events/hooks/useConditionalContext'
import { useEventFormData } from '@client/v2-events/features/events/useEventFormData'
import { useActionAnnotation } from '@client/v2-events/features/events/useActionAnnotation'
import { useEventConfigurationForRecord } from '../useEventConfiguration'

/**
 * Logic to check whether direct register (declare + register) is possible.
 * We do this by 'looking in to the future' by applying the would-be actions to the event,
 * and checking if the register action is still allowed.
 * Pass `editDeclaration` when an edit action happens before the declare action, as in 'Register with edits'.
 * It is the declaration that the edit and the declare actions send, with cleared and hidden fields set to null.
 */
export function useCanDirectlyRegister(
  event: EventDocument,
  editDeclaration?: EventState
) {
  const userDetails = useSelector(getUserDetails)
  const { eventConfiguration } = useEventConfigurationForRecord(event)
  const currentEventIndex = getCurrentEventState(event, eventConfiguration)
  const actionContext = useActionConditionalContext({
    eventIndex: currentEventIndex
  })
  const formValues = useEventFormData((state) => state.getFormValues())
  const { getAnnotation } = useActionAnnotation()
  const annotation = getAnnotation()

  if (!userDetails) {
    return false
  }

  const futureAction = {
    id: 'placeholder' as UUID,
    transactionId: 'placeholder' as UUID,
    createdByUserType: TokenUserType.enum.user,
    createdByRole: userDetails.role,
    declaration: editDeclaration ?? formValues,
    annotation,
    createdAt: new Date().toISOString(),
    createdBy: userDetails.id,
    originalActionId: null,
    status: 'Accepted' as const,
    createdBySignature: undefined,
    createdAtLocation: userDetails.primaryOfficeId
  }

  let actions = event.actions

  // 'Register with edits' sends EDIT before DECLARE. The EDIT can remove flags that block REGISTER.
  if (editDeclaration) {
    actions = actions.concat({ ...futureAction, type: ActionType.EDIT })
  }

  const eventBeforeDeclare = { ...event, actions }
  const eventIndexBeforeDeclare = getCurrentEventState(
    eventBeforeDeclare,
    eventConfiguration
  )

  const declareActionConfig = getActionConfig({
    eventConfiguration,
    actionType: ActionType.DECLARE
  })

  // If 'Declare' action conditions are not met, we should not allow the direct register.
  // Like the server, check them after the EDIT.
  if (
    !declareActionConfig ||
    !isActionAvailable(
      declareActionConfig,
      { declaration: eventIndexBeforeDeclare.declaration },
      {
        eventDocument: eventBeforeDeclare,
        eventConfig: eventConfiguration,
        user: actionContext.user
      }
    )
  ) {
    return false
  }

  // The DECLARE can add flags again, for example when the edited declaration is still late.
  actions = actions.concat({ ...futureAction, type: ActionType.DECLARE })

  const eventAfterDeclare = { ...event, actions }

  const eventIndexAfterDeclare = getCurrentEventState(
    eventAfterDeclare,
    eventConfiguration
  )

  const registerActionConfig = getActionConfig({
    eventConfiguration,
    actionType: ActionType.REGISTER
  })

  if (!registerActionConfig) {
    return false
  }

  // Evaluate against the would-be event document, so `$event` conditionals on REGISTER see the pending DECLARE.
  // TODO: This event is not from the server. It adds a declare action that has not happened yet. https://github.com/opencrvs/opencrvs-core/issues/14485
  return isActionAvailable(
    registerActionConfig,
    { declaration: eventIndexAfterDeclare.declaration },
    {
      eventDocument: eventAfterDeclare,
      eventConfig: eventConfiguration,
      user: actionContext.user
    }
  )
}
