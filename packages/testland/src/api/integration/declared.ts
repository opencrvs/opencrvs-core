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
import { encodeScope, Scope } from '@opencrvs/toolkit/scopes'
import {
  COUNTRY_CONFIG_CLIENT_ID,
  MOSIP_INTEGRATION_CLIENT_ID
} from '@countryconfig/constants'

interface IntegrationConfig {
  name: string
  scopes: Scope[]
  /** Events finds the integration by this id. An empty id leaves it out. */
  clientId: string
}

/**
 * The integrations that this country configuration declares. The deployment
 * makes the client id and the secret of each one, and gives events only the
 * hash of the secret. So no secret is here.
 */
export const INTEGRATIONS: IntegrationConfig[] = [
  {
    name: 'MOSIP',
    scopes: [
      { type: 'record.action.accept', options: { event: ['birth', 'death'] } },
      { type: 'record.action.reject', options: { event: ['birth', 'death'] } },
      { type: 'record.read', options: { event: ['birth', 'death'] } }
    ],
    clientId: MOSIP_INTEGRATION_CLIENT_ID
  },
  // Country config's own client, for its calls to core: core's requests to
  // country config are signed and carry no token it could reuse.
  {
    name: 'Testland',
    scopes: [{ type: 'organisation.read-locations' }],
    clientId: COUNTRY_CONFIG_CLIENT_ID
  }
]

/**
 * Returns the integrations for `GET /config/integrations`. Events makes or
 * updates a system client for each one, and checks the shape of each item.
 */
export function declaredIntegrationsHandler() {
  return INTEGRATIONS.flatMap(({ name, scopes, clientId }) =>
    clientId ? [{ name, clientId, scopes: scopes.map(encodeScope) }] : []
  )
}
