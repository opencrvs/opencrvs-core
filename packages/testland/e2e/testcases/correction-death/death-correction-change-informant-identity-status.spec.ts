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
import { faker } from '@faker-js/faker'
import { format, subYears } from 'date-fns'
import { getToken, login } from '@e2e/support/helpers'
import { CLIENT_URL, CREDENTIALS } from '@e2e/support/constants'
import { createDeclaration } from '@e2e/support/test-data/death-declaration'
import { ensureAssignedToUser, selectAction } from '@e2e/support/utils'

// https://github.com/opencrvs/opencrvs-core/issues/14740
test('Identity status is reset when the informant type changes in a correction', async ({
  page
}) => {
  let eventId: string

  await test.step('Seed a registered death record with an unverified informant (via API)', async () => {
    const token = await getToken(CREDENTIALS.REGISTRAR)
    const res = await createDeclaration(token, {
      'informant.relation': 'MOTHER',
      'informant.name': {
        firstname: faker.person.firstName('female'),
        surname: faker.person.lastName('female')
      },
      'informant.dob': format(subYears(new Date(), 70), 'yyyy-MM-dd'),
      'informant.nationality': 'FAR',
      'informant.idType': 'NATIONAL_ID',
      'informant.nid': faker.string.numeric(10),
      'informant.addressSameAs': 'YES',
      'informant.verified': 'failed'
    })
    eventId = res.eventId
  })

  await test.step('Start a correction', async () => {
    await login(page, CREDENTIALS.REGISTRAR)
    await page.goto(`${CLIENT_URL}/events/${eventId}`)
    await ensureAssignedToUser(page, CREDENTIALS.REGISTRAR)
    await selectAction(page, 'Correct record')

    await page.locator('#requester____type').click()
    await page.getByText('Informant (Mother)', { exact: true }).click()
    await page.locator('#reason____option').click()
    await page
      .getByText('Myself or an agent made a mistake (Clerical error)', {
        exact: true
      })
      .click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Verified' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.locator('#fees____amount').fill('10')
    await page.getByRole('button', { name: 'Continue' }).click()
  })

  await test.step('Change the informant type from Mother to Daughter', async () => {
    await page.getByTestId('change-button-informant.relation').click()
    await expect(page.getByText('Unverified ID', { exact: true })).toBeVisible()

    await page.locator('#informant____relation').click()
    await page.getByText('Daughter', { exact: true }).click()

    await expect(
      page.getByText('Unverified ID', { exact: true })
    ).not.toBeVisible()
    await expect(page.getByText('Scan QR code')).toBeVisible()
  })

  await test.step('Enter the details of the new informant', async () => {
    await page.locator('#firstname').fill(faker.person.firstName('female'))
    await page.locator('#surname').fill(faker.person.lastName('female'))
    await page.getByTestId('informant____dob-dd').fill('01')
    await page.getByTestId('informant____dob-mm').fill('02')
    await page.getByTestId('informant____dob-yyyy').fill('2002')
    await page.locator('#informant____idType').click()
    await page.getByText('National ID', { exact: true }).click()
    await page.locator('#informant____nid').fill(faker.string.numeric(10))
    await page
      .getByTestId('text__informant____email')
      .fill(faker.internet.email())
    await page.getByRole('button', { name: 'Go to review' }).click()
  })

  await test.step('Correction summary lists the identity status change', async () => {
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(
      page.getByRole('button', { name: 'Correct record' })
    ).toBeEnabled()

    const informantCorrections = page.locator(
      '#listTable-corrections-table-informant'
    )
    await expect(informantCorrections).toContainText('Identity status')
    await expect(informantCorrections).toContainText('Unverified ID')
  })
})
