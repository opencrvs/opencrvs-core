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
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ActionType } from '@opencrvs/toolkit/events'

const verifyNid = vi.hoisted(() => vi.fn())

vi.mock('@opencrvs/mosip/api', () => ({
  createMosipInteropClient: () => ({ verifyNid })
}))
vi.mock('../core-api-token', () => ({
  getCoreApiToken: vi.fn().mockResolvedValue('token')
}))
vi.mock('../notification/informantNotification', () => ({
  sendInformantNotification: vi.fn()
}))

import { onBirthActionHandler, onDeathActionHandler } from './handler'

const EVENT_ID = '11111111-1111-4111-8111-111111111111'
const NAME = { firstname: 'Grace', surname: 'Nkhata' }
const NID = '1000011254'
const AGE = { age: 36, asOfDateRef: 'child.dob' }

async function confirmDeclaration(
  handler: typeof onBirthActionHandler,
  declaration: Record<string, unknown>
) {
  const request = {
    auth: { artifacts: { token: 'token' } },
    payload: {
      id: EVENT_ID,
      actions: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          type: ActionType.DECLARE,
          status: 'Requested',
          createdAt: '2026-12-31T00:00:00.000Z',
          declaration
        }
      ]
    }
  } as unknown as Parameters<typeof onBirthActionHandler>[0]

  const code = vi.fn()
  const response = vi.fn((_body?: unknown) => ({ code }))
  const h = { response } as unknown as Parameters<
    typeof onBirthActionHandler
  >[1]

  await handler(request, h)

  return response.mock.calls[0][0]
}

describe.each([
  { event: 'birth', handler: onBirthActionHandler, person: 'mother' },
  { event: 'birth', handler: onBirthActionHandler, person: 'father' },
  { event: 'birth', handler: onBirthActionHandler, person: 'informant' },
  { event: 'death', handler: onDeathActionHandler, person: 'deceased' },
  { event: 'death', handler: onDeathActionHandler, person: 'informant' },
  { event: 'death', handler: onDeathActionHandler, person: 'spouse' }
])(
  'Identity check of the $person in a $event record',
  ({ handler, person }) => {
    beforeEach(() => {
      verifyNid.mockReset()
      verifyNid.mockResolvedValue('failed')
    })

    it('sends the age when there is no date of birth', async () => {
      const body = await confirmDeclaration(handler, {
        [`${person}.name`]: NAME,
        [`${person}.nid`]: NID,
        [`${person}.dobUnknown`]: true,
        [`${person}.age`]: AGE
      })

      expect(verifyNid).toHaveBeenCalledTimes(1)
      expect(verifyNid.mock.calls[0][0]).toMatchObject({
        nid: NID,
        name: NAME,
        age: AGE
      })
      expect(verifyNid.mock.calls[0][0].dob).toBeUndefined()
      expect(body).toEqual({
        declaration: { [`${person}.verified`]: 'failed' }
      })
    })

    it('sends only the date of birth when it is known', async () => {
      await confirmDeclaration(handler, {
        [`${person}.name`]: NAME,
        [`${person}.nid`]: NID,
        [`${person}.dob`]: '1990-01-01',
        [`${person}.age`]: AGE
      })

      expect(verifyNid).toHaveBeenCalledTimes(1)
      expect(verifyNid.mock.calls[0][0].dob).toBe('1990-01-01')
      expect(verifyNid.mock.calls[0][0].age).toBeUndefined()
    })

    it.each([
      { reason: 'there is no date of birth and no age', fields: {} },
      {
        reason: 'the person is already authenticated',
        fields: {
          [`${person}.age`]: AGE,
          [`${person}.verified`]: 'authenticated'
        }
      }
    ])('does not check the ID when $reason', async ({ fields }) => {
      const body = await confirmDeclaration(handler, {
        [`${person}.name`]: NAME,
        [`${person}.nid`]: NID,
        ...fields
      })

      expect(verifyNid).not.toHaveBeenCalled()
      expect(body).toEqual({ declaration: {} })
    })
  }
)

it('marks the ID of a deceased infant with age 0 as failed', async () => {
  verifyNid.mockReset()
  verifyNid.mockResolvedValue('failed')
  const age = { age: 0, asOfDateRef: 'eventDetails.date' }

  const body = await confirmDeclaration(onDeathActionHandler, {
    'deceased.name': NAME,
    'deceased.nid': NID,
    'deceased.age': age
  })

  expect(verifyNid).toHaveBeenCalledTimes(1)
  expect(verifyNid.mock.calls[0][0].age).toEqual(age)
  expect(body).toEqual({ declaration: { 'deceased.verified': 'failed' } })
})
