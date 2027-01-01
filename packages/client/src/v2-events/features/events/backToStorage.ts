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

const BACK_TO_STORAGE_KEY = 'back-to-before-redirect'

/**
 * A redirect URI has no search params, so `backTo` is stored here before the
 * user goes to an external system (e.g. E-Signet) and read on the return.
 */
export function storeBackTo(backTo: string | null) {
  if (backTo) {
    sessionStorage.setItem(BACK_TO_STORAGE_KEY, backTo)
  } else {
    sessionStorage.removeItem(BACK_TO_STORAGE_KEY)
  }
}

export function takeStoredBackTo() {
  const backTo = sessionStorage.getItem(BACK_TO_STORAGE_KEY)
  sessionStorage.removeItem(BACK_TO_STORAGE_KEY)
  return backTo
}
