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
import { pick } from 'lodash'
import {
  Action,
  ActionType,
  DeclarationUpdateActionType,
  Draft,
  EventConfig,
  EventDocument,
  EventState,
  getActionAnnotation,
  getActionConfig,
  getActionReviewFields
} from '@opencrvs/commons/client'

export type AvailableActionTypes = Extract<
  ActionType,
  | 'NOTIFY'
  | 'DECLARE'
  | 'REGISTER'
  | 'REQUEST_CORRECTION'
  | 'APPROVE_CORRECTION'
  | 'REJECT_CORRECTION'
  | 'EDIT'
>

/**
 * Business requirement states that annotation must be prefilled from previous action.
 * From architechtual perspective, each action has separate annotation of its own.
 *
 * @returns the previous declaration action type based on the current action type.
 */
export function getPreviousDeclarationActionType(
  actions: Action[],
  currentActionType: AvailableActionTypes
): DeclarationUpdateActionType | typeof ActionType.NOTIFY | undefined {
  /** NOTE: If event is rejected before registration, there might be previous action of the same type present.
   * Action arrays are intentionally ordered to get the latest prefilled annotation.
   * */
  let actionTypes: (DeclarationUpdateActionType | typeof ActionType.NOTIFY)[]

  switch (currentActionType) {
    case ActionType.NOTIFY: {
      actionTypes = [ActionType.NOTIFY]
      break
    }
    case ActionType.DECLARE: {
      actionTypes = [ActionType.DECLARE, ActionType.NOTIFY]
      break
    }
    case ActionType.EDIT: {
      actionTypes = [ActionType.DECLARE, ActionType.NOTIFY]
      break
    }
    case ActionType.REGISTER: {
      actionTypes = [ActionType.DECLARE]
      break
    }
    case ActionType.REQUEST_CORRECTION: {
      actionTypes = [ActionType.REGISTER]
      break
    }
    case ActionType.APPROVE_CORRECTION:
    case ActionType.REJECT_CORRECTION: {
      actionTypes = [ActionType.REQUEST_CORRECTION]
      break
    }
    default: {
      const _check: never = currentActionType
      actionTypes = []
    }
  }

  for (const type of actionTypes) {
    if (actions.find((a) => a.type === type)) {
      return type
    }
  }

  return
}

/**
 * Returns the annotation for a given action type from an event.
 *
 * When resolving DECLARE annotation, the NOTIFY annotation values of fields that
 * DECLARE's review also has are merged in. Notify-only fields stay on the NOTIFY action.
 * For all other action types, if no annotation exists the NOTIFY annotation is
 * returned as a fallback (NOTIFY is the earliest action that can capture annotation).
 */
export function getAnnotationForActionType({
  event,
  eventConfiguration,
  actionType,
  draft
}: {
  event: EventDocument
  eventConfiguration: EventConfig
  actionType: ActionType
  draft?: Draft
}): EventState {
  const annotation = getActionAnnotation({ event, actionType, draft })

  if (actionType === ActionType.DECLARE) {
    const declareReviewFieldIds = getActionReviewFields(
      eventConfiguration,
      ActionType.DECLARE
    ).map((field) => field.id)

    const notifyAnnotation = pick(
      getActionAnnotation({
        event,
        actionType: ActionType.NOTIFY,
        draft
      }),
      declareReviewFieldIds
    )

    return { ...notifyAnnotation, ...annotation }
  }

  if (Object.keys(annotation).length === 0) {
    // Fall back to NOTIFY as the earliest annotation source
    return getActionAnnotation({ event, actionType: ActionType.NOTIFY, draft })
  }

  return annotation
}

/**
 * Both review fields and dialog fields (`ActionConfig.form`) are stored in `annotation`.
 * Review field values carry over to later actions. Dialog field values confirm only the action
 * that collected them and show on that action in the record audit, so they are dropped.
 */
export function pickReviewFieldValues(
  annotation: EventState,
  eventConfiguration: EventConfig
): EventState {
  const reviewFieldIds = [ActionType.NOTIFY, ActionType.DECLARE]
    .filter((actionType) => getActionConfig({ eventConfiguration, actionType }))
    .flatMap((actionType) =>
      getActionReviewFields(eventConfiguration, actionType)
    )
    .map(({ id }) => id)

  return pick(annotation, reviewFieldIds)
}
