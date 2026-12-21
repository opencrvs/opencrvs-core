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
  ActionType,
  AddressType,
  ConditionalType,
  EventConfig,
  EventState,
  flag,
  generateEventDocument,
  getDeclarationFields,
  tennisClubMembershipEvent,
  withDeclaration,
  getDeclaration,
  getDeclarationPages
} from '@opencrvs/commons/client'
import type { ActionFormConditionalContext } from '@opencrvs/commons/client'
import { generateTestEventlessConditionalContext } from '@client/tests/conditional-context'
import {
  getChangedDeclarationDiff,
  getCleanedDeclarationDiff,
  isDeeplyEmpty,
  nullifyClearedNestedFields
} from './declarationDiff'

const eventConfiguration = tennisClubMembershipEvent
const fields = getDeclarationFields(tennisClubMembershipEvent)
const conditionalContext = generateTestEventlessConditionalContext()

const filledName = { firstname: 'Jane', surname: 'Doe' }
const emptyName = { firstname: '', surname: '' }

describe('isDeeplyEmpty', () => {
  it.each([
    ['undefined', undefined, true],
    ['null', null, true],
    ['empty string', '', true],
    ['empty array', [], true],
    ['empty object', {}, true],
    ['array of empties', ['', null, undefined], true],
    ['nested empty object', { a: '', b: { c: null } }, true],
    ['NAME-shaped empty value', emptyName, true],
    ['non-empty string', 'Jane', false],
    ['number zero', 0, false],
    ['boolean false', false, false],
    ['array with value', [0], false],
    ['object with value', { a: 'x' }, false],
    ['NAME-shaped value', filledName, false]
  ] as const)('returns %s for %s', (_label, value, expected) => {
    expect(isDeeplyEmpty(value)).toBe(expected)
  })
})

describe('nullifyClearedNestedFields', () => {
  it('nulls nested address lines omitted from a partial correction payload', () => {
    const original = {
      country: 'FAR',
      addressType: AddressType.DOMESTIC,
      administrativeArea: 'village-1',
      streetLevelDetails: { town: 'Springfield', residentialArea: 'North' }
    }
    const submitted = {
      country: 'FAR',
      addressType: AddressType.DOMESTIC,
      administrativeArea: 'village-1',
      streetLevelDetails: {}
    }

    expect(nullifyClearedNestedFields(original, submitted)).toEqual({
      country: 'FAR',
      addressType: AddressType.DOMESTIC,
      administrativeArea: 'village-1',
      streetLevelDetails: null
    })
  })

  it('nulls only the nested address lines omitted from a partial payload', () => {
    const original = {
      streetLevelDetails: { town: 'Springfield', residentialArea: 'North' }
    }
    const submitted = {
      streetLevelDetails: { residentialArea: 'North' }
    }

    expect(nullifyClearedNestedFields(original, submitted)).toEqual({
      streetLevelDetails: { residentialArea: 'North', town: null }
    })
  })

  it('nulls a cleared NAME subfield omitted from the diff', () => {
    const original = { firstname: 'Jane', surname: 'Doe' }
    const submitted = { firstname: 'Janet' }

    expect(nullifyClearedNestedFields(original, submitted)).toEqual({
      firstname: 'Janet',
      surname: null
    })
  })
})

describe('getChangedDeclarationDiff', () => {
  it('includes a cleared field even when it is missing from form state', () => {
    const previousFormValues: EventState = {
      'applicant.email': 'jane@example.com'
    }
    const form: EventState = {}

    const result = getChangedDeclarationDiff(
      fields,
      form,
      previousFormValues,
      eventConfiguration,
      conditionalContext
    )

    expect(result).toEqual({ 'applicant.email': null })
  })

  it('does not include unchanged fields', () => {
    const previousFormValues: EventState = {
      'applicant.email': 'jane@example.com'
    }
    const form: EventState = {
      'applicant.email': 'jane@example.com'
    }

    const result = getChangedDeclarationDiff(
      fields,
      form,
      previousFormValues,
      eventConfiguration,
      conditionalContext
    )

    expect(result).toEqual({})
  })

  it('does not include an empty field that was filled and cleared', () => {
    const result = getChangedDeclarationDiff(
      fields,
      { 'applicant.email': '' },
      {},
      eventConfiguration,
      conditionalContext
    )

    expect(result).toEqual({})
  })

  it('nulls a field that was filled but is now hidden by a sibling toggle', () => {
    const previousFormValues: EventState = {
      'recommender.none': false,
      'recommender.name': filledName,
      'recommender.id': 'R-123'
    }
    const form: EventState = {
      'recommender.none': true,
      // The client keeps hidden fields in form state; they must not leak back.
      'recommender.name': filledName,
      'recommender.id': 'R-123'
    }

    const result = getChangedDeclarationDiff(
      fields,
      form,
      previousFormValues,
      eventConfiguration,
      conditionalContext
    )

    expect(result).toEqual({
      'recommender.none': true,
      'recommender.name': null,
      'recommender.id': null
    })
  })

  it('gives an empty diff when a toggle is set back and a hidden field keeps a value', () => {
    const previousFormValues: EventState = {
      'recommender.none': true
    }
    const form: EventState = {
      'recommender.none': true,
      'recommender.name': filledName,
      'recommender.id': 'R-123'
    }

    const result = getChangedDeclarationDiff(
      fields,
      form,
      previousFormValues,
      eventConfiguration,
      conditionalContext
    )

    expect(result).toEqual({})
  })

  it('does not null a now-hidden field that had no previous value', () => {
    const previousFormValues: EventState = {
      'recommender.none': false
    }
    const form: EventState = {
      'recommender.none': true
    }

    const result = getChangedDeclarationDiff(
      fields,
      form,
      previousFormValues,
      eventConfiguration,
      conditionalContext
    )

    expect(result).toEqual({ 'recommender.none': true })
  })
})

describe('getCleanedDeclarationDiff', () => {
  describe('empty inputs', () => {
    it('returns undefined when declarationDiff is undefined', () => {
      const result = getCleanedDeclarationDiff({
        eventConfiguration,
        originalDeclaration: { 'applicant.email': 'a@b.c' },
        declarationDiff: undefined,
        conditionalContext
      })

      expect(result).toBeUndefined()
    })

    it('returns the empty object when declarationDiff is empty', () => {
      const result = getCleanedDeclarationDiff({
        eventConfiguration,
        originalDeclaration: { 'applicant.email': 'a@b.c' },
        declarationDiff: {},
        conditionalContext
      })

      expect(result).toEqual({})
    })
  })

  describe('without an original declaration', () => {
    it('cleans hidden fields from the diff alone', () => {
      // recommender.none=true hides recommender.name and recommender.id.
      const declarationDiff: EventState = {
        'recommender.none': true,
        'recommender.name': filledName,
        'recommender.id': 'R-123'
      }

      const result = getCleanedDeclarationDiff({
        eventConfiguration,
        originalDeclaration: undefined,
        declarationDiff,
        conditionalContext
      })

      expect(result).toEqual({ 'recommender.none': true })
    })

    it('returns the diff unchanged when no fields are hidden', () => {
      const declarationDiff: EventState = {
        'applicant.name': filledName,
        'applicant.email': 'jane@example.com'
      }

      const result = getCleanedDeclarationDiff({
        eventConfiguration,
        originalDeclaration: {},
        declarationDiff,
        conditionalContext
      })

      expect(result).toEqual(declarationDiff)
    })
  })

  describe('with an original declaration', () => {
    it('drops fields that become hidden after applying the diff', () => {
      // Originally the user has a recommender filled in. The diff toggles
      // recommender.none=true, which hides the recommender fields. Even though
      // the diff still carries the (stale) recommender values, they must be
      // stripped because they are no longer valid in the cleaned declaration.
      const originalDeclaration: EventState = {
        'recommender.none': false,
        'recommender.name': filledName,
        'recommender.id': 'R-123'
      }
      const declarationDiff: EventState = {
        'recommender.none': true,
        'recommender.name': filledName,
        'recommender.id': 'R-123'
      }

      const result = getCleanedDeclarationDiff({
        eventConfiguration,
        originalDeclaration,
        declarationDiff,
        conditionalContext
      })

      expect(result).toEqual({ 'recommender.none': true })
    })

    it('drops fields that become hidden when a sibling toggle changes', () => {
      // Toggling applicant.dobUnknown=true hides applicant.dob. A diff that
      // only carries the toggle must not be enriched with the (now hidden)
      // applicant.dob value.
      const originalDeclaration: EventState = {
        'applicant.dob': '1980-01-01',
        'applicant.dobUnknown': false
      }
      const declarationDiff: EventState = {
        'applicant.dob': '1980-01-01',
        'applicant.dobUnknown': true
      }

      const result = getCleanedDeclarationDiff({
        eventConfiguration,
        originalDeclaration,
        declarationDiff,
        conditionalContext
      })

      expect(result).toEqual({ 'applicant.dobUnknown': true })
    })

    it('keeps unrelated diff fields untouched', () => {
      const originalDeclaration: EventState = {
        'applicant.name': filledName,
        'applicant.email': 'jane@example.com'
      }
      const declarationDiff: EventState = {
        'applicant.email': 'jane2@example.com'
      }

      const result = getCleanedDeclarationDiff({
        eventConfiguration,
        originalDeclaration,
        declarationDiff,
        conditionalContext
      })

      expect(result).toEqual({ 'applicant.email': 'jane2@example.com' })
    })
  })

  describe('partial declaration diffs (edits and corrections)', () => {
    it('emits null when a previously filled field is explicitly cleared in the diff', () => {
      const originalDeclaration: EventState = {
        'applicant.name': filledName,
        'applicant.email': 'jane@example.com'
      }
      const declarationDiff: EventState = {
        'applicant.email': ''
      }

      const result = getCleanedDeclarationDiff({
        eventConfiguration,
        originalDeclaration,
        declarationDiff,
        conditionalContext
      })

      expect(result).toEqual({ 'applicant.email': null })
    })

    it('emits null for cleared nested NAME subfields in a partial diff', () => {
      const originalDeclaration: EventState = {
        'applicant.name': filledName
      }
      const declarationDiff: EventState = {
        'applicant.name': { firstname: 'Janet', surname: '' }
      }

      const result = getCleanedDeclarationDiff({
        eventConfiguration,
        originalDeclaration,
        declarationDiff,
        conditionalContext
      })

      expect(result).toEqual({
        'applicant.name': { firstname: 'Janet', surname: null }
      })
    })

    it('does not emit null for keys missing from the diff', () => {
      // Correction-style partial payload: applicant.email is intentionally
      // omitted because the action does not touch it. It must NOT be
      // interpreted as a clear.
      const originalDeclaration: EventState = {
        'applicant.name': filledName,
        'applicant.email': 'jane@example.com'
      }
      const declarationDiff: EventState = {
        'applicant.name': { firstname: 'Janet', surname: 'Doe' }
      }

      const result = getCleanedDeclarationDiff({
        eventConfiguration,
        originalDeclaration,
        declarationDiff,
        conditionalContext
      })

      expect(result).toEqual({
        'applicant.name': { firstname: 'Janet', surname: 'Doe' }
      })
      expect(result).not.toHaveProperty('applicant.email')
    })

    it('emits null when a previously filled complex (NAME) field is cleared with empty subfields', () => {
      const originalDeclaration: EventState = {
        'applicant.name': filledName
      }
      const declarationDiff: EventState = {
        'applicant.name': emptyName
      }

      const result = getCleanedDeclarationDiff({
        eventConfiguration,
        originalDeclaration,
        declarationDiff,
        conditionalContext
      })

      expect(result).toEqual({ 'applicant.name': null })
    })

    it('does not emit null when the original value was already empty', () => {
      const originalDeclaration: EventState = {
        'applicant.name': filledName,
        'applicant.email': ''
      }
      const declarationDiff: EventState = {
        'applicant.name': { firstname: 'Janet', surname: 'Doe' }
      }

      const result = getCleanedDeclarationDiff({
        eventConfiguration,
        originalDeclaration,
        declarationDiff,
        conditionalContext
      })

      expect(result).not.toHaveProperty('applicant.email')
    })

    it('does not emit null for keys that become hidden in the cleaned declaration', () => {
      const originalDeclaration: EventState = {
        'recommender.none': false,
        'recommender.name': filledName,
        'recommender.id': 'R-123'
      }
      const declarationDiff: EventState = {
        'recommender.none': true
      }

      const result = getCleanedDeclarationDiff({
        eventConfiguration,
        originalDeclaration,
        declarationDiff,
        conditionalContext
      })

      expect(result).toEqual({ 'recommender.none': true })
      expect(result).not.toHaveProperty('recommender.name')
      expect(result).not.toHaveProperty('recommender.id')
    })

    it('treats false as a real value (does not clear a falsy checkbox)', () => {
      const originalDeclaration: EventState = {
        'recommender.none': true
      }
      const declarationDiff: EventState = {
        'recommender.none': false
      }

      const result = getCleanedDeclarationDiff({
        eventConfiguration,
        originalDeclaration,
        declarationDiff,
        conditionalContext
      })

      expect(result).toEqual({ 'recommender.none': false })
    })
  })

  describe('flag() gated fields', () => {
    const flaggedFieldId = 'applicant.email'

    const configWithFlaggedField = withDeclaration(eventConfiguration, {
      ...getDeclaration(eventConfiguration),
      pages: getDeclarationPages(eventConfiguration).map((page) => ({
        ...page,
        fields: page.fields.map((pageField) =>
          pageField.id === flaggedFieldId
            ? {
                ...pageField,
                conditionals: [
                  { type: ConditionalType.SHOW, conditional: flag('sealed') }
                ]
              }
            : pageField
        )
      }))
    })

    // The DECLARE action of this configuration adds the flag `sealed`.
    const configWithSealingDeclare = {
      ...configWithFlaggedField,
      actions: configWithFlaggedField.actions.map((action) =>
        action.type === ActionType.DECLARE
          ? { ...action, flags: [{ id: 'sealed', operation: 'add' as const }] }
          : action
      )
    }

    /**
     * The flags come from the actions of the event document.
     * The event has the flag `sealed` only after the DECLARE action.
     */
    function contextWithFlags(flags: string[]): ActionFormConditionalContext {
      return {
        ...conditionalContext,
        eventDocument: generateEventDocument({
          configuration: configWithSealingDeclare,
          actions: flags.includes('sealed')
            ? [{ type: ActionType.CREATE }, { type: ActionType.DECLARE }]
            : [{ type: ActionType.CREATE }]
        }),
        eventConfig: configWithSealingDeclare
      }
    }

    function cleanDiffForFlags(flags: string[]) {
      return getCleanedDeclarationDiff({
        eventConfiguration: configWithFlaggedField,
        originalDeclaration: {},
        declarationDiff: { [flaggedFieldId]: 'jane@example.com' },
        conditionalContext: contextWithFlags(flags)
      })
    }

    it('keeps the value when the event carries the flag', () => {
      expect(cleanDiffForFlags(['sealed'])).toEqual({
        [flaggedFieldId]: 'jane@example.com'
      })
    })

    it('strips the value when the event does not carry the flag', () => {
      expect(cleanDiffForFlags([])).toEqual({})
    })

    it('strips the value when the context carries no event', () => {
      // Regression guard: callers used to hand over the event document without
      // its aggregated state, which behaved exactly like this case.
      expect(
        getCleanedDeclarationDiff({
          eventConfiguration: configWithFlaggedField,
          originalDeclaration: {},
          declarationDiff: { [flaggedFieldId]: 'jane@example.com' },
          conditionalContext
        })
      ).toEqual({})
    })

    it('uses the given form instead of the declaration form', () => {
      // e.g. NOTIFY: a field hidden in the declaration form can be visible in the notification form
      expect(
        getCleanedDeclarationDiff({
          eventConfiguration: configWithFlaggedField,
          form: getDeclaration(eventConfiguration),
          originalDeclaration: {},
          declarationDiff: { [flaggedFieldId]: 'jane@example.com' },
          conditionalContext
        })
      ).toEqual({ [flaggedFieldId]: 'jane@example.com' })
    })
  })
})
