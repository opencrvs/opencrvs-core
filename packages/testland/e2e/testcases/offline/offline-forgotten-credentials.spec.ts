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
import { test, expect } from '@playwright/test'
import { LOGIN_URL } from '@e2e/support/constants'
import { ensureLoginPageReady } from '@e2e/support/helpers'

test('Request a password reset while offline', async ({ page, context }) => {
  await test.step('Open the password reset form', async () => {
    await page.goto(LOGIN_URL)
    await ensureLoginPageReady(page)
    await page.click('#login-forgot-password')
    await page.click('#passwordOption')
    await page.click('#continue')
  })

  await test.step('Submit an email address while offline', async () => {
    await page.fill('#email-address-input', 'kalushabwalya17@gmail.com')
    await context.setOffline(true)
    await page.click('#continue')
  })

  await test.step('Show a network error instead of the success page', async () => {
    await expect(page.getByText('Unable to connect to server')).toBeVisible()
    await expect(page.getByText('Check your email')).not.toBeVisible()
  })

  await test.step('Retry online and show the success page', async () => {
    await context.setOffline(false)
    await page.click('#continue')
    await expect(page.getByText('Check your email')).toBeVisible()
  })
})
