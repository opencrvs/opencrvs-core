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

import { FieldConfig } from '../events/FieldConfig'
import { FieldType } from '../events/FieldType'
import { FieldUpdateValue } from '../events/FieldValue'
import { TranslationConfig } from '../events/TranslationConfig'
import { ConditionalType } from '../events/Conditional'
import { ActionType } from '../events/ActionType'
import { tennisClubMembershipEvent } from '../fixtures'
import {
  eventQueryDataGenerator,
  generateEventDocument,
  generateTestValidatorContext
} from '../events/test.utils'
import {
  buildClientFunctionContext,
  compileClientFunction,
  errorMessages,
  areConditionsMet,
  isActionEnabled,
  isActionVisible,
  isFieldSecured,
  isFieldVisible,
  runFieldValidations,
  validate,
  validateFieldInput
} from './validate'
import { field } from '../events/field'
import { ActionConfig } from '../events/ActionConfig'
import { flag, not } from './conditionals'

/* eslint-disable max-lines */

/**
 * Jest runs commons tests in Node, where client functions do not run.
 * Tests that check the browser behaviour of client functions call this
 * inside their describe block.
 */
function stubBrowserWindow() {
  beforeAll(() => {
    Object.defineProperty(globalThis, 'window', {
      value: globalThis,
      configurable: true
    })
  })
  afterAll(() => {
    Reflect.deleteProperty(globalThis, 'window')
  })
}

/**
 * Goal of testing is to ensure right error messages are returned, and our custom logic holds.
 * We should be able to trust zod validation for the rest.
 */
type TestCase = {
  input: { field: FieldConfig; value: FieldUpdateValue }
  output: { message: TranslationConfig }[]
}

function getErrorIds(errors: { message: TranslationConfig }[]) {
  return errors.map((o) => o.message.id)
}

const dateFieldConfig = {
  type: FieldType.DATE,
  id: 'date',
  label: {
    defaultMessage: '',
    description: '',
    id: ''
  }
}

const dateTestCases = [
  {
    input: {
      field: dateFieldConfig,
      value: ''
    },
    output: [
      {
        message: errorMessages.requiredField
      }
    ]
  },
  {
    input: {
      field: dateFieldConfig,
      value: '2021-01-01'
    },
    output: []
  },
  {
    input: {
      field: dateFieldConfig,
      value: '--'
    },
    output: [
      {
        message: errorMessages.invalidDate
      }
    ]
  },
  {
    input: {
      field: dateFieldConfig,
      value: '22-02-02'
    },
    output: [
      {
        message: errorMessages.invalidDate
      }
    ]
  },
  {
    input: {
      field: dateFieldConfig,
      value: '2000-2-2'
    },
    output: [
      {
        message: errorMessages.invalidDate
      }
    ]
  }
] satisfies TestCase[]

describe(`validateFieldInput -- ${FieldType.DATE}`, () => {
  dateTestCases.forEach(({ input, output }) => {
    it(`With value ${JSON.stringify(input.value)} results to ${JSON.stringify(
      getErrorIds(output)
    )}`, () => {
      expect(
        validateFieldInput({ field: input.field, value: input.value })
      ).toEqual(output)
    })
  })
})

const emailFieldConfig = {
  type: FieldType.EMAIL,
  id: 'email',
  label: {
    defaultMessage: '',
    description: '',
    id: ''
  }
}

const emailTestCases = [
  {
    input: {
      field: emailFieldConfig,
      value: ''
    },
    output: [
      {
        message: errorMessages.requiredField
      }
    ]
  },
  {
    input: {
      field: emailFieldConfig,
      value: 'm@opencrvs.org'
    },
    output: []
  }
] satisfies TestCase[]

describe(`validateFieldInput -- ${FieldType.EMAIL}`, () => {
  emailTestCases.forEach(({ input, output }) => {
    it(`With value ${JSON.stringify(input.value)} results to ${JSON.stringify(
      getErrorIds(output)
    )}`, () => {
      expect(
        validateFieldInput({ field: input.field, value: input.value })
      ).toEqual(output)
    })
  })
})

describe('runFieldValidations with customClientValidator', () => {
  stubBrowserWindow()

  const errorMessage = {
    id: 'error.customValidation',
    defaultMessage: 'Custom validation failed',
    description: ''
  }

  it('passes when the custom validator returns true', () => {
    const fieldConfig: FieldConfig = {
      type: FieldType.TEXT,
      id: 'nid',
      label: { id: 'nid.label', defaultMessage: 'NID', description: '' },
      required: true,
      validation: [
        {
          validator: field('nid').customClientValidator(
            (value) => String(value).length === 6
          ),
          message: errorMessage
        }
      ]
    }

    expect(
      runFieldValidations({
        field: fieldConfig,
        value: '123456',
        form: { nid: '123456' },
        context: {}
      })
    ).toEqual([])
  })

  it('fails when the custom validator returns false', () => {
    const fieldConfig: FieldConfig = {
      type: FieldType.TEXT,
      id: 'nid',
      label: { id: 'nid.label', defaultMessage: 'NID', description: '' },
      required: true,
      validation: [
        {
          validator: field('nid').customClientValidator(
            (value) => String(value).length === 6
          ),
          message: errorMessage
        }
      ]
    }

    expect(
      runFieldValidations({
        field: fieldConfig,
        value: '12345',
        form: { nid: '12345' },
        context: {}
      })
    ).toEqual([{ message: errorMessage }])
  })

  it('can access other form fields via context to cross-validate two number fields', () => {
    // Ensures the value of itemSum equals itemA + itemB
    const sumValidator = (value: unknown, ctx: unknown) => {
      const { $form } = ctx as { $form: Record<string, unknown> }
      return Number(value) === Number($form.itemA) + Number($form.itemB)
    }

    const fieldConfig: FieldConfig = {
      type: FieldType.NUMBER,
      id: 'itemSum',
      label: { id: 'itemSum.label', defaultMessage: 'Sum', description: '' },
      required: true,
      validation: [
        {
          validator: field('itemSum').customClientValidator(sumValidator),
          message: errorMessage
        }
      ]
    }

    expect(
      runFieldValidations({
        field: fieldConfig,
        value: 10,
        form: { itemA: 3, itemB: 7, itemSum: 10 },
        context: {}
      })
    ).toEqual([])

    expect(
      runFieldValidations({
        field: fieldConfig,
        value: 8,
        form: { itemA: 3, itemB: 7, itemSum: 8 },
        context: {}
      })
    ).toEqual([{ message: errorMessage }])
  })

  it('can combine multiple custom validators on the same field', () => {
    const isPositive = (value: unknown) => Number(value) > 0
    const isEven = (value: unknown) => Number(value) % 2 === 0

    const fieldConfig: FieldConfig = {
      type: FieldType.NUMBER,
      id: 'amount',
      label: {
        id: 'amount.label',
        defaultMessage: 'Amount',
        description: ''
      },
      required: true,
      validation: [
        {
          validator: field('amount').customClientValidator(isPositive),
          message: {
            id: 'error.mustBePositive',
            defaultMessage: 'Must be positive',
            description: ''
          }
        },
        {
          validator: field('amount').customClientValidator(isEven),
          message: {
            id: 'error.mustBeEven',
            defaultMessage: 'Must be even',
            description: ''
          }
        }
      ]
    }

    // 4 is positive and even — passes both
    expect(
      runFieldValidations({
        field: fieldConfig,
        value: 4,
        form: { amount: 4 },
        context: {}
      })
    ).toEqual([])

    // -2 is not positive
    expect(
      runFieldValidations({
        field: fieldConfig,
        value: -2,
        form: { amount: -2 },
        context: {}
      })
    ).toEqual([
      {
        message: {
          id: 'error.mustBePositive',
          defaultMessage: 'Must be positive',
          description: ''
        }
      }
    ])

    // 3 is not even
    expect(
      runFieldValidations({
        field: fieldConfig,
        value: 3,
        form: { amount: 3 },
        context: {}
      })
    ).toEqual([
      {
        message: {
          id: 'error.mustBeEven',
          defaultMessage: 'Must be even',
          description: ''
        }
      }
    ])
  })
})

describe('customClientValidator on the server', () => {
  const errorMessage = {
    id: 'error.customValidation',
    defaultMessage: 'Custom validation failed',
    description: ''
  }

  const rejectingValidator = field('nid').customClientValidator(() => false)
  const throwingValidator = field('nid').customClientValidator(() => {
    throw new Error('customClientValidator ran on the server')
  })

  const nidField = (validator: typeof rejectingValidator): FieldConfig => ({
    type: FieldType.TEXT,
    id: 'nid',
    label: { id: 'nid.label', defaultMessage: 'NID', description: '' },
    required: true,
    validation: [{ validator, message: errorMessage }]
  })

  const declareAction = (
    conditionalType: typeof ConditionalType.SHOW | typeof ConditionalType.ENABLE
  ): ActionConfig => {
    const action = tennisClubMembershipEvent.actions.find(
      ({ type }) => type === ActionType.DECLARE
    )

    if (!action) {
      throw new Error('Fixture has no DECLARE action')
    }

    return {
      ...action,
      conditionals: [{ type: conditionalType, conditional: rejectingValidator }]
    } as ActionConfig
  }

  const eventIndex = eventQueryDataGenerator({
    declaration: { nid: '123456' }
  })

  it('does not run the validator in validate() and treats the check as passed', () => {
    const context = buildClientFunctionContext({ form: { nid: '123456' } })

    expect(validate(rejectingValidator, context)).toBe(true)
    expect(validate(throwingValidator, context)).toBe(true)
  })

  it('does not run the validator in runFieldValidations()', () => {
    for (const validator of [rejectingValidator, throwingValidator]) {
      expect(
        runFieldValidations({
          field: nidField(validator),
          value: '123456',
          form: { nid: '123456' },
          context: {}
        })
      ).toEqual([])
    }
  })

  it('does not run the validator in a SHOW or ENABLE action conditional', () => {
    const context = generateTestValidatorContext()

    expect(
      isActionVisible(declareAction(ConditionalType.SHOW), eventIndex, context)
    ).toBe(true)
    expect(
      isActionEnabled(
        declareAction(ConditionalType.ENABLE),
        eventIndex,
        context
      )
    ).toBe(true)
  })

  it('does not compile client functions', () => {
    expect(() => compileClientFunction('() => 1')).toThrow(
      'Client functions run only in the browser'
    )
  })

  // The server and the browser disagree about the visibility of these fields.
  // The JSDoc of customClientValidator and the CHANGELOG tell countries not to
  // use a customClientValidator in a field SHOW conditional.
  const fieldShownBy = (
    conditional: typeof rejectingValidator,
    required: boolean
  ): FieldConfig => ({
    type: FieldType.TEXT,
    id: 'comment',
    label: { id: 'comment.label', defaultMessage: 'Comment', description: '' },
    required,
    conditionals: [{ type: ConditionalType.SHOW, conditional }]
  })

  it('shows a field that a customClientValidator hides in the browser', () => {
    const requiredField = fieldShownBy(rejectingValidator, true)

    expect(isFieldVisible(requiredField, { nid: '123456' }, {})).toBe(true)
    expect(
      runFieldValidations({
        field: requiredField,
        value: undefined,
        form: { nid: '123456' },
        context: {}
      })
    ).toEqual([{ message: errorMessages.requiredField }])
  })

  it('hides a field that not(customClientValidator) shows in the browser', () => {
    expect(
      isFieldVisible(
        fieldShownBy(not(rejectingValidator), false),
        { nid: '123456' },
        {}
      )
    ).toBe(false)
  })

  describe('in the browser', () => {
    stubBrowserWindow()

    it('runs the same validators', () => {
      const context = buildClientFunctionContext({ form: { nid: '123456' } })

      expect(validate(rejectingValidator, context)).toBe(false)
      expect(() => validate(throwingValidator, context)).toThrow(
        'customClientValidator ran on the server'
      )
      expect(
        runFieldValidations({
          field: nidField(rejectingValidator),
          value: '123456',
          form: { nid: '123456' },
          context: {}
        })
      ).toEqual([{ message: errorMessage }])
      expect(
        isActionVisible(
          declareAction(ConditionalType.SHOW),
          eventIndex,
          generateTestValidatorContext()
        )
      ).toBe(false)
    })

    it('agrees with the form about fields that a customClientValidator shows', () => {
      const requiredField = fieldShownBy(rejectingValidator, true)

      expect(isFieldVisible(requiredField, { nid: '123456' }, {})).toBe(false)
      expect(
        runFieldValidations({
          field: requiredField,
          value: undefined,
          form: { nid: '123456' },
          context: {}
        })
      ).toEqual([])
      expect(
        isFieldVisible(
          fieldShownBy(not(rejectingValidator), false),
          { nid: '123456' },
          {}
        )
      ).toBe(true)
    })
  })
})

describe('areConditionsMet', () => {
  const flagConditional = {
    type: ConditionalType.SHOW,
    conditional: flag('sealed')
  }

  it('is met when the event carries the flag', () => {
    const eventIndex = eventQueryDataGenerator({ flags: ['sealed'] })

    expect(areConditionsMet([flagConditional], {}, {}, eventIndex)).toBe(true)
  })

  it('is not met when the event does not carry the flag', () => {
    const eventIndex = eventQueryDataGenerator({ flags: [] })

    expect(areConditionsMet([flagConditional], {}, {}, eventIndex)).toBe(false)
  })
})

describe('isFieldVisible', () => {
  // Unlike `areConditionsMet` / `isActionEnabled`, this path takes no `EventIndex`
  // argument, so `flag(...)` can only resolve through `context.event.state`.
  const flaggedField = {
    id: 'sealedOnly',
    type: FieldType.TEXT,
    label: { id: '', defaultMessage: '', description: '' },
    conditionals: [{ type: ConditionalType.SHOW, conditional: flag('sealed') }]
  } satisfies FieldConfig

  const document = generateEventDocument({
    configuration: tennisClubMembershipEvent,
    actions: [ActionType.CREATE, ActionType.DECLARE].map((type) => ({ type }))
  })

  it('resolves flag() against the event state carried on the context', () => {
    expect(
      isFieldVisible(
        flaggedField,
        {},
        {
          event: {
            document,
            state: eventQueryDataGenerator({ flags: ['sealed'] })
          }
        }
      )
    ).toBe(true)

    expect(
      isFieldVisible(
        flaggedField,
        {},
        { event: { document, state: eventQueryDataGenerator({ flags: [] }) } }
      )
    ).toBe(false)
  })

  it('treats flags as empty when the context carries no event', () => {
    expect(isFieldVisible(flaggedField, {}, {})).toBe(false)
  })
})

describe('isFieldSecured', () => {
  it('returns true for a field secured with a plain boolean', () => {
    const eventIndex = eventQueryDataGenerator({ flags: [] })

    expect(
      isFieldSecured(
        { secured: true },
        eventIndex,
        generateTestValidatorContext()
      )
    ).toBe(true)
  })

  it('returns false for a field not secured (boolean or unset)', () => {
    const eventIndex = eventQueryDataGenerator({ flags: [] })

    expect(
      isFieldSecured(
        { secured: false },
        eventIndex,
        generateTestValidatorContext()
      )
    ).toBe(false)
    expect(
      isFieldSecured(
        { secured: undefined },
        eventIndex,
        generateTestValidatorContext()
      )
    ).toBe(false)
  })

  it("resolves a conditional secured value against the event, e.g. flag('sealed')", () => {
    const securedField = { secured: flag('sealed') }

    expect(
      isFieldSecured(
        securedField,
        eventQueryDataGenerator({ flags: ['sealed'] }),
        generateTestValidatorContext()
      )
    ).toBe(true)
    expect(
      isFieldSecured(
        securedField,
        eventQueryDataGenerator({ flags: [] }),
        generateTestValidatorContext()
      )
    ).toBe(false)
  })
})

describe('runFieldValidations on a cleared (null) value', () => {
  const nameField = (required: boolean): FieldConfig => ({
    type: FieldType.NAME,
    id: 'member.name',
    label: { id: 'member.name.label', defaultMessage: 'Name', description: '' },
    required,
    validation: [
      {
        validator: field('member.name').get('firstname').isValidEnglishName(),
        message: {
          id: 'error.invalidName',
          defaultMessage: 'Invalid name',
          description: ''
        }
      }
    ]
  })

  it('skips validation of an optional field', () => {
    expect(
      runFieldValidations({
        field: nameField(false),
        value: null,
        form: { 'member.name': null },
        context: {}
      })
    ).toEqual([])
  })

  it('still reports a required field', () => {
    expect(
      runFieldValidations({
        field: nameField(true),
        value: null,
        form: { 'member.name': null },
        context: {}
      })
    ).not.toEqual([])
  })
})
