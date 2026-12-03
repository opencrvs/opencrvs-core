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
/* eslint-disable max-lines */
import { TRPCError } from '@trpc/server'
import { NoResultError } from 'kysely'
import * as z from 'zod/v4'
import {
  DistributiveOmit,
  eventAttachmentPath,
  logger,
  TokenUserType,
  TokenWithBearer,
  UUID
} from '@opencrvs/commons'
import {
  ActionInputWithType,
  ActionStatus,
  ActionType,
  ActionUpdate,
  AsyncRejectActionDocument,
  EventConfig,
  VersionedEventConfig,
  EventDocument,
  EventIndex,
  EventInput,
  EventStatus,
  FieldType,
  FieldUpdateValue,
  FileFieldValue,
  getActionConfig,
  getAvailableActionsForEvent,
  getCurrentEventState,
  getDeclarationFields,
  getFilePathsFromValues,
  getStatusFromActions,
  isActionVisible,
  isActionEnabled,
  isWriteAction,
  isFileFieldValue
} from '@opencrvs/commons/events'

import { TrpcUserContext } from '@events/context'
import {
  getEventConfigurationForRecord,
  getVersionedEventConfigurationById
} from '@events/service/config/config'
import { resolveVersionForNewRecord } from '@events/service/events/configVersion'
import {
  sweepUnreferencedFiles,
  deleteFilesByPrefix,
  fileExists,
  assertFilesBelongToEvent
} from '@events/service/files'
import { indexEvent } from '@events/service/indexing/indexing'
import * as draftsRepo from '@events/storage/postgres/events/drafts'
import * as eventsRepo from '@events/storage/postgres/events/events'
import { getUserConditionalContext } from '@events/router/middleware/validate/utils'

/** An action input that the service stores. The country config can add a declaration to any action. */
export type ConfirmedActionInput = DistributiveOmit<
  ActionInputWithType,
  'declaration'
> & { declaration: ActionUpdate }

/** An action input that the service stores. The country config can add a declaration to any action. */
export type ConfirmedActionInput = DistributiveOmit<
  ActionInputWithType,
  'declaration'
> & { declaration: ActionUpdate }

export class EventNotFoundError extends TRPCError {
  constructor(id: string) {
    super({
      code: 'NOT_FOUND',
      message: `Event not found with ID: ${id}`
    })
  }
}

/** Get event by ID. Throws tRPC HTTP 404 if event is not found */
export const getEventById = async (eventId: UUID): Promise<EventDocument> => {
  try {
    return await eventsRepo.getEventById(eventId)
  } catch (error) {
    if (error instanceof NoResultError) {
      throw new EventNotFoundError(eventId)
    }
    throw error
  }
}

/**
 * Throws tRPC HTTP 404 unless the id names a record. The documents service
 * cannot make this check, because it knows nothing about events.
 */
export const assertEventExists = async (eventId: UUID): Promise<void> => {
  await getEventById(eventId)
}

function getValidFileValue(
  fieldKey: string,
  fieldValue: FieldUpdateValue,
  fieldTypes: Array<{ id: string; type: FieldType }>
) {
  const isFileType =
    fieldTypes.find((field) => field.id === fieldKey)?.type === FieldType.FILE

  if (!isFileType || !isFileFieldValue(fieldValue)) {
    return undefined
  }

  return fieldValue
}

/** Throws tRPC HTTP 409 if the status and the flags of the event do not allow the action. */
function throwConflictIfActionNotAvailable(
  event: EventIndex,
  actionType: ActionType
) {
  const allowedActions = getAvailableActionsForEvent(event)

  if (!allowedActions.includes(actionType)) {
    throw new TRPCError({
      code: 'CONFLICT',
      message: `Action '${actionType}' cannot be performed on an event in '${event.status}' state with [${event.flags.join(', ')}] flags. Available actions: ${allowedActions.join(', ')}.`
    })
  }
}

/**
 * Returns the event without the requested action that this request stored before (same
 * transaction id and type), for example when country config failed and the client sends the
 * request again. The check for one requested action then refuses only other requests.
 */
export function withoutOwnRequestedAction(
  event: EventDocument,
  input: Pick<ActionInputWithType, 'transactionId' | 'type'>
): EventDocument {
  return {
    ...event,
    actions: event.actions.filter(
      (action) =>
        !(
          action.status === ActionStatus.Requested &&
          action.transactionId === input.transactionId &&
          action.type === input.type
        )
    )
  }
}

/**
 * Ensure that an action is allowed depending on the current event state. This does two checks:
 * 1. Check that the action is allowed in the current event status and flags
 * 2. Check that any conditionals defined for the action are met
 *
 * If any of the checks fail, a tRPC HTTP 409 Conflict error is thrown.
 */
export async function throwConflictIfActionNotAllowed(
  eventId: UUID,
  actionType: ActionType,
  token: TokenWithBearer,
  customActionType?: string,
  existingEvent?: EventDocument
) {
  const event = existingEvent ?? (await getEventById(eventId))
  const eventConfiguration = await getEventConfigurationForRecord({
    event: event
  })

  const eventIndex = getCurrentEventState(event, eventConfiguration)

  throwConflictIfActionNotAvailable(eventIndex, actionType)

  const actionConfig = getActionConfig({
    actionType,
    eventConfiguration,
    customActionType
  })

  // If no action config found, we are executing an action which does not have conditionals
  if (!actionConfig) {
    return
  }

  const form = { declaration: eventIndex.declaration }
  const context = {
    eventDocument: event,
    eventConfig: eventConfiguration,
    user: getUserConditionalContext(token)
  }
  const actionIsEnabled = isActionEnabled(actionConfig, form, context)
  const actionIsAvailable = isActionVisible(actionConfig, form, context)

  if (!actionIsEnabled || !actionIsAvailable) {
    throw new TRPCError({
      code: 'CONFLICT',
      message: `Conditions for action: ${actionType} were not met, action cannot be performed`
    })
  }

  return
}

export async function deleteEvent(
  eventId: UUID,
  { token }: { token: TokenWithBearer }
) {
  const event = await getEventById(eventId)
  const eventStatus = getStatusFromActions(event.actions)

  // Once an event is declared or notified, it can not be deleted anymore
  if (eventStatus !== EventStatus.enum.CREATED) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'A declared or notified event can not be deleted'
    })
  }

  const { id } = event
  await deleteFilesByPrefix(eventAttachmentPath(id), token)
  await draftsRepo.deleteDraftsByEventId(id)
  await eventsRepo.deleteEventById(id)

  return { id }
}

const TRACKING_ID_LENGTH = 6
const TRACKING_ID_CHARACTERS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'

function generateTrackingId(): string {
  let result = ''
  for (let i = 0; i < TRACKING_ID_LENGTH; i++) {
    const randomIndex = Math.floor(
      Math.random() * TRACKING_ID_CHARACTERS.length
    )
    result += TRACKING_ID_CHARACTERS[randomIndex]
  }
  return result
}

export async function createEvent({
  eventInput,
  user,
  transactionId,
  createdAtLocation,
  config,
  timeZone
}: {
  eventInput: z.infer<typeof EventInput>
  user: TrpcUserContext
  transactionId: string
  createdAtLocation?: UUID | null | undefined
  config: VersionedEventConfig
  /** The country's time zone, in which configuration versions take effect. */
  timeZone: string
}): Promise<EventDocument> {
  const isSystem = user.type === TokenUserType.enum.system
  const version = resolveVersionForNewRecord(
    config,
    eventInput.configVersionId,
    new Date(),
    timeZone
  )

  const getOrCreateEvent = isSystem
    ? eventsRepo.getOrCreateEvent // System users create events without assignment
    : eventsRepo.getOrCreateEventAndAssign

  const eventLocation = isSystem ? createdAtLocation : user.primaryOfficeId
  const event = await getOrCreateEvent({
    eventType: eventInput.type,
    transactionId: transactionId,
    trackingId: generateTrackingId(),
    createdBy: user.id,
    createdByUserType: user.type,
    createdByRole:
      user.type === TokenUserType.enum.user ? user.role : undefined,
    createdBySignature: user.signature,
    createdAtLocation: eventLocation,
    configVersionId: version.id
  })

  return event
}

function extractFileValues(
  data: ActionUpdate,
  fieldTypes: Array<{ id: string; type: FieldType }>
): Array<{ fieldName: string; file: FileFieldValue }> {
  const fileValues: Array<{ fieldName: string; file: FileFieldValue }> = []
  for (const [key, value] of Object.entries(data)) {
    const validFileValue = getValidFileValue(key, value, fieldTypes)
    if (!validFileValue) {
      continue
    }

    fileValues.push({
      file: validFileValue,
      fieldName: key
    })
  }

  return fileValues
}

export function buildAction(
  input: ConfirmedActionInput,
  status: ActionStatus,
  user: TrpcUserContext
) {
  const commonAttributes = {
    eventId: input.eventId,
    transactionId: input.transactionId,
    actionType: input.type,
    status,
    declaration: input.declaration,
    annotation: input.annotation,
    ...('content' in input ? { content: input.content } : {}),
    createdBy: user.id,
    createdByRole:
      user.type === TokenUserType.enum.user ? user.role : undefined,
    createdByUserType: user.type,
    createdBySignature: user.signature,
    createdAtLocation:
      user.type === TokenUserType.enum.system
        ? input.createdAtLocation
        : user.primaryOfficeId,
    originalActionId: input.originalActionId
  }
  switch (input.type) {
    case ActionType.REGISTER: {
      return {
        ...commonAttributes,
        registrationNumber: input.registrationNumber
      }
    }
    case ActionType.ASSIGN: {
      return {
        ...commonAttributes,
        status: ActionStatus.Accepted,
        assignedTo: user.id
      }
    }
    case ActionType.UNASSIGN: {
      return {
        ...commonAttributes,
        status: ActionStatus.Accepted
      }
    }
    case ActionType.APPROVE_CORRECTION: {
      return {
        ...commonAttributes,
        requestId: input.requestId
      }
    }
    case ActionType.REJECT_CORRECTION: {
      return {
        ...commonAttributes,
        requestId: input.requestId
      }
    }
    case ActionType.CUSTOM: {
      return { ...commonAttributes, customActionType: input.customActionType }
    }
    case ActionType.REJECT:
    case ActionType.ARCHIVE:
    case ActionType.UNARCHIVE:
    case ActionType.REVOKE_REGISTRATION:
    case ActionType.REINSTATE_REGISTRATION:
    case ActionType.PRINT_CERTIFICATE:
    case ActionType.READ:
    case ActionType.CREATE:
    case ActionType.NOTIFY:
    case ActionType.DECLARE:
    case ActionType.DUPLICATE_DETECTED:
    case ActionType.MARK_AS_NOT_DUPLICATE:
    case ActionType.MARK_AS_DUPLICATE:
    case ActionType.EDIT:
    case ActionType.REQUEST_CORRECTION: {
      return commonAttributes
    }
  }
}

/**
 * Stores the requested action of a new action request.
 *
 * The event is locked while it is checked and the action is stored. Of two requests that
 * arrive together, the second one waits, sees the requested action of the first and gets
 * 409: an event has at most one requested action waiting for its outcome. A request sent
 * again with the same transaction id is not refused: the insert keeps its stored action.
 */
async function addRequestedAction(
  input: ConfirmedActionInput,
  user: TrpcUserContext,
  configuration: EventConfig
) {
  await eventsRepo.transaction(async (trx) => {
    const event = await eventsRepo.getEventByIdWithLockInTrx(input.eventId, trx)
    const eventIndex = getCurrentEventState(
      withoutOwnRequestedAction(event, input),
      configuration
    )
    throwConflictIfActionNotAvailable(eventIndex, input.type)

    await eventsRepo.createActionInTrx(
      buildAction(input, ActionStatus.Requested, user),
      trx
    )
  })
}

/**
 * Stores accept/reject action while locking the event.
 */
async function addConfirmationAction(
  action: Parameters<typeof eventsRepo.createActionInTrx>[0]
) {
  await eventsRepo.transaction(async (trx) => {
    const event = await eventsRepo.getEventByIdWithLockInTrx(
      action.eventId,
      trx
    )

    if (
      event.actions.some((a) => a.originalActionId === action.originalActionId)
    ) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'Action has already been accepted or rejected.'
      })
    }

    await eventsRepo.createActionInTrx(action, trx)
  })
}

/**
 * Persists a new action for an event in the database.
 *
 * @param input - The action payload including type and related data.
 * @param options - Context for the action being added.
 * @param options.event - The event document the action belongs to.
 * @param options.user - The user performing the action.
 * @param options.token - Authentication token of the user.
 * @param options.status - The resulting status of the action e.g - Accepted, Requested.
 * @param options.configuration - Event configuration.
 *
 * @returns The updated event document with the new action included.
 */
export async function addAction(
  input: ConfirmedActionInput,
  {
    eventId,
    user,
    token,
    status,
    configuration
  }: {
    eventId: UUID
    user: TrpcUserContext
    token: TokenWithBearer
    status: ActionStatus
    configuration: EventConfig
  }
): Promise<EventDocument> {
  // @TODO: Check that this works after making sure data incldues only declaration fields.
  const fieldConfigs = getDeclarationFields(configuration)

  // Most actions (e.g. READ) name no files; skip loading the record for them
  if (getFilePathsFromValues(input).length > 0) {
    assertFilesBelongToEvent(await getEventById(eventId), input)
  }

  const fileValuesInCurrentAction = extractFileValues(
    input.declaration,
    fieldConfigs
  )

  for (const file of fileValuesInCurrentAction) {
    if (!(await fileExists(file.file.path, token))) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `File not found: ${file.file.path}`
      })
    }
  }

  if (status === ActionStatus.Requested) {
    await addRequestedAction(input, user, configuration)
  } else if (input.originalActionId) {
    await addConfirmationAction(buildAction(input, status, user))
    // Actions that are accepted by default: e.g. READ, ASSIGN, UNASSIGN and DUPLICATE_DETECTED.
  } else {
    await eventsRepo.createAction(buildAction(input, status, user))
  }

  // We want to unassign only if:
  // - ActionStatus is not requested
  // - Action is a write action, since we dont want to unassign from e.g. READ action
  // - Keep assignment is false
  // - User is not a system user, since system users dont partake in assignment
  const shouldUnassign =
    status !== ActionStatus.Requested &&
    isWriteAction(input.type) &&
    !input.keepAssignment &&
    user.type !== TokenUserType.enum.system

  if (shouldUnassign) {
    await eventsRepo.createAction(
      buildAction(
        {
          eventId: input.eventId,
          waitFor: input.waitFor,
          transactionId: input.transactionId,
          type: ActionType.UNASSIGN,
          declaration: {},
          assignedTo: null
        },
        ActionStatus.Accepted,
        user
      )
    )
  }

  const updatedEvent = await getEventById(eventId)

  if (input.type !== ActionType.READ && input.type !== ActionType.ASSIGN) {
    await draftsRepo.deleteDraftsByEventId(input.eventId)
    await sweepUnreferencedFiles(updatedEvent, token)
  }

  return updatedEvent
}

/** False for drafts and READ actions. Created events stay unindexed and only they can be deleted, so flagged duplicates exist. */
function isEventIndexable(event: EventDocument, actionType: ActionType) {
  return (
    actionType !== ActionType.READ &&
    getStatusFromActions(event.actions) !== EventStatus.enum.CREATED
  )
}

/**
 * Resolves the effective `keepAssignment` for an action based on the
 * status-specific `keepAssignmentIfAccepted` / `keepAssignmentIfRejected`
 * flags, falling back to the catch-all `keepAssignment` flag.
 */
function resolveKeepAssignment(
  input: {
    keepAssignment?: boolean
    keepAssignmentIfAccepted?: boolean
    keepAssignmentIfRejected?: boolean
  },
  status: ActionStatus
): boolean {
  return status === ActionStatus.Accepted
    ? (input.keepAssignmentIfAccepted ?? input.keepAssignment ?? false)
    : (input.keepAssignmentIfRejected ?? input.keepAssignment ?? false)
}

/**
 * Processes an action on an event:
 *  - Adds the given action to the event
 *  - Updates the event state accordingly
 *  - Record an event in the database
 *  - Indexes the event in Elasticsearch if it is no longer a draft
 *
 * Returns the updated event document.
 */
export async function processAction(
  input: ConfirmedActionInput,
  {
    eventId,
    user,
    token,
    status,
    configuration
  }: {
    eventId: UUID
    user: TrpcUserContext
    token: TokenWithBearer
    status: ActionStatus
    configuration: EventConfig
  }
): Promise<EventDocument> {
  const resolvedInput = {
    ...input,
    keepAssignment: resolveKeepAssignment(input, status)
  }

  const updatedEvent = await addAction(resolvedInput, {
    eventId,
    user,
    token,
    status,
    configuration
  })

  if (!input.waitFor) {
    logger.debug(
      {
        transactionId: input.transactionId,
        actionType: input.type,
        eventId
      },
      `Indexing action without waiting for results. Action type: ${input.type}`
    )
  }
  if (isEventIndexable(updatedEvent, input.type)) {
    await indexEvent(
      updatedEvent,
      await getVersionedEventConfigurationById({
        eventType: updatedEvent.type
      }),
      input.waitFor
    )
  }

  return updatedEvent
}

type AsyncRejectActionInput = Pick<
  z.infer<typeof AsyncRejectActionDocument>,
  'transactionId' | 'originalActionId' | 'type'
> & {
  keepAssignment: boolean
  waitFor: boolean
  requestId?: UUID
  content?: Record<string, unknown> | null
}

export async function addAsyncRejectAction(
  {
    transactionId,
    originalActionId,
    type,
    keepAssignment,
    waitFor,
    requestId,
    content
  }: AsyncRejectActionInput,
  {
    user,
    event,
    configuration
  }: {
    user: TrpcUserContext
    event: EventDocument
    configuration: VersionedEventConfig
  }
) {
  const eventId = event.id
  await addConfirmationAction({
    eventId,
    transactionId,
    actionType: type,
    status: ActionStatus.Rejected,
    originalActionId,
    requestId,
    content,
    createdBy: user.id,
    createdByRole:
      user.type === TokenUserType.enum.user ? user.role : undefined,
    createdByUserType: user.type,
    createdAtLocation: user.primaryOfficeId
  })

  if (!keepAssignment) {
    await eventsRepo.createAction(
      buildAction(
        {
          eventId,
          waitFor,
          transactionId,
          type: ActionType.UNASSIGN,
          declaration: {},
          assignedTo: null
        },
        ActionStatus.Accepted,
        user
      )
    )
  }

  const updatedEvent = await getEventById(eventId)
  if (isEventIndexable(updatedEvent, type)) {
    await indexEvent(updatedEvent, configuration, waitFor)
  }
  await draftsRepo.deleteDraftsByEventId(eventId)

  return updatedEvent
}
