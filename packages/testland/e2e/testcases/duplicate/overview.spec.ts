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
import { expect, test, type Response } from '@playwright/test'
import {
  getToken,
  login,
  searchFromSearchBar,
  switchEventTab
} from '@e2e/support/helpers'
import { faker } from '@faker-js/faker'
import { CREDENTIALS, GATEWAY_HOST } from '@e2e/support/constants'
import { createDeclaration } from '@e2e/support/test-data/birth-declaration-with-mother-father'
import { createDeclaration as createDeathDeclaration } from '@e2e/support/test-data/death-declaration'
import { createClient } from '@opencrvs/toolkit/api'
import { formatV2ChildName } from '@e2e/support/birth/helpers'
import { ActionType } from '@opencrvs/toolkit/events'
import { ensureAssignedToUser, selectAction } from '@e2e/support/utils'
import { openRecordByTitle } from '@e2e/support/print-certificate/birth/helpers'

test('Duplicate overview', async ({ page }) => {
  const details = {
    'child.name': {
      firstname: faker.person.firstName(),
      surname: faker.person.lastName()
    },
    'child.dob': new Date(Date.now() - 60 * 60 * 24 * 1000)
      .toISOString()
      .split('T')[0],
    'mother.name': {
      firstname: faker.person.firstName(),
      surname: faker.person.lastName()
    },
    'mother.dob': '1995-09-12',
    'mother.idType': 'NATIONAL_ID',
    'mother.nid': faker.string.numeric(10)
  }

  const name = formatV2ChildName(details)
  let trackingId: string
  let duplicateTrackingId: string

  await test.step('First declaration', async () => {
    const token = await getToken(CREDENTIALS.REGISTRAR)
    const res = await createDeclaration(token, details)

    expect(res.trackingId).toBeDefined()

    trackingId = res.trackingId!
  })

  await test.step('Second declaration', async () => {
    const token = await getToken(CREDENTIALS.REGISTRAR)
    const res = await createDeclaration(token, details, ActionType.DECLARE)
    duplicateTrackingId = res.trackingId!
  })

  await test.step("Navigate to potential duplicate's overview", async () => {
    await login(page, CREDENTIALS.REGISTRAR)
    await page.getByRole('button', { name: 'Potential duplicate' }).click()
    await openRecordByTitle(page, name)
  })

  await test.step('Validate duplicate in overview page', async () => {
    await page.getByRole('button', { name: 'Assign record' }).click()
    await page.getByRole('button', { name: 'Assign', exact: true }).click()

    await expect(
      page.getByText(`Potential duplicate of record ${trackingId}`)
    ).toBeVisible()

    await page.getByRole('button', { name: 'Audit', exact: true }).click()

    await page
      .getByRole('button', { name: 'Flagged as potential duplicate' })
      .click()

    await expect(
      page.locator('#event-history-modal').getByText('Matched to')
    ).toBeVisible()

    await expect(
      page.locator('#event-history-modal').getByText(trackingId)
    ).toBeVisible()
    await page.locator('#close-dialog').click()
  })

  await test.step('Mark as duplicate', async () => {
    await selectAction(page, 'Review potential duplicates')
    await page.getByRole('button', { name: 'Mark as duplicate' }).click()
    await page.locator('.react-select__control').first().click()
    await page.locator('.react-select__option').getByText(trackingId).click()

    await page.locator('#describe-reason').fill('Test reason')

    await page.getByTestId('mark-as-duplicate-button').click()
  })

  await test.step("Navigate back to duplicate's overview and validate audit", async () => {
    await searchFromSearchBar(page, duplicateTrackingId, false)
    await openRecordByTitle(page, name)
    await ensureAssignedToUser(page, CREDENTIALS.REGISTRAR)
    await expect(page.getByTestId('status-value')).toHaveText('Archived')

    // Open the audit page and check for "Marked as duplicate" action
    await switchEventTab(page, 'Audit')

    await expect(
      page.getByRole('button', { name: 'Marked as a duplicate', exact: true })
    ).toBeVisible()
  })
})

test('Mark as not a duplicate', async ({ page }) => {
  const details = {
    'child.name': {
      firstname: faker.person.firstName(),
      surname: faker.person.lastName()
    },
    'child.dob': new Date(Date.now() - 60 * 60 * 24 * 1000)
      .toISOString()
      .split('T')[0],
    'mother.name': {
      firstname: faker.person.firstName(),
      surname: faker.person.lastName()
    },
    'mother.dob': '1995-09-12',
    'mother.idType': 'NATIONAL_ID',
    'mother.nid': faker.string.numeric(10)
  }

  const name = formatV2ChildName(details)
  let trackingId: string
  let eventId: string

  const isSearchOfEvent = (res: Response) =>
    res.url().includes('event.search') &&
    res.ok() &&
    res.request().method() === 'POST' &&
    (res.request().postData()?.includes(eventId) ?? false)

  await test.step('Create a record and its potential duplicate', async () => {
    const token = await getToken(CREDENTIALS.REGISTRAR)
    trackingId = (await createDeclaration(token, details)).trackingId!
    await createDeclaration(token, details, ActionType.DECLARE)
  })

  await test.step("Open the potential duplicate's overview", async () => {
    await login(page, CREDENTIALS.REGISTRAR)
    await page.getByRole('button', { name: 'Potential duplicate' }).click()
    await openRecordByTitle(page, name)
    eventId = page.url().split('/events/')[1].split(/[/?]/)[0]
    await ensureAssignedToUser(page, CREDENTIALS.REGISTRAR)
    await expect(
      page.getByText(`Potential duplicate of record ${trackingId}`)
    ).toBeVisible()
  })

  let overviewSearchResponse: Promise<Response>
  let releaseRequest = () => {}
  const requestReleased = new Promise<void>((resolve) => {
    releaseRequest = resolve
  })

  await test.step('Mark as not a duplicate', async () => {
    // Hold the request so that the overview is checked before the server answers
    await page.route(
      /event\.actions\.duplicate\.markNotDuplicate/,
      async (route) => {
        await requestReleased
        await route.continue()
      }
    )
    await selectAction(page, 'Review potential duplicates')
    await page.getByRole('button', { name: 'Not a duplicate' }).click()
    overviewSearchResponse = page.waitForResponse(isSearchOfEvent)
    await page.locator('#not-duplicate-confirm').click()
  })

  await test.step('Duplicate banner and review action are gone', async () => {
    // The search of the overview still returns the old record
    await overviewSearchResponse
    await expect(page.getByTestId('status-value')).toBeVisible()
    await expect(
      page.getByText(`Potential duplicate of record ${trackingId}`)
    ).toHaveCount(0)

    await page.getByRole('button', { name: 'Action', exact: true }).click()
    await expect(
      page.locator('#action-Dropdown-Content li:not([disabled])', {
        hasText: 'Review potential duplicates'
      })
    ).toHaveCount(0)
  })

  await test.step('Duplicate banner stays gone after the server answers', async () => {
    await page.keyboard.press('Escape')

    let actionDone = false
    const actionResponse = page
      .waitForResponse(
        (res) =>
          res.url().includes('event.actions.duplicate.markNotDuplicate') &&
          res.ok()
      )
      .then(() => {
        actionDone = true
      })
    const searchRefetchResponse = page.waitForResponse(
      (res) => actionDone && isSearchOfEvent(res)
    )

    releaseRequest()
    await Promise.all([actionResponse, searchRefetchResponse])

    await expect(
      page.getByText(`Potential duplicate of record ${trackingId}`)
    ).toHaveCount(0)
    await page.getByRole('button', { name: 'Action', exact: true }).click()
    await expect(
      page.locator('#action-Dropdown-Content li:not([disabled])', {
        hasText: 'Review potential duplicates'
      })
    ).toHaveCount(0)
  })
})

test("A death declaration with the deceased's age is flagged as a duplicate", async () => {
  const token = await getToken(CREDENTIALS.REGISTRAR)
  const details = {
    'deceased.name': {
      firstname: faker.person.firstName('male'),
      surname: faker.person.lastName('male')
    },
    'deceased.nid': faker.string.numeric(10),
    'deceased.dob': undefined,
    'deceased.dobUnknown': true,
    'deceased.age': { age: 70, asOfDateRef: 'eventDetails.date' }
  }

  let existingEventId: string
  let flaggedEventId: string

  await test.step('Register a death record with only the age of the deceased', async () => {
    existingEventId = (await createDeathDeclaration(token, details)).eventId
  })

  await test.step('Declare the same death again', async () => {
    flaggedEventId = (
      await createDeathDeclaration(token, details, ActionType.DECLARE)
    ).eventId
  })

  await test.step('The second declaration is flagged as a duplicate of the first', async () => {
    const client = createClient(GATEWAY_HOST + '/events', `Bearer ${token}`)
    const event = await client.event.get.query({ eventId: flaggedEventId })
    const duplicates = event.actions.flatMap((action) =>
      action.type === ActionType.DUPLICATE_DETECTED
        ? action.content.duplicates
        : []
    )
    expect(duplicates.map(({ id }) => id)).toContain(existingEventId)
  })
})
