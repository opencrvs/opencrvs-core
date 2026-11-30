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
import { ActionUpdate, EventState, FormValues } from '@opencrvs/commons/client'

/** The values that the conditionals of a form read, but that the form does not edit. */
export interface FormContextValues {
  /** The declaration that the form annotates, or `null` when the form edits a declaration. */
  annotates: ActionUpdate | null
  /**
  /** Used only by recursive forms. e.g. allows Address to refer to the address type. The field sets them for its inner form. Leave them out for a top-level form. */
  siblingValues?: ActionUpdate
}

/**
 * Returns the `$form` that the conditionals of a form read.
 *
 * @param values the values that the form edits.
 * @param annotates see `FormContextValues`.
 * @param siblingValues see `FormContextValues`.
 */
export function formForConditionals(
  values: ActionUpdate,
  annotates: FormContextValues['annotates'],
  siblingValues: FormContextValues['siblingValues'] = {}
): FormValues {
  const editedPart = { ...siblingValues, ...values }

  return annotates
    ? { declaration: annotates, annotation: editedPart }
    : { declaration: editedPart }
}

/** Merges the declaration and the annotation, as `$form` does. The annotation values win. */
export function mergeFormValues(form: FormValues): EventState {
  return { ...form.declaration, ...form.annotation } as EventState
}
