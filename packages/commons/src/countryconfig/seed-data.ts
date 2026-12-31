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
import { CreateUserInputInternal } from '../users/User'

/** One initial user, as `GET /config/users` returns it. */
export const InitialUser = z
  .strictObject({
    primaryOfficeId: z.string().min(1),
    givenNames: z.string().min(1),
    familyName: z.string().min(1),
    role: z.string().min(1),
    username: CreateUserInputInternal.shape.username,
    password: z.string().min(1),
    mobile: z.string().optional(),
    email: CreateUserInputInternal.shape.email
  })
  .refine((user) => Boolean(user.mobile) || Boolean(user.email), {
    message: 'must provide at least one of email or mobile',
    path: []
  })

/** Strict, here and below: every optional field is one a typo can silently
 * drop — an unrecognised `verisons` would cost a location its whole history
 * without a word. */
export const SeedLocationVersion = z.strictObject({
  effectiveFrom: z.iso.date().optional(),
  name: z.string(),
  externalId: z.string().optional(),
  status: z.enum(['active', 'inactive'])
})
export type SeedLocationVersion = z.infer<typeof SeedLocationVersion>

export const SeedLocation = z.strictObject({
  id: z.string(),
  name: z.string(),
  partOf: z.string(),
  locationType: z.string(),
  versions: z.array(SeedLocationVersion).optional()
})

export const SeedAdministrativeArea = SeedLocation.omit({
  locationType: true
})

/** The administrative hierarchy, as `GET /config/locations` returns it. */
export const SeedLocations = z.object({
  locations: z.array(SeedLocation),
  administrativeAreas: z.array(SeedAdministrativeArea)
})
export type SeedLocations = z.infer<typeof SeedLocations>
