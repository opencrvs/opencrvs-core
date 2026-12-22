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
import { expect, test } from '@playwright/test'
import { v4 as uuidv4 } from 'uuid'
import { format, subDays } from 'date-fns'
import { faker } from '@faker-js/faker'
import decode from 'jwt-decode'
import {
  fetchUserLocationHierarchy,
  formatName,
  getToken,
  login,
  triggerDeclarationAction,
  signReview,
  switchEventTab,
  validateActionMenuButton
} from '@e2e/support/helpers'
import {
  ensureAssignedToUser,
  expectInUrl,
  selectAction
} from '@e2e/support/utils'
import {
  getAdministrativeAreas,
  getIdByName,
  getLocations,
  formatV2ChildName,
  REQUIRED_VALIDATION_ERROR
} from '@e2e/support/birth/helpers'
import {
  fillDeclarationOnlyFields,
  generateBirthNotificationInputs
} from '@e2e/support/birth/notify'
import {
  openRecordByTitle,
  printAndExpectPopup,
  selectRequesterType
} from '@e2e/support/print-certificate/birth/helpers'
import {
  createIntegrationContext,
  EVENT_TYPE,
  fetchClientAPI,
  NON_EXISTING_UUID
} from '@e2e/support/events-rest-api/helpers'

import { CREDENTIALS } from '@e2e/support/constants'

// The first attempts of this spec fail for a reason that is not known (#14725).
// The config records a trace only on the first retry, so keep the trace of each failed attempt here.
// Playwright allows a worker-scoped option such as `trace` only at the top level of the file.
test.use({ trace: 'retain-on-failure' })

test.describe('POST /api/events/events/{eventId}/notify', () => {
  let clientToken: string
  let systemAdminToken: string
  let clientName: string
  let healthFacilityId: string

  test.beforeAll(async () => {
    const context = await createIntegrationContext()
    clientToken = context.clientToken
    systemAdminToken = context.systemAdminToken
    clientName = context.clientName
    healthFacilityId = context.healthFacilityId
  })

  /**
   * A complete birth notification. NOTIFY is validated against the birth notification form,
   * so integrations too must send its required fields, and only its fields.
   */
  function notificationDeclaration(overrides: Record<string, unknown> = {}) {
    return {
      'child.name': {
        firstname: faker.person.firstName(),
        surname: faker.person.lastName()
      },
      'child.dob': format(subDays(new Date(), 1), 'yyyy-MM-dd'),
      'child.gender': 'female',
      'child.birthType': 'SINGLE',
      'child.attendantAtBirth': 'PHYSICIAN',
      'child.placeOfBirth': 'HEALTH_FACILITY',
      'child.birthLocation': healthFacilityId,
      'mother.name': {
        firstname: faker.person.firstName(),
        surname: faker.person.lastName()
      },
      'mother.dob': '1998-05-05',
      ...overrides
    }
  }

  test('HTTP 401 when invalid token is used', async () => {
    const response = await fetchClientAPI(
      `/api/events/events/${NON_EXISTING_UUID}/notify`,
      'POST',
      'foobar'
    )
    expect(response.status).toBe(401)
  })

  test('HTTP 403 when user is missing scope', async () => {
    const response = await fetchClientAPI(
      `/api/events/events/${NON_EXISTING_UUID}/notify`,
      'POST',
      systemAdminToken
    )
    expect(response.status).toBe(403)
  })

  test('HTTP 400 with missing payload', async () => {
    const createEventResponse = await fetchClientAPI(
      '/api/events/events',
      'POST',
      clientToken,
      {
        type: EVENT_TYPE,
        transactionId: uuidv4(),
        createdAtLocation: healthFacilityId
      }
    )
    const event = await createEventResponse.json()
    const response = await fetchClientAPI(
      `/api/events/events/${event.id}/notify`,
      'POST',
      clientToken
    )

    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.message).toBe('Input validation failed')
  })

  test('HTTP 400 with invalid payload', async () => {
    const createEventResponse = await fetchClientAPI(
      '/api/events/events',
      'POST',
      clientToken,
      {
        type: EVENT_TYPE,
        transactionId: uuidv4(),
        createdAtLocation: healthFacilityId
      }
    )

    const event = await createEventResponse.json()

    const response = await fetchClientAPI(
      `/api/events/events/${event.id}/notify`,
      'POST',
      clientToken,
      {
        type: 'foobar'
      }
    )

    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.message).toBe('Input validation failed')
  })

  test('HTTP 400 with payload containing declaration with unexpected fields', async () => {
    const createEventResponse = await fetchClientAPI(
      '/api/events/events',
      'POST',
      clientToken,
      {
        type: EVENT_TYPE,
        transactionId: uuidv4(),
        createdAtLocation: healthFacilityId
      }
    )

    const createEventResponseBody = await createEventResponse.json()
    const eventId = createEventResponseBody.id

    const fakeSurname = faker.person.lastName()
    const response = await fetchClientAPI(
      `/api/events/events/${eventId}/notify`,
      'POST',
      clientToken,
      {
        eventId,
        transactionId: uuidv4(),
        type: 'NOTIFY',
        declaration: notificationDeclaration({
          'foo.bar': 'this should cause an error',
          'child.name': { surname: fakeSurname },
          'child.dob': format(subDays(new Date(), 1), 'yyyy-MM-dd')
        }),
        annotation: {}
      }
    )

    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.message).toBe(
      '[{"message":"Field is not part of the notify form. Notify-only data belongs in annotation","id":"foo.bar","value":"this should cause an error"}]'
    )
  })

  test('HTTP 200 with payload containing declaration with half filled names', async () => {
    const token = await getToken(CREDENTIALS.REGISTRAR)
    const { sub } = decode<{ sub: string }>(token)
    const location = await fetchUserLocationHierarchy(sub, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    const createEventResponse = await fetchClientAPI(
      '/api/events/events',
      'POST',
      clientToken,
      {
        type: EVENT_TYPE,
        transactionId: uuidv4(),
        createdAtLocation: location[location.length - 1]
      }
    )

    const createEventResponseBody = await createEventResponse.json()
    const eventId = createEventResponseBody.id

    const fakeSurname = faker.person.lastName()

    const response = await fetchClientAPI(
      `/api/events/events/${eventId}/notify`,
      'POST',
      clientToken,
      {
        eventId,
        transactionId: uuidv4(),
        type: 'NOTIFY',
        createdAtLocation: location[location.length - 1],
        declaration: notificationDeclaration({
          // The first name is optional on the notification form. The key must still be sent:
          // a non-required NAME subfield allows an empty string, not a missing key.
          'child.name': { firstname: '', surname: fakeSurname },
          'child.dob': format(subDays(new Date(), 1), 'yyyy-MM-dd')
        }),
        annotation: {}
      }
    )

    expect(response.status).toBe(200)
  })

  test('HTTP 400 with payload containing declaration with values of wrong type', async () => {
    const createEventResponse = await fetchClientAPI(
      '/api/events/events',
      'POST',
      clientToken,
      {
        type: EVENT_TYPE,
        transactionId: uuidv4(),
        createdAtLocation: healthFacilityId
      }
    )

    const createEventResponseBody = await createEventResponse.json()
    const eventId = createEventResponseBody.id

    const response = await fetchClientAPI(
      `/api/events/events/${eventId}/notify`,
      'POST',
      clientToken,
      {
        eventId,
        transactionId: uuidv4(),
        type: 'NOTIFY',
        declaration: {
          'child.name': { surname: 12345 }
        },
        annotation: {}
      }
    )

    expect(response.status).toBe(400)
    const body = await response.json()
    expect(body.message).toBe(
      '[{"message":"Invalid input","id":"child.name","value":{"surname":12345}}]'
    )
  })

  test('HTTP 200 when direct-notifying an event', async () => {
    const response = await fetchClientAPI(
      '/api/events/events/notify',
      'POST',
      clientToken,
      {
        transactionId: uuidv4(),
        type: 'NOTIFY',
        createdAtLocation: healthFacilityId,
        eventType: 'birth',
        declaration: notificationDeclaration({
          'child.name': {
            firstname: faker.person.firstName(),
            surname: faker.person.lastName()
          },
          'child.dob': format(subDays(new Date(), 1), 'yyyy-MM-dd')
        }),
        annotation: {}
      }
    )
    expect(response.status).toBe(200)
  })

  test('HTTP 400 when trying to notify an event without createdAtLocation', async () => {
    const createEventResponse = await fetchClientAPI(
      '/api/events/events',
      'POST',
      clientToken,
      {
        type: EVENT_TYPE,
        transactionId: uuidv4(),
        createdAtLocation: healthFacilityId
      }
    )

    const createEventResponseBody = await createEventResponse.json()
    const eventId = createEventResponseBody.id

    const childName = {
      firstNames: faker.person.firstName(),
      familyName: faker.person.lastName()
    }

    const response = await fetchClientAPI(
      `/api/events/events/${eventId}/notify`,
      'POST',
      clientToken,
      {
        eventId,
        transactionId: uuidv4(),
        type: 'NOTIFY',
        declaration: notificationDeclaration({
          'child.name': {
            firstname: childName.firstNames,
            surname: childName.familyName
          },
          'child.dob': format(subDays(new Date(), 1), 'yyyy-MM-dd')
        }),
        annotation: {}
      }
    )

    const body = await response.json()

    expect(response.status).toBe(400)
    expect(body.message).toBe(
      'createdAtLocation is required and must be a valid location id'
    )
  })

  test('HTTP 400 when trying to notify an event with an invalid createdAtLocation', async () => {
    const createEventResponse = await fetchClientAPI(
      '/api/events/events',
      'POST',
      clientToken,
      {
        type: EVENT_TYPE,
        transactionId: uuidv4(),
        createdAtLocation: healthFacilityId
      }
    )

    const createEventResponseBody = await createEventResponse.json()
    const eventId = createEventResponseBody.id

    const childName = {
      firstNames: faker.person.firstName(),
      familyName: faker.person.lastName()
    }

    const response = await fetchClientAPI(
      `/api/events/events/${eventId}/notify`,
      'POST',
      clientToken,
      {
        eventId,
        transactionId: uuidv4(),
        type: 'NOTIFY',
        declaration: notificationDeclaration({
          'child.name': {
            firstname: childName.firstNames,
            surname: childName.familyName
          },
          'child.dob': format(subDays(new Date(), 1), 'yyyy-MM-dd')
        }),
        annotation: {},
        createdAtLocation: 'invalid-location-id'
      }
    )

    const body = await response.json()

    expect(response.status).toBe(400)
    expect(body.message).toBe('Input validation failed')
  })

  test('HTTP 400 when trying to notify an event with a non-office createdAtLocation', async () => {
    const createEventResponse = await fetchClientAPI(
      '/api/events/events',
      'POST',
      clientToken,
      {
        type: EVENT_TYPE,
        transactionId: uuidv4(),
        createdAtLocation: healthFacilityId
      }
    )

    const createEventResponseBody = await createEventResponse.json()
    const eventId = createEventResponseBody.id

    const childName = {
      firstNames: faker.person.firstName(),
      familyName: faker.person.lastName()
    }

    const administrativeAreas = await getAdministrativeAreas(clientToken)
    const centralId = getIdByName(administrativeAreas, 'Central')

    const response = await fetchClientAPI(
      `/api/events/events/${eventId}/notify`,
      'POST',
      clientToken,
      {
        eventId,
        transactionId: uuidv4(),
        type: 'NOTIFY',
        declaration: notificationDeclaration({
          'child.name': {
            firstname: childName.firstNames,
            surname: childName.familyName
          },
          'child.dob': format(subDays(new Date(), 1), 'yyyy-MM-dd')
        }),
        annotation: {},
        createdAtLocation: centralId
      }
    )

    const body = await response.json()

    expect(response.status).toBe(400)
    expect(body.message).toBe('createdAtLocation must be a valid location id')
  })

  test('HTTP 200 with valid payload', async ({ page }) => {
    const createEventResponse = await fetchClientAPI(
      '/api/events/events',
      'POST',
      clientToken,
      {
        type: EVENT_TYPE,
        transactionId: uuidv4(),
        createdAtLocation: healthFacilityId
      }
    )

    expect(createEventResponse.status).toBe(200)

    const createEventResponseBody = await createEventResponse.json()
    const eventId = createEventResponseBody.id

    const childName = {
      firstNames: faker.person.firstName(),
      familyName: faker.person.lastName()
    }

    const token = await login(page)
    const { sub } = decode<{ sub: string }>(token)

    const location = await fetchUserLocationHierarchy(sub, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    })

    const locationId = location[location.length - 1]

    const response = await fetchClientAPI(
      `/api/events/events/${eventId}/notify`,
      'POST',
      clientToken,
      {
        eventId,
        transactionId: uuidv4(),
        type: 'NOTIFY',
        declaration: notificationDeclaration({
          'child.name': {
            firstname: childName.firstNames,
            surname: childName.familyName
          },
          'child.dob': format(subDays(new Date(), 1), 'yyyy-MM-dd')
        }),
        annotation: {},
        createdAtLocation: locationId
      }
    )

    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.type).toBe(EVENT_TYPE)
    expect(body.actions.length).toBe(3)
    expect(body.actions[0].type).toBe('CREATE')
    expect(body.actions[1].type).toBe('NOTIFY')
    expect(body.actions[1].status).toBe('Requested')
    expect(body.actions[2].type).toBe('NOTIFY')
    expect(body.actions[2].status).toBe('Accepted')

    await page.getByRole('button', { name: 'Notifications' }).click()

    await openRecordByTitle(page, formatName(childName))

    await ensureAssignedToUser(page, CREDENTIALS.REGISTRAR)

    await page.getByRole('button', { name: 'Audit' }).click()

    const notifiedRow = page
      .locator('#listTable-task-history [id^="row_"]')
      .last()
    await expect(notifiedRow).toContainText('Notified')
    await expect(notifiedRow).toContainText(clientName)
    await expect(notifiedRow).toContainText('Health integration')

    await page.getByText('Notified').click()
    const modal = await page.getByTestId('event-history-modal')
    await expect(modal).toContainText('Notified')
    await expect(modal).toContainText(clientName)

    await page.locator('#close-dialog').click()

    await page.getByRole('button', { name: 'Record', exact: true }).click()
    await expect(page.getByTestId('child.name-value')).toHaveText(
      formatName(childName)
    )
  })

  test('API is idempotent', async () => {
    const createEventResponse = await fetchClientAPI(
      '/api/events/events',
      'POST',
      clientToken,
      {
        type: EVENT_TYPE,
        transactionId: uuidv4(),
        createdAtLocation: healthFacilityId
      }
    )

    const createEventResponseBody = await createEventResponse.json()
    const eventId = createEventResponseBody.id

    const childName = {
      firstNames: faker.person.firstName(),
      familyName: faker.person.lastName()
    }

    const requestBody = {
      eventId,
      transactionId: uuidv4(),
      type: 'NOTIFY',
      declaration: notificationDeclaration({
        'child.name': {
          firstname: childName.firstNames,
          surname: childName.familyName
        },
        'child.dob': format(subDays(new Date(), 1), 'yyyy-MM-dd')
      }),
      annotation: {},
      createdAtLocation: healthFacilityId
    }

    const response1 = await fetchClientAPI(
      `/api/events/events/${eventId}/notify`,
      'POST',
      clientToken,
      requestBody
    )

    const response2 = await fetchClientAPI(
      `/api/events/events/${eventId}/notify`,
      'POST',
      clientToken,
      requestBody
    )

    const body1 = await response1.json()
    const body2 = await response2.json()

    expect(response1.status).toBe(200)
    expect(response2.status).toBe(200)
    expect(body1).toEqual(body2)
  })

  test('Registrar can register and print an event notified via integration', async ({
    page
  }) => {
    const childName = {
      firstname: faker.person.firstName(),
      surname: faker.person.lastName()
    }

    let token: string
    let eventId: string

    await test.step('Login', async () => {
      token = await login(page)
    })

    await test.step('Notify an event via integration', async () => {
      const createEventResponse = await fetchClientAPI(
        '/api/events/events',
        'POST',
        clientToken,
        {
          type: EVENT_TYPE,
          transactionId: uuidv4(),
          createdAtLocation: healthFacilityId
        }
      )

      const createEventResponseBody = await createEventResponse.json()
      eventId = createEventResponseBody.id
      const { sub } = decode<{ sub: string }>(token)

      const location = await fetchUserLocationHierarchy(sub, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      })

      const locationId = location[location.length - 1]

      // Integrations can only send the notification form fields
      const facilities = await getLocations('HEALTH_FACILITY', token)
      const declaration = notificationDeclaration({
        'child.name': childName,
        'child.birthLocation': getIdByName(facilities, 'Klow Village Hospital')
      })
      const response = await fetchClientAPI(
        `/api/events/events/${eventId}/notify`,
        'POST',
        clientToken,
        {
          eventId,
          transactionId: uuidv4(),
          type: 'NOTIFY',
          declaration,
          annotation: {},
          createdAtLocation: location[location.length - 1]
        }
      )
      expect(response.status).toBe(200)
    })

    await test.step("Navigate to event via 'Notifications' -workqueue", async () => {
      await page.getByRole('button', { name: 'Notifications' }).click()
      await openRecordByTitle(
        page,
        formatV2ChildName({ 'child.name': childName })
      )
    })

    await test.step('Edit event', async () => {
      await ensureAssignedToUser(page, CREDENTIALS.REGISTRAR)
      await selectAction(page, 'Edit')

      await expect(page.getByTestId('child.name-value')).toHaveText(
        formatV2ChildName({ 'child.name': childName })
      )

      // Declaration-only fields are left for the registrar
      await expect(page.getByTestId('informant.relation-value')).toHaveText(
        REQUIRED_VALIDATION_ERROR
      )

      await validateActionMenuButton(page, 'Register with edits', false)
    })

    await test.step('Fill missing declaration fields', async () => {
      await fillDeclarationOnlyFields(page, generateBirthNotificationInputs())
    })

    const newChildName = {
      firstname: childName.firstname,
      surname: `Laurila-${childName.surname}`
    }

    await test.step('Change child surname', async () => {
      await page.getByTestId('change-button-child.name').click()
      await page.getByTestId('text__surname').fill(newChildName.surname)
      await page.getByRole('button', { name: 'Go to review' }).click()

      await expect(page.getByTestId('informant.relation-value')).not.toHaveText(
        REQUIRED_VALIDATION_ERROR
      )
    })

    await test.step('Fill comment & signature', async () => {
      await signReview(page)
    })

    await test.step('Register event', async () => {
      await triggerDeclarationAction(page, 'Register with edits')
    })

    await test.step("Navigate to event via 'Pending certification' -workqueue", async () => {
      await page.getByRole('button', { name: 'Pending certification' }).click()
      await openRecordByTitle(
        page,
        formatV2ChildName({ 'child.name': newChildName })
      )
    })

    await test.step('Print certificate', async () => {
      await ensureAssignedToUser(page, CREDENTIALS.REGISTRAR)
      await selectAction(page, 'Print')
      await selectRequesterType(page, 'Print and issue to Informant (Mother)')
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.getByRole('button', { name: 'Verified' }).click()
      await page.getByRole('button', { name: 'Continue' }).click()

      await expect(page.locator('#print')).toContainText(
        formatV2ChildName({ 'child.name': newChildName })
      )

      await expect(page.locator('#print')).toContainText(
        'Ibombo District Office'
      )

      await expect(page.locator('#print')).toContainText(
        'Ibombo, Central, Farajaland'
      )

      await printAndExpectPopup(page)

      await expectInUrl(page, `/workqueue/pending-certification`)
    })
  })

  test('Registrar can reject an event notified via integration', async ({
    page
  }) => {
    const childName = {
      firstname: faker.person.firstName(),
      surname: faker.person.lastName()
    }

    let token: string
    let eventId: string

    await test.step('Login', async () => {
      token = await login(page)
    })

    let trackingId: string

    await test.step('Notify event an event via integration', async () => {
      const createEventResponse = await fetchClientAPI(
        '/api/events/events',
        'POST',
        clientToken,
        {
          type: EVENT_TYPE,
          transactionId: uuidv4(),
          createdAtLocation: healthFacilityId
        }
      )

      const createEventResponseBody = await createEventResponse.json()
      eventId = createEventResponseBody.id
      const { sub } = decode<{ sub: string }>(token)

      const location = await fetchUserLocationHierarchy(sub, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      })

      const locationId = location[location.length - 1]

      const declaration = notificationDeclaration({ 'child.name': childName })

      const res = await fetchClientAPI(
        `/api/events/events/${eventId}/notify`,
        'POST',
        clientToken,
        {
          eventId,
          transactionId: uuidv4(),
          type: 'NOTIFY',
          declaration,
          annotation: {},
          createdAtLocation: locationId
        }
      )

      trackingId = (await res.json()).trackingId
    })

    await test.step("Navigate to event via 'Notifications' -workqueue", async () => {
      await page.getByRole('button', { name: 'Notifications' }).click()
      await openRecordByTitle(
        page,
        formatV2ChildName({ 'child.name': childName })
      )
    })

    await test.step('Reject event', async () => {
      await ensureAssignedToUser(page, CREDENTIALS.REGISTRAR)
      await selectAction(page, 'Reject')
      await page.getByTestId('reject-reason').fill(faker.lorem.sentence())
      const rejectResponse = page.waitForResponse(
        (res) => res.url().includes('event.actions.reject') && res.ok()
      )

      await page.getByRole('button', { name: 'Send For Update' }).click()

      await rejectResponse
    })

    await test.step('Navigate to event via search', async () => {
      await page.getByRole('button', { name: 'Search' }).click()
      await page.getByPlaceholder('Search').fill(trackingId)
      await page.getByRole('button', { name: 'Search' }).click()

      await openRecordByTitle(
        page,
        formatV2ChildName({ 'child.name': childName })
      )
    })

    await test.step('Audit event', async () => {
      await ensureAssignedToUser(page, CREDENTIALS.REGISTRAR)

      await switchEventTab(page, 'Audit')

      const rows = page.locator('#listTable-task-history [id^="row_"]')
      await expect(rows.last()).toContainText('Notified')
      await expect(rows.last()).toContainText(clientName)
      await expect(rows.filter({ hasText: 'Rejected' })).toHaveCount(1)
    })
  })
})
