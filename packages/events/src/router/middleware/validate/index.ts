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
import {
  MiddlewareFunction,
  MiddlewareResult,
  TRPCError
} from '@trpc/server/unstable-core-do-not-import'
import { OpenApiMeta } from 'trpc-to-openapi'
import { isEqual } from 'lodash'
import {
  ActionInputWithType,
  ActionType,
  ActionUpdate,
  AnnotationActionType,
  DeclarationActions,
  DeclarationFormConfig,
  DeclarationUpdateActionType,
  DeclarationUpdateActions,
  EventConfig,
  EventState,
  FieldConfig,
  annotationActions,
  deepDropNulls,
  isDeeplyEmpty,
  deepMerge,
  errorMessages,
  findRecordActionPages,
  getActionAnnotationFields,
  getActionConfig,
  getActionFormFields,
  getActionReviewFields,
  getCurrentEventState,
  getDeclaration,
  getDeclarationFields,
  getNotificationFields,
  getNotificationForm,
  getVisibleVerificationPageIds,
  isFieldVisible,
  isPageVisible,
  omitHiddenFields,
  omitHiddenPaginatedFields,
  runFieldValidations,
  runStructuralValidations,
  flattenFormState,
  getCustomActionFields,
  EventInput,
  UUID,
  getDeclarationFieldById,
  ActionFormConditionalContext,
  AnnotationFormValues,
  DeclarationFormValues,
  FormValues
} from '@opencrvs/commons/events'

import { getEventConfigurationForRecord } from '@events/service/config/config'
import { RequestNotFoundError } from '@events/service/events/actions/correction'
import { getEventById } from '@events/service/events/events'
import { locationExists } from '@events/storage/postgres/administrative-hierarchy/locations'
import { TrpcContext } from '@events/context'
import {
  getInvalidUpdateKeys,
  getVerificationPageErrors,
  throwWhenNotEmpty,
  omitUncorrectableFields,
  getActionFormConditionalContext,
  validateActionPayloadStructure
} from './utils'

/**
 * Returns the errors of `fields`. Conditionals read the whole `form`. Only `data` is checked against `fields`.
 * Use @see getDeclarationFieldErrors or @see getAnnotationFieldErrors, so that the checked values are explicit.
 */
function getFieldErrors(
  fields: FieldConfig[],
  data: ActionUpdate,
  form: FormValues,
  context: ActionFormConditionalContext
) {
  const visibleFields = fields.filter((field) =>
    isFieldVisible(field, form, context)
  )

  const visibleFieldIds = visibleFields.map((field) => field.id)

  const hiddenFieldIds = fields
    .filter(
      (field) =>
        // If field is not visible and not in the visible fields list, it is a hidden field
        // We need to check against the visible fields list because there might be fields with same ids, one of which is visible and others are hidden
        !isFieldVisible(field, form, context) &&
        !visibleFieldIds.includes(field.id)
    )
    .map((field) => field.id)

  // Add errors if there are any hidden fields sent in the payloa
  const hiddenFieldErrors = hiddenFieldIds.flatMap((fieldId) => {
    if (data[fieldId as keyof typeof data]) {
      return {
        message: errorMessages.hiddenField.defaultMessage,
        id: fieldId,
        value: data[fieldId as keyof typeof data]
      }
    }

    return []
  })

  // For visible fields, run the field validations as configured
  const visibleFieldErrors = visibleFields.flatMap((field) => {
    const fieldErrors = flattenFormState(
      runFieldValidations({
        field,
        value: data[field.id],
        form,
        context
      })
    ).flatMap(([, errors]) => errors)

    return fieldErrors.map((error) => ({
      message: error.message.defaultMessage,
      id: field.id,
      value: data[field.id as keyof typeof data]
    }))
  })

  return [...hiddenFieldErrors, ...visibleFieldErrors]
}

/** Checks the declaration values against declaration fields. Annotation values can not affect declaration conditionals. */
export function getDeclarationFieldErrors(
  fields: FieldConfig[],
  form: DeclarationFormValues,
  context: ActionFormConditionalContext
) {
  return getFieldErrors(fields, form.declaration, form, context)
}

/**
 * Checks the annotation values against annotation and delcaration fields.
 */
export function getAnnotationFieldErrors(
  fields: FieldConfig[],
  form: AnnotationFormValues,
  context: ActionFormConditionalContext
) {
  return getFieldErrors(fields, form.annotation, form, context)
}

/**
 * Checks the annotation values against annotation fields.
 * Values of hidden fields are dropped, not reported as errors.
 */
function getVisibleAnnotationFieldErrors(
  fields: FieldConfig[],
  form: AnnotationFormValues,
  context: ActionFormConditionalContext
) {
  const visibleForm = omitHiddenFields(fields, form, context)
  return getFieldErrors(
    fields,
    visibleForm.annotation ?? {},
    visibleForm,
    context
  )
}

function getDeclarationFormErrors<T extends EventState | ActionUpdate>({
  form,
  completeDeclaration,
  declarationUpdate,
  context
}: {
  form: DeclarationFormConfig
  completeDeclaration: T
  declarationUpdate: ActionUpdate
  context: ActionFormConditionalContext
}) {
  // Strip declaration of hidden fields. Without additional checks, client could send an update with hidden fields that are malformed
  // (e.g. when dob is unknown and user has send the age previously. Now they only send dob, without setting dob unknown to false).
  const { declaration: cleanedDeclaration } = omitHiddenPaginatedFields(
    form,
    { declaration: completeDeclaration },
    context
  )

  // When the submitted declaration update has fields that are not in the cleaned declaration, payload is invalid.
  // Only check keys from declarationUpdate (the client's input), not fields inherited from the previous state
  // that may have become hidden due to changes in the current update.
  const declarationUpdateOnlyComplete = Object.fromEntries(
    Object.entries(completeDeclaration).filter(
      ([key]) => key in declarationUpdate
    )
  )
  const invalidKeys = getInvalidUpdateKeys({
    update: declarationUpdateOnlyComplete,
    cleaned: cleanedDeclaration
  })

  if (invalidKeys.length > 0) {
    return { cleanedDeclaration, invalidKeys, fieldErrors: [] }
  }

  // Validate declaration update against conditional rules, taking into account conditional pages.
  const cleanedForm = { declaration: cleanedDeclaration }
  const allVisiblePageFields = form.pages
    .filter((page) => isPageVisible(page, cleanedForm, context))
    .flatMap((page) => page.fields)

  const fieldErrors = getDeclarationFieldErrors(
    allVisiblePageFields,
    cleanedForm,
    context
  )

  return { cleanedDeclaration, invalidKeys, fieldErrors }
}

function validateDeclarationUpdateAction({
  eventConfig,
  actionType,
  declarationUpdate,
  annotation,
  context
}: {
  eventConfig: EventConfig
  actionType: DeclarationUpdateActionType
  declarationUpdate: ActionUpdate
  annotation?: ActionUpdate
  context: ActionFormConditionalContext
}) {
  /*
   * Declaration allows partial updates. Updates are validated against primitive types (zod) and field based custom validators (JSON schema).
   * We need to validate the update against the cleaned declaration, which is a merged version of the previous declaration and the update.
   */

  const declarationConfig = getDeclaration(eventConfig)
  // Merge declaration update with previous declaration to validate based on the right conditional rules
  const previousDeclaration = getCurrentEventState(
    context.eventDocument,
    context.eventConfig
  ).declaration

  // at this stage, there could be a situation where the toggle (.e.g. dob unknown) is applied but payload would still have both age and dob.
  const mergedDeclaration = deepMerge(previousDeclaration, declarationUpdate)

  // Check for any invalid key that doesn't exist in declaration config
  // getDeclarationFieldById will throw if any field is not in the declaration config
  Object.keys(mergedDeclaration).forEach((key) => {
    getDeclarationFieldById(eventConfig, key)
  })

  // For REQUEST_CORRECTION, `previousDeclaration` may contain uncorrectable fields that are conditionally hidden.
  // When merged into `completeDeclaration`, these hidden uncorrectable fields would incorrectly trigger
  // "Hidden or disabled field should not receive a value" error during invalid key check.
  // We cannot resolve this by sending them as null in `declarationUpdate` either,
  // because `validateCorrectableFields` below rejects any uncorrectable field in a REQUEST_CORRECTION.
  // Stripping uncorrectable fields from `completeDeclaration` (which is previousDeclaration + declarationUpdate) entirely is the only clean solution —
  // and it's safe because `validateCorrectableFields` already catches the case where
  // the client wrongly includes uncorrectable fields in `declarationUpdate`.
  const completeDeclaration = deepDropNulls(
    actionType === ActionType.REQUEST_CORRECTION
      ? omitUncorrectableFields(eventConfig, mergedDeclaration)
      : mergedDeclaration
  )

  const {
    cleanedDeclaration,
    invalidKeys,
    fieldErrors: declarationErrors
  } = getDeclarationFormErrors({
    form: declarationConfig,
    completeDeclaration,
    declarationUpdate,
    context
  })

  if (invalidKeys.length > 0) {
    return invalidKeys
  }

  // Validate against action review fields and dialog form fields, if applicable.
  // Dialog form fields are validated with `required` relaxed: combined flows
  // (e.g. declare+register) only collect the final action's dialog fields, so
  // intermediate actions legitimately arrive without their own.
  const reviewFields = DeclarationActions.validate(actionType)
    ? [
        ...getActionReviewFields(eventConfig, actionType),
        ...getActionFormFields(eventConfig, actionType).map((formField) => ({
          ...formField,
          required: false
        }))
      ]
    : []

  const annotationErrors = getVisibleAnnotationFieldErrors(
    reviewFields,
    {
      declaration: cleanedDeclaration,
      annotation: deepDropNulls(annotation ?? {})
    },
    context
  )

  return [...declarationErrors, ...annotationErrors]
}

function validateActionAnnotation({
  eventConfig,
  actionType,
  annotation = {},
  context
}: {
  eventConfig: EventConfig
  actionType: AnnotationActionType
  annotation?: ActionUpdate
  context: ActionFormConditionalContext
}) {
  const form = {
    declaration: getCurrentEventState(
      context.eventDocument,
      context.eventConfig
    ).declaration,
    annotation
  } satisfies AnnotationFormValues

  const pages = findRecordActionPages(eventConfig, actionType)

  const visibleVerificationPageIds = getVisibleVerificationPageIds(
    pages,
    form,
    context
  )

  const formFields = [
    ...pages.flatMap(({ fields }) => fields.flatMap((field) => field)),
    ...getActionFormFields(eventConfig, actionType)
  ]

  const errors = [
    ...getAnnotationFieldErrors(formFields, form, context),
    ...getVerificationPageErrors(visibleVerificationPageIds, annotation)
  ]

  return errors
}

function validateCustomAction({
  eventConfig,
  annotation = {},
  context,
  customActionType
}: {
  eventConfig: EventConfig
  annotation?: ActionUpdate
  context: ActionFormConditionalContext
  customActionType: string
}) {
  const customActionFields = getCustomActionFields(
    eventConfig,
    customActionType
  )
  const form = {
    declaration: getCurrentEventState(
      context.eventDocument,
      context.eventConfig
    ).declaration,
    annotation
  } satisfies AnnotationFormValues
  return getAnnotationFieldErrors(customActionFields, form, context)
}

export function validateNotifyAction({
  eventConfig,
  annotation = {},
  declaration = {},
  context,
  actionType = ActionType.NOTIFY
}: {
  eventConfig: EventConfig
  annotation?: ActionUpdate
  declaration: ActionUpdate
  context: ActionFormConditionalContext
  actionType?: typeof ActionType.NOTIFY | typeof ActionType.EDIT
}) {
  const notifyConfig = getActionConfig({
    eventConfiguration: eventConfig,
    actionType: ActionType.NOTIFY
  })

  if (actionType === ActionType.NOTIFY && !notifyConfig) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `Event '${eventConfig.id}' has no ${ActionType.NOTIFY} action.`
    })
  }

  const formFields =
    actionType === ActionType.NOTIFY
      ? getNotificationFields(eventConfig)
      : getDeclarationFields(eventConfig)

  const notifyAnnotationFields = notifyConfig
    ? getActionAnnotationFields(notifyConfig)
    : []

  // NOTIFY annotation comes from its own review and dialog fields.
  // EDIT accepts both, since the edit review shows the DECLARE or the NOTIFY review depending on the user.
  const reviewFields =
    actionType === ActionType.NOTIFY
      ? notifyAnnotationFields
      : [
          ...getActionReviewFields(eventConfig, ActionType.DECLARE),
          ...notifyAnnotationFields
        ]

  const mergedDeclaration: EventState = deepMerge(
    getCurrentEventState(context.eventDocument, context.eventConfig)
      .declaration,
    declaration
  )
  const completeDeclaration = deepDropNulls(mergedDeclaration)

  // Review field conditionals commonly depend on declaration values
  const annotationForm = {
    declaration: completeDeclaration,
    annotation
  } satisfies AnnotationFormValues

  const annotationErrors = Object.entries(annotation).flatMap(
    ([key, value]) => {
      const field = reviewFields.find((f) => f.id === key)

      if (!field) {
        return {
          message: errorMessages.unexpectedField.defaultMessage,
          id: key,
          value
        }
      }

      const fieldErrors = runStructuralValidations({
        field,
        form: annotationForm,
        context
      })

      return fieldErrors.map((error) => ({
        message: error.message.defaultMessage,
        id: field.id,
        value: annotation[field.id]
      }))
    }
  )

  const declarationErrors = Object.entries(declaration).flatMap(
    ([key, value]) => {
      const field = formFields.find((f) => f.id === key)

      if (!field) {
        return {
          message:
            actionType === ActionType.NOTIFY
              ? errorMessages.notInNotifyForm.defaultMessage
              : errorMessages.unexpectedField.defaultMessage,
          id: key,
          value
        }
      }

      const fieldErrors = runStructuralValidations({
        field: { ...field, required: false },
        form: { declaration } satisfies DeclarationFormValues,
        context,
        actionType: ActionType.NOTIFY
      })

      return fieldErrors.map((error) => ({
        message: error.message.defaultMessage,
        id: field.id,
        value: declaration[field.id]
      }))
    }
  )

  if (actionType === ActionType.EDIT || declarationErrors.length > 0) {
    return [...annotationErrors, ...declarationErrors]
  }

  const { cleanedDeclaration, invalidKeys, fieldErrors } =
    getDeclarationFormErrors({
      form: getNotificationForm(eventConfig),
      completeDeclaration,
      declarationUpdate: declaration,
      context
    })

  if (invalidKeys.length > 0) {
    return [...annotationErrors, ...invalidKeys]
  }

  // Annotation keys that are not NOTIFY review or dialog fields
  const unexpectedAnnotationErrors = annotationErrors.filter(
    ({ id }) => !notifyAnnotationFields.some((field) => field.id === id)
  )

  // Required, type and custom validation errors of the NOTIFY review and dialog fields.
  // Unlike DECLARE, dialog fields are not relaxed: the NOTIFY dialog is always shown before submitting.
  const reviewErrors = getVisibleAnnotationFieldErrors(
    notifyAnnotationFields,
    {
      declaration: cleanedDeclaration,
      annotation: deepDropNulls(annotation)
    },
    context
  )

  return [...unexpectedAnnotationErrors, ...fieldErrors, ...reviewErrors]
}

/*
 * For request correction, we need to validate that the payload does not contain fields that are configured as not correctable,
 * i.e. configured with the 'uncorrectable' flag set to true.
 */
function validateCorrectableFields({
  eventConfig,
  declarationUpdate
}: {
  eventConfig: EventConfig
  declarationUpdate: ActionUpdate
}) {
  const declarationConfig = getDeclaration(eventConfig)
  const formFields = declarationConfig.pages.flatMap(({ fields }) => fields)
  const nonCorrecrableFields = formFields.filter((field) => field.uncorrectable)

  const errors = Object.entries(declarationUpdate).flatMap(([key, value]) => {
    const field = formFields.find((f) => f.id === key)

    if (field && nonCorrecrableFields.includes(field)) {
      return {
        message: errorMessages.correctionNotAllowed.defaultMessage,
        id: key,
        value
      }
    }

    return []
  })

  return errors
}

/**
 * Whether any field in `declarationUpdate` differs from `currentDeclaration`.
 *
 * Uses the same notion of "no change" as the client: `undefined`, `null` and
 * `''` (also nested inside NAME/ADDRESS values) are all treated as empty, so
 * sending an empty value for a field that is empty in the record is not a change.
 */
export function hasDeclarationChanges(
  declarationUpdate: ActionUpdate,
  currentDeclaration: EventState
) {
  return Object.entries(declarationUpdate).some(([key, value]) => {
    const current = currentDeclaration[key]
    const bothEmpty = isDeeplyEmpty(value) && isDeeplyEmpty(current)

    return (
      !bothEmpty &&
      !isEqual(deepDropNulls(value ?? undefined), deepDropNulls(current))
    )
  })
}

/** Returns an error when no field in `declarationUpdate` changes the current declaration. */
function validateCorrectionHasChanges({
  declarationUpdate,
  context,
  eventConfig
}: {
  declarationUpdate: ActionUpdate
  context: ActionFormConditionalContext
  eventConfig: EventConfig
}) {
  const { declaration } = getCurrentEventState(
    context.eventDocument,
    eventConfig
  )

  return hasDeclarationChanges(declarationUpdate, declaration)
    ? []
    : [
        {
          message: errorMessages.correctionWithoutChanges.defaultMessage,
          id: 'declaration',
          value: declarationUpdate
        }
      ]
}

/** Throws when an action that is not in `DeclarationUpdateActions` sends a declaration. */
function throwWhenUnexpectedDeclaration(input: ActionInputWithType) {
  if (DeclarationUpdateActions.validate(input.type)) {
    return
  }

  const declarationErrors = Object.keys(input.declaration).map((key) => ({
    message: errorMessages.unexpectedField.defaultMessage,
    id: key,
    value: input.declaration[key]
  }))

  throwWhenNotEmpty(declarationErrors)
}

/** Applies action specific rules for the input and throws on error. */
function validateAction({
  input,
  eventConfig,
  context
}: {
  input: ActionInputWithType
  eventConfig: EventConfig
  context: ActionFormConditionalContext
}): void {
  throwWhenUnexpectedDeclaration(input)

  if (input.type === ActionType.NOTIFY || input.type === ActionType.EDIT) {
    throwWhenNotEmpty(
      validateNotifyAction({
        eventConfig,
        annotation: input.annotation,
        declaration: input.declaration,
        context,
        actionType: input.type
      })
    )

    return
  }

  if (input.type === ActionType.REQUEST_CORRECTION) {
    throwWhenNotEmpty(
      validateCorrectableFields({
        eventConfig,
        declarationUpdate: input.declaration
      })
    )
    throwWhenNotEmpty(
      validateCorrectionHasChanges({
        declarationUpdate: input.declaration,
        context,
        eventConfig
      })
    )
  }

  if (
    input.type === ActionType.APPROVE_CORRECTION ||
    input.type === ActionType.REJECT_CORRECTION
  ) {
    const correctionRequestAction = context.eventDocument.actions.find(
      (a) =>
        a.id === input.requestId && a.type === ActionType.REQUEST_CORRECTION
    )

    if (!correctionRequestAction) {
      throw new RequestNotFoundError(input.requestId)
    }
  }

  if (input.type === ActionType.CUSTOM) {
    throwWhenNotEmpty(
      validateCustomAction({
        eventConfig,
        annotation: input.annotation,
        context,
        customActionType: input.customActionType
      })
    )

    return
  }

  if (DeclarationUpdateActions.validate(input.type)) {
    throwWhenNotEmpty(
      validateDeclarationUpdateAction({
        eventConfig,
        declarationUpdate: input.declaration,
        annotation: input.annotation,
        actionType: input.type,
        context
      })
    )

    return
  }

  if (annotationActions.validate(input.type)) {
    throwWhenNotEmpty(
      validateActionAnnotation({
        eventConfig,
        annotation: input.annotation,
        actionType: input.type,
        context
      })
    )

    return
  }

  throw new Error('Trying to validate unsupported action type')
}

export const validateRequestAction: MiddlewareFunction<
  TrpcContext,
  OpenApiMeta,
  unknown,
  unknown,
  ActionInputWithType
> = async ({ input, next, ctx }) => {
  const event = await getEventById(input.eventId)
  const eventConfig = await getEventConfigurationForRecord({
    event: event
  })

  const context = await getActionFormConditionalContext({
    token: ctx.token,
    eventDocument: event,
    eventConfig
  })

  validateAction({
    input,
    eventConfig,
    context
  })

  return next()
}

/**
 * Guard for validating .accept action.
 * accept is called by system user when response could not be returned immediately.
 *
 * Accept should only be called by system user type, and limited in use.
 */
export const validateAcceptAction: MiddlewareFunction<
  TrpcContext,
  OpenApiMeta,
  unknown,
  unknown,
  ActionInputWithType
> = async ({ input, next }) => {
  const event = await getEventById(input.eventId)
  const eventConfig = await getEventConfigurationForRecord({
    event: event
  })

  validateActionPayloadStructure({
    input,
    eventConfig
  })

  throwWhenUnexpectedDeclaration(input)

  return next()
}

// When performing actions via REST API, we need to ensure that a valid 'createdAtLocation' is provided in the payload.
// For normal users, the createdAtLocation is resolved on the backend from the user's primaryOfficeId.
// eslint-disable-next-line no-restricted-syntax
const requireCreatedAtLocationForSystemUser = async <
  T extends { createdAtLocation?: UUID | null | undefined }
>({
  input,
  next,
  ctx
}: {
  input: T
  next: () => Promise<MiddlewareResult<TrpcContext>>
  ctx: TrpcContext
}) => {
  const { user } = ctx

  if (user.type !== 'system') {
    if (input.createdAtLocation) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'createdAtLocation is not allowed for non-system users'
      })
    }

    return next()
  }

  if (!input.createdAtLocation) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'createdAtLocation is required and must be a valid location id'
    })
  }

  const isLocationId = await locationExists(input.createdAtLocation)

  if (!isLocationId) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'createdAtLocation must be a valid location id'
    })
  }

  return next()
}

export const requireLocationForSystemUserEventCreate: MiddlewareFunction<
  TrpcContext,
  OpenApiMeta,
  TrpcContext,
  TrpcContext,
  EventInput
> = requireCreatedAtLocationForSystemUser

export const requireLocationForSystemUserAction: MiddlewareFunction<
  TrpcContext,
  OpenApiMeta,
  TrpcContext,
  TrpcContext,
  ActionInputWithType
> = requireCreatedAtLocationForSystemUser
