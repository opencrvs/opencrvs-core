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
import { encodeScope } from '@opencrvs/toolkit/scopes'
import { INTEGRATIONS } from './handler'

/**
 * Returns the integrations that this country configuration declares. Events
 * makes or updates a system client for each one, with the secret hash that the
 * deployment gives to events. This route never returns a secret.
 *
 * An integration without a client id is left out, because events finds the
 * system client by its client id. Events checks the shape of each item.
 */
export function declaredIntegrationsHandler() {
  return INTEGRATIONS.flatMap(({ name, scopes, clientId }) =>
    clientId ? [{ name, clientId, scopes: scopes.map(encodeScope) }] : []
  )
}
