/* eslint-disable max-lines */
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
import { TRPCError } from '@trpc/server'
import { MutationProcedure } from '@trpc/server/unstable-core-do-not-import'
import * as z from 'zod/v4'
import { OpenApiMeta } from 'trpc-to-openapi'
import { fromZodError } from 'zod-validation-error'
import { DistributiveOmit, logger, UUID } from '@opencrvs/commons'
import {
  ActionType,
  ActionStatus,
  EventDocument,
  ActionInput,
  NotifyActionInput,
  RegisterActionInput,
  RejectDeclarationActionInput,
  ArchiveActionInput,
  UnarchiveActionInput,
  RevokeRegistrationActionInput,
  ReinstateRegistrationActionInput,
  PrintCertificateActionInput,
  DeclareActionInput,
  ACTION_SCOPE_MAP,
  RequestCorrectionActionInput,
  ApproveCorrectionActionInput,
  RejectCorrectionActionInput,
  getPendingAction,
  ActionInputWithType,
  EventConfig,
  BaseActionInput,
  BaseDeclarationActionInput,
  CustomActionInput,
  EditActionInput
} from '@opencrvs/commons/events'
import { EventActionAuditLog } from '@opencrvs/commons/events'
import { TokenWithBearer } from '@opencrvs/commons/authentication'
import * as middleware from '@events/router/middleware'
import {
  systemOnlyProcedure,
  userAndSystemProcedure,
  userOnlyProcedure
} from '@events/router/trpc'

import {
  getEventById,
  addAction,
  addAsyncRejectAction,
  throwConflictIfActionNotAllowed,
  withoutOwnRequestedAction,
  processAction
} from '@events/service/events/events'
import {
  getEventConfigurationForRecord,
  getVersionedEventConfigurationById
} from '@events/service/config/config'
import { TrpcUserContext } from '@events/context'
import { reindexBatchToCountryConfig } from '@events/service/reindex'
import { writeAuditLog } from '@events/storage/postgres/events/auditLog'
import { validateActionPayloadStructure } from '@events/router/middleware/validate/utils'
import {
  ActionConfirmationResponse,
  requestActionConfirmation
} from './actionConfirmationRequest'

/**
 * Configuration for an action procedure
 * @interface ActionProcedureConfig
 * @property {z.ZodType} inputSchema - The Zod schema for validating the action input
 * @property {z.ZodType | undefined} notifyApiPayloadSchema - Schema for notify API response payload if applicable. This will be sent either in the initial HTTP 200 response, or when the action is asynchronously accepted.
 * @property {OpenApiMeta} [meta] - Meta information, incl. OpenAPI definition
 */
interface ActionProcedureConfig {
  inputSchema: z.ZodObject<z.ZodRawShape>
  actionConfirmationResponseSchema: z.ZodObject<z.ZodRawShape> | undefined
  meta?: OpenApiMeta
}

const defaultConfig = {
  actionConfirmationResponseSchema: undefined
} as const

const ACTION_PROCEDURE_CONFIG = {
  [ActionType.EDIT]: {
    ...defaultConfig,
    inputSchema: EditActionInput
  },
  [ActionType.CUSTOM]: {
    ...defaultConfig,
    inputSchema: CustomActionInput
  },
  [ActionType.NOTIFY]: {
    ...defaultConfig,
    inputSchema: NotifyActionInput,
    meta: {
      openapi: {
        summary: 'Notify an event',
        method: 'POST',
        path: '/events/{eventId}/notify',
        tags: ['Events'],
        protect: true
      }
    }
  },
  [ActionType.DECLARE]: {
    ...defaultConfig,
    inputSchema: DeclareActionInput
  },
  [ActionType.REGISTER]: {
    ...defaultConfig,
    actionConfirmationResponseSchema: z.object({
      registrationNumber: z.string()
    }),
    inputSchema: RegisterActionInput
  },
  [ActionType.REJECT]: {
    ...defaultConfig,
    inputSchema: RejectDeclarationActionInput
  },
  [ActionType.ARCHIVE]: {
    ...defaultConfig,
    inputSchema: ArchiveActionInput
  },
  [ActionType.UNARCHIVE]: {
    ...defaultConfig,
    inputSchema: UnarchiveActionInput
  },
  [ActionType.REVOKE_REGISTRATION]: {
    ...defaultConfig,
    inputSchema: RevokeRegistrationActionInput
  },
  [ActionType.REINSTATE_REGISTRATION]: {
    ...defaultConfig,
    inputSchema: ReinstateRegistrationActionInput
  },
  [ActionType.PRINT_CERTIFICATE]: {
    ...defaultConfig,
    inputSchema: PrintCertificateActionInput
  },
  [ActionType.REQUEST_CORRECTION]: {
    ...defaultConfig,
    inputSchema: RequestCorrectionActionInput,
    meta: {
      openapi: {
        summary: 'Request correction for an event',
        description:
          'Requests a correction to the declaration of a registered event. The request is rejected with BAD_REQUEST when `declaration` changes no field of the current declaration. Empty values (`undefined`, `null`, `""`) are treated as equal.',
        method: 'POST',
        path: '/events/{eventId}/correction/request',
        tags: ['Events'],
        protect: true
      }
    }
  },
  [ActionType.APPROVE_CORRECTION]: {
    ...defaultConfig,
    inputSchema: ApproveCorrectionActionInput,
    meta: {
      openapi: {
        summary: 'Approve correction for an event',
        method: 'POST',
        path: '/events/{eventId}/correction/approve',
        tags: ['Events'],
        protect: true
      }
    }
  },
  [ActionType.REJECT_CORRECTION]: {
    ...defaultConfig,
    inputSchema: RejectCorrectionActionInput,
    meta: {
      openapi: {
        summary: 'Reject correction for an event',
        method: 'POST',
        path: '/events/{eventId}/correction/reject',
        tags: ['Events'],
        protect: true
      }
    }
  }
} satisfies Partial<Record<ActionType, ActionProcedureConfig>>

export type ConfirmableActionType = keyof typeof ACTION_PROCEDURE_CONFIG

/**
 * Maps action types to their corresponding audit log operation names (tRPC paths).
 * Only includes action types that should be audit-logged.
 */
const AUDIT_LOG_OPERATION_MAP: Partial<
  Record<ConfirmableActionType, EventActionAuditLog['operation']>
> = {
  [ActionType.NOTIFY]: 'event.actions.notify.request',
  [ActionType.DECLARE]: 'event.actions.declare.request',
  [ActionType.REGISTER]: 'event.actions.register.request',
  [ActionType.REJECT]: 'event.actions.reject.request',
  [ActionType.ARCHIVE]: 'event.actions.archive.request',
  [ActionType.UNARCHIVE]: 'event.actions.unarchive.request',
  [ActionType.REVOKE_REGISTRATION]: 'event.actions.revoke_registration.request',
  [ActionType.REINSTATE_REGISTRATION]:
    'event.actions.reinstate_registration.request',
  [ActionType.PRINT_CERTIFICATE]: 'event.actions.print_certificate.request',
  [ActionType.EDIT]: 'event.actions.edit.request',
  [ActionType.REQUEST_CORRECTION]: 'event.actions.correction.request.request',
  [ActionType.APPROVE_CORRECTION]: 'event.actions.correction.approve.request',
  [ActionType.REJECT_CORRECTION]: 'event.actions.correction.reject.request'
}

const AsyncActionInput = BaseActionInput.pick({
  eventId: true,
  transactionId: true,
  keepAssignment: true,
  waitFor: true
}).extend({
  actionId: UUID
})

type AsyncActionInput = z.infer<typeof AsyncActionInput>

const SyncActionConfirmationSchema = BaseDeclarationActionInput.pick({
  declaration: true,
  annotation: true
})

type ActionProcedure = {
  request: MutationProcedure<{
    input: ActionInput
    output: EventDocument
    meta: OpenApiMeta
  }>
  accept: MutationProcedure<{
    input: DistributiveOmit<
      ActionInput,
      'keepAssignmentIfAccepted' | 'keepAssignmentIfRejected'
    > & { actionId: string }
    output: EventDocument
    meta: OpenApiMeta
  }>
  reject: MutationProcedure<{
    input: z.input<typeof AsyncActionInput>
    output: EventDocument
    meta: OpenApiMeta
  }>
}

export async function defaultRequestHandler(
  input: ActionInputWithType,
  user: TrpcUserContext,
  token: TokenWithBearer,
  event: EventDocument,
  configuration: EventConfig,
  // @TODO: Could this be typed with the actual input schema, or could these actually be anything?
  actionConfirmationResponseSchema?: z.ZodObject<z.ZodRawShape>
) {
  // If keep assignment is given, we expect there to be a series of actions. (e.g. declare + register).
  // 2.1.0 onwards, we do not support async checks for these "intermediary" actions.
  const expectSynchronousResponse = [
    input.keepAssignment,
    input.keepAssignmentIfAccepted,
    input.keepAssignmentIfRejected
  ].some((i) => !!i)

  // A request sent again with the same transaction id (for example after a country config
  // failure) is not refused because of its own requested action. The insert keeps the stored
  // action, and it is sent to country config again.
  await throwConflictIfActionNotAllowed(
    input.eventId,
    input.type,
    token,
    'customActionType' in input ? input.customActionType : undefined,
    withoutOwnRequestedAction(event, input)
  )

  const eventWithRequestedAction = await addAction(input, {
    eventId: event.id,
    user,
    token,
    status: ActionStatus.Requested,
    configuration
  })

  const requestedAction = getPendingAction(eventWithRequestedAction.actions)

  const { responseStatus, responseBody } = await requestActionConfirmation(
    input.type,
    input.transactionId,
    eventWithRequestedAction
  )

  // If we get an unexpected failure response, we just return HTTP 500. Event stays in 'requested' / pending.
  if (responseStatus === ActionConfirmationResponse.UnexpectedFailure) {
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Unexpected failure from country config action confirmation API'
    })
  }

  // For Async flow, we just return the event with the requested action and ensure it is indexed
  if (responseStatus === ActionConfirmationResponse.RequiresProcessing) {
    if (expectSynchronousResponse) {
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Confirmation API did not return a synchronous response.'
      })
    } else {
      const eventWithUnassign = await processAction(
        {
          eventId: input.eventId,
          transactionId: input.transactionId,
          declaration: {},
          type: ActionType.UNASSIGN,
          assignedTo: null,
          waitFor: true
        },
        {
          eventId: event.id,
          user,
          token,
          status: ActionStatus.Accepted,
          configuration
        }
      )

      return eventWithUnassign
    }
  }

  // For Sync flow, we parse the result and merge it with the action input
  // before storing the accepted/rejected action
  const status =
    responseStatus === ActionConfirmationResponse.Success
      ? ActionStatus.Accepted
      : ActionStatus.Rejected

  let parsedBody: z.infer<typeof SyncActionConfirmationSchema> | undefined

  if (responseStatus === ActionConfirmationResponse.Success) {
    const maybeParsed = SyncActionConfirmationSchema.safeParse(
      responseBody ?? {}
    )
    // Parse separately to keep type information.
    if (!maybeParsed.success) {
      logger.error(fromZodError(maybeParsed.error))
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message:
          'Invalid payload received from country config action confirmation API'
      })
    }

    const maybeCustom = (
      actionConfirmationResponseSchema ?? z.object({})
    ).safeParse(responseBody ?? {})

    if (!maybeCustom.success) {
      logger.error(fromZodError(maybeCustom.error))
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message:
          'Invalid payload received from country config action confirmation API'
      })
    }

    parsedBody = { ...maybeParsed.data, ...maybeCustom.data }

    validateActionPayloadStructure({
      eventConfig: configuration,
      input: {
        type: input.type,
        annotation: parsedBody.annotation,
        declaration: parsedBody.declaration,
        customActionType:
          input.type === ActionType.CUSTOM ? input.customActionType : undefined
      }
    })
  }

  logger.debug(
    {
      transactionId: input.transactionId,
      eventType: event.type,
      actionType: input.type,
      eventId: event.id
    },
    `Action immediately ${status === ActionStatus.Accepted ? 'accepted' : 'rejected'} (status: "${responseStatus}")`
  )

  const {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    declaration,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    annotation,
    ...strippedInput
  } = input

  return processAction(
    {
      ...strippedInput,
      waitFor: input.waitFor,
      declaration: {},
      originalActionId: requestedAction.id,
      ...parsedBody
    },
    { eventId: event.id, user, token, status, configuration }
  )
}

/**
 * To prevent accidental access granting, we want to make sure that system users can only access events with scopes that explicitly allow system user access, even if the scope options would match the system user's context.
 */
const SYSTEM_USER_ALLOWED_ACTIONS = [
  ActionType.NOTIFY,
  ActionType.REJECT_CORRECTION,
  ActionType.APPROVE_CORRECTION,
  ActionType.REQUEST_CORRECTION
] as const

/** `accept` waits for the analytics of country config, so a slow analytics database must not hold it open. */
const ANALYTICS_REQUEST_TIMEOUT_MS = 10_000

/**
 * Most actions share a similar model, where the action is first requested, and then either synchronously or asynchronously
 * accepted or rejected, via the notify API. The notify APIs are HTTP APIs served by the countryconfig.
 *
 * This function creates a set of extendable router handlers, i.e. procedures, for these kinds of actions.
 *
 * The set includes three routes for any action: 'request', 'accept' and 'reject'.
 * Accept and reject are used only when the action enters the so called asynchronous flow, i.e. when the notify API returns HTTP 202.
 *
 * @param actionType - The action type for which we want to create router handlers.
 */
export function getDefaultActionProcedures(
  actionType: ConfirmableActionType
): ActionProcedure {
  const actionConfig = ACTION_PROCEDURE_CONFIG[actionType]

  const meta = 'meta' in actionConfig ? actionConfig.meta : {}

  const userTypeBasedProcedure = SYSTEM_USER_ALLOWED_ACTIONS.some(
    (act) => act === actionType
  )
    ? userAndSystemProcedure
    : userOnlyProcedure

  return {
    request: userTypeBasedProcedure
      .meta(meta)
      .use(middleware.canAccessEventWithScopes(ACTION_SCOPE_MAP[actionType]))
      .input(actionConfig.inputSchema.strict())
      .use(middleware.requireAssignment)
      .use(middleware.validateRequestAction)
      .use(middleware.detectDuplicate)
      .use(middleware.requireLocationForSystemUserAction)
      .output(EventDocument)
      .mutation(async ({ ctx, input }) => {
        const { token, user, existingAction, duplicates } = ctx
        const { eventId } = input
        const event = ctx.event

        const eventConfiguration = await getEventConfigurationForRecord({
          event: event
        })

        // An action with an outcome has been handled already. A requested action without one
        // goes on, so a retry is sent to country config again (as in declare and custom).
        if (
          existingAction &&
          existingAction.status !== ActionStatus.Requested
        ) {
          return ctx.event
        }

        if (duplicates.detected) {
          return duplicates.event
        }

        const result = await defaultRequestHandler(
          input,
          user,
          token,
          event,
          eventConfiguration,
          actionConfig.actionConfirmationResponseSchema
        )

        const auditOperation = AUDIT_LOG_OPERATION_MAP[actionType]
        if (auditOperation) {
          await writeAuditLog({
            clientId: user.id,
            clientType: user.type,
            operation: auditOperation,
            requestData: {
              eventId,
              actionType,
              eventType: result.type,
              trackingId: result.trackingId,
              transactionId: input.transactionId
            }
          })
        }

        return result
      }),

    accept: systemOnlyProcedure
      .input(
        actionConfig.inputSchema
          .extend(AsyncActionInput.shape)
          .extend(
            (actionConfig.actionConfirmationResponseSchema ?? z.object({}))
              .shape
          )
      )
      .use(middleware.canAccessEventWithScopes(['record.action.accept']))
      .use(middleware.requireConfirmableAction(actionType))
      .use(middleware.requireAssignment)
      .use(middleware.validateAcceptAction)
      .mutation(async ({ ctx, input }) => {
        const { token, user, event, confirmationAction } = ctx
        const { actionId } = input
        const configuration = await getEventConfigurationForRecord({
          event: event
        })

        if (confirmationAction) {
          // Action is already rejected, so we throw an error
          if (confirmationAction.status === ActionStatus.Rejected) {
            logger.debug(
              {
                eventType: event.type,
                actionType,
                eventId: event.id,
                transactionId: input.transactionId
              },
              `Action already rejected`
            )

            throw new TRPCError({
              code: 'BAD_REQUEST',
              message: 'Action has already been rejected.'
            })
          }

          logger.debug(
            {
              eventType: event.type,
              actionType,
              eventId: event.id,
              transactionId: input.transactionId
            },
            `Accepting`
          )

          // Action is already confirmed, so we just return the event
          return getEventById(input.eventId)
        }

        const updatedEvent = await processAction(
          {
            ...input,
            originalActionId: actionId
          },
          {
            eventId: event.id,
            user,
            token,
            status: ActionStatus.Accepted,
            configuration
          }
        )

        // When another system, such as mosip-api, calls `accept`, country config does not know
        // that the action was accepted. Core sends the event, so that country config can write it
        // to analytics. The action is already stored, so a failure here must not fail `accept`.
        // An error would also not cause a retry: mosip-api calls `accept` only once. The next
        // confirmed action on the event, or a reindex, adds the missing row.
        // TODO: Replace this with a trigger that tells country config the status of the action.
        // See https://github.com/opencrvs/opencrvs-core/issues/14879
        await reindexBatchToCountryConfig(
          [updatedEvent],
          AbortSignal.timeout(ANALYTICS_REQUEST_TIMEOUT_MS)
        ).catch((error) => {
          logger.error(
            { err: error, eventId: event.id, actionType },
            'Accepted action was not written to the analytics of country config'
          )
        })

        return updatedEvent
      }),

    reject: systemOnlyProcedure
      .input(AsyncActionInput)
      .use(middleware.canAccessEventWithScopes(['record.action.reject']))
      .use(middleware.requireConfirmableAction(actionType))
      .use(middleware.requireAssignment)
      .mutation(async ({ input, ctx }) => {
        const { event, confirmationAction, originalAction } = ctx
        const { actionId } = input

        if (confirmationAction) {
          // Action is already accepted
          if (confirmationAction.status === ActionStatus.Accepted) {
            throw new Error(`Action has already been accepted.`)
          }

          // Action is already rejected, so we just return the event
          return getEventById(input.eventId)
        }

        const configuration = await getVersionedEventConfigurationById({
          eventType: event.type
        })

        return addAsyncRejectAction(
          {
            ...input,
            // `event_actions_check` wants a `requestId` on corrections & a reason on REJECT.
            requestId:
              'requestId' in originalAction
                ? originalAction.requestId
                : undefined,
            content:
              'content' in originalAction ? originalAction.content : undefined,
            type: actionType,
            originalActionId: actionId,
            keepAssignment: input.keepAssignment ?? false
          },
          {
            event,
            user: ctx.user,
            configuration
          }
        )
      })
  }
}
