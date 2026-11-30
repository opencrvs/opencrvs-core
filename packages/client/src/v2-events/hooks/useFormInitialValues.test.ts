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
  ConditionalType,
  EventState,
  field,
  FieldConfig,
  FieldType,
  FieldValue,
  InteractiveFieldType
} from '@opencrvs/commons/client'
import { generateTranslationConfig } from '@opencrvs/commons/client'
import { generateTestEventlessConditionalContext } from '@client/tests/conditional-context'
import { computeInitialValues } from './useFormInitialValues'

// ---------------------------------------------------------------------------
// computeInitialValues
// ---------------------------------------------------------------------------

const emptyContext = generateTestEventlessConditionalContext()
const t = generateTranslationConfig

/** Stub that returns the raw string defaultValue, or undefined. */
function stubGetDefaultValue(f: FieldConfig): FieldValue | undefined {
  if (!(`defaultValue` in f)) {
    return undefined
  }
  return typeof f.defaultValue === 'string' ? f.defaultValue : undefined
}

function run(
  fields: FieldConfig[],
  formValues: EventState = {},
  form: EventState = {}
) {
  return computeInitialValues(
    fields,
    formValues,
    null,
    { ...form, ...formValues },
    emptyContext,
    stubGetDefaultValue
  )
}

describe('computeInitialValues', () => {
  it('cumulative visibility: field B is visible because field A default is accumulated', () => {
    const fieldA: InteractiveFieldType = {
      id: 'a',
      type: FieldType.TEXT,
      required: false,
      conditionals: [],
      defaultValue: 'yes',
      label: t('a')
    }
    const fieldB: InteractiveFieldType = {
      id: 'b',
      type: FieldType.TEXT,
      required: false,
      defaultValue: 'b-default',
      conditionals: [
        { type: ConditionalType.SHOW, conditional: field('a').isEqualTo('yes') }
      ],
      label: t('b')
    }

    const result = run([fieldA, fieldB])

    expect(result['a']).toBe('yes')
    expect(result['b']).toBe('b-default')
  })

  it('formValues takes precedence over defaultValue', () => {
    const fieldA: InteractiveFieldType = {
      id: 'a',
      type: FieldType.TEXT,
      required: false,
      conditionals: [],
      defaultValue: 'default',
      label: t('a')
    }

    const result = run([fieldA], { a: 'user-value' })

    expect(result['a']).toBe('user-value')
  })

  it('sync reference resolves value from accumulated state', () => {
    const fieldA: InteractiveFieldType = {
      id: 'a',
      type: FieldType.TEXT,
      required: false,
      conditionals: [],
      defaultValue: 'synced-value',
      label: t('a')
    }
    const fieldB: InteractiveFieldType = {
      id: 'b',
      type: FieldType.TEXT,
      required: false,
      conditionals: [],
      value: field('a'),
      label: t('b')
    }

    const result = run([fieldA, fieldB])

    expect(result['b']).toBe('synced-value')
  })

  it('intra-page derived default: field B defaultValue applied using field A default resolved in same pass', () => {
    // field A gets its defaultValue first; field B is only visible once A's value
    // is in the accumulated state, and then gets its own defaultValue applied.
    // This distinguishes intra-page accumulation from cross-page (siblingValues).
    const fieldA: InteractiveFieldType = {
      id: 'a',
      type: FieldType.TEXT,
      required: false,
      conditionals: [],
      defaultValue: 'a-default',
      label: t('a')
    }
    const fieldB: InteractiveFieldType = {
      id: 'b',
      type: FieldType.TEXT,
      required: false,
      conditionals: [
        {
          type: ConditionalType.SHOW,
          conditional: field('a').isEqualTo('a-default')
        }
      ],
      defaultValue: 'b-default',
      label: t('b')
    }

    // No formValues and empty siblingValues — A and B both start unresolved.
    // B must see A's resolved default (not siblingValues) to become visible.
    const result = run([fieldA, fieldB], {}, {})

    expect(result['a']).toBe('a-default')
    expect(result['b']).toBe('b-default')
  })

  it('null form value is preserved and not overwritten by defaultValue', () => {
    const fieldA: InteractiveFieldType = {
      id: 'a',
      type: FieldType.TEXT,
      required: false,
      conditionals: [],
      defaultValue: 'should-not-be-used',
      label: t('a')
    }

    const result = run([fieldA], { a: null })

    expect(result['a']).toBeNull()
  })

  it('sync reference resolves value from siblingValues (previous page)', () => {
    // field A lives on a previous page (in siblingValues), not in the current page's fields
    const fieldB: InteractiveFieldType = {
      id: 'b',
      type: FieldType.TEXT,
      required: false,
      conditionals: [],
      value: field('a'),
      label: t('b')
    }

    const result = run([fieldB], {}, { a: 'from-previous-page' })

    expect(result['b']).toBe('from-previous-page')
  })

  it('fills in a default inside a field group without changing the given form values', () => {
    const pet: FieldConfig = {
      id: 'pet',
      type: FieldType.FIELD_GROUP,
      label: t('Pet'),
      fields: [
        {
          id: 'species',
          type: FieldType.TEXT,
          required: false,
          conditionals: [],
          defaultValue: 'dog',
          label: t('Species')
        }
      ]
    }
    const formValues = { pet: { name: 'Rex' } } as EventState

    // 1. Previously computing initial values mutated formValues.
    const result = run([pet], formValues)

    // 2. ensure the returned result gets the formValues.
    expect(result).toEqual({ pet: { name: 'Rex', species: 'dog' } })

    // 3. ensure object was not ,mutated.
    expect(formValues).toEqual({ pet: { name: 'Rex' } })
  })
})
