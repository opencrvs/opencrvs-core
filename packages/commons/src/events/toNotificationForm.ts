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
import { FieldType } from './FieldType'
import { FieldConfig, FieldConfigInput } from './FieldConfig'
import { DeclarationFormConfig, DeclarationFormConfigInput } from './FormConfig'
import { DeclarationReviewConfig } from './ActionConfig'

type DeclarationReviewConfigInput = z.input<typeof DeclarationReviewConfig>
type DeclarationReviewConfigOutput = z.infer<typeof DeclarationReviewConfig>

/** A NAME field, before or after the config is parsed. */
type NameFieldConfig = Extract<
  FieldConfig | FieldConfigInput,
  { type: typeof FieldType.NAME }
>

/**
 * Name parts of a NAME field without `configuration.name`. Parsing the config makes these parts required.
 */
const DEFAULT_NAME_PARTS = { firstname: {}, surname: {} }

/**
 * Makes a NAME field and each of its name parts optional.
 * The `required` of a name part has priority over the `required` of the field.
 */
function toOptionalNameField(field: NameFieldConfig): NameFieldConfig {
  const nameParts = field.configuration?.name ?? DEFAULT_NAME_PARTS

  return {
    ...field,
    required: false,
    configuration: {
      ...field.configuration,
      name: Object.fromEntries(
        Object.entries(nameParts)
          .filter(([, part]) => part !== undefined)
          .map(([id, part]) => [id, { ...part, required: false }])
      )
    }
  }
}

/**
 * Makes a field (and the fields of a field group) optional, and keeps its validations.
 * Core does not run the validations of an empty optional field.
 * Validations that can reject an incomplete value are removed:
 * - Core runs the validations of a field group also when the group is empty.
 * - An address is never empty, because it always has a country and an address type.
 *   Address validations, such as `isValidAdministrativeLeafLevel()`, require a complete address.
 */
function toOptionalField<F extends FieldConfig | FieldConfigInput>(
  field: F
): F {
  if (field.type === FieldType.ADDRESS) {
    const { validation: _validation, ...address } = field

    return { ...address, required: false } as F
  }

  if (field.type === FieldType.FIELD_GROUP && 'fields' in field) {
    const { validation: _validation, ...group } = field

    return {
      ...group,
      required: false,
      fields: (group.fields as F[]).map(toOptionalField)
    } as F
  }

  if (field.type === FieldType.NAME) {
    return toOptionalNameField(field) as F
  }

  return { ...field, required: false } as F
}

/**
 * NOTIFY submits incomplete records, and its notification form is validated like any form.
 *
 * @returns a copy of the declaration form with every field optional, to use as the NOTIFY `notificationForm`. Values that are given must pass the field validations.
 */
export function toNotificationForm<
  F extends DeclarationFormConfig | DeclarationFormConfigInput
>(declaration: F): F {
  return {
    ...declaration,
    pages: declaration.pages.map((page) => ({
      ...page,
      fields: (page.fields as Array<FieldConfig | FieldConfigInput>).map(
        toOptionalField
      )
    }))
  } as F
}

/**
 * @returns a copy of the DECLARE review with every field optional, to use as the NOTIFY `review`. Values that are given must pass the field validations.
 */
export function toNotificationReview<
  R extends DeclarationReviewConfigOutput | DeclarationReviewConfigInput
>(review: R): R {
  return {
    ...review,
    fields: (review.fields as Array<FieldConfig | FieldConfigInput>).map(
      toOptionalField
    )
  } as R
}
