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
import { SystemContext, TokenUserType, UUID } from '@opencrvs/commons'
import {
  ActionType,
  AddressType,
  EventConfig,
  EventIndex,
  eventQueryDataGenerator,
  FieldConfig,
  FieldType
} from '@opencrvs/commons/events'
import {
  ChildOnboardingEvent,
  tennisClubMembershipEvent
} from '@opencrvs/commons/fixtures'
import { setupTestCase } from '@events/tests/utils'
import { TrpcUserContext } from '../../context'
import {
  collectLocationIds,
  decodeEventIndex,
  encodeEventIndex,
  getEventIndexWithAdministrativeHierarchy,
  getEventIndexWithoutLocationHierarchy,
  resolveRecordActionScopeToIds
} from './utils'

describe('EventIndex utils', () => {
  const eventConfig = tennisClubMembershipEvent
  const eventIndex = eventQueryDataGenerator({
    declaration: {
      'applicant.name': {
        firstname: 'John',
        surname: 'Doe'
      },
      'applicant.dob': '1990-01-01'
    }
  })

  const encodedEventIndex = encodeEventIndex(eventIndex, eventConfig)

  test('encodes EventIndex', () => {
    expect(encodedEventIndex.declaration).toEqual({
      applicant____name: {
        firstname: 'John',
        surname: 'Doe',
        __fullname: 'John Doe'
      },
      applicant____dob: '1990-01-01'
    })
  })

  test('decodes EventIndex', () => {
    const decodedEventIndex = decodeEventIndex(encodedEventIndex)
    expect(decodedEventIndex.declaration).toEqual({
      'applicant.name': {
        firstname: 'John',
        surname: 'Doe'
      },
      'applicant.dob': '1990-01-01'
    })
  })

  test('encodes a cleared name field as null', () => {
    const encoded = encodeEventIndex(
      eventQueryDataGenerator({ declaration: { 'applicant.name': null } }),
      eventConfig
    )

    expect(encoded.declaration).toEqual({ applicant____name: null })
  })
})

describe('resolveRecordActionScopeToIds()', () => {
  const user = {
    id: 'a3e0b4c7-1f2d-4a58-9c3b-6d7e8f901234' as UUID,
    primaryOfficeId: 'b4f1c5d8-2e3a-4b69-8d4c-7e8f90123456' as UUID,
    administrativeAreaId: 'c5a2d6e9-3f4b-4c7a-9e5d-8f9012345678' as UUID
  } as TrpcUserContext

  test('resolves createdIn: location to the user primary office', () => {
    expect(
      resolveRecordActionScopeToIds(
        { type: 'record.search', options: { createdIn: 'location' } },
        user
      ).options?.createdIn
    ).toBe(user.primaryOfficeId)
  })

  test('resolves createdIn: administrativeArea to the user administrative area', () => {
    expect(
      resolveRecordActionScopeToIds(
        {
          type: 'record.search',
          options: { createdIn: 'administrativeArea' }
        },
        user
      ).options?.createdIn
    ).toBe(user.administrativeAreaId)
  })

  test('resolves createdIn: all to no filter', () => {
    expect(
      resolveRecordActionScopeToIds(
        { type: 'record.search', options: { createdIn: 'all' } },
        user
      ).options?.createdIn
    ).toBeUndefined()
  })

  test('throws for placeOfEvent: location when the user has no primary office', () => {
    const systemClient = SystemContext.parse({
      id: 'd6b3e7f0-4a5c-4d8b-8f6e-901234567890',
      type: TokenUserType.enum.system
    })

    expect(() =>
      resolveRecordActionScopeToIds(
        { type: 'record.search', options: { placeOfEvent: 'location' } },
        systemClient
      )
    ).toThrow(
      'The "location" jurisdiction filter needs a primary office, but the user has none.'
    )
  })
})

describe('resolveRecordActionScopeToIds()', () => {
  const user = {
    id: 'a3e0b4c7-1f2d-4a58-9c3b-6d7e8f901234' as UUID,
    primaryOfficeId: 'b4f1c5d8-2e3a-4b69-8d4c-7e8f90123456' as UUID,
    administrativeAreaId: 'c5a2d6e9-3f4b-4c7a-9e5d-8f9012345678' as UUID
  } as TrpcUserContext

  test('resolves createdIn: location to the user primary office', () => {
    expect(
      resolveRecordActionScopeToIds(
        { type: 'record.search', options: { createdIn: 'location' } },
        user
      ).options?.createdIn
    ).toBe(user.primaryOfficeId)
  })

  test('resolves createdIn: administrativeArea to the user administrative area', () => {
    expect(
      resolveRecordActionScopeToIds(
        {
          type: 'record.search',
          options: { createdIn: 'administrativeArea' }
        },
        user
      ).options?.createdIn
    ).toBe(user.administrativeAreaId)
  })

  test('resolves createdIn: all to no filter', () => {
    expect(
      resolveRecordActionScopeToIds(
        { type: 'record.search', options: { createdIn: 'all' } },
        user
      ).options?.createdIn
    ).toBeUndefined()
  })
})

describe('collectLocationIds', () => {
  const createdAtLocation = '11111111-1111-4111-8111-111111111111' as UUID
  const placeOfEvent = '22222222-2222-4222-8222-222222222222' as UUID
  const updatedAtLocation = '33333333-3333-4333-8333-333333333333' as UUID
  const declaredAtLocation = '44444444-4444-4444-8444-444444444444' as UUID
  const birthLocation = '55555555-5555-4555-8555-555555555555' as UUID
  const homeAdministrativeArea = '66666666-6666-4666-8666-666666666666' as UUID

  // eventQueryDataGenerator does not carry placeOfEvent through, so set it here.
  const eventIndex: EventIndex = {
    ...eventQueryDataGenerator({
      createdAtLocation,
      updatedAtLocation,
      legalStatuses: {
        DECLARED: {
          createdAtLocation: declaredAtLocation,
          createdAt: '2024-01-01T00:00:00.000Z',
          acceptedAt: '2024-01-01T00:00:00.000Z',
          createdBy: '77777777-7777-4777-8777-777777777777'
        }
      },
      declaration: {
        'child.birthLocation': birthLocation,
        'child.birthLocation.privateHome': {
          country: 'FAR',
          addressType: AddressType.DOMESTIC,
          administrativeArea: homeAdministrativeArea,
          streetLevelDetails: { street: '12', town: 'Baker St' }
        }
      }
    }),
    placeOfEvent
  }

  test('collects the top level, legal status and declaration locations', () => {
    expect(collectLocationIds(ChildOnboardingEvent, eventIndex).sort()).toEqual(
      [
        createdAtLocation,
        placeOfEvent,
        updatedAtLocation,
        declaredAtLocation,
        birthLocation,
        homeAdministrativeArea
      ].sort()
    )
  })

  test('skips declaration fields that are not locations', () => {
    const ids = collectLocationIds(ChildOnboardingEvent, {
      ...eventIndex,
      declaration: { 'child.name': { firstname: 'Jo', surname: 'Doe' } }
    })

    expect(ids).not.toContain(birthLocation)
    expect(ids).not.toContain(homeAdministrativeArea)
  })

  test('omits absent locations rather than collecting empty ids', () => {
    const ids = collectLocationIds(ChildOnboardingEvent, {
      ...eventIndex,
      createdAtLocation: null,
      placeOfEvent: null,
      updatedAtLocation: null,
      legalStatuses: {},
      declaration: {}
    })

    expect(ids).toEqual([])
  })
})

describe('a form that repeats a field id with a location type and a non-location type', () => {
  const repeatedId = 'applicant.place'
  const label = {
    id: 'applicant.place.label',
    defaultMessage: 'Place',
    description: 'Label of the repeated field'
  }
  const textField: FieldConfig = {
    id: repeatedId,
    type: FieldType.TEXT,
    label
  }
  const facilityField: FieldConfig = {
    id: repeatedId,
    type: FieldType.FACILITY,
    label
  }

  function configWithFieldsOnSeparatePages(fields: FieldConfig[]): EventConfig {
    return {
      ...tennisClubMembershipEvent,
      actions: tennisClubMembershipEvent.actions.map((action) =>
        action.type === ActionType.DECLARE
          ? {
              ...action,
              declaration: {
                ...action.declaration,
                pages: fields.map((field, index) => ({
                  ...action.declaration.pages[0],
                  id: `page-${index}`,
                  fields: [field]
                }))
              }
            }
          : action
      )
    }
  }

  async function setup(fields: FieldConfig[]) {
    const { locations } = await setupTestCase()
    const { id, administrativeAreaId } = locations[0]

    return {
      config: configWithFieldsOnSeparatePages(fields),
      facilityId: id,
      administrativeAreaId,
      eventIndex: {
        ...eventQueryDataGenerator({ declaration: { [repeatedId]: id } }),
        createdAtLocation: null,
        updatedAtLocation: null,
        placeOfEvent: null,
        legalStatuses: {}
      } satisfies EventIndex
    }
  }

  test('handles the value as a location when the first field is a location', async () => {
    const { config, eventIndex, facilityId, administrativeAreaId } =
      await setup([facilityField, textField])

    expect(collectLocationIds(config, eventIndex)).toEqual([facilityId])

    const indexed = await getEventIndexWithAdministrativeHierarchy(
      config,
      eventIndex
    )
    const hierarchy = indexed.declaration[repeatedId]
    expect(hierarchy.slice(-2)).toEqual([administrativeAreaId, facilityId])

    expect(
      getEventIndexWithoutLocationHierarchy(config, indexed).declaration
    ).toEqual({ [repeatedId]: facilityId })
  })

  test('keeps the value as it is when the first field is not a location', async () => {
    const { config, eventIndex, facilityId } = await setup([
      textField,
      facilityField
    ])

    expect(collectLocationIds(config, eventIndex)).toEqual([])

    const indexed = await getEventIndexWithAdministrativeHierarchy(
      config,
      eventIndex
    )
    expect(indexed.declaration).toEqual({ [repeatedId]: facilityId })

    expect(
      getEventIndexWithoutLocationHierarchy(config, indexed).declaration
    ).toEqual({ [repeatedId]: facilityId })
  })
})
