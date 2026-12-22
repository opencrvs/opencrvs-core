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
import { MessageDescriptor } from 'react-intl'
import {
  FormConditionalContext,
  FieldConfig,
  EventState,
  isPageVisible,
  FormConfig,
  runStructuralValidations,
  runFieldValidations,
  omitHiddenFields,
  omitHiddenPaginatedFields,
  FormState,
  flattenFormState,
  IndexMap
} from '@opencrvs/commons/client'
import { FormContextValues, formForConditionals } from './formValues'

interface ErrorMessage {
  message: MessageDescriptor
}

export type IntlErrors = IndexMap<FormState<ErrorMessage[]>>

/** Returns the declaration without the values of hidden fields. */
export function omitHiddenFieldsFromDeclaration(
  fields: FieldConfig[],
  declaration: EventState,
  conditionalContext: FormConditionalContext
): EventState {
  const form = omitHiddenFields(fields, { declaration }, conditionalContext)
  // omitHiddenFields only removes values, so the values keep their type
  return form.declaration as EventState
}

/** Returns the declaration without the values of hidden pages and hidden fields. */
export function omitHiddenPaginatedFieldsFromDeclaration(
  formConfig: FormConfig,
  declaration: EventState,
  conditionalContext: FormConditionalContext
): EventState {
  const form = omitHiddenPaginatedFields(
    formConfig,
    { declaration },
    conditionalContext
  )
  // omitHiddenPaginatedFields only removes values, so the values keep their type
  return form.declaration as EventState
}

/**
 * @param values the values that the form edits.
 * @param annotates see `formForConditionals`.
 * @param siblingValues see `formForConditionals`.
 */
export function getValidationErrorsForForm(
  fields: FieldConfig[],
  values: EventState,
  annotates: FormContextValues['annotates'],
  conditionalContext: FormConditionalContext,
  siblingValues: FormContextValues['siblingValues']
) {
  const form = formForConditionals(values, annotates, siblingValues)

  return fields.reduce((errorsForAllFields: IntlErrors, field) => {
    if (flattenFormState(errorsForAllFields[field.id] ?? []).length > 0) {
      return errorsForAllFields
    }

    return {
      ...errorsForAllFields,
      [field.id]: runFieldValidations({
        field,
        value: values[field.id],
        form,
        context: conditionalContext
      })
    }
  }, {})
}

export function getStructuralValidationErrorsForForm(
  fields: FieldConfig[],
  values: EventState,
  conditionalContext: FormConditionalContext
) {
  return fields.reduce((errorsForAllFields: IntlErrors, field) => {
    if (flattenFormState(errorsForAllFields[field.id] ?? []).length > 0) {
      return errorsForAllFields
    }

    return {
      ...errorsForAllFields,
      [field.id]: runStructuralValidations({
        field,
        form: { declaration: values },
        context: conditionalContext
      })
    }
  }, {})
}

export function validationErrorsInActionFormExist({
  formConfig,
  form,
  annotates = null,
  conditionalContext,
  annotation,
  reviewFields = []
}: {
  formConfig: FormConfig
  form: EventState
  /** The declaration that `form` annotates. Leave it out when `form` is a declaration. */
  annotates?: EventState | null
  conditionalContext: FormConditionalContext
  annotation?: EventState
  reviewFields?: FieldConfig[]
}): boolean {
  const formValues = formForConditionals(form, annotates, null)

  // We don't want to validate hidden fields
  const visibleFormValues = omitHiddenPaginatedFields(
    formConfig,
    formValues,
    conditionalContext
  )
  // The function only removes values, so the values keep the type of `form`.
  const formWithoutHiddenFields = ((annotates
    ? visibleFormValues.annotation
    : visibleFormValues.declaration) ?? {}) as EventState

  // The function only removes values, so the values keep the type of `annotation`.
  const visibleAnnotationFields = (omitHiddenFields(
    reviewFields,
    { declaration: formWithoutHiddenFields, annotation: annotation ?? {} },
    conditionalContext
  ).annotation ?? {}) as EventState

  const hasValidationErrors = formConfig.pages
    .filter((page) => isPageVisible(page, formValues, conditionalContext))
    .some((page) => {
      const formErrors = getValidationErrorsForForm(
        page.fields,
        formWithoutHiddenFields,
        annotates,
        conditionalContext,
        null
      )

      return Object.values(formErrors).some(
        (fieldErrors) => flattenFormState(fieldErrors ?? []).length > 0
      )
    })

  const hasAnnotationValidationErrors = Object.values(
    getValidationErrorsForForm(
      reviewFields,
      { ...formWithoutHiddenFields, ...visibleAnnotationFields },
      null,
      conditionalContext,
      null
    )
  ).some((fieldErrors) => flattenFormState(fieldErrors ?? []).length > 0)

  return hasValidationErrors || hasAnnotationValidationErrors
}
