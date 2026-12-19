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
import { getCleanRedirectURI } from './LinkButton'

test('redirect URI keeps backTo and drops other search params and hash', () => {
  window.history.replaceState(
    {},
    '',
    '/events/request/abc/review?from=review&backTo=%2Fworkqueue#field'
  )

  expect(getCleanRedirectURI()).toBe(
    `${window.location.origin}/events/request/abc/review?backTo=%2Fworkqueue`
  )
})
