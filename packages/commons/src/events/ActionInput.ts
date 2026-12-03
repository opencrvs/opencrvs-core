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

import { z } from 'zod'
import { ActionType } from './ActionType'
import {
  PrintContent as PrintContent,
  ActionUpdate,
  ReasonContent,
  PotentialDuplicate
} from './ActionDocument'
import { extendZodWithOpenApi } from 'zod-openapi'
import { UUID, getUUID } from '../uuid'
import { CreatedAtLocation } from './CreatedAtLocation'
extendZodWithOpenApi(z)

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
  // For normal users, the createdAtLocation is resolved on the backend from the user's primaryOfficeId.
  createdAtLocation: CreatedAtLocation.describe(
    'A valid office location ID. This is required for system users performing actions. The provided location must be a leaf-location, i.e. it must not have any children locations.'
  )
})

export const BaseDeclarationActionInput = BaseActionInput.extend({
  declaration: ActionUpdate.default({})
})

const CreateActionInput = BaseActionInput.merge(
  z.object({
    type: z.literal(ActionType.CREATE).default(ActionType.CREATE),
    createdAtLocation: CreatedAtLocation
  })
)

export const RegisterActionInput = BaseDeclarationActionInput.merge(
  z.object({
    type: z.literal(ActionType.REGISTER).default(ActionType.REGISTER),
    registrationNumber: z.string().optional()
  })
).strict()

export type RegisterActionInput = z.infer<typeof RegisterActionInput>

export const ValidateActionInput = BaseDeclarationActionInput.merge(
  z.object({
    type: z.literal(ActionType.VALIDATE).default(ActionType.VALIDATE)
  })
)

export type ValidateActionInput = z.infer<typeof ValidateActionInput>

export const NotifyActionInput = BaseDeclarationActionInput.merge(
  z.object({
    type: z.literal(ActionType.NOTIFY).default(ActionType.NOTIFY)
  })
).openapi({
  default: {
    eventId: '<event-id-here>',
    transactionId: getUUID(),
    declaration: {},
    annotation: {},
    type: ActionType.NOTIFY
  }
})

export type NotifyActionInput = z.infer<typeof NotifyActionInput>

export const DeclareActionInput = BaseDeclarationActionInput.merge(
  z.object({
    type: z.literal(ActionType.DECLARE).default(ActionType.DECLARE)
  })
)

export const PrintCertificateActionInput = BaseActionInput.merge(
  z.object({
    type: z
      .literal(ActionType.PRINT_CERTIFICATE)
      .default(ActionType.PRINT_CERTIFICATE),
    content: PrintContent.optional()
  })
)

export type DeclareActionInput = z.infer<typeof DeclareActionInput>

export const RejectDeclarationActionInput = BaseActionInput.merge(
  z.object({
    type: z.literal(ActionType.REJECT).default(ActionType.REJECT),
    content: ReasonContent
  })
)
export type RejectDeclarationActionInput = z.infer<
  typeof RejectDeclarationActionInput
>

export const DuplicateDetectedActionInput = BaseDeclarationActionInput.merge(
  z.object({
    type: z
      .literal(ActionType.DUPLICATE_DETECTED)
      .default(ActionType.DUPLICATE_DETECTED),
    content: z.object({
      duplicates: z.array(PotentialDuplicate)
    })
  })
)

export const MarkAsDuplicateActionInput = BaseActionInput.merge(
  z.object({
    type: z
      .literal(ActionType.MARK_AS_DUPLICATE)
      .default(ActionType.MARK_AS_DUPLICATE),
    content: z
      .object({
        duplicateOf: UUID
      })
      .optional()
  })
)
export type MarkAsDuplicateActionInput = z.infer<
  typeof MarkAsDuplicateActionInput
>

export const MarkNotDuplicateActionInput = BaseActionInput.merge(
  z.object({
    type: z
      .literal(ActionType.MARK_AS_NOT_DUPLICATE)
      .default(ActionType.MARK_AS_NOT_DUPLICATE)
  })
)
export type MarkNotDuplicateActionInput = z.infer<
  typeof MarkNotDuplicateActionInput
>

export const ArchiveActionInput = BaseActionInput.merge(
  z.object({
    type: z.literal(ActionType.ARCHIVE).default(ActionType.ARCHIVE),
    content: ReasonContent
  })
)
export type ArchiveActionInput = z.infer<typeof ArchiveActionInput>

export const AssignActionInput = BaseActionInput.merge(
  z.object({
    type: z.literal(ActionType.ASSIGN),
    assignedTo: z.string()
  })
)

export type AssignActionInput = z.infer<typeof AssignActionInput>

export const UnassignActionInput = BaseActionInput.merge(
  z.object({
    type: z.literal(ActionType.UNASSIGN).default(ActionType.UNASSIGN),
    assignedTo: z.literal(null).default(null)
  })
)

export type UnassignActionInput = z.infer<typeof UnassignActionInput>

export const RequestCorrectionActionInput = BaseDeclarationActionInput.merge(
  z.object({
    type: z
      .literal(ActionType.REQUEST_CORRECTION)
      .default(ActionType.REQUEST_CORRECTION)
  })
)

export type RequestCorrectionActionInput = z.infer<
  typeof RequestCorrectionActionInput
>

export const RejectCorrectionActionInput = BaseActionInput.merge(
  z.object({
    requestId: z.string(),
    type: z
      .literal(ActionType.REJECT_CORRECTION)
      .default(ActionType.REJECT_CORRECTION),
    content: ReasonContent
  })
)

export type RejectCorrectionActionInput = z.infer<
  typeof RejectCorrectionActionInput
>

export const ApproveCorrectionActionInput = BaseDeclarationActionInput.merge(
  z.object({
    requestId: z.string(),
    type: z
      .literal(ActionType.APPROVE_CORRECTION)
      .default(ActionType.APPROVE_CORRECTION)
  })
)

export type ApproveCorrectionActionInput = z.infer<
  typeof ApproveCorrectionActionInput
>

export const ReadActionInput = BaseActionInput.merge(
  z.object({
    type: z.literal(ActionType.READ).default(ActionType.READ)
  })
)

export type ReadActionInput = z.infer<typeof ReadActionInput>

export const DeleteActionInput = z.object({ eventId: UUID })
export type DeleteActionInput = z.infer<typeof DeleteActionInput>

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
    CreateActionInput.openapi({ ref: 'CreateActionInput' }),
    ValidateActionInput.openapi({ ref: 'ValidateActionInput' }),
    RegisterActionInput.openapi({ ref: 'RegisterActionInput' }),
    NotifyActionInput.openapi({ ref: 'NotifyActionInput' }),
    DeclareActionInput.openapi({ ref: 'DeclareActionInput' }),
    RejectDeclarationActionInput.openapi({
      ref: 'RejectDeclarationActionInput'
    }),
    DuplicateDetectedActionInput.openapi({
      ref: 'DuplicateDetectedActionInput'
    }),
    MarkAsDuplicateActionInput.openapi({
      ref: 'MarkAsDuplicateActionInput'
    }),
    MarkNotDuplicateActionInput.openapi({
      ref: 'MarkNotDuplicateActionInput'
    }),
    ArchiveActionInput.openapi({ ref: 'ArchiveActionInput' }),
    AssignActionInput.openapi({ ref: 'AssignActionInput' }),
    UnassignActionInput.openapi({ ref: 'UnassignActionInput' }),
    PrintCertificateActionInput.openapi({ ref: 'PrintCertificateActionInput' }),
    RequestCorrectionActionInput.openapi({
      ref: 'RequestCorrectionActionInput'
    }),
    RejectCorrectionActionInput.openapi({ ref: 'RejectCorrectionActionInput' }),
    ApproveCorrectionActionInput.openapi({
      ref: 'ApproveCorrectionActionInput'
    }),
    ReadActionInput.openapi({ ref: 'ReadActionInput' })
  ])
  .openapi({
    ref: 'ActionInput'
  })

export type ActionInput = z.input<typeof ActionInput>
export type ActionInputWithType = z.infer<typeof ActionInput>
