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
import { ActionType } from './ActionType'
import {
  PrintContent,
  ActionUpdate,
  ReasonContent,
  PotentialDuplicate
} from './ActionDocument'

import { UUID, getUUID } from '../uuid'

export const BaseActionInput = z.object({
  eventId: UUID,
  transactionId: z.string(),
  /**
   * We assume an empty object on 'declaration' if the action does not support it.
   *
   * We have a follow up issue to improve the payload schemas for each action input:
   * https://github.com/opencrvs/opencrvs-core/issues/14557
   */
  declaration: z.object({}).strict().default({}),
  annotation: ActionUpdate.optional(),
  originalActionId: UUID.optional(), // should not be part of base action.
  keepAssignment: z.boolean().optional(),
  keepAssignmentIfAccepted: z.boolean().optional(),
  keepAssignmentIfRejected: z.boolean().optional(),
  waitFor: z
    .boolean()
    .default(true)
    .describe(
      'Whether action waits for the indexing before returning. Defaults to true. Setting this to to false completes faster but might lead to stale data in the client if the client tries to read the event immediately after performing the action. Use with care.'
    ),
  // For normal users, the createdAtLocation is resolved on the backend from the user's primaryOfficeId.
  // @TODO: createdAtLocation should be limited to actions that system users can perform. For normal users, it should not be part of the base action.
  createdAtLocation: UUID.nullish().describe(
    'A valid office location ID. This is required for system users performing actions. The provided location must be a leaf-location, i.e. it must not have any children locations.'
  )
})

export const BaseDeclarationActionInput = BaseActionInput.extend(
  z.object({ declaration: ActionUpdate.default({}) }).shape
)

const CreateActionInput = BaseActionInput.extend(
  z.object({
    type: z.literal(ActionType.CREATE).default(ActionType.CREATE),
    // For normal users, the createdAtLocation is resolved on the backend from the user's primaryOfficeId.
    createdAtLocation: UUID.nullish().describe(
      'A valid office location ID. This is required for system users performing actions. The provided location must be a leaf-location, i.e. it must not have any children locations.'
    )
  }).shape
)

export const RegisterActionInput = BaseDeclarationActionInput.extend(
  z.strictObject({
    type: z.literal(ActionType.REGISTER).default(ActionType.REGISTER),
    registrationNumber: z.string().optional()
  }).shape
)

export type RegisterActionInput = z.infer<typeof RegisterActionInput>

export const NotifyActionInput = BaseDeclarationActionInput.extend(
  z.object({
    type: z.literal(ActionType.NOTIFY).default(ActionType.NOTIFY),
    declaration: BaseDeclarationActionInput.shape.declaration.describe(
      'Values for fields of the notification form, keyed by field id. Fields outside the notification form are rejected. Only these values become part of the record declaration, so any id that needs to be searchable must be a declaration field.'
    ),
    annotation: BaseDeclarationActionInput.shape.annotation.describe(
      'Values for notify-only fields (NOTIFY review and form fields), keyed by field id. These are stored on the NOTIFY action, not in the record declaration.'
    ),
    // For normal users, the createdAtLocation is resolved on the backend from the user's primaryOfficeId.
    createdAtLocation: UUID.nullish().describe(
      'A valid office location ID. This is required for system users performing actions. The provided location must be a leaf-location, i.e. it must not have any children locations.'
    )
  }).shape
).meta({
  default: {
    eventId: '<event-id-here>',
    transactionId: getUUID(),
    declaration: {},
    annotation: {},
    type: ActionType.NOTIFY
  }
})

export type NotifyActionInput = z.infer<typeof NotifyActionInput>

export const DeclareActionInput = BaseDeclarationActionInput.extend(
  z.object({
    type: z.literal(ActionType.DECLARE).default(ActionType.DECLARE)
  }).shape
)

export type DeclareActionInput = z.infer<typeof DeclareActionInput>

export const EditActionInput = BaseDeclarationActionInput.extend(
  z.object({
    type: z.literal(ActionType.EDIT).default(ActionType.EDIT)
  }).shape
)

export type EditActionInput = z.infer<typeof EditActionInput>

export const PrintCertificateActionInput = BaseActionInput.extend(
  z.object({
    type: z
      .literal(ActionType.PRINT_CERTIFICATE)
      .default(ActionType.PRINT_CERTIFICATE),
    content: PrintContent.optional()
  }).shape
)

export const RejectDeclarationActionInput = BaseActionInput.extend(
  z.object({
    type: z.literal(ActionType.REJECT).default(ActionType.REJECT),
    content: ReasonContent
  }).shape
)
export type RejectDeclarationActionInput = z.infer<
  typeof RejectDeclarationActionInput
>

export const DuplicateDetectedActionInput = BaseDeclarationActionInput.extend(
  z.object({
    type: z
      .literal(ActionType.DUPLICATE_DETECTED)
      .default(ActionType.DUPLICATE_DETECTED),
    content: z.object({
      duplicates: z.array(PotentialDuplicate)
    })
  }).shape
)

export const MarkAsDuplicateActionInput = BaseActionInput.extend(
  z.object({
    type: z
      .literal(ActionType.MARK_AS_DUPLICATE)
      .default(ActionType.MARK_AS_DUPLICATE),
    content: z
      .object({
        duplicateOf: UUID
      })
      .optional()
  }).shape
)
export type MarkAsDuplicateActionInput = z.infer<
  typeof MarkAsDuplicateActionInput
>

export const MarkNotDuplicateActionInput = BaseActionInput.extend(
  z.object({
    type: z
      .literal(ActionType.MARK_AS_NOT_DUPLICATE)
      .default(ActionType.MARK_AS_NOT_DUPLICATE)
  }).shape
)
export type MarkNotDuplicateActionInput = z.infer<
  typeof MarkNotDuplicateActionInput
>

export const ArchiveActionInput = BaseActionInput.extend(
  z.object({
    type: z.literal(ActionType.ARCHIVE).default(ActionType.ARCHIVE),
    /**
     * Archiving does not collect a reason on its own. Only the
     * "mark as duplicate" flow archives with a reason attached.
     */
    content: ReasonContent.optional()
  }).shape
)
export type ArchiveActionInput = z.infer<typeof ArchiveActionInput>

export const UnarchiveActionInput = BaseActionInput.extend(
  z.object({
    type: z.literal(ActionType.UNARCHIVE).default(ActionType.UNARCHIVE)
  }).shape
)
export type UnarchiveActionInput = z.infer<typeof UnarchiveActionInput>

export const RevokeRegistrationActionInput = BaseActionInput.extend(
  z.object({
    type: z
      .literal(ActionType.REVOKE_REGISTRATION)
      .default(ActionType.REVOKE_REGISTRATION)
  }).shape
)
export type RevokeRegistrationActionInput = z.infer<
  typeof RevokeRegistrationActionInput
>

export const ReinstateRegistrationActionInput = BaseActionInput.extend(
  z.object({
    type: z
      .literal(ActionType.REINSTATE_REGISTRATION)
      .default(ActionType.REINSTATE_REGISTRATION)
  }).shape
)
export type ReinstateRegistrationActionInput = z.infer<
  typeof ReinstateRegistrationActionInput
>

export const AssignActionInput = BaseActionInput.extend(
  z.object({
    type: z.literal(ActionType.ASSIGN),
    assignedTo: z.string()
  }).shape
)

export type AssignActionInput = z.infer<typeof AssignActionInput>

export const UnassignActionInput = BaseActionInput.extend(
  z.object({
    type: z.literal(ActionType.UNASSIGN).default(ActionType.UNASSIGN),
    assignedTo: z.literal(null).default(null)
  }).shape
)

export type UnassignActionInput = z.infer<typeof UnassignActionInput>

export const RequestCorrectionActionInput = BaseDeclarationActionInput.extend(
  z.object({
    type: z
      .literal(ActionType.REQUEST_CORRECTION)
      .default(ActionType.REQUEST_CORRECTION)
  }).shape
)

export type RequestCorrectionActionInput = z.infer<
  typeof RequestCorrectionActionInput
>

export const RejectCorrectionActionInput = BaseActionInput.extend(
  z.object({
    requestId: z.string(),
    type: z
      .literal(ActionType.REJECT_CORRECTION)
      .default(ActionType.REJECT_CORRECTION),
    content: ReasonContent
  }).shape
)

export type RejectCorrectionActionInput = z.infer<
  typeof RejectCorrectionActionInput
>

export const ApproveCorrectionActionInput = BaseDeclarationActionInput.extend(
  z.object({
    requestId: z.string(),
    type: z
      .literal(ActionType.APPROVE_CORRECTION)
      .default(ActionType.APPROVE_CORRECTION),
    content: z
      .object({ immediateCorrection: z.boolean().optional() })
      .optional()
  }).shape
)

export type ApproveCorrectionActionInput = z.infer<
  typeof ApproveCorrectionActionInput
>

export const ReadActionInput = BaseActionInput.extend(
  z.object({
    type: z.literal(ActionType.READ).default(ActionType.READ)
  }).shape
)

export type ReadActionInput = z.infer<typeof ReadActionInput>

export const DeleteActionInput = z.object({ eventId: UUID })
export type DeleteActionInput = z.infer<typeof DeleteActionInput>

export const CustomActionInput = BaseActionInput.extend(
  z.object({
    type: z.literal(ActionType.CUSTOM).default(ActionType.CUSTOM),
    customActionType: z.string().describe('Name of the custom action.')
  }).shape
)
export type CustomActionInput = z.infer<typeof CustomActionInput>

/**
 * ActionInput types are used to validate the input data for the action.
 * In our use case, we use it directly with TRPC to validate the input data for the action.
 * using z.literal(ActionType.ACTION).default(ActionType.ACTION) makes them more convenient to use
 * without having to pass the type in the input data, when it's defined in the method.
 *
 * e.g. mutation.declare({createdAt: new Date()}) vs mutation.declare({createdAt: new Date(), type: 'DECLARE'})
 */
export const ActionInput = z
  .discriminatedUnion('type', [
    CreateActionInput.meta({ id: 'CreateActionInput' }),
    RegisterActionInput.meta({ id: 'RegisterActionInput' }),
    NotifyActionInput.meta({ id: 'NotifyActionInput' }),
    DeclareActionInput.meta({ id: 'DeclareActionInput' }),
    RejectDeclarationActionInput.meta({
      id: 'RejectDeclarationActionInput'
    }),
    DuplicateDetectedActionInput.meta({
      id: 'DuplicateDetectedActionInput'
    }),
    MarkAsDuplicateActionInput.meta({
      id: 'MarkAsDuplicateActionInput'
    }),
    MarkNotDuplicateActionInput.meta({
      id: 'MarkNotDuplicateActionInput'
    }),
    ArchiveActionInput.meta({ id: 'ArchiveActionInput' }),
    UnarchiveActionInput.meta({ id: 'UnarchiveActionInput' }),
    RevokeRegistrationActionInput.meta({
      id: 'RevokeRegistrationActionInput'
    }),
    ReinstateRegistrationActionInput.meta({
      id: 'ReinstateRegistrationActionInput'
    }),
    AssignActionInput.meta({ id: 'AssignActionInput' }),
    UnassignActionInput.meta({ id: 'UnassignActionInput' }),
    PrintCertificateActionInput.meta({ id: 'PrintCertificateActionInput' }),
    RequestCorrectionActionInput.meta({
      id: 'RequestCorrectionActionInput'
    }),
    RejectCorrectionActionInput.meta({ id: 'RejectCorrectionActionInput' }),
    ApproveCorrectionActionInput.meta({
      id: 'ApproveCorrectionActionInput'
    }),
    ReadActionInput.meta({ id: 'ReadActionInput' }),
    CustomActionInput.meta({ id: 'CustomActionInput' }),
    EditActionInput.meta({ id: 'EditActionInput' })
  ])
  .meta({
    id: 'ActionInput'
  })

export type ActionInput = z.input<typeof ActionInput>
export type ActionInputWithType = z.infer<typeof ActionInput>
