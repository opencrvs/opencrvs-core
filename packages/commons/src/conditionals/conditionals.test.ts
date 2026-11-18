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

import { INITIAL_EVENT_CONFIG_VERSION_ID } from '../events/EventConfig'
import { validate, compileClientFunction } from './validate'
import {
  user,
  and,
  or,
  not,
  ConditionalParameters,
  UserConditionalParameters,
  EventConditionalParameters,
  FormConditionalParameters,
  EventStateConditionalParameters,
  flag,
  status
} from './conditionals'
import { formatISO } from 'date-fns'
import { ActionType } from '../events/ActionType'
import { ActionStatus, EventState } from '../events/ActionDocument'
import { field } from '../events/field'
import { event } from '../events/event'
import { EncodedScope, TokenUserType } from '../users/authentication'
import { UUID } from '../uuid'
import { EventStatus, InherentFlags } from '../client'
import { getEventWithCompleteAcceptedActions } from '../events/utils'

/* eslint-disable max-lines */
const DEFAULT_FORM = {
  'applicant.name': 'John Doe',
  'applicant.dob': '1990-01-02',
  'applicant.address': {
    country: 'FAR',
    addressType: 'DOMESTIC',
    administrativeArea: 'f1e14eed-3420-49df-9e2f-0b362e854cff',
    streetLevelDetails: {
      addressLine1: 'Example Town',
      addressLine2: 'Example Residential Area',
      addressLine3: 'Example Street',
      addressLine4: '55',
      addressLine5: '123456'
    }
  }
} satisfies EventState

function getFieldParams(form: EventState = DEFAULT_FORM) {
  return {
    $form: form,
    $now: formatISO(new Date(), { representation: 'date' }),
    $leafAdminStructureLocationIds: [
      {
        id: 'e15d54b0-8c74-45f0-aa35-e1b0501b38dc' as UUID
      },
      {
        id: 'e2e6dfcf-2603-458c-983f-abb1b31a617a' as UUID
      },
      {
        id: 'f1e14eed-3420-49df-9e2f-0b362e854cff' as UUID
      }
    ],
    $online: false
  } satisfies ConditionalParameters
}

describe('"universal" conditionals', () => {
  it('validates "and" conditional', () => {
    expect(
      validate(
        and(
          field('applicant.name').isEqualTo('John Doe'),
          field('applicant.dob').isAfter().date('1989-01-01')
        ),
        getFieldParams()
      )
    ).toBe(true)

    expect(
      validate(
        and(
          field('applicant.name').isEqualTo('John Doe'),
          field('applicant.dob').isAfter().date('1991-01-01')
        ),
        getFieldParams()
      )
    ).toBe(false)
  })

  it('validates "or" conditional', () => {
    expect(
      validate(
        or(
          field('applicant.name').isEqualTo('John Doe'),
          field('applicant.dob').isAfter().date('1989-01-01')
        ),
        getFieldParams()
      )
    ).toBe(true)

    expect(
      validate(
        or(
          field('applicant.name').isEqualTo('John Doe'),
          field('applicant.dob').isAfter().date('1991-01-01')
        ),
        getFieldParams()
      )
    ).toBe(true)

    expect(
      validate(
        or(
          field('applicant.name').isEqualTo('Jack Doe'),
          field('applicant.dob').isAfter().date('1991-01-01')
        ),
        getFieldParams()
      )
    ).toBe(false)
  })

  it('validates "not" conditional', () => {
    expect(
      validate(
        not(field('applicant.name').isEqualTo('John Doe')),
        getFieldParams()
      )
    ).toBe(false)

    expect(
      validate(
        not(field('applicant.name').isEqualTo('Jack Doe')),
        getFieldParams()
      )
    ).toBe(true)

    expect(
      validate(
        not(field('applicant.name').isEqualTo(field('informant.name'))),
        getFieldParams({
          'applicant.name': 'John Doe',
          'informant.name': 'John Doe'
        })
      )
    ).toBe(false)

    expect(
      validate(
        not(field('applicant.name').isEqualTo(field('informant.name'))),
        getFieldParams({
          'applicant.name': 'John Doe',
          'informant.name': 'Jane Doe'
        })
      )
    ).toBe(true)
  })
})

describe('object combinator', () => {
  it('can be used for validation composite inputs that produce objects', () => {
    expect(
      validate(
        field('child.name').object({
          firstname: field('firstname').isValidEnglishName(),
          surname: field('surname').isValidEnglishName()
        }),
        getFieldParams({
          'child.name': {
            firstname: 'John',
            surname: 'Doe'
          }
        })
      )
    ).toBe(true)

    expect(
      validate(
        field('child.name').object({
          firstname: field('firstname').isValidEnglishName(),
          surname: field('surname').isValidEnglishName()
        }),
        getFieldParams()
      )
    ).toBe(false)

    expect(
      validate(
        field('child.name').object({
          firstname: field('firstname').isValidEnglishName(),
          surname: field('surname').isValidEnglishName()
        }),
        getFieldParams({
          'child.name': {
            firstname: 'John'
          }
        })
      )
    ).toBe(false)
  })
  it('fully supports global variables like $now even in the nested levels', () => {
    expect(
      validate(
        field('child.details').object({
          data: field('data').isBefore().now()
        }),
        getFieldParams({
          'child.details': {
            data: new Date('2125-01-01').toISOString().split('T')[0]
          }
        })
      )
    ).toBe(false)

    expect(
      validate(
        field('child.details').object({
          data: field('data').isBefore().now()
        }),
        getFieldParams({
          'child.details': {
            data: new Date('2020-01-01').toISOString().split('T')[0]
          }
        })
      )
    ).toBe(true)

    expect(
      validate(
        field('child.details').object({
          data: field('data').isEqualTo(field('random'))
        }),
        getFieldParams({
          random: 'value',
          'child.details': {
            data: 'value1'
          }
        })
      )
    ).toBe(false)

    expect(
      validate(
        field('child.details').object({
          data: field('data').isEqualTo(field('random'))
        }),
        getFieldParams({
          random: 'value',
          'child.details': {
            data: 'value'
          }
        })
      )
    ).toBe(true)
  })
})

describe('date comparisons', () => {
  it("throws an error if validation context doesn't contain $now", () => {
    expect(() =>
      validate(field('applicant.dob').isAfter().days(30).inFuture(), {
        ...getFieldParams({
          'applicant.dob': '1990-06-12' // needs to be after 1990-02-01 ✅
        }),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        $now: undefined as any // $now is not defined ❌
      })
    ).toThrowError()
  })

  it('validates comparisons to where date is expected to be after certain date', () => {
    expect(
      validate(field('applicant.dob').isAfter().days(30).inFuture(), {
        ...getFieldParams({
          'applicant.dob': '1990-06-12' // needs to be after 1990-02-01 ✅
        }),
        $now: '1990-01-01'
      })
    ).toBe(true)

    expect(
      validate(field('applicant.dob').isAfter().days(30).inFuture(), {
        ...getFieldParams({
          'applicant.dob': '1990-01-12' // needs to be after 1990-02-01 ❌
        }),
        $now: '1990-01-01'
      })
    ).toBe(false)
  })
  it('validates comparisons to where date is expected to be before certain date', () => {
    expect(
      validate(field('applicant.dob').isBefore().days(30).inFuture(), {
        ...getFieldParams({
          'applicant.dob': '1990-02-12' // needs to be before 1990-07-06 ✅
        }),
        $now: '1990-06-06'
      })
    ).toBe(true)

    expect(
      validate(field('applicant.dob').isBefore().days(30).inFuture(), {
        ...getFieldParams({
          'applicant.dob': '1990-09-07' // needs to be before 1990-07-06 ❌
        }),
        $now: '1990-06-06'
      })
    ).toBe(false)
  })

  it('validates comparisons to where date is expected to be certain days before certain date reference', () => {
    expect(
      validate(
        field('mother.dob').isBefore().days(6570).fromDate(field('child.dob')),
        {
          ...getFieldParams({
            'child.dob': '1990-01-01',
            'mother.dob': '1969-12-31' // needs to be before 1972-12-31 ✅
          })
        }
      )
    ).toBe(true)

    expect(
      validate(
        field('mother.dob').isBefore().days(6570).fromDate(field('child.dob')),
        {
          ...getFieldParams({
            'child.dob': '1990-01-01',
            'mother.dob': '1973-01-01' // needs to be before 1972-12-31 ❌
          })
        }
      )
    ).toBe(false)
  })
})

describe('age asDob comparisons', () => {
  it('validates comparisons where dob from age field is expected to be before a certain time', () => {
    expect(
      validate(
        field('applicant.age')
          .asDob()
          .isBefore()
          .days(18 * 365)
          .inPast(),
        {
          ...getFieldParams({
            // dob is 1970-01-01
            'applicant.age': { age: 20, asOfDateRef: 'some.field' }
          }),
          $now: '1990-01-01'
        }
      )
    ).toBe(true)

    expect(
      validate(
        field('applicant.age')
          .asDob()
          .isBefore()
          .days(18 * 365)
          .inPast(),
        {
          ...getFieldParams({
            // dob is 1973-01-01
            'applicant.age': { age: 17, asOfDateRef: 'some.field' }
          }),
          $now: '1990-01-01'
        }
      )
    ).toBe(false)
  })

  it('validates comparisons where dob from age field is expected to be after a certain time', () => {
    expect(
      validate(
        field('applicant.age')
          .asDob()
          .isAfter()
          .days(18 * 365)
          .inPast(),
        {
          ...getFieldParams({
            // dob is 1973-01-01
            'applicant.age': { age: 17, asOfDateRef: 'some.field' }
          }),
          $now: '1990-01-01'
        }
      )
    ).toBe(true)

    expect(
      validate(
        field('applicant.age')
          .asDob()
          .isAfter()
          .days(18 * 365)
          .inPast(),
        {
          ...getFieldParams({
            // dob is 1971-01-01
            'applicant.age': { age: 19, asOfDateRef: 'some.field' }
          }),
          $now: '1990-01-01'
        }
      )
    ).toBe(false)
  })

  it('validates comparisons where dob from age field is expected to be after a certain date', () => {
    expect(
      validate(field('applicant.age').asDob().isAfter().date('1970-01-01'), {
        ...getFieldParams({
          // dob is 1973-01-01
          'applicant.age': { age: 17, asOfDateRef: 'some.field' }
        }),
        $now: '1990-01-01'
      })
    ).toBe(true)

    expect(
      validate(field('applicant.age').asDob().isAfter().date('1970-01-01'), {
        ...getFieldParams({
          // dob is 1963-01-01
          'applicant.age': { age: 27, asOfDateRef: 'some.field' }
        }),
        $now: '1990-01-01'
      })
    ).toBe(false)
  })

  it('validates comparisons where dob from age field is expected to be before a certain date', () => {
    expect(
      validate(field('applicant.age').asDob().isBefore().date('1980-01-01'), {
        ...getFieldParams({
          // dob is 1973-01-01
          'applicant.age': { age: 17, asOfDateRef: 'some.field' }
        }),
        $now: '1990-01-01'
      })
    ).toBe(true)

    expect(
      validate(field('applicant.age').asDob().isBefore().date('1970-01-01'), {
        ...getFieldParams({
          // dob is 1973-01-01
          'applicant.age': { age: 17, asOfDateRef: 'some.field' }
        }),
        $now: '1990-01-01'
      })
    ).toBe(false)
  })

  it('validates comparisons where dob from age field is expected to be before dob from another age field', () => {
    expect(
      validate(
        field('applicant.age')
          .asDob()
          .isBefore()
          .date(field('referrer.age').asDob()),
        {
          ...getFieldParams({
            // dob is 1973-01-01
            'applicant.age': {
              age: 17,
              asOfDateRef: 'reference.dob.one'
            },
            // dob is 1970-01-01
            'referrer.age': {
              age: 20,
              asOfDateRef: 'reference.dob.two'
            },
            'reference.dob.one': '1990-01-01',
            'reference.dob.two': '1995-01-01'
          }),
          $now: '1990-01-01'
        }
      )
    ).toBe(true)

    expect(
      validate(
        field('applicant.age')
          .asDob()
          .isBefore()
          .date(field('referrer.age').asDob()),
        {
          ...getFieldParams({
            // dob is 1973-01-01
            'applicant.age': {
              age: 17,
              asOfDateRef: 'reference.dob.one'
            },
            // dob is 1970-01-01
            'referrer.age': {
              age: 25,
              asOfDateRef: 'reference.dob.two'
            },
            'reference.dob.one': '1990-01-01',
            'reference.dob.two': '1995-01-01'
          }),
          $now: '1990-01-01'
        }
      )
    ).toBe(false)
  })
})

describe('age asAge comparisons', () => {
  it('validates comparisons where age is expected to be equal to a certain value', () => {
    expect(
      validate(
        field('applicant.age').asAge().isEqualTo(20),
        getFieldParams({
          'applicant.age': { age: 20, asOfDateRef: 'some.field' }
        })
      )
    ).toBe(true)

    expect(
      validate(
        field('applicant.age').asAge().isEqualTo(20),
        getFieldParams({
          'applicant.age': { age: 22, asOfDateRef: 'some.field' }
        })
      )
    ).toBe(false)
  })

  it('validates comparisons where age is expected to be equal to another age field', () => {
    expect(
      validate(
        field('applicant.age').asAge().isEqualTo(field('referrer.age').asAge()),
        getFieldParams({
          'applicant.age': { age: 20, asOfDateRef: 'some.field' },
          'referrer.age': { age: 20, asOfDateRef: 'some.field' }
        })
      )
    ).toBe(true)

    expect(
      validate(
        field('applicant.age').asAge().isEqualTo(field('referrer.age').asAge()),
        getFieldParams({
          'applicant.age': { age: 20, asOfDateRef: 'some.field' },
          'referrer.age': { age: 25, asOfDateRef: 'some.field' }
        })
      )
    ).toBe(false)
  })

  it('validates comparisons where age is expected to be less than a certain value', () => {
    expect(
      validate(
        field('applicant.age').asAge().isLessThan(25),
        getFieldParams({
          'applicant.age': { age: 20, asOfDateRef: 'some.field' }
        })
      )
    ).toBe(true)

    expect(
      validate(
        field('applicant.age').asAge().isLessThan(25),
        getFieldParams({
          'applicant.age': { age: 30, asOfDateRef: 'some.field' }
        })
      )
    ).toBe(false)
  })

  it('validates comparisons where age is expected to be less than another age field', () => {
    expect(
      validate(
        field('applicant.age')
          .asAge()
          .isLessThan(field('referrer.age').asAge()),
        getFieldParams({
          'applicant.age': { age: 20, asOfDateRef: 'some.field' },
          'referrer.age': { age: 22, asOfDateRef: 'some.field' }
        })
      )
    ).toBe(true)

    expect(
      validate(
        field('applicant.age')
          .asAge()
          .isLessThan(field('referrer.age').asAge()),
        getFieldParams({
          'applicant.age': { age: 20, asOfDateRef: 'some.field' },
          'referrer.age': { age: 18, asOfDateRef: 'some.field' }
        })
      )
    ).toBe(false)
  })

  it('validates comparisons where age is expected to be between a certain value range', () => {
    expect(
      validate(
        field('applicant.age').asAge().isBetween(16, 25),
        getFieldParams({
          'applicant.age': { age: 20, asOfDateRef: 'some.field' }
        })
      )
    ).toBe(true)

    expect(
      validate(
        field('applicant.age').asAge().isBetween(16, 25),
        getFieldParams({
          'applicant.age': { age: 30, asOfDateRef: 'some.field' }
        })
      )
    ).toBe(false)
  })
})

describe('leaf level validations', () => {
  it('validates leaf level fields', () => {
    expect(
      validate(
        field('applicant.address').isValidAdministrativeLeafLevel(),
        getFieldParams()
      )
    ).toBe(true)
  })
})

describe('"field" conditionals', () => {
  it('validates "field.isAfter" conditional', () => {
    expect(
      validate(
        field('applicant.dob').isAfter().date('1990-01-03'),
        getFieldParams()
      )
    ).toBe(false)

    // seems to be inclusive
    expect(
      validate(
        field('applicant.dob').isAfter().date('1990-01-02'),
        getFieldParams()
      )
    ).toBe(true)

    expect(
      validate(
        field('applicant.dob').isAfter().date('1990-01-01'),
        getFieldParams()
      )
    ).toBe(true)

    // Reference to another field, when the comparable field is after the reference field
    expect(
      validate(
        field('mother.dob').isAfter().date(field('child.dob')),
        getFieldParams({
          'child.dob': '1990-01-02',
          'mother.dob': '1990-02-03'
        })
      )
    ).toBe(true)

    // Reference to another field, when the comparable field is before the reference field
    expect(
      validate(
        field('mother.dob').isAfter().date(field('child.dob')),
        getFieldParams({
          'child.dob': '1990-01-02',
          'mother.dob': '1990-01-01'
        })
      )
    ).toBe(false)

    // Reference to another field, when the comparable field is undefined
    expect(
      validate(
        field('mother.dob').isAfter().date(field('child.dob')),
        getFieldParams({
          'child.dob': '1990-01-02'
        })
      )
    ).toBe(false)

    // Reference to another field, when the reference field is undefined
    expect(
      validate(
        field('mother.dob').isAfter().date(field('child.dob')),
        getFieldParams({
          'mother.dob': '1990-01-02'
        })
      )
    ).toBe(true)

    // Reference to another field, when the comparable field is wrong format
    expect(
      validate(
        field('mother.dob').isAfter().date(field('child.dob')),
        getFieldParams({
          'child.dob': '1990-01-02',
          'mother.dob': '1990-01-03123'
        })
      )
    ).toBe(false)

    // Reference to another field, when the reference field is wrong format
    expect(
      validate(
        field('mother.dob').isAfter().date(field('child.dob')),
        getFieldParams({
          'child.dob': '1990-01-021231',
          'mother.dob': '1990-01-03'
        })
      )
    ).toBe(false)
  })

  it('validates "field.isBefore" conditional', () => {
    expect(
      validate(
        field('applicant.dob').isBefore().date('1990-01-03'),
        getFieldParams()
      )
    ).toBe(true)

    // seems to be exclusive
    expect(
      validate(
        field('applicant.dob').isBefore().date('1990-01-02'),
        getFieldParams()
      )
    ).toBe(true)

    expect(
      validate(
        field('applicant.dob').isBefore().date('1990-01-01'),
        getFieldParams()
      )
    ).toBe(false)

    // Reference to another field, when the comparable field is before the reference field
    expect(
      validate(
        field('child.dob').isBefore().date(field('mother.dob')),
        getFieldParams({
          'mother.dob': '1990-01-02',
          'child.dob': '1990-01-01'
        })
      )
    ).toBe(true)

    // Reference to another field, when the comparable field is after the reference field
    expect(
      validate(
        field('child.dob').isBefore().date(field('mother.dob')),
        getFieldParams({
          'mother.dob': '1990-01-02',
          'child.dob': '1990-01-03'
        })
      )
    ).toBe(false)

    // Reference to another field, when the comparable field is undefined
    expect(
      validate(
        field('child.dob').isBefore().date(field('mother.dob')),
        getFieldParams({
          'mother.dob': '1990-01-02'
        })
      )
    ).toBe(false)

    // Reference to another field, when the reference field is undefined
    expect(
      validate(
        field('child.dob').isBefore().date(field('mother.dob')),
        getFieldParams({
          'child.dob': '1990-01-02'
        })
      )
    ).toBe(true)

    // Reference to another field, when the comparable field is wrong format
    expect(
      validate(
        field('child.dob').isBefore().date(field('mother.dob')),
        getFieldParams({
          'mother.dob': '1990-01-02',
          'child.dob': '1990-01-03123'
        })
      )
    ).toBe(false)

    // Reference to another field, when the reference field is wrong format
    expect(
      validate(
        field('child.dob').isBefore().date(field('mother.dob')),
        getFieldParams({
          'mother.dob': '1990-01-021231',
          'child.dob': '1990-01-03'
        })
      )
    ).toBe(false)
  })

  it('validates "field.isEqualTo" conditional', () => {
    expect(
      validate(field('applicant.name').isEqualTo('John Doe'), getFieldParams())
    ).toBe(true)

    expect(
      validate(field('applicant.name').isEqualTo('Jane Doe'), getFieldParams())
    ).toBe(false)

    expect(
      validate(
        field('applicant.field.not.exist').isEqualTo('Jane Doe'),
        getFieldParams()
      )
    ).toBe(false)

    expect(
      validate(
        field('applicant.name').isEqualTo(field('informant.name')),
        getFieldParams({
          'applicant.name': 'John Doe',
          'informant.name': 'John Doe'
        })
      )
    ).toBe(true)

    expect(
      validate(
        field('applicant.name').isEqualTo(field('informant.name')),
        getFieldParams({
          'applicant.name': 'John Doe',
          'informant.name': 'Jane Doe'
        })
      )
    ).toBe(false)

    expect(
      validate(
        field('applicant.name').isEqualTo(field('informant.name')),
        getFieldParams({
          'applicant.name': 'John Doe'
        })
      )
    ).toBe(false)

    expect(
      validate(
        field('applicant.name').isEqualTo(field('informant.name')),
        getFieldParams({
          'informant.name': 'Jane Doe'
        })
      )
    ).toBe(false)

    expect(
      validate(
        field('my.boolean').isEqualTo(field('other.boolean')),
        getFieldParams({
          'my.boolean': true,
          'other.boolean': true
        })
      )
    ).toBe(true)

    expect(
      validate(
        field('my.boolean').isEqualTo(field('other.boolean')),
        getFieldParams({
          'my.boolean': true,
          'other.boolean': false
        })
      )
    ).toBe(false)

    expect(
      validate(
        field('my.boolean').isEqualTo(field('other.boolean')),
        getFieldParams({
          'my.boolean': true
        })
      )
    ).toBe(false)

    expect(
      validate(
        field('my.boolean').isEqualTo(field('other.boolean')),
        getFieldParams({
          'other.boolean': false
        })
      )
    ).toBe(false)
  })

  it('validates "field.isUndefined" conditional', () => {
    expect(
      validate(field('applicant.name').isUndefined(), getFieldParams())
    ).toBe(false)
    expect(
      validate(
        field('applicant.field.not.exist').isUndefined(),
        getFieldParams()
      )
    ).toBe(true)
  })

  it('validates "field.inArray" conditional', () => {
    expect(
      validate(
        field('applicant.name').inArray(['Jack Doe', 'Jane Doe']),
        getFieldParams()
      )
    ).toBe(false)

    expect(
      validate(
        field('applicant.name').inArray(['John Doe', 'Jane Doe']),
        getFieldParams()
      )
    ).toBe(true)
  })

  it('validates "field.isFalsy" conditional', () => {
    const falsyFormParams = {
      $form: {
        'empty.string': '',
        'null.value': null,
        'undefined.value': undefined,
        'false.value': false,
        'deep.value': {
          foo: {
            bar: false,
            baz: null
          }
        }
      } as EventState,
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    } satisfies FormConditionalParameters

    expect(
      validate(field('some.id.not.defined.in.form').isFalsy(), falsyFormParams)
    ).toBe(true)
    expect(validate(field('empty.string').isFalsy(), falsyFormParams)).toBe(
      true
    )
    expect(validate(field('null.value').isFalsy(), falsyFormParams)).toBe(true)
    expect(validate(field('undefined.value').isFalsy(), falsyFormParams)).toBe(
      true
    )
    expect(validate(field('false.value').isFalsy(), falsyFormParams)).toBe(true)

    expect(
      validate(field('deep.value').get('foo.bar').isFalsy(), falsyFormParams)
    ).toBe(true)

    expect(
      validate(
        and(
          field('deep.value').get('foo.bar').isFalsy(),
          field('deep.value').get('foo.baz').isFalsy()
        ),
        falsyFormParams
      )
    ).toBe(true)
  })

  it('validates "field.isFalsy" conditional with null in parent when using `.get`', () => {
    const falsyFormParams = {
      $form: {
        'deep.nonvalue': null,
        'deep.value': {
          some: {
            value: null
          }
        }
      } as EventState,
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }

    expect(
      validate(field('deep.nonvalue').get('foo.bar').isFalsy(), falsyFormParams)
    ).toBe(true)

    expect(
      validate(field('deep.value').get('some.value').isFalsy(), falsyFormParams)
    ).toBe(true)

    expect(
      validate(field('deep.value').get('some').isFalsy(), falsyFormParams)
    ).toBe(false)

    expect(validate(field('deep.value').isFalsy(), falsyFormParams)).toBe(false)
  })
})

describe('"user" conditionals', () => {
  const userParams = {
    $user: {
      scope: ['type=test-scope-1', 'type=test-scope-2'] as EncodedScope[],
      role: 'LOCAL_REGISTRAR',
      exp: '1739881718',
      algorithm: 'RS256',
      userType: TokenUserType.enum.user,
      sub: '677b33fea7efb08730f3abfa33'
    },
    $now: formatISO(new Date(), { representation: 'date' }),
    $online: true
  } satisfies UserConditionalParameters

  const offlineUserParams = {
    ...userParams,
    $online: false
  }

  it('validates "user.hasScope" conditional', () => {
    expect(validate(user.hasScope('type=test-scope-0'), userParams)).toBe(false)
    expect(validate(user.hasScope('type=test-scope-1'), userParams)).toBe(true)
  })

  it('validates "user.isOnline" conditional', () => {
    expect(validate(user.isOnline(), userParams)).toBe(true)
    expect(validate(user.isOnline(), offlineUserParams)).toBe(false)
  })

  it('validates "user.hasRole" conditional', () => {
    expect(validate(user.hasRole('LOCAL_REGISTRAR'), userParams)).toBe(true)
    expect(validate(user.hasRole('FAKE_ROLE'), offlineUserParams)).toBe(false)
  })
})

describe('"flag" conditionals', () => {
  it('validates "flag()" conditional', () => {
    const params = {
      $flags: [InherentFlags.CORRECTION_REQUESTED],
      $status: EventStatus.enum.REGISTERED,
      $now: formatISO(new Date(), { representation: 'date' }),
      $online: true
    } satisfies EventStateConditionalParameters

    expect(validate(flag(InherentFlags.REJECTED), params)).toBe(false)
    expect(validate(flag(InherentFlags.CORRECTION_REQUESTED), params)).toBe(
      true
    )
  })

  it('validation fails if flags array is empty', () => {
    const params = {
      $flags: [],
      $status: EventStatus.enum.REGISTERED,
      $now: formatISO(new Date(), { representation: 'date' }),
      $online: true
    } satisfies EventStateConditionalParameters

    expect(validate(flag(InherentFlags.CORRECTION_REQUESTED), params)).toBe(
      false
    )
    expect(
      validate(not(flag(InherentFlags.CORRECTION_REQUESTED)), params)
    ).toBe(true)
  })

  it('validation fails if params dont include flags', () => {
    const params = {
      $status: EventStatus.enum.REGISTERED,
      $now: formatISO(new Date(), { representation: 'date' }),
      $online: true
    }

    // @ts-expect-error testing missing flags param
    expect(validate(flag(InherentFlags.CORRECTION_REQUESTED), params)).toBe(
      false
    )
  })
})

describe('"status" conditionals', () => {
  it('validates "status()" conditional', () => {
    const params = {
      $flags: [],
      $status: EventStatus.enum.REGISTERED,
      $now: formatISO(new Date(), { representation: 'date' }),
      $online: true
    } satisfies EventStateConditionalParameters

    expect(validate(status('REGISTERED'), params)).toBe(true)
  })

  it('validation fails if params dont include status', () => {
    const params = {
      $flags: [],
      $now: formatISO(new Date(), { representation: 'date' }),
      $online: true
    }

    // @ts-expect-error testing missing status param
    expect(validate(status('REGISTERED'), params)).toBe(false)
  })
})

describe('"event" conditionals', () => {
  it('validates "event.hasAction" conditional', () => {
    const now = formatISO(new Date(), { representation: 'date' })
    const eventParams = {
      $now: now,
      $event: {
        id: '123' as UUID,
        type: 'birth',
        trackingId: 'TEST12',
        configVersionId: INITIAL_EVENT_CONFIG_VERSION_ID,
        createdAt: now,
        updatedAt: now,
        actions: [
          {
            id: '1234' as UUID,
            type: ActionType.DECLARE,
            createdAt: now,
            createdBy: '12345',
            createdByUserType: TokenUserType.enum.user,
            createdByRole: 'some-role',
            declaration: {},
            createdAtLocation: '123456' as UUID,
            status: ActionStatus.Accepted,
            transactionId: '123456'
          }
        ]
      },
      $online: false
    } satisfies EventConditionalParameters

    expect(validate(event.hasAction(ActionType.DECLARE), eventParams)).toBe(
      true
    )

    expect(validate(event.hasAction(ActionType.REGISTER), eventParams)).toBe(
      false
    )
  })

  describe('hasAction given a PRINT_CERTIFICATE action', () => {
    const now = formatISO(new Date(), { representation: 'date' })
    const baseEvent = {
      $now: now,
      $event: {
        id: '123' as UUID,
        type: 'birth',
        trackingId: 'TEST12',
        configVersionId: INITIAL_EVENT_CONFIG_VERSION_ID,
        createdAt: now,
        updatedAt: now,
        actions: [
          {
            id: 'a1' as UUID,
            type: ActionType.PRINT_CERTIFICATE,
            content: { templateId: 'TEMPLATE_1' },
            createdAt: now,
            status: ActionStatus.Accepted,
            transactionId: 'tx1',
            createdByUserType: TokenUserType.enum.user,
            createdBy: 'user1',
            createdByRole: 'role1',
            createdAtLocation: 'loc1' as UUID,
            declaration: {}
          },
          {
            id: 'a2' as UUID,
            type: ActionType.PRINT_CERTIFICATE,
            content: { templateId: 'TEMPLATE_2' },
            createdAt: now,
            status: ActionStatus.Accepted,
            transactionId: 'tx2',
            createdByUserType: TokenUserType.enum.user,
            createdBy: 'user2',
            createdByRole: 'role2',
            createdAtLocation: 'loc2' as UUID,
            declaration: {}
          }
        ]
      },
      $online: false
    } satisfies EventConditionalParameters

    it('returns true when minCount is met for a specific templateId', () => {
      expect(
        validate(
          event
            .hasAction(ActionType.PRINT_CERTIFICATE)
            .withTemplate('TEMPLATE_1')
            .minCount(1),
          baseEvent
        )
      ).toBe(true)
      expect(
        validate(
          event
            .hasAction(ActionType.PRINT_CERTIFICATE)
            .withTemplate('TEMPLATE_1')
            .minCount(2),
          baseEvent
        )
      ).toBe(false)
    })

    it('returns true when minCount is met for any print certificate action', () => {
      expect(
        validate(
          event.hasAction(ActionType.PRINT_CERTIFICATE).minCount(2),
          baseEvent
        )
      ).toBe(true)
      expect(
        validate(
          event.hasAction(ActionType.PRINT_CERTIFICATE).minCount(3),
          baseEvent
        )
      ).toBe(false)
    })

    it('returns true when maxCount is not exceeded for a specific templateId', () => {
      expect(
        validate(
          event
            .hasAction(ActionType.PRINT_CERTIFICATE)
            .withTemplate('TEMPLATE_1')
            .maxCount(1),
          baseEvent
        )
      ).toBe(true)
      expect(
        validate(
          event
            .hasAction(ActionType.PRINT_CERTIFICATE)
            .withTemplate('TEMPLATE_1')
            .maxCount(0),
          baseEvent
        )
      ).toBe(false)
    })

    it('returns true when maxCount is not exceeded for any print certificate action', () => {
      expect(
        validate(
          event.hasAction(ActionType.PRINT_CERTIFICATE).maxCount(2),
          baseEvent
        )
      ).toBe(true)
      expect(
        validate(
          event.hasAction(ActionType.PRINT_CERTIFICATE).maxCount(1),
          baseEvent
        )
      ).toBe(false)
    })

    it('counts a Requested and Accepted pair as a single action', () => {
      const [acceptedPrint] = baseEvent.$event.actions
      const requestedPrint = {
        ...acceptedPrint,
        id: 'a0' as UUID,
        status: ActionStatus.Requested
      }
      const eventWithOnePrint = {
        ...baseEvent,
        $event: {
          ...baseEvent.$event,
          actions: [
            requestedPrint,
            { ...acceptedPrint, originalActionId: requestedPrint.id }
          ]
        }
      }

      expect(
        validate(
          event.hasAction(ActionType.PRINT_CERTIFICATE).minCount(2),
          eventWithOnePrint
        )
      ).toBe(false)
      expect(
        validate(
          event.hasAction(ActionType.PRINT_CERTIFICATE).maxCount(1),
          eventWithOnePrint
        )
      ).toBe(true)
    })

    it('does not count pending or rejected actions', () => {
      const [print] = baseEvent.$event.actions
      const eventWithoutAcceptedPrint = {
        ...baseEvent,
        $event: {
          ...baseEvent.$event,
          actions: [
            { ...print, status: ActionStatus.Requested },
            { ...print, id: 'a2' as UUID, status: ActionStatus.Rejected }
          ]
        }
      }

      expect(
        validate(
          event.hasAction(ActionType.PRINT_CERTIFICATE),
          eventWithoutAcceptedPrint
        )
      ).toBe(false)
      expect(
        validate(
          event.hasAction(ActionType.PRINT_CERTIFICATE).minCount(1),
          eventWithoutAcceptedPrint
        )
      ).toBe(false)
    })

    describe('given a print confirmed by country config', () => {
      const [print] = baseEvent.$event.actions
      const requestedPrint = {
        ...print,
        id: 'r1' as UUID,
        status: ActionStatus.Requested,
        annotation: { 'collector.type': 'MOTHER' }
      }
      // A sync confirmation keeps the request input without its annotation.
      const { annotation: _annotation, ...syncAcceptedPrint } = {
        ...requestedPrint,
        id: 'a3' as UUID,
        status: ActionStatus.Accepted,
        originalActionId: requestedPrint.id
      }
      // An async `accept` holds only what country config sent, created by the
      // system user.
      const asyncAcceptedPrint = {
        id: 'a4' as UUID,
        type: ActionType.PRINT_CERTIFICATE,
        status: ActionStatus.Accepted,
        originalActionId: requestedPrint.id,
        createdAt: now,
        transactionId: 'tx1',
        createdByUserType: TokenUserType.enum.system,
        createdBy: 'country-config',
        createdAtLocation: 'loc1' as UUID,
        declaration: {}
      }
      const printedOnce = (fields: Record<string, unknown>) =>
        event
          .hasAction(ActionType.PRINT_CERTIFICATE)
          .withFields(fields)
          .minCount(1)

      it.each([
        ['sync', syncAcceptedPrint],
        ['async', asyncAcceptedPrint]
      ])(
        "matches the request's template, user and annotation once %s-confirmed",
        (_, acceptedPrint) => {
          const params = {
            ...baseEvent,
            $event: getEventWithCompleteAcceptedActions({
              ...baseEvent.$event,
              actions: [requestedPrint, acceptedPrint]
            })
          }

          expect(
            validate(
              event
                .hasAction(ActionType.PRINT_CERTIFICATE)
                .withTemplate('TEMPLATE_1')
                .minCount(1),
              params
            )
          ).toBe(true)
          expect(validate(printedOnce({ createdBy: 'user1' }), params)).toBe(
            true
          )
          expect(
            validate(printedOnce({ createdByRole: 'role1' }), params)
          ).toBe(true)
          expect(
            validate(
              printedOnce({ annotation: { 'collector.type': 'MOTHER' } }),
              params
            )
          ).toBe(true)
          expect(
            validate(
              event.hasAction(ActionType.PRINT_CERTIFICATE).maxCount(1),
              params
            )
          ).toBe(true)
        }
      )
    })
  })
})

describe('date comparisons against an action', () => {
  const DAY = 24 * 60 * 60 * 1000
  const today = new Date()
  const daysAgo = (n: number) => new Date(today.getTime() - n * DAY)
  // The event happened 45 days ago; day N after it is (45 - N) days ago.
  const dob = formatISO(daysAgo(45), { representation: 'date' })
  const onDay = (n: number) => daysAgo(45 - n).toISOString()

  const action = (
    type: ActionType,
    day: number,
    extra: Record<string, unknown> = {}
  ) => ({
    id: `${type}-${day}` as UUID,
    type,
    createdAt: onDay(day),
    createdBy: '12345',
    createdByUserType: TokenUserType.enum.user,
    createdByRole: 'some-role',
    declaration: {},
    createdAtLocation: '123456' as UUID,
    status: ActionStatus.Accepted,
    transactionId: '123456',
    ...extra
  })

  const params = (actions: ReturnType<typeof action>[]) => ({
    $now: formatISO(today, { representation: 'date' }),
    $online: false,
    $form: { 'child.dob': dob },
    $event: {
      id: '123' as UUID,
      type: 'birth',
      trackingId: 'TEST12',
      createdAt: onDay(0),
      updatedAt: onDay(0),
      actions
    }
  })

  const onTimeIfDeclaredWithin30Days = field('child.dob')
    .isAfter()
    .days(30)
    .beforeAction(event.firstAction(ActionType.DECLARE))

  it('compares against today until the action has happened', () => {
    expect(validate(onTimeIfDeclaredWithin30Days, params([]))).toBe(false)
  })

  it('compares against the first matching action', () => {
    expect(
      validate(
        onTimeIfDeclaredWithin30Days,
        params([
          action(ActionType.DECLARE, 10),
          action(ActionType.REJECT, 40),
          action(ActionType.DECLARE, 44)
        ])
      )
    ).toBe(true)
    expect(
      validate(
        onTimeIfDeclaredWithin30Days,
        params([action(ActionType.DECLARE, 31)])
      )
    ).toBe(false)
  })

  it('compares against the last matching action', () => {
    const lastDeclare = field('child.dob')
      .isAfter()
      .days(30)
      .beforeAction(event.lastAction(ActionType.DECLARE))
    expect(
      validate(
        lastDeclare,
        params([action(ActionType.DECLARE, 10), action(ActionType.DECLARE, 44)])
      )
    ).toBe(false)
  })

  it('takes whichever of several action types came first', () => {
    const notifyOrDeclare = field('child.dob')
      .isAfter()
      .days(30)
      .beforeAction(event.firstAction(ActionType.NOTIFY, ActionType.DECLARE))
    expect(
      validate(
        notifyOrDeclare,
        params([action(ActionType.NOTIFY, 5), action(ActionType.DECLARE, 40)])
      )
    ).toBe(true)
  })

  it('matches custom actions by customActionType', () => {
    const received = field('child.dob')
      .isAfter()
      .days(30)
      .beforeAction(
        event.firstAction({
          type: ActionType.CUSTOM,
          customActionType: 'RECEIVE'
        })
      )
    expect(
      validate(
        received,
        params([
          action(ActionType.CUSTOM, 5, { customActionType: 'OTHER' }),
          action(ActionType.CUSTOM, 40, { customActionType: 'RECEIVE' })
        ])
      )
    ).toBe(false)
    expect(
      validate(
        received,
        params([action(ActionType.CUSTOM, 5, { customActionType: 'RECEIVE' })])
      )
    ).toBe(true)
  })

  it('rejects anchors that cannot match a specific action', () => {
    // @ts-expect-error at least one action is required
    event.firstAction()
    // @ts-expect-error a bare CUSTOM would match every custom action
    event.firstAction(ActionType.CUSTOM)
    // @ts-expect-error a custom action must name its customActionType
    event.lastAction({ type: ActionType.CUSTOM })
    // @ts-expect-error customActionType is only for custom actions
    event.firstAction({ type: ActionType.DECLARE, customActionType: 'X' })
  })

  /** A request and the country config's reply to it, as the events service stores them. */
  const confirmed = (
    type: ActionType,
    day: number,
    outcome: typeof ActionStatus.Accepted | typeof ActionStatus.Rejected,
    replyDay = day
  ) => [
    action(type, day, { status: ActionStatus.Requested }),
    action(type, replyDay, {
      id: `${type}-${day}-${outcome}` as UUID,
      status: outcome,
      originalActionId: `${type}-${day}` as UUID
    })
  ]

  it('skips an action that the country config rejected', () => {
    expect(
      validate(
        onTimeIfDeclaredWithin30Days,
        params([
          ...confirmed(ActionType.DECLARE, 10, ActionStatus.Rejected),
          ...confirmed(ActionType.DECLARE, 40, ActionStatus.Accepted)
        ])
      )
    ).toBe(false)
  })

  it('skips an action that the country config has not accepted yet', () => {
    expect(
      validate(
        onTimeIfDeclaredWithin30Days,
        params([
          action(ActionType.DECLARE, 10, { status: ActionStatus.Requested })
        ])
      )
    ).toBe(false)
  })

  it('uses an action once the country config accepts it', () => {
    expect(
      validate(
        onTimeIfDeclaredWithin30Days,
        params(confirmed(ActionType.DECLARE, 10, ActionStatus.Accepted))
      )
    ).toBe(true)
  })

  it('uses the date of the request when the country config accepts it later', () => {
    expect(
      validate(
        onTimeIfDeclaredWithin30Days,
        params(confirmed(ActionType.DECLARE, 10, ActionStatus.Accepted, 40))
      )
    ).toBe(true)
  })
})

describe('date comparisons against the local date of an action', () => {
  // Local times, so that the tests hold in any time zone the tests run in
  const declaredAt = (hours: number, minutes: number) =>
    new Date(2026, 1, 10, hours, minutes).toISOString()

  const params = (dob: string, createdAt?: string) => ({
    $now: '2026-02-10',
    $online: false,
    $form: { 'child.dob': dob },
    $event: {
      id: '123' as UUID,
      type: 'birth',
      trackingId: 'TEST12',
      createdAt: declaredAt(0, 0),
      updatedAt: declaredAt(0, 0),
      actions: createdAt
        ? [
            {
              id: 'declare' as UUID,
              type: ActionType.DECLARE,
              createdAt,
              createdBy: '12345',
              createdByUserType: TokenUserType.enum.user,
              createdByRole: 'some-role',
              declaration: {},
              createdAtLocation: '123456' as UUID,
              status: ActionStatus.Accepted,
              transactionId: '123456'
            }
          ]
        : []
    }
  })

  it('gives the same result after the action as in the form on that day', () => {
    // After midnight local time, the UTC date is the day before in a UTC+ zone
    const onTime = field('child.dob')
      .isAfter()
      .days(30)
      .beforeAction(event.firstAction(ActionType.DECLARE))
    const dob = '2026-01-11'

    expect(validate(onTime, params(dob))).toBe(false)
    expect(validate(onTime, params(dob, declaredAt(0, 30)))).toBe(false)
  })

  it('ignores the time of day of the action', () => {
    const lateBy30Days = field('child.dob')
      .isBefore()
      .days(30)
      .beforeAction(event.firstAction(ActionType.DECLARE))

    expect(
      validate(lateBy30Days, params('2026-01-11', declaredAt(15, 0)))
    ).toBe(false)
    expect(
      validate(lateBy30Days, params('2026-01-10', declaredAt(15, 0)))
    ).toBe(true)
    expect(validate(lateBy30Days, params('2026-01-11'))).toBe(false)
  })

  // Declared on 2026-02-10, so the boundaries are 2026-01-11 and 2026-03-12
  const declared = declaredAt(12, 0)
  const declare = event.firstAction(ActionType.DECLARE)

  it.each([
    ['isAfter().days(30).beforeAction()', '2026-01-12', '2026-01-11'],
    ['isBefore().days(30).beforeAction()', '2026-01-10', '2026-01-11'],
    ['isAfter().days(30).afterAction()', '2026-03-13', '2026-03-12'],
    ['isBefore().days(30).afterAction()', '2026-03-11', '2026-03-12']
  ])('%s is true on %s and false on %s', (name, trueOn, falseOn) => {
    const conditionals = {
      'isAfter().days(30).beforeAction()': field('child.dob')
        .isAfter()
        .days(30)
        .beforeAction(declare),
      'isBefore().days(30).beforeAction()': field('child.dob')
        .isBefore()
        .days(30)
        .beforeAction(declare),
      'isAfter().days(30).afterAction()': field('child.dob')
        .isAfter()
        .days(30)
        .afterAction(declare),
      'isBefore().days(30).afterAction()': field('child.dob')
        .isBefore()
        .days(30)
        .afterAction(declare)
    }
    const conditional = conditionals[name as keyof typeof conditionals]

    expect(validate(conditional, params(trueOn, declared))).toBe(true)
    expect(validate(conditional, params(falseOn, declared))).toBe(false)
  })
})

describe('date comparisons against an action', () => {
  const DAY = 24 * 60 * 60 * 1000
  const today = new Date()
  const daysAgo = (n: number) => new Date(today.getTime() - n * DAY)
  // The event happened 45 days ago; day N after it is (45 - N) days ago.
  const dob = formatISO(daysAgo(45), { representation: 'date' })
  const onDay = (n: number) => daysAgo(45 - n).toISOString()

  const action = (
    type: ActionType,
    day: number,
    extra: Record<string, unknown> = {}
  ) => ({
    id: `${type}-${day}` as UUID,
    type,
    createdAt: onDay(day),
    createdBy: '12345',
    createdByUserType: TokenUserType.enum.user,
    createdByRole: 'some-role',
    declaration: {},
    createdAtLocation: '123456' as UUID,
    status: ActionStatus.Accepted,
    transactionId: '123456',
    ...extra
  })

  const params = (actions: ReturnType<typeof action>[]) => ({
    $now: formatISO(today, { representation: 'date' }),
    $online: false,
    $form: { 'child.dob': dob },
    $event: {
      id: '123' as UUID,
      type: 'birth',
      trackingId: 'TEST12',
      createdAt: onDay(0),
      updatedAt: onDay(0),
      actions
    }
  })

  const onTimeIfDeclaredWithin30Days = field('child.dob')
    .isAfter()
    .days(30)
    .beforeAction(event.firstAction(ActionType.DECLARE))

  it('compares against today until the action has happened', () => {
    expect(validate(onTimeIfDeclaredWithin30Days, params([]))).toBe(false)
  })

  it('compares against the first matching action', () => {
    expect(
      validate(
        onTimeIfDeclaredWithin30Days,
        params([
          action(ActionType.DECLARE, 10),
          action(ActionType.REJECT, 40),
          action(ActionType.DECLARE, 44)
        ])
      )
    ).toBe(true)
    expect(
      validate(
        onTimeIfDeclaredWithin30Days,
        params([action(ActionType.DECLARE, 31)])
      )
    ).toBe(false)
  })

  it('compares against the last matching action', () => {
    const lastDeclare = field('child.dob')
      .isAfter()
      .days(30)
      .beforeAction(event.lastAction(ActionType.DECLARE))
    expect(
      validate(
        lastDeclare,
        params([action(ActionType.DECLARE, 10), action(ActionType.DECLARE, 44)])
      )
    ).toBe(false)
  })

  it('takes whichever of several action types came first', () => {
    const notifyOrDeclare = field('child.dob')
      .isAfter()
      .days(30)
      .beforeAction(event.firstAction(ActionType.NOTIFY, ActionType.DECLARE))
    expect(
      validate(
        notifyOrDeclare,
        params([action(ActionType.NOTIFY, 5), action(ActionType.DECLARE, 40)])
      )
    ).toBe(true)
  })

  it('matches custom actions by customActionType', () => {
    const received = field('child.dob')
      .isAfter()
      .days(30)
      .beforeAction(
        event.firstAction({
          type: ActionType.CUSTOM,
          customActionType: 'RECEIVE'
        })
      )
    expect(
      validate(
        received,
        params([
          action(ActionType.CUSTOM, 5, { customActionType: 'OTHER' }),
          action(ActionType.CUSTOM, 40, { customActionType: 'RECEIVE' })
        ])
      )
    ).toBe(false)
    expect(
      validate(
        received,
        params([action(ActionType.CUSTOM, 5, { customActionType: 'RECEIVE' })])
      )
    ).toBe(true)
  })

  it('rejects anchors that cannot match a specific action', () => {
    // @ts-expect-error at least one action is required
    event.firstAction()
    // @ts-expect-error a bare CUSTOM would match every custom action
    event.firstAction(ActionType.CUSTOM)
    // @ts-expect-error a custom action must name its customActionType
    event.lastAction({ type: ActionType.CUSTOM })
    // @ts-expect-error customActionType is only for custom actions
    event.firstAction({ type: ActionType.DECLARE, customActionType: 'X' })
  })

  /** A request and the country config's reply to it, as the events service stores them. */
  const confirmed = (
    type: ActionType,
    day: number,
    outcome: typeof ActionStatus.Accepted | typeof ActionStatus.Rejected,
    replyDay = day
  ) => [
    action(type, day, { status: ActionStatus.Requested }),
    action(type, replyDay, {
      id: `${type}-${day}-${outcome}` as UUID,
      status: outcome,
      originalActionId: `${type}-${day}` as UUID
    })
  ]

  it('skips an action that the country config rejected', () => {
    expect(
      validate(
        onTimeIfDeclaredWithin30Days,
        params([
          ...confirmed(ActionType.DECLARE, 10, ActionStatus.Rejected),
          ...confirmed(ActionType.DECLARE, 40, ActionStatus.Accepted)
        ])
      )
    ).toBe(false)
  })

  it('skips an action that the country config has not accepted yet', () => {
    expect(
      validate(
        onTimeIfDeclaredWithin30Days,
        params([
          action(ActionType.DECLARE, 10, { status: ActionStatus.Requested })
        ])
      )
    ).toBe(false)
  })

  it('uses an action once the country config accepts it', () => {
    expect(
      validate(
        onTimeIfDeclaredWithin30Days,
        params(confirmed(ActionType.DECLARE, 10, ActionStatus.Accepted))
      )
    ).toBe(true)
  })

  it('uses the date of the request when the country config accepts it later', () => {
    expect(
      validate(
        onTimeIfDeclaredWithin30Days,
        params(confirmed(ActionType.DECLARE, 10, ActionStatus.Accepted, 40))
      )
    ).toBe(true)
  })
})

describe('date comparisons against the local date of an action', () => {
  // Local times, so that the tests hold in any time zone the tests run in
  const declaredAt = (hours: number, minutes: number) =>
    new Date(2026, 1, 10, hours, minutes).toISOString()

  const params = (dob: string, createdAt?: string) => ({
    $now: '2026-02-10',
    $online: false,
    $form: { 'child.dob': dob },
    $event: {
      id: '123' as UUID,
      type: 'birth',
      trackingId: 'TEST12',
      createdAt: declaredAt(0, 0),
      updatedAt: declaredAt(0, 0),
      actions: createdAt
        ? [
            {
              id: 'declare' as UUID,
              type: ActionType.DECLARE,
              createdAt,
              createdBy: '12345',
              createdByUserType: TokenUserType.enum.user,
              createdByRole: 'some-role',
              declaration: {},
              createdAtLocation: '123456' as UUID,
              status: ActionStatus.Accepted,
              transactionId: '123456'
            }
          ]
        : []
    }
  })

  it('gives the same result after the action as in the form on that day', () => {
    // After midnight local time, the UTC date is the day before in a UTC+ zone
    const onTime = field('child.dob')
      .isAfter()
      .days(30)
      .beforeAction(event.firstAction(ActionType.DECLARE))
    const dob = '2026-01-11'

    expect(validate(onTime, params(dob))).toBe(false)
    expect(validate(onTime, params(dob, declaredAt(0, 30)))).toBe(false)
  })

  it('ignores the time of day of the action', () => {
    const lateBy30Days = field('child.dob')
      .isBefore()
      .days(30)
      .beforeAction(event.firstAction(ActionType.DECLARE))

    expect(
      validate(lateBy30Days, params('2026-01-11', declaredAt(15, 0)))
    ).toBe(false)
    expect(
      validate(lateBy30Days, params('2026-01-10', declaredAt(15, 0)))
    ).toBe(true)
    expect(validate(lateBy30Days, params('2026-01-11'))).toBe(false)
  })

  // Declared on 2026-02-10, so the boundaries are 2026-01-11 and 2026-03-12
  const declared = declaredAt(12, 0)
  const declare = event.firstAction(ActionType.DECLARE)

  it.each([
    ['isAfter().days(30).beforeAction()', '2026-01-12', '2026-01-11'],
    ['isBefore().days(30).beforeAction()', '2026-01-10', '2026-01-11'],
    ['isAfter().days(30).afterAction()', '2026-03-13', '2026-03-12'],
    ['isBefore().days(30).afterAction()', '2026-03-11', '2026-03-12']
  ])('%s is true on %s and false on %s', (name, trueOn, falseOn) => {
    const conditionals = {
      'isAfter().days(30).beforeAction()': field('child.dob')
        .isAfter()
        .days(30)
        .beforeAction(declare),
      'isBefore().days(30).beforeAction()': field('child.dob')
        .isBefore()
        .days(30)
        .beforeAction(declare),
      'isAfter().days(30).afterAction()': field('child.dob')
        .isAfter()
        .days(30)
        .afterAction(declare),
      'isBefore().days(30).afterAction()': field('child.dob')
        .isBefore()
        .days(30)
        .afterAction(declare)
    }
    const conditional = conditionals[name as keyof typeof conditionals]

    expect(validate(conditional, params(trueOn, declared))).toBe(true)
    expect(validate(conditional, params(falseOn, declared))).toBe(false)
  })
})

describe('"valid name" conditionals', () => {
  describe('Valid names', () => {
    it('Only firstname and surname', () => {
      const params = {
        $form: { 'child.firstname': 'Mike', 'child.surname': 'Ross' },
        $now: formatISO(new Date(), { representation: 'date' }),
        $locations: [],
        $online: false
      }
      expect(
        validate(
          and(
            field('child').get('firstname').isValidEnglishName(),
            field('child').get('middlename').isValidEnglishName(),
            field('child').get('surname').isValidEnglishName()
          ),
          params
        )
      ).toBe(true)
    })
    it('should pass for empty string', () => {
      const validName = ''
      const params = {
        $form: { 'child.firstName': validName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $locations: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(true)
    })

    it('should pass for a single-word name', () => {
      const validName = 'John'
      const params = {
        $form: { 'child.firstName': validName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(true)
    })

    it('should pass for a two-word name', () => {
      const validName = 'John Doe'
      const params = {
        $form: { 'child.firstName': validName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(true)
    })

    it('should pass for a hyphenated name', () => {
      const validName = 'Anne-Marie'
      const params = {
        $form: { 'child.firstName': validName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(true)
    })

    it('should pass when name is enclosed in brackets', () => {
      const validName = '(John-Doe)'
      const params = {
        $form: { 'child.firstName': validName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(true)
    })

    it('should pass when brackets are around part of the name', () => {
      const validName = '(John) Doe'
      const params = {
        $form: { 'child.firstName': validName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(true)
    })

    it('should pass when brackets enclose the middle name', () => {
      const validName = 'John (Denver) Doe'
      const params = {
        $form: { 'child.firstName': validName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(true)
    })

    it('should pass when brackets enclose the last name', () => {
      const validName = 'John (Doe)'
      const params = {
        $form: { 'child.firstName': validName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(true)
    })

    it('should fail when name contains an underscore', () => {
      const invalidName = 'John_Doe'
      const params = {
        $form: { 'child.firstName': invalidName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(false)
    })

    it('should pass when name contains a number', () => {
      const validName = 'John 3rd'
      const params = {
        $form: { 'child.firstName': validName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(true)
    })

    it('should pass when name starts with a number', () => {
      const validName = "10th John The Alex'ander"
      const params = {
        $form: { 'child.firstName': validName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(true)
    })

    it('should pass when name contains an apostrophe', () => {
      const validName = "John O'conor"
      const params = {
        $form: { 'child.firstName': validName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(true)
    })
  })

  describe('Invalid names', () => {
    it('should fail when brackets are empty', () => {
      const invalidName = '()'
      const params = {
        $form: { 'child.firstName': invalidName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(false)
    })

    it('should fail when brackets are wrongly placed at the end', () => {
      const invalidName = 'John Doe()'
      const params = {
        $form: { 'child.firstName': invalidName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(false)
    })

    it('should fail when brackets are not properly closed', () => {
      const invalidName = 'John (Doe'
      const params = {
        $form: { 'child.firstName': invalidName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(false)
    })

    it('should fail when brackets are improperly nested', () => {
      const invalidName = 'John (Doe))'
      const params = {
        $form: { 'child.firstName': invalidName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(false)
    })

    it('should fail when name contains a Bengali digit', () => {
      const invalidName = 'John১'
      const params = {
        $form: { 'child.firstName': invalidName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(false)
    })

    it('should fail when name contains non-Latin characters', () => {
      const invalidName = 'জন'
      const params = {
        $form: { 'child.firstName': invalidName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(false)
    })

    it('should fail when name contains commas', () => {
      const invalidName = ',,,'
      const params = {
        $form: { 'child.firstName': invalidName },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.firstName').isValidEnglishName(), params)
      ).toBe(false)
    })
  })
})

describe('"range number" conditional', () => {
  describe('Valid range', () => {
    it('should pass when the number is at the lower boundary', () => {
      const validRange = 0
      const params = {
        $form: { 'child.weightAtBirth': validRange },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.weightAtBirth').isBetween(0, 10), params)
      ).toBe(true)
    })

    it('should pass when the number is at the upper boundary', () => {
      const validRange = 10
      const params = {
        $form: { 'child.weightAtBirth': validRange },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.weightAtBirth').isBetween(0, 10), params)
      ).toBe(true)
    })

    it('should pass when the number is within the range', () => {
      const validRange = 5
      const params = {
        $form: { 'child.weightAtBirth': validRange },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.weightAtBirth').isBetween(0, 10), params)
      ).toBe(true)
    })
  })

  describe('Invalid range', () => {
    it('should fail when the number is below the lower boundary', () => {
      const invalidRange = -1
      const params = {
        $form: { 'child.weightAtBirth': invalidRange },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.weightAtBirth').isBetween(0, 10), params)
      ).toBe(false)
    })

    it('should fail when the number is above the upper boundary', () => {
      const invalidRange = 11
      const params = {
        $form: { 'child.weightAtBirth': invalidRange },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.weightAtBirth').isBetween(0, 10), params)
      ).toBe(false)
    })
  })

  describe('Edge cases', () => {
    it('should pass for a decimal number within range', () => {
      const validRange = 5.5
      const params = {
        $form: { 'child.weightAtBirth': validRange },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.weightAtBirth').isBetween(0, 10), params)
      ).toBe(true)
    })

    it('should fail for a decimal number below the range', () => {
      const invalidRange = -0.1
      const params = {
        $form: { 'child.weightAtBirth': invalidRange },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.weightAtBirth').isBetween(0, 10), params)
      ).toBe(false)
    })

    it('should fail for a decimal number above the range', () => {
      const invalidRange = 10.1
      const params = {
        $form: { 'child.weightAtBirth': invalidRange },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('child.weightAtBirth').isBetween(0, 10), params)
      ).toBe(false)
    })
  })

  describe('Different field names', () => {
    it('should pass validation for an alternative field name', () => {
      const validRange = 7
      const params = {
        $form: { 'adult.heightInFeet': validRange },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('adult.heightInFeet').isBetween(5, 8), params)
      ).toBe(true)
    })

    it('should fail validation for an alternative field name', () => {
      const invalidRange = 4
      const params = {
        $form: { 'adult.heightInFeet': invalidRange },
        $now: formatISO(new Date(), { representation: 'date' }),
        $leafAdminStructureLocationIds: [],
        $online: false
      }
      expect(
        validate(field('adult.heightInFeet').isBetween(5, 8), params)
      ).toBe(false)
    })
  })
})

describe('Matches conditional validation', () => {
  const PHONE_NUMBER_REGEX = '^0(7|9)[0-9]{8}$'
  it('should pass validation for existing phone number starting with 07', () => {
    const params = {
      $form: { 'applicant.phoneNo': '0733445566' },
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
    expect(
      validate(field('applicant.phoneNo').matches(PHONE_NUMBER_REGEX), params)
    ).toBe(true)
  })

  it('should pass validation for different phone number starting with 09', () => {
    const params = {
      $form: { 'applicant.phoneNo': '0933445566' },
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
    expect(
      validate(field('applicant.phoneNo').matches(PHONE_NUMBER_REGEX), params)
    ).toBe(true)
  })

  it('should fail validation for phone number starting with 05', () => {
    const params = {
      $form: { 'applicant.phoneNo': '0533445566' },
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
    expect(
      validate(field('applicant.phoneNo').matches(PHONE_NUMBER_REGEX), params)
    ).toBe(false)
  })

  it('should fail validation for phone number shorter than 10 digits', () => {
    const params = {
      $form: { 'applicant.phoneNo': '07334455' }, // Only 8 digits
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
    expect(
      validate(field('applicant.phoneNo').matches(PHONE_NUMBER_REGEX), params)
    ).toBe(false)
  })

  it('should fail validation for phone number longer than 10 digits', () => {
    const params = {
      $form: { 'applicant.phoneNo': '073344556677' }, // 12 digits
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
    expect(
      validate(field('applicant.phoneNo').matches(PHONE_NUMBER_REGEX), params)
    ).toBe(false)
  })

  it('should fail validation for phone number without leading 0', () => {
    const params = {
      $form: { 'applicant.phoneNo': '733445566' }, // Missing leading 0
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
    expect(
      validate(field('applicant.phoneNo').matches(PHONE_NUMBER_REGEX), params)
    ).toBe(false)
  })

  it('should fail validation for non-numeric input', () => {
    const params = {
      $form: { 'applicant.phoneNo': '07A3445566' }, // Contains a letter
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
    expect(
      validate(field('applicant.phoneNo').matches(PHONE_NUMBER_REGEX), params)
    ).toBe(false)
  })

  it('should fail validation for phone number not starting with 07 or 09', () => {
    const params = {
      $form: { 'applicant.phoneNo': '08334455667' }, // Invalid prefix
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
    expect(
      validate(field('applicant.phoneNo').matches(PHONE_NUMBER_REGEX), params)
    ).toBe(false)
  })

  it('should fail validation for phone number with incorrect length (too short)', () => {
    const params = {
      $form: { 'applicant.phoneNo': '073344556' }, // 9 digits only
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
    expect(
      validate(field('applicant.phoneNo').matches(PHONE_NUMBER_REGEX), params)
    ).toBe(false)
  })

  it('should fail validation for phone number with incorrect length (too long)', () => {
    const params = {
      $form: { 'applicant.phoneNo': '073344556677' }, // 12 digits
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
    expect(
      validate(field('applicant.phoneNo').matches(PHONE_NUMBER_REGEX), params)
    ).toBe(false)
  })

  it('should fail validation for phone number with spaces when strict regex is used', () => {
    const params = {
      $form: { 'applicant.phoneNo': '07 334455667' }, // Spaces not allowed
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
    expect(
      validate(field('applicant.phoneNo').matches(PHONE_NUMBER_REGEX), params)
    ).toBe(false)
  })

  it('should fail validation for phone number containing non-numeric characters', () => {
    const params = {
      $form: { 'applicant.phoneNo': '07A34455667' }, // Contains letter
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
    expect(
      validate(field('applicant.phoneNo').matches(PHONE_NUMBER_REGEX), params)
    ).toBe(false)
  })
})

describe('Subfield nesting', () => {
  it('allows you to validate nested fields of more complex data', () => {
    const params = {
      $form: { 'applicant.http': { success: true } },
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
    expect(
      validate(field('applicant.http').get('success').isEqualTo(true), params)
    ).toBe(true)
  })

  it('is supported by other conditionals', () => {
    expect(
      validate(
        or(
          field('applicant.name').get('firstname').isValidEnglishName(),
          field('applicant.name').get('middlename').isValidEnglishName(),
          field('applicant.name').get('surname').isValidEnglishName()
        ),
        {
          $form: {
            'applicant.name': { firstname: '', middlename: '', surname: '' }
          },
          $now: formatISO(new Date(), { representation: 'date' }),
          $leafAdminStructureLocationIds: [],
          $online: false
        }
      )
    ).toBe(true)
    expect(
      validate(
        or(
          field('applicant.name').get('firstname').isValidEnglishName(),
          field('applicant.name').get('middlename').isValidEnglishName(),
          field('applicant.name').get('surname').isValidEnglishName()
        ),
        {
          $form: {
            'applicant.name': { firstname: '', middlename: 'Riku', surname: '' }
          },
          $now: formatISO(new Date(), { representation: 'date' }),
          $leafAdminStructureLocationIds: [],
          $online: false
        }
      )
    ).toBe(true)
    expect(
      validate(
        and(
          field('applicant.name').get('firstname').isValidEnglishName(),
          field('applicant.name').get('middlename').isValidEnglishName(),
          field('applicant.name').get('surname').isValidEnglishName()
        ),
        {
          $form: {
            'applicant.name': { firstname: '', middlename: 'Riku', surname: '' }
          },
          $now: formatISO(new Date(), { representation: 'date' }),
          $leafAdminStructureLocationIds: [],
          $online: false
        }
      )
    ).toBe(true)
    expect(
      validate(
        and(
          field('applicant.name').get('firstname').isValidEnglishName(),
          field('applicant.name').get('middlename').isValidEnglishName(),
          field('applicant.name').get('surname').isValidEnglishName()
        ),
        {
          $form: {
            'applicant.name': {
              firstname: 'Riku',
              middlename: 'Riku',
              surname: 'Riku'
            }
          },
          $now: formatISO(new Date(), { representation: 'date' }),
          $leafAdminStructureLocationIds: [],
          $online: false
        }
      )
    ).toBe(true)
  })
})

describe('isGreaterThan and isLessThan conditionals', () => {
  // --------- isGreaterThan with another field ----------
  it('should fail validation when numberOfChildren is not greater than numberOfDependents', () => {
    const params = {
      $form: {
        'family.numberOfChildren': 2,
        'family.numberOfDependents': 3
      },
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }

    expect(
      validate(
        field('family.numberOfChildren').isGreaterThan({
          $$field: 'family.numberOfDependents',
          $$subfield: []
        }),
        params
      )
    ).toBe(false)
  })

  it('should pass validation when numberOfChildren is greater than numberOfDependents', () => {
    const params = {
      $form: {
        'family.numberOfChildren': 5,
        'family.numberOfDependents': 3
      },
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }

    expect(
      validate(
        field('family.numberOfChildren').isGreaterThan({
          $$field: 'family.numberOfDependents',
          $$subfield: []
        }),
        params
      )
    ).toBe(true)
  })

  // --------- isGreaterThan with a number ----------
  it('should fail validation when salary is not greater than 10000', () => {
    const params = {
      $form: { 'employee.salary': 8000 },
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }

    expect(
      validate(field('employee.salary').isGreaterThan(10000), params)
    ).toBe(false)
  })

  it('should pass validation when salary is greater than 10000', () => {
    const params = {
      $form: { 'employee.salary': 15000 },
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }

    expect(
      validate(field('employee.salary').isGreaterThan(10000), params)
    ).toBe(true)
  })

  // --------- isLessThan with another field ----------
  it('should fail validation when yearsMarried is not less than yearsSinceGraduation', () => {
    const params = {
      $form: {
        'person.yearsMarried': 15,
        'person.yearsSinceGraduation': 10
      },
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }

    expect(
      validate(
        field('person.yearsMarried').isLessThan({
          $$field: 'person.yearsSinceGraduation',
          $$subfield: []
        }),
        params
      )
    ).toBe(false)
  })

  it('should pass validation when yearsMarried is less than yearsSinceGraduation', () => {
    const params = {
      $form: {
        'person.yearsMarried': 5,
        'person.yearsSinceGraduation': 10
      },
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }

    expect(
      validate(
        field('person.yearsMarried').isLessThan({
          $$field: 'person.yearsSinceGraduation',
          $$subfield: []
        }),
        params
      )
    ).toBe(true)
  })

  // --------- isLessThan with a number ----------
  it('should fail validation when vacationDays is not less than 30', () => {
    const params = {
      $form: { 'employee.vacationDays': 45 },
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }

    expect(
      validate(field('employee.vacationDays').isLessThan(30), params)
    ).toBe(false)
  })

  it('should pass validation when vacationDays is less than 30', () => {
    const params = {
      $form: { 'employee.vacationDays': 15 },
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }

    expect(
      validate(field('employee.vacationDays').isLessThan(30), params)
    ).toBe(true)
  })

  it('should fail validation when salary is equal to 10000', () => {
    const params = {
      $form: { 'employee.salary': 10000 },
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
    expect(
      validate(field('employee.salary').isGreaterThan(10000), params)
    ).toBe(false)
  })
})

describe('customClientValidator', () => {
  function params(form: EventState): FormConditionalParameters {
    return {
      $form: form,
      $now: formatISO(new Date(), { representation: 'date' }),
      $leafAdminStructureLocationIds: [],
      $online: false
    }
  }

  it('validates using an inline custom function (LUHN-style check)', () => {
    // Simple even-digit-sum validator as a stand-in for a real LUHN check
    const isEvenDigitSum = (value: unknown) => {
      const digits = String(value).split('').map(Number)
      return digits.reduce((sum, d) => sum + d, 0) % 2 === 0
    }

    const validator = field('nid').customClientValidator(isEvenDigitSum)

    // "123" → digit sum 6 → even → valid
    expect(validate(validator, params({ nid: '123' } as EventState))).toBe(true)
    // "124" → digit sum 7 → odd → invalid
    expect(validate(validator, params({ nid: '124' } as EventState))).toBe(
      false
    )
  })

  it('receives the full form context as the second argument', () => {
    const sumEqualsTarget = (value: unknown, context: unknown) => {
      const ctx = context as FormConditionalParameters
      return Number(value) + Number(ctx.$form['b']) === 10
    }

    const validator = field('a').customClientValidator(sumEqualsTarget)

    expect(
      validate(validator, params({ a: '3', b: '7' } as unknown as EventState))
    ).toBe(true)
    expect(
      validate(validator, params({ a: '3', b: '8' } as unknown as EventState))
    ).toBe(false)
  })

  it('can be combined with and/or connectors', () => {
    const isLong = (value: unknown) => String(value).length >= 5
    const startsWithA = (value: unknown) => String(value).startsWith('A')

    expect(
      validate(
        and(
          field('code').customClientValidator(isLong),
          field('code').customClientValidator(startsWithA)
        ),
        params({ code: 'ABCDE' } as EventState)
      )
    ).toBe(true)

    expect(
      validate(
        and(
          field('code').customClientValidator(isLong),
          field('code').customClientValidator(startsWithA)
        ),
        params({ code: 'BCD' } as EventState)
      )
    ).toBe(false)
  })
})

describe('customClientEvaluation', () => {
  it('serialises the function into a FieldReference descriptor with $$code', () => {
    const computation = (value: unknown) => Number(value) * 2
    const descriptor = field('amount').customClientEvaluation(computation)

    expect(descriptor).toMatchObject({
      $$field: 'amount',
      $$code: expect.stringContaining('Number(value)')
    })
  })

  it('descriptor $$code can be deserialised and executed correctly', () => {
    const sumWithContext = (value: unknown, context: unknown) => {
      const ctx = context as FormConditionalParameters
      return Number(value) + Number(ctx.$form['b'])
    }

    const descriptor = field('a').customClientEvaluation(sumWithContext)

    const result = compileClientFunction(descriptor.$$code)(3, {
      $form: { a: 3, b: 7 },
      $now: '2024-01-01',
      $online: true,
      $leafAdminStructureLocationIds: []
    })

    expect(result).toBe(10)
  })
})
