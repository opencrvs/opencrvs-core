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

import * as z from 'zod/v4'
import { ValidEncodedScope } from '../users/scopes'
import { UUID } from '../uuid'

/**
 * An integration that the country configuration declares in
 * `GET /config/integrations`. The country configuration does not have the
 * secret of the integration. The deployment gives the secret to the
 * integrating system, and the SHA-256 hash of the secret to events.
 */
export const IntegrationConfig = z.object({
  name: z.string().min(1),
  clientId: UUID,
  scopes: z.array(ValidEncodedScope)
})

export type IntegrationConfig = z.infer<typeof IntegrationConfig>
