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
import {
  EventlessFormConditionalContext,
  UserConditionalContext
} from '@opencrvs/commons/client'
import { testUserTokenClaims } from './test-users'

const { subject, scope, userType, role } =
  testUserTokenClaims.scopelessFieldAgent

/** The default test user, who has no scopes. */
const scopelessFieldAgent: UserConditionalContext = {
  sub: subject,
  scope,
  userType,
  role
}

/**
 * Returns the context of a form without an event, for unit tests.
 * @param user the user of the context. The default is the default test user, who has no scopes.
 */
export function generateTestEventlessConditionalContext(
  user: UserConditionalContext = scopelessFieldAgent
): EventlessFormConditionalContext {
  return { user, leafAdminStructureLocationIds: [], eventDocument: null }
}
