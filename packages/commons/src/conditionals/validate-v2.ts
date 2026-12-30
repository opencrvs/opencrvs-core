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

import { ActionUpdate } from '../events/ActionDocument'
import { EventConfig } from '../events/EventConfig'
import { EventDocument } from '../events/EventDocument'
import { EventIndex } from '../events/EventIndex'
import { getCurrentEventState } from '../events/state'
import { getEventWithCompleteAcceptedActions } from '../events/utils'
import { EncodedScope, TokenUserType } from '../users/authentication'
import { UUID } from '../uuid'
import { isOnline, todayISO } from './validate'

/** Declaration conditionals read only the declaration. */
export type DeclarationFormValues = {
  declaration: ActionUpdate
  annotation?: never
}

/** Annotation conditionals read the declaration and the annotation. */
export type AnnotationFormValues = {
  declaration: ActionUpdate
  annotation: ActionUpdate
}

/**
 * Conditional parameter $form is a combination of declaration and annotation.
 * If you are editing existing event declaration, include a version where current changes are merged in.
 */
export type FormValues = DeclarationFormValues | AnnotationFormValues

export type UserConditionalContext = {
  /** In system-wide context internal service tokens do not have UUID. */
  sub: string
  scope: EncodedScope[]
  role?: string
  userType: TokenUserType
}

/**
 * The event, as a full document. The event state is calculated from it.
 */
export type EventDocumentConditionalContext = {
  eventDocument: EventDocument
  eventConfig: EventConfig
  eventIndex?: never
}

/**
 * The event, as an event index. Use this only when the document is not available, e.g. for search results.
 * The declaration of an event index can miss secured fields.
 */
export type EventIndexConditionalContext = {
  eventIndex: Pick<EventIndex, 'flags' | 'status' | 'declaration'>
  eventDocument?: never
  eventConfig?: never
}

/**
 *  NOTE: Always prefer @see EventDocumentConditionalContext over @see EventIndexConditionalContext.
 *  Some functionality like Event summary and action menu depend on declaration coming from event.search endpoint.
 *  event.search might not have all the properties available when field has secured: true.
 */
export type EventConditionalContext =
  | EventDocumentConditionalContext
  | EventIndexConditionalContext

/**
 * The event index for each event document and event configuration.
 * The keys are weak, so an entry goes away when the document or the configuration is garbage collected.
 *
 * Single form may have multiple conditionals, so we cannot afford to calculate it each time.
 */
const eventIndexCache = new WeakMap<
  EventDocument,
  WeakMap<EventConfig, EventIndex>
>()

function getCachedEventIndex(
  eventDocument: EventDocument,
  eventConfig: EventConfig
): EventIndex {
  let indexesByConfig = eventIndexCache.get(eventDocument)
  if (!indexesByConfig) {
    indexesByConfig = new WeakMap()
    eventIndexCache.set(eventDocument, indexesByConfig)
  }

  const cached = indexesByConfig.get(eventConfig)
  if (cached) {
    return cached
  }

  const eventIndex = getCurrentEventState(eventDocument, eventConfig)
  indexesByConfig.set(eventConfig, eventIndex)

  return eventIndex
}

const eventWithCompleteAcceptedActionsCache = new WeakMap<
  EventDocument,
  EventDocument
>()

function getCachedEventWithCompleteAcceptedActions(
  eventDocument: EventDocument
): EventDocument {
  const cached = eventWithCompleteAcceptedActionsCache.get(eventDocument)
  if (cached) {
    return cached
  }

  const event = getEventWithCompleteAcceptedActions(eventDocument)
  eventWithCompleteAcceptedActionsCache.set(eventDocument, event)

  return event
}

/**
 * The flags, the status and the stored declaration of the event.
 * All cases read them through this function, so they always come from the same source.
 *
 * NOTE: For an event document, the function caches the result. The same document and configuration objects give the same object. Do not change it.
 */
export function resolveEventState(
  context: EventConditionalContext
): Pick<EventIndex, 'flags' | 'status' | 'declaration'> {
  if (context.eventIndex) {
    return context.eventIndex
  }

  return getCachedEventIndex(context.eventDocument, context.eventConfig)
}

/** Parameters that every context has. */
export type EventIndexConditionalParameters = {
  /** Combination of previous declaration (if available), current declaration and annotation (if available) */
  $form: ActionUpdate
  $flags: EventIndex['flags']
  $status: EventIndex['status']
  $now: string
  $online: boolean
}

/**
 * Build Conditional parameters based on your need.
 * @see buildActionFormConditionalParameters when user is performing actions
 * @see buildActionConditionalParameters when deciding if action is available
 * @see buildCertificateTemplateConditionalParameters when evaluating which templates are available.
 */
export function buildEventIndexConditionalParameters(
  form: FormValues,
  context: EventConditionalContext
): EventIndexConditionalParameters {
  const { flags, status } = resolveEventState(context)

  return {
    $form: { ...form.declaration, ...form.annotation },
    $flags: flags,
    $status: status,
    $now: todayISO(),
    $online: isOnline()
  }
}

/** The user, and the ids of the leaf administrative areas that location conditionals read. */
export type UserAndLocationsConditionalContext = {
  user: UserConditionalContext
  leafAdminStructureLocationIds: Array<{ id: UUID }>
}

/*
 * ActionForm: field visibility, field validation and page visibility in the form of one action. Used by declaration and annotation actions.
 */
export type ActionFormConditionalContext = EventDocumentConditionalContext &
  UserAndLocationsConditionalContext

export type ActionFormConditionalParameters =
  EventIndexConditionalParameters & {
    $event: EventDocument
    $user: UserConditionalContext
    $leafAdminStructureLocationIds: Array<{ id: UUID }>
  }

export function buildActionFormConditionalParameters(
  form: FormValues,
  context: ActionFormConditionalContext
): ActionFormConditionalParameters {
  return {
    ...buildEventIndexConditionalParameters(form, context),
    // TODO: this should not affect all $events. https://github.com/opencrvs/opencrvs-core/issues/14485
    $event: getCachedEventWithCompleteAcceptedActions(context.eventDocument),
    $user: context.user,
    $leafAdminStructureLocationIds: context.leafAdminStructureLocationIds
  }
}

/**
 * The context for a form that has no event, e.g. the user form or the advanced search form.
 * `eventDocument` is `null` and not optional. A caller must write it, so the caller cannot forget the event by accident.
 */
export type EventlessFormConditionalContext =
  UserAndLocationsConditionalContext & {
    eventDocument: null
    eventConfig?: never
    eventIndex?: never
  }

/**
 * The context for field visibility, field validation and page visibility in any form.
 * Use `ActionFormConditionalContext` when the form always has an event.
 */
export type FormConditionalContext =
  | ActionFormConditionalContext
  | EventlessFormConditionalContext

export type EventlessFormConditionalParameters = Omit<
  EventIndexConditionalParameters,
  '$status'
> & {
  $status: undefined
  $event: undefined
  $user: UserConditionalContext
  $leafAdminStructureLocationIds: Array<{ id: UUID }>
}

/**
 * Returns the parameters for the conditionals of a form.
 * A form without an event has no flags, no status and no `$event`.
 */
export function buildFormConditionalParameters(
  form: FormValues,
  context: FormConditionalContext
): ActionFormConditionalParameters | EventlessFormConditionalParameters {
  if (context.eventDocument !== null) {
    return buildActionFormConditionalParameters(form, context)
  }

  return {
    $form: { ...form.declaration, ...form.annotation },
    $flags: [],
    $status: undefined,
    $now: todayISO(),
    $online: isOnline(),
    $event: undefined,
    $user: context.user,
    $leafAdminStructureLocationIds: context.leafAdminStructureLocationIds
  }
}

/**
 * ActionConditional: whether an action is visible or enabled. field('..') targets current state declaration.
 */
export type ActionConditionalContext = EventConditionalContext & {
  user: UserConditionalContext
}

export type ActionConditionalParameters = EventIndexConditionalParameters & {
  $event: EventDocument | undefined
  $user: UserConditionalContext
}

export function buildActionConditionalParameters(
  form: FormValues,
  context: ActionConditionalContext
): ActionConditionalParameters {
  return {
    ...buildEventIndexConditionalParameters(form, context),
    // TODO: this should not affect all $events. https://github.com/opencrvs/opencrvs-core/issues/14485
    $event: context.eventDocument
      ? getCachedEventWithCompleteAcceptedActions(context.eventDocument)
      : undefined,
    $user: context.user
  }
}

/**
 * CertificateTemplate: which certificate templates are available for printing.
 */
export type CertificateTemplateConditionalContext =
  EventDocumentConditionalContext

export type CertificateTemplateConditionalParameters =
  EventIndexConditionalParameters & {
    $event: EventDocument
  }

export function buildCertificateTemplateConditionalParameters(
  form: FormValues,
  context: CertificateTemplateConditionalContext
): CertificateTemplateConditionalParameters {
  return {
    ...buildEventIndexConditionalParameters(form, context),
    // TODO: this should not affect all $events. https://github.com/opencrvs/opencrvs-core/issues/14485
    $event: getCachedEventWithCompleteAcceptedActions(context.eventDocument)
  }
}

/**
 * The context of a serialised client function, e.g. a validator, a default value or a synced value.
 * A client function can run without an event, e.g. in a user form. Then `eventDocument` is `null`.
 */
export type ClientFunctionConditionalContext =
  | FormConditionalContext
  | (UserAndLocationsConditionalContext & EventIndexConditionalContext)

/** Returns `true` if the context of a client function has an event. */
export function hasClientFunctionEvent(
  context: ClientFunctionConditionalContext
): context is ClientFunctionConditionalContext & EventConditionalContext {
  return context.eventDocument !== null
}
