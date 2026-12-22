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

import * as z from 'zod/v4'

/**
 * Actions recognized by the system
 */
export const ActionType = {
  // Pre-declaration actions
  DELETE: 'DELETE',
  CREATE: 'CREATE',
  NOTIFY: 'NOTIFY',
  // Declaration actions
  DECLARE: 'DECLARE',
  REGISTER: 'REGISTER',
  EDIT: 'EDIT',
  // Declaration system actions. Non-configurable.
  DUPLICATE_DETECTED: 'DUPLICATE_DETECTED',
  REJECT: 'REJECT', // REJECT_DECLARATION
  MARK_AS_DUPLICATE: 'MARK_AS_DUPLICATE',
  MARK_AS_NOT_DUPLICATE: 'MARK_AS_NOT_DUPLICATE',
  ARCHIVE: 'ARCHIVE',
  UNARCHIVE: 'UNARCHIVE',
  // Record actions
  PRINT_CERTIFICATE: 'PRINT_CERTIFICATE',
  REQUEST_CORRECTION: 'REQUEST_CORRECTION',
  REJECT_CORRECTION: 'REJECT_CORRECTION',
  APPROVE_CORRECTION: 'APPROVE_CORRECTION',
  REVOKE_REGISTRATION: 'REVOKE_REGISTRATION',
  REINSTATE_REGISTRATION: 'REINSTATE_REGISTRATION',
  // General actions
  READ: 'READ',
  ASSIGN: 'ASSIGN',
  UNASSIGN: 'UNASSIGN',
  // Custom action
  CUSTOM: 'CUSTOM'
} as const

export type ActionType = (typeof ActionType)[keyof typeof ActionType]

export const ConfirmableActions = [
  ActionType.NOTIFY,
  ActionType.DECLARE,
  ActionType.EDIT,
  ActionType.REGISTER,
  ActionType.REJECT,
  ActionType.ARCHIVE,
  ActionType.UNARCHIVE,
  ActionType.PRINT_CERTIFICATE,
  ActionType.REQUEST_CORRECTION,
  ActionType.APPROVE_CORRECTION,
  ActionType.REJECT_CORRECTION,
  ActionType.REVOKE_REGISTRATION,
  ActionType.REINSTATE_REGISTRATION,
  ActionType.CUSTOM
] as const

/** Testing building types from enums as an alternative */
export const ActionTypes = z.enum([
  'DELETE',
  'CREATE',
  'NOTIFY',
  'DECLARE',
  'EDIT',
  'REGISTER',
  'DUPLICATE_DETECTED',
  'REJECT',
  'MARK_AS_DUPLICATE',
  'MARK_AS_NOT_DUPLICATE',
  'ARCHIVE',
  'UNARCHIVE',
  'PRINT_CERTIFICATE',
  'REQUEST_CORRECTION',
  'REJECT_CORRECTION',
  'APPROVE_CORRECTION',
  'REVOKE_REGISTRATION',
  'REINSTATE_REGISTRATION',
  'READ',
  'ASSIGN',
  'UNASSIGN',
  'CUSTOM'
])

export type ActionTypes = z.infer<typeof ActionTypes>

/**
 * Non-persisted actions that are used in the client to control the UI.
 */
export const ClientSpecificAction = {
  REVIEW_CORRECTION_REQUEST: 'REVIEW_CORRECTION_REQUEST',
  /** Opens the user's declare or notify draft of the event in its own flow */
  CONTINUE_DRAFT: 'CONTINUE_DRAFT'
} as const

export type ClientSpecificAction =
  (typeof ClientSpecificAction)[keyof typeof ClientSpecificAction]

const declarationActionValues = [
  ActionTypes.enum.DECLARE,
  ActionTypes.enum.EDIT,
  ActionTypes.enum.REGISTER,
  ActionTypes.enum.NOTIFY,
  ActionTypes.enum.DUPLICATE_DETECTED
] as const

/** Actions which change event data (declaration) before registration / during declaration. */
export const DeclarationActions = ActionTypes.extract(declarationActionValues)
export type DeclarationActionType = z.infer<typeof DeclarationActions>

const declarationUpdateActionValues = [
  ...declarationActionValues,
  ActionTypes.enum.REQUEST_CORRECTION,
  ActionTypes.enum.APPROVE_CORRECTION
] as const

/**
 * Actions that can modify declaration data. Request can be corrected after declaring it.
 */
export const DeclarationUpdateActions = ActionTypes.extract(
  declarationUpdateActionValues
)

export type DeclarationUpdateActionType = z.infer<
  typeof DeclarationUpdateActions
>

/** Actions which only update annotation or status of an event. */
export const annotationActions = ActionTypes.exclude(declarationActionValues)
export type AnnotationActionType = z.infer<typeof annotationActions>

/** Actions which requires the user to be assigned */
export const writeActions = ActionTypes.exclude([
  ActionType.CREATE,
  ActionType.READ,
  ActionType.ASSIGN,
  ActionType.UNASSIGN
])

/** Actions which are availabe for Workqueue CTA menu and workqueue */
export const WorkqueueActionType = ActionTypes.extract([
  ActionType.READ,
  ActionType.DELETE,
  ActionType.DECLARE,
  ActionType.REGISTER,
  ActionType.EDIT,
  ActionType.REJECT,
  ActionType.MARK_AS_DUPLICATE,
  ActionType.ARCHIVE,
  ActionType.UNARCHIVE,
  ActionType.PRINT_CERTIFICATE,
  ActionType.REQUEST_CORRECTION,
  ActionType.REVOKE_REGISTRATION,
  ActionType.REINSTATE_REGISTRATION
])
export type WorkqueueActionType = z.infer<typeof WorkqueueActionType>

/**
 * Actions available for display in client. Superset of ActionType.
 */
export type DisplayableAction = ActionType | ClientSpecificAction

const META_ACTIONS: DisplayableAction[] = [
  ActionType.ASSIGN,
  ActionType.UNASSIGN,
  ActionType.READ
]

export function isMetaAction(actionType: DisplayableAction) {
  return META_ACTIONS.includes(actionType)
}
