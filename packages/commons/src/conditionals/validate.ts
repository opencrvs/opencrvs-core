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

import Ajv from 'ajv/dist/2019'
import addFormats from 'ajv-formats'
import * as z from 'zod/v4'
import { $ZodIssue } from 'zod/v4/core'
import { formatISO, isAfter, isBefore, parseISO } from 'date-fns'

import {
  ActionDateReference,
  ConditionalParameters,
  isActionDateReference,
  JSONSchema
} from './conditionals'
import {
  ActionStatus,
  ActionUpdate,
  EventState
} from '../events/ActionDocument'
import { ConditionalType, FieldConditional } from '../events/Conditional'
import { FieldConfig } from '../events/FieldConfig'
import {
  mapFieldTypeToZod,
  isFieldGroupFieldType
} from '../events/FieldTypeMapping'
import {
  PlainDate,
  FieldUpdateValue,
  FieldValue,
  AgeValue
} from '../events/FieldValue'
import { TranslationConfig } from '../events/TranslationConfig'
import { EncodedScope, ITokenPayload, TokenUserType } from '../authentication'
import { UUID } from '../uuid'
import {
  ageToDate,
  buildFormState,
  flattenFormState,
  FormState
} from '../events/utils'
import { ActionConfig } from '../events/ActionConfig'
import { ActionType } from '../events/ActionType'
import { EventConfig } from '../events/EventConfig'
import { EventDocument } from '../events/EventDocument'
import { EventIndex } from '../events/EventIndex'
import { Location } from '../events/locations'
import { SystemVariables } from '../events/TemplateConfig'
import { getCurrentEventState } from '../events/state'

const ajv = new Ajv({
  $data: true,
  allowUnionTypes: true,
  strict: false // Allow minContains and other newer features
})

const DataContext = z.object({
  rootData: z.object({
    $leafAdminStructureLocationIds: z.array(z.object({ id: UUID }))
  })
})

type DataContext = z.infer<typeof DataContext>

function resolveDataPath(
  rootData: Record<string, unknown>,
  dataPath: string,
  instancePath: string
): unknown {
  const pathParts = dataPath.split('/')

  // First part is the depth level (how many levels up to traverse)
  const levels = parseInt(pathParts[0], 10)
  const referencePath = pathParts.slice(1)

  // Parse instancePath to get current location
  // instancePath looks like: "/$form/mother.dob"
  const instanceParts = instancePath.split('/').filter(Boolean) // Remove empty strings

  // Traverse up by `levels` from current location
  const traversedParts = instanceParts.slice(0, -levels)

  // Start from rootData and navigate to the traversed location
  let current: unknown | Record<string, unknown> = rootData
  for (const part of traversedParts) {
    if (current === null || current === undefined) {
      return undefined
    }
    current = (current as Record<string, unknown>)[part]
  }

  // Now navigate using the reference path from that location
  for (const part of referencePath) {
    if (current === null || current === undefined) {
      return undefined
    }
    current = (current as Record<string, unknown>)[part]
  }

  return current
}

function resolveActionDate(
  event: EventDocument | undefined,
  { match, occurrence }: ActionDateReference['$action']
): string | undefined {
  const actions = event?.actions ?? []
  const dates = actions
    .filter(({ status }) => status === ActionStatus.Accepted)
    .filter((action) =>
      match.some(
        ({ type, customActionType }) =>
          action.type === type &&
          (!customActionType ||
            ('customActionType' in action &&
              action.customActionType === customActionType))
      )
    )
    // An async accept is a second row with the time of the accept. Use the
    // time of the original request, as getActionUpdateMetadata does.
    .map(
      (action) =>
        (action.originalActionId &&
          actions.find(({ id }) => id === action.originalActionId)
            ?.createdAt) ||
        action.createdAt
    )
    .sort()

  const date = occurrence === 'first' ? dates[0] : dates[dates.length - 1]

  return date && formatISO(parseISO(date), { representation: 'date' })
}

/** Returns today's date as a {@link PlainDate} (YYYY-MM-DD), device-local. */
export function todayISO(): PlainDate {
  return formatISO(new Date(), { representation: 'date' }) as PlainDate
}

/**
 * Context passed to every serialised client-side function ({@link runClientFunction}).
 *
 * `$user` (full {@link ITokenPayload}, validator paths) and `user` (a
 * {@link SystemVariables} subset for template substitution, default-value
 * path) are distinct sources, not duplicates.
 */
export type ClientFunctionContext = {
  $form: EventState | ActionUpdate
  $now: string
  $online: boolean
  $user?: UserValidatorContext
  $event?: EventDocument
  $leafAdminStructureLocationIds: Array<{ id: UUID }>
  user?: SystemVariables['user']
  $window?: SystemVariables['$window']
  locations?: Location[]
  adminLevelIds?: string[]
  $flags?: string[]
  $status?: string
}

// `data` is `FieldValue | undefined` because validators receive the field
// value being validated, while default-value evaluators receive `undefined`.
type CompiledClientFunction = (
  data: FieldValue | undefined,
  context: ClientFunctionContext
) => unknown

const compiledFunctionCache = new Map<string, CompiledClientFunction>()

/**
 * Client functions (customClientValidator, customClientEvaluation, evaluate)
 * are code from the country configuration. Only the browser runs them.
 * Services, such as the events service, never run them.
 */
function canRunClientFunctions() {
  return typeof window !== 'undefined'
}

/**
 * Deserialises a serialised function string (produced by `.toString()`) into a callable.
 * Results are cached by code string so each unique function body is compiled at most once.
 * Runs in a clean scope — no access to outer closures or external imports.
 * Throws outside the browser, so that a service can never run country configuration code.
 */
export function compileClientFunction(code: string): CompiledClientFunction {
  if (!canRunClientFunctions()) {
    throw new Error('Client functions run only in the browser')
  }
  let fn = compiledFunctionCache.get(code)
  if (!fn) {
    fn = new Function(`return (${code})`)() as CompiledClientFunction
    compiledFunctionCache.set(code, fn)
  }
  return fn
}

// https://ajv.js.org/packages/ajv-formats.html
addFormats(ajv)

// `$now` / `$online` are sampled fresh on each call — callers that care
// about a stable timestamp/online flag should snapshot it themselves.
export function buildClientFunctionContext(input: {
  form: EventState | ActionUpdate
  validatorContext?: ValidatorContext
  systemVariables?: SystemVariables
  /**
   * In real use cases, there can be hundreds of thousands of locations.
   * Make sure that the context contains only the locations that are needed for validation.
   * E.g. if the user is a leaf admin, only the leaf locations under their admin structure are needed.
   * Loading few megabytes of locations to memory just for validation is not efficient and will choke the application.
   */
  locations?: Location[]
  adminLevelIds?: string[]
}): ClientFunctionContext {
  return {
    $form: input.form,
    $flags: input.validatorContext?.event?.state.flags ?? [],
    $now: todayISO(),
    // eslint-disable-next-line @typescript-eslint/no-use-before-define
    $online: isOnline(),
    $user: input.validatorContext?.user,
    $event: input.validatorContext?.event?.document,
    $leafAdminStructureLocationIds:
      input.validatorContext?.leafAdminStructureLocationIds ?? [],
    user: input.systemVariables?.user,
    $window: input.systemVariables?.$window,
    locations: input.locations,
    adminLevelIds: input.adminLevelIds
  }
}

export function runClientFunction(
  code: string,
  data: FieldValue | undefined,
  context: ClientFunctionContext
): unknown {
  return compileClientFunction(code)(data, context)
}

/*
 * Custom keyword validator for date strings so the dates could be validated dynamically
 * For example, a validation could be "birth date needs to have happend 30 days before today"
 * or "death date needs to be after birth date + 30 days"
 *
 * Example schema:
 * {
 *   "type": "object",
 *   "properties": {
 *     "birthDate": {
 *       "type": "string",
 *       "daysFromDate": {
 *         "days": 30,
 *         "clause": "before",
 *         "referenceDate": { "$data": "1/child.dob" } // optional, defaults to $now
 *       }
 *    }
 * }
 *
 * The reference date can also be the date of an action on the event, resolved
 * against $event. Until such an action exists, it defaults to $now:
 *   "referenceDate": { "$action": { "match": [{ "type": "DECLARE" }], "occurrence": "first" } }
 */
ajv.addKeyword({
  keyword: 'daysFromDate',
  type: 'string',
  schemaType: 'object',
  $data: true,
  errors: true,
  validate(
    schema: {
      days: number
      clause: 'after' | 'before'
      referenceDate?: string | { $data: string } | ActionDateReference
    },
    data: string,
    _: unknown,
    dataContext?: { rootData: unknown; instancePath: string }
  ) {
    if (
      !(
        dataContext &&
        dataContext.rootData &&
        typeof dataContext.rootData === 'object' &&
        '$now' in dataContext.rootData &&
        typeof dataContext.rootData.$now === 'string'
      )
    ) {
      throw new Error('Validation context must contain $now')
    }

    const { days, clause } = schema
    if (typeof data !== 'string') {
      return false
    }

    const date = new Date(data)
    if (isNaN(date.getTime())) {
      return false
    }

    let referenceDate = schema.referenceDate

    if (isActionDateReference(referenceDate)) {
      const rootData = dataContext.rootData as { $event?: EventDocument }
      referenceDate = resolveActionDate(rootData.$event, referenceDate.$action)
    }

    if (
      referenceDate &&
      typeof referenceDate === 'object' &&
      '$data' in referenceDate
    ) {
      /**
       * For some reason AJV does not resolve $data references automatically inside custom keywords
       * So we have to do it manually here
       */
      referenceDate = resolveDataPath(
        dataContext.rootData,
        referenceDate.$data,
        dataContext.instancePath
      ) as string
    }

    if (!referenceDate) {
      referenceDate = dataContext.rootData.$now
    }

    const baseDate = new Date(referenceDate)

    if (isNaN(baseDate.getTime())) {
      return false
    }

    const offsetDate = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000)

    return clause === 'after'
      ? isAfter(date, offsetDate)
      : isBefore(date, offsetDate)
  }
})

ajv.addKeyword({
  keyword: 'isLeafLevelLocation',
  type: 'string',
  schemaType: 'boolean',
  $data: true,
  errors: true,
  // @ts-ignore -- Force type. We will move this away from AJV next. Parsing the array will take seconds and is only called by core.
  validate(_schema: {}, data: string, _: unknown, dataContext?: DataContext) {
    const locationIdInput = data
    const locations = dataContext?.rootData.$leafAdminStructureLocationIds ?? []

    return locations.some((location) => location.id === locationIdInput)
  }
})

let schemasCompiled = false

/**
 * Precompiles action conditional schemas from the event configurations to improve performance of condition validation later on.
 * Best called once on application startup before any condition validation is done.
 */
export function precompileActionSchemas(eventConfigurations: EventConfig[]) {
  if (schemasCompiled) {
    return
  }

  schemasCompiled = true

  for (const config of eventConfigurations) {
    for (const action of config.actions) {
      if (action.conditionals) {
        for (const conditional of action.conditionals) {
          const schema = conditional.conditional
          if (schema.$id && !ajv.getSchema(schema.$id)) {
            ajv.compile(schema)
          }
        }
      }
    }
  }
}

function isAgeValue(value: unknown): value is AgeValue {
  return (
    typeof value === 'object' &&
    value !== null &&
    'age' in value &&
    typeof value.age === 'number'
  )
}

function mergeWithBaseFormState(
  values: EventState | ActionUpdate,
  context: ValidatorContext
) {
  return { ...context.baseFormState, ...values }
}

ajv.addKeyword({
  keyword: 'customClientValidator',
  schemaType: 'object',
  errors: true,
  // @ts-expect-error -- AJV's public types don't expose `rootData`. All
  // `validate()` callers build root data via `buildClientFunctionContext`,
  // so the cast holds.
  validate(
    schema: { code: string },
    data: FieldValue,
    _: unknown,
    dataContext?: { rootData: ClientFunctionContext; instancePath: string }
  ) {
    // The validator runs only in the browser. On the server, the check counts
    // as passed. A check that the server must enforce belongs in the country
    // configuration, for example in an action confirmation endpoint.
    if (!canRunClientFunctions()) {
      return true
    }
    // External references (lodash etc.) are intentionally unavailable — validators must be
    // self-contained so they survive serialisation into JSONSchema and transmission to core.
    return Boolean(
      runClientFunction(
        schema.code,
        data,
        dataContext?.rootData ?? buildClientFunctionContext({ form: {} })
      )
    )
  }
})

export function validate(schema: JSONSchema, data: ConditionalParameters) {
  const validator = ajv.getSchema(schema.$id) || ajv.compile(schema)

  if ('$form' in data) {
    const entries = Object.entries(data.$form).map(([key, value]) => {
      // This was previously checked with AgeValue.safeParse(), but due to performance issues we need to check "manually".
      if (!isAgeValue(value)) {
        return [key, value]
      }

      const age = value.age
      const maybeAsOfDate = PlainDate.safeParse(data.$form[value.asOfDateRef])

      return [
        key,
        {
          age,
          dob: ageToDate(
            age,
            maybeAsOfDate.success
              ? maybeAsOfDate.data
              : PlainDate.parse(data.$now)
          )
        }
      ]
    })

    data.$form = Object.fromEntries(entries)
  }

  const result = validator(data) as boolean
  return result
}

/*
 * This is for validating arbitrary JSON data against a JSON schema outside of the context of a form.
 * It is used for instance when an input component wants to validate something internally as per user
 * configured rules (e.g. Search field).
 */
export function validateValue(schema: JSONSchema, data: unknown) {
  const validator = ajv.getSchema(schema.$id) || ajv.compile(schema)
  const result = validator(data) as boolean
  return result
}

export function isOnline() {
  if (typeof window !== 'undefined' && typeof navigator !== 'undefined') {
    return navigator.onLine
  }
  // Server-side: assume always online
  return true
}

export function isConditionMet(
  conditional: JSONSchema,
  values: EventState | ActionUpdate,
  context: ValidatorContext
) {
  return validate(
    conditional,
    buildClientFunctionContext({
      form: mergeWithBaseFormState(values, context),
      validatorContext: context
    })
  )
}

function getConditionalActionsForField(
  field: FieldConfig,
  values: ConditionalParameters
) {
  if (!field.conditionals) {
    return []
  }

  return field.conditionals
    .filter((conditional) => validate(conditional.conditional, values))
    .map((conditional) => conditional.type)
}

export function areConditionsMet(
  conditions: FieldConditional[],
  values: Record<string, FieldValue>,
  context: ValidatorContext,
  event: EventIndex
) {
  // Overrides `$flags`/`$status` with the real event data (same as `isActionConditionMet`)
  // so `flag(...)`/`status(...)` conditionals work for data-display fields, e.g. in EventSummary.
  const clientFunctionContext = {
    ...buildClientFunctionContext({
      form: mergeWithBaseFormState(values, context),
      validatorContext: context
    }),
    $flags: event.flags,
    $status: event.status
  }

  return conditions.every((condition) =>
    validate(condition.conditional, clientFunctionContext)
  )
}

/**
 * Given a field's `secured` property (a boolean, or a JSONSchema conditional
 * evaluated against the event, e.g. `flag('sealed')`), returns whether the
 * field is currently secured for the given event.
 */
export function isFieldSecured(
  field: Pick<FieldConfig, 'secured'>,
  event: EventIndex,
  context: ValidatorContext
): boolean {
  if (typeof field.secured !== 'object' || field.secured === null) {
    return Boolean(field.secured)
  }

  const clientFunctionContext = {
    ...buildClientFunctionContext({
      form: mergeWithBaseFormState(event.declaration, context),
      validatorContext: context
    }),
    $flags: event.flags,
    $status: event.status
  }

  return validate(field.secured as JSONSchema, clientFunctionContext)
}

export type EventValidatorContext = {
  document: EventDocument
  state: EventIndex
}

export function getEventValidatorContext(
  document: EventDocument,
  config: EventConfig
): EventValidatorContext {
  return { document, state: getCurrentEventState(document, config) }
}

export type UserValidatorContext = {
  // In system-wide context internal service tokens do not have UUID.
  sub: string
  scope: EncodedScope[]
  role?: string
  userType: TokenUserType
}
/** deprecated */
export type ValidatorContext = {
  user?: UserValidatorContext
  leafAdminStructureLocationIds?: Array<{ id: UUID }>
  baseFormState?: EventState
  event?: EventValidatorContext
}

export type StrictValidatorContext = {
  user: UserValidatorContext
  leafAdminStructureLocationIds: Array<{ id: UUID }>
  baseFormState?: EventState
  event: EventValidatorContext
}

function isFieldConditionMet(
  field: FieldConfig,
  form: ActionUpdate | EventState,
  conditionalType: ConditionalType,
  context: ValidatorContext
) {
  const hasRule = (field.conditionals ?? []).some(
    (conditional) => conditional.type === conditionalType
  )

  if (!hasRule) {
    return true
  }

  const validConditionals = getConditionalActionsForField(
    field,
    buildClientFunctionContext({
      form: mergeWithBaseFormState(form, context),
      validatorContext: context
    })
  )

  return validConditionals.includes(conditionalType)
}

export function isFieldVisible(
  field: FieldConfig,
  form: Partial<ActionUpdate | EventState>,
  context: ValidatorContext
) {
  return isFieldConditionMet(field, form, ConditionalType.SHOW, context)
}

function isFieldEmptyAndNotRequired(field: FieldConfig, form: ActionUpdate) {
  const fieldValue = form[field.id]
  return (
    !field.required &&
    (fieldValue === undefined ||
      fieldValue === null ||
      fieldValue === '' ||
      (fieldValue &&
        typeof fieldValue === 'object' &&
        Object.values(fieldValue).every((v) => v === undefined || v === '')))
  )
}

export function isFieldEnabled(
  field: FieldConfig,
  form: ActionUpdate | EventState,
  context: ValidatorContext
) {
  return isFieldConditionMet(field, form, ConditionalType.ENABLE, context)
}

// Fields are displayed on review if both the 'ConditionalType.SHOW' and 'ConditionalType.DISPLAY_ON_REVIEW' conditions are met
export function isFieldDisplayedOnReview(
  field: FieldConfig,
  form: ActionUpdate | EventState,
  context: ValidatorContext
) {
  return (
    isFieldVisible(field, form, context) &&
    isFieldConditionMet(field, form, ConditionalType.DISPLAY_ON_REVIEW, context)
  )
}

function isActionConditionMet(
  actionConfig: ActionConfig,
  event: EventIndex,
  context: ValidatorContext,
  conditionalType: ConditionalType
) {
  if (!actionConfig.conditionals) {
    return true
  }

  const rule = actionConfig.conditionals.find(
    (conditional) => conditional.type === conditionalType
  )

  if (!rule) {
    return true
  }

  return validate(rule.conditional, {
    ...buildClientFunctionContext({
      form: mergeWithBaseFormState(event.declaration, context),
      validatorContext: context
    }),
    $flags: event.flags,
    $status: event.status
  })
}

export function isActionEnabled(
  actionConfig: ActionConfig,
  event: EventIndex,
  context: ValidatorContext
) {
  return isActionConditionMet(
    actionConfig,
    event,
    context,
    ConditionalType.ENABLE
  )
}

export function isActionVisible(
  actionConfig: ActionConfig,
  event: EventIndex,
  context: ValidatorContext
) {
  return isActionConditionMet(
    actionConfig,
    event,
    context,
    ConditionalType.SHOW
  )
}

export function isActionAvailable(
  actionConfig: ActionConfig,
  event: EventIndex,
  context: ValidatorContext
) {
  return (
    isActionVisible(actionConfig, event, context) &&
    isActionEnabled(actionConfig, event, context)
  )
}

export const errorMessages = {
  hiddenField: {
    id: 'error.hidden',
    defaultMessage: 'Hidden or disabled field should not receive a value',
    description:
      'Error message when field is hidden or disabled, but a value was received'
  },
  invalidDate: {
    defaultMessage: 'Invalid date field',
    description: 'Error message when date field is invalid',
    id: 'error.invalidDate'
  },
  invalidEmail: {
    defaultMessage: 'Invalid email address',
    description: 'Error message when email address is invalid',
    id: 'error.invalidEmail'
  },
  requiredField: {
    defaultMessage: 'Required',
    description: 'Error message when required field is missing',
    id: 'error.required'
  },
  invalidInput: {
    defaultMessage: 'Invalid input',
    description: 'Error message when generic field is invalid',
    id: 'error.invalid'
  },
  unexpectedField: {
    defaultMessage: 'Unexpected field',
    description: 'Error message when field is not expected',
    id: 'error.unexpectedField'
  },
  correctionNotAllowed: {
    defaultMessage: 'Correction not allowed for field',
    description: 'Error message when correction is not allowed for field',
    id: 'error.correctionNotAllowed'
  }
}

function createIntlError(message: TranslationConfig) {
  return {
    message: {
      message
    }
  }
}

/**
 * Form error message definitions for Zod validation errors.
 * Overrides zod internal type error messages (string) to match the OpenCRVS error messages (TranslationConfig).
 */
// In modern Zod, the `issue` parameter is always `z.ZodIssue`.
function zodToIntlErrorMap(
  issue: $ZodIssue,
  value: unknown,
  field: FieldConfig
) {
  const requiredMessage: TranslationConfig =
    field.required && typeof field.required === 'object'
      ? field.required.message
      : errorMessages.requiredField

  switch (issue.code) {
    case 'too_small': {
      if (issue.message === undefined) {
        return createIntlError(requiredMessage)
      }

      break
    }

    case 'invalid_type': {
      if (
        issue.hasOwnProperty('input') &&
        (issue.input === undefined || issue.input === null)
      ) {
        return createIntlError(requiredMessage)
      }
      return createIntlError(errorMessages.invalidInput)
    }

    case 'invalid_union': {
      for (const unionError of issue.errors) {
        for (const e of unionError) {
          const intlErr = zodToIntlErrorMap(e, value, field)
          if (intlErr.message.message.id !== 'error.required') {
            return createIntlError(errorMessages.invalidInput)
          }
        }
      }
      return createIntlError(requiredMessage)
    }
    case 'invalid_format':
      if (value === '') {
        return createIntlError(requiredMessage)
      }
      if (issue.format === 'date-time' || issue.format === 'date') {
        return createIntlError(errorMessages.invalidDate)
      }
      if (issue.format === 'email') {
        return createIntlError(errorMessages.invalidEmail)
      }
      return createIntlError(errorMessages.invalidInput)
    case 'custom':
    case 'unrecognized_keys':
    case 'invalid_value':
    case 'invalid_key':
    case 'too_big':
    case 'not_multiple_of':
    case 'invalid_element':
      return createIntlError(errorMessages.invalidInput)
  }

  return createIntlError(errorMessages.invalidInput)
}

/**
 * Custom error map for Zod to override the default error messages in intl-formik format.
 */
export type CustomZodToIntlErrorMap = {
  /** Zod by default expects { message: string } */
  message: {
    /** Override it to match current intl-formik model */
    message: TranslationConfig
  }
}

/**
 * Each field can have custom validations defined in the field configuration.
 * It is separate from standard field type validations. e.g. "is this a valid date" vs "is this date in the future"
 * @see validateFieldInput
 * @returns list of error messages for the field
 *
 */
function runCustomFieldValidations({
  field,
  conditionalParameters
}: {
  field: FieldConfig
  conditionalParameters: ConditionalParameters
}) {
  return (field.validation ?? [])
    .filter((validation) => {
      return !validate(validation.validator, conditionalParameters)
    })
    .map((validation) => ({ message: validation.message }))
}

/**
 * Validates primitive fields defined by the FieldConfig type.
 * e.g. email is proper format, date is a valid date, etc.
 * for custom validations @see runCustomFieldValidations
 */
export function validateFieldInput({
  field,
  value,
  actionType
}: {
  field: FieldConfig
  value: FieldUpdateValue
  actionType?: ActionType
}) {
  const zodType = mapFieldTypeToZod(field, actionType)

  const rawError = zodType.safeParse(value, {
    // @ts-expect-error
    error: (issue) => zodToIntlErrorMap(issue, value, field)
  })

  // We have overridden the standard error messages
  return (rawError.error?.issues.map((issue: $ZodIssue) => issue.message) ??
    []) as unknown as {
    message: TranslationConfig
  }[]
}

export function runStructuralValidations({
  field,
  values,
  context,
  actionType
}: {
  field: FieldConfig
  values: ActionUpdate
  context: ValidatorContext
  actionType?: ActionType
}) {
  if (
    !isFieldVisible(field, values, context) ||
    isFieldEmptyAndNotRequired(field, values)
  ) {
    return []
  }

  const fieldValidationResult = validateFieldInput({
    field,
    value: values[field.id],
    actionType
  })

  return fieldValidationResult
}

export function runFieldValidations({
  field: config,
  form,
  value,
  context
}: {
  field: FieldConfig
  value: FieldUpdateValue
  form: ActionUpdate
  context: ValidatorContext
}): FormState<Array<{ message: TranslationConfig }>> {
  const field = { config, value }
  if (!isFieldVisible(field.config, form, context)) {
    return []
  }
  /**
   * Built via the shared helper so every site that compiles a serialised
   * client function (AJV `customClientValidator`, sync-listener evaluator,
   * default-value evaluator, HTTP field-param resolver) feeds the function
   * the same {@link ClientFunctionContext} shape.
   *
   * Note on locations: `validatorContext.leafAdminStructureLocationIds` must
   * already be narrowed (e.g. to the user's admin scope) by the caller — there
   * can be hundreds of thousands of locations in real deployments and
   * loading them all into memory chokes the app.
   */
  const conditionalParameters = buildClientFunctionContext({
    form: mergeWithBaseFormState(form, context),
    validatorContext: context
  })

  if (isFieldGroupFieldType(field)) {
    const subfieldErrors: FormState<Array<{ message: TranslationConfig }>> =
      buildFormState(field.config.fields, (subfield) =>
        runFieldValidations({
          field: subfield,
          value: field.value?.[subfield.id],
          form,
          context
        })
      )

    if (flattenFormState(subfieldErrors).length !== 0) {
      return subfieldErrors
    }

    // run group validations only when subfields do not contain any errors
    return runCustomFieldValidations({
      field: field.config,
      conditionalParameters
    })
  }

  // FIELD_GROUP does not need the "required" property
  if (isFieldEmptyAndNotRequired(field.config, form)) {
    return []
  }

  const fieldValidationResult = validateFieldInput({
    field: field.config,
    value
  })

  const customValidationResults = runCustomFieldValidations({
    field: field.config,
    conditionalParameters
  })

  // Assumes that custom validation errors are based on the field type, and extend the validation.
  return [...fieldValidationResult, ...customValidationResults]
}

/**
 * Narrows a single validator JSON schema down to the part that applies to
 * `fieldId`, or returns `null` when the schema says nothing about that field.
 */
function extractFieldSchema(
  fieldId: FieldConfig['id'],
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  jsonSchema: any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any | null {
  if (!jsonSchema.properties) {
    /*
     * `and(...)` compiles to `{ type: 'object', allOf: [...] }` with no
     * top-level `properties`. Every member of an `allOf` has to hold on its
     * own, so dropping the ones that do not mention `fieldId` leaves the
     * meaning of the rest intact.
     *
     * `or(...)` (`anyOf`) and `not(...)` are deliberately NOT narrowed:
     * `or(firstnameValid, surnameValid)` passes as a whole while firstname
     * alone fails, so narrowing it would invent an error on a valid form.
     */
    if (Array.isArray(jsonSchema.allOf)) {
      const members = jsonSchema.allOf
        .map((member: unknown) => extractFieldSchema(fieldId, member))
        .filter((member: unknown) => member !== null)
        // The plain branch below stamps an `$id` on every member, but only the
        // outermost schema is allowed to carry one.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .map(({ $id, ...member }: any) => member)

      if (members.length === 0) {
        return null
      }

      return {
        ...jsonSchema,
        /*
         * `validate()` looks schemas up from Ajv's cache by `$id`, so a
         * narrowed schema must not reuse the id its un-narrowed parent was
         * compiled under.
         */
        ...(typeof jsonSchema.$id === 'string'
          ? { $id: `${jsonSchema.$id}.${fieldId}` }
          : {}),
        allOf: members
      }
    }

    return null
  }

  const $form = jsonSchema.properties.$form

  /*
   * Not every schema with `properties` is a `$form` conditional: members of an
   * `and(...)` built from `user.hasScope(...)`, `user.isOnline()` or an
   * `$event` conditional have `properties` without a `$form` under it. Those
   * say nothing about `fieldId`.
   */
  if (!$form?.properties) {
    return null
  }

  /*
   * If you are working with nested "composite fields" like address or name,
   * It is useful to change the validation to only include the specific fields without the parent layer
   * for the full form field so
   *
   * {'some.field.id': {'properties': {a: Validator, b: Validator}}} will be transformed to
   * {a: Validator, b: Validator}
   */
  if ($form.properties?.[fieldId]?.type === 'object') {
    return {
      ...jsonSchema,
      // See the `$id` note in the `allOf` branch above: Ajv caches by `$id`,
      // so a narrowed schema must not reuse its parent's id.
      ...(typeof jsonSchema.$id === 'string'
        ? { $id: `${jsonSchema.$id}.${fieldId}` }
        : {}),
      properties: {
        $form: {
          type: 'object',
          properties: $form.properties?.[fieldId]?.properties || {},
          required: $form.properties?.[fieldId]?.required || []
        }
      }
    }
  }

  if (!$form.properties?.[fieldId]) {
    return null
  }

  return {
    ...jsonSchema,
    $id: jsonSchema.$id + '.' + fieldId,
    properties: {
      $form: {
        type: 'object',
        properties: {
          [fieldId]: $form.properties?.[fieldId]
        },
        required: $form.required?.includes(fieldId) ? [fieldId] : []
      }
    }
  }
}

export function getValidatorsForField(
  fieldId: FieldConfig['id'],
  validations: NonNullable<FieldConfig['validation']>
): NonNullable<FieldConfig['validation']> {
  return validations
    .map(({ validator, message }) => {
      const narrowed = extractFieldSchema(fieldId, validator)

      if (narrowed === null) {
        return null
      }

      return { message, validator: narrowed }
    })
    .filter((x) => x !== null) as NonNullable<FieldConfig['validation']>
}

export function areCertificateConditionsMet(
  conditions: FieldConditional[],
  values: ConditionalParameters
) {
  return conditions.every((condition) => {
    return validate(condition.conditional, values)
  })
}
