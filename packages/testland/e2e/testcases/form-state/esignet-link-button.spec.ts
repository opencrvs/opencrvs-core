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
import { Page, expect, test } from '@playwright/test'
import { goToSection, login } from '@e2e/support/helpers'
import { openBirthDeclaration } from '@e2e/support/birth/helpers'
import {
  CLIENT_URL,
  SAFE_INPUT_CHANGE_TIMEOUT_MS
} from '@e2e/support/constants'

// Identity of John Dino Doe in packages/mosip-api/docs/mock-identities.json
const KNOWN_NID = '1234567892'
// Not in the mock identities, so eSignet returns an error
const UNKNOWN_NID = '0000000000'

async function authenticateInformantWithESignet(page: Page, nid = KNOWN_NID) {
  // The redirect can happen before the form saves the informant type
  await page.waitForTimeout(SAFE_INPUT_CHANGE_TIMEOUT_MS)
  await page.locator('#informant____verify').click()

  // Only tested with mosip-mock so far
  // See the `/authorize` route in packages/esignet-mock/src/index.ts
  await page.waitForURL(/authorize/)
  await page.locator('#id-input').fill(nid)
  await page.locator('#authenticate').click()

  // Wait until we are back on the app, not just away from eSignet
  await page.waitForURL((url) => url.origin === new URL(CLIENT_URL).origin)
}

test('E-Signet LINK_BUTTON inserts and locks informant data', async ({
  page
}) => {
  await test.step('Login', async () => {
    await login(page)
  })

  await test.step('Name and DOB are inserted+disabled, National ID is unavailable', async () => {
    await openBirthDeclaration(page)
    await goToSection(page, 'informant')

    await page.locator('#informant____relation').click()
    await page.getByText('Legal guardian', { exact: true }).click()

    await authenticateInformantWithESignet(page)

    await expect(page.getByText('ID Authenticated')).toBeVisible({
      timeout: 60_000
    })

    await expect(page.locator('#firstname')).toHaveValue('John')
    await expect(page.locator('#surname')).toHaveValue('Doe')
    await expect(page.locator('#firstname')).toBeDisabled()
    await expect(page.locator('#surname')).toBeDisabled()

    await expect(page.locator('#informant____dob-dd')).toHaveValue('20')
    await expect(page.locator('#informant____dob-mm')).toHaveValue('02')
    await expect(page.locator('#informant____dob-yyyy')).toHaveValue('2001')

    await expect(page.locator('#informant____dob-dd')).toBeDisabled()
    await expect(page.locator('#informant____dob-mm')).toBeDisabled()
    await expect(page.locator('#informant____dob-yyyy')).toBeDisabled()

    await expect(page.locator('#informant____nid')).toBeHidden()
  })

  await test.step('Informant type is locked until the ID is revoked', async () => {
    await expect(page.locator('#informant____relation input')).toBeDisabled()

    await page.getByRole('button', { name: 'Revoke' }).click()
    await page.getByTestId('confirm').click()

    await expect(page.locator('#informant____relation input')).toBeEnabled()
    await expect(page.locator('#firstname')).toHaveValue('')
    await expect(page.locator('#surname')).toHaveValue('')
  })

  await test.step.skip('Handle surnames with spaces', async () => {})
})

// https://github.com/opencrvs/opencrvs-core/issues/14740
test('A failed E-Signet status resets when the informant type changes', async ({
  page
}) => {
  await test.step('Login', async () => {
    await login(page)
  })

  await test.step('E-Signet fails for the informant', async () => {
    await openBirthDeclaration(page)
    await goToSection(page, 'informant')

    await page.locator('#informant____relation').click()
    await page.getByText('Legal guardian', { exact: true }).click()

    await authenticateInformantWithESignet(page, UNKNOWN_NID)

    await expect(page.getByText('Unverified ID', { exact: true })).toBeVisible({
      timeout: 60_000
    })
  })

  await test.step('Changing the informant type resets the identity status', async () => {
    await page.locator('#informant____relation').click()
    await page.getByText('Grandmother', { exact: true }).click()

    await expect(
      page.getByText('Unverified ID', { exact: true })
    ).not.toBeVisible()
    await expect(page.getByText('Scan QR code')).toBeVisible()
  })
})
