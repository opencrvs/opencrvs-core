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

import { describe, expect, test } from 'vitest'
import {
  ActionType,
  FieldConfig,
  FieldType,
  findAllFields,
  generateEmptyTestConditionalContext,
  getEventConfigOfVersion,
  isFieldVisible
} from '@opencrvs/toolkit/events'
import { birthEvent } from './index'
import { BirthVersion } from './versions'

const initialConfig = getEventConfigOfVersion(birthEvent, BirthVersion.INITIAL)
const v2Config = getEventConfigOfVersion(birthEvent, BirthVersion.V2)

function printFormFields() {
  const printAction = initialConfig.actions.find(
    (action) => action.type === ActionType.PRINT_CERTIFICATE
  )
  if (printAction?.type !== ActionType.PRINT_CERTIFICATE) {
    throw new Error('Birth has no print action')
  }
  return printAction.printForm.pages.flatMap(({ fields }) => fields)
}

describe('certificate collector of an initial-version record', () => {
  const fatherIsInformant = {
    'informant.relation': 'FATHER',
    'father.firstname': 'John',
    'father.surname': 'Doe'
  }

  test('the requester can be chosen when the father is the informant', () => {
    const requesterFields = printFormFields().filter(
      ({ id }) => id === 'collector.requesterId'
    )

    expect(
      requesterFields.some((field) =>
        isFieldVisible(
          field,
          { declaration: fatherIsInformant, annotation: {} },
          generateEmptyTestConditionalContext(initialConfig)
        )
      )
    ).toBe(true)
  })

  test('the identity check shows only fields of the initial version', () => {
    const fieldIds = new Set(findAllFields(initialConfig).map(({ id }) => id))

    const unknownFieldIds = printFormFields()
      .filter(
        (field): field is Extract<FieldConfig, { type: 'DATA' }> =>
          field.type === FieldType.DATA
      )
      .flatMap(({ configuration }) => configuration.data)
      .flatMap((entry) => ('fieldId' in entry ? [entry.fieldId] : []))
      .filter((fieldId) => !fieldIds.has(fieldId))

    expect(unknownFieldIds).toEqual([])
  })
})

test("the identity check hides the mother's date of birth when only her age is known", () => {
  const motherAgeOnly = {
    'informant.relation': 'MOTHER',
    'mother.dobUnknown': true,
    'mother.age': 30
  }

  const visibleDobFields = findAllFields(v2Config)
    .filter(({ id }) => id === 'mother.dob')
    .filter((field) =>
      isFieldVisible(
        field,
        { declaration: motherAgeOnly, annotation: {} },
        generateEmptyTestConditionalContext(v2Config)
      )
    )

  expect(visibleDobFields).toEqual([])
})
