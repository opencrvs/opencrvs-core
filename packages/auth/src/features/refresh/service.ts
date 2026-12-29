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
  createToken,
  getUserRoleScopeMapping,
  internalClient,
  isOfficeActive,
  signRefreshToken
} from '@auth/features/authenticate/service'
import { consume, revokeFamily } from '@auth/features/refresh/family'
import { WEB_USER_JWT_AUDIENCES, JWT_ISSUER } from '@auth/constants'
import { TokenUserType, logger } from '@opencrvs/commons'

class RefreshTokenError extends Error {}

/**
 * The refresh is refused because the primary office of the user is inactive.
 * The handler returns 423, the same status as login, so that the client can
 * tell the user why the session ended.
 */
export class InactiveOfficeRefreshError extends RefreshTokenError {}

export async function refreshToken(
  userId: string,
  userType: TokenUserType,
  familyId: string,
  jti: string,
  issuedAt: number
): Promise<{ token: string; refreshToken: string }> {
  const consumed = await consume(familyId, jti)

  if (consumed.status === 'missing') {
    throw new RefreshTokenError('refresh family not found')
  }

  if (consumed.status === 'reuse') {
    logger.error(
      `Refresh token reuse detected: familyId=${familyId} sub=${userId}. Family revoked.`
    )
    throw new RefreshTokenError('refresh token reuse detected')
  }
  // consumed.status is 'rotate' or 'grace' here (missing/reuse already threw)

  const { role, status, primaryOfficeId, credentialsUpdatedAt } =
    await internalClient.user.getById.query(userId)
  // Mirror the login rule: only a deactivated user is blocked. A `pending` user
  // is mid-onboarding and must be able to refresh (otherwise the 10-min access
  // token expiring — or the refresh-only handoff itself — kicks them to /login
  // before they can finish account setup). `active` is the normal case.
  if (status === 'deactivated') {
    await revokeFamily(familyId)
    throw new RefreshTokenError('user is deactivated')
  }

  // Mirror the login rule: a user whose primary office is inactive is refused.
  // Without this, a session that started before the office was deactivated
  // keeps working for as long as the client keeps refreshing.
  if (!(await isOfficeActive(primaryOfficeId))) {
    await revokeFamily(familyId)
    throw new InactiveOfficeRefreshError('primary office is inactive')
  }

  // A password change ends every session that started before it. `iat` has
  // whole seconds, so a token from the same second as the change is also
  // refused, because it could come from just before the change.
  if (
    credentialsUpdatedAt &&
    issuedAt <= Math.floor(Date.parse(credentialsUpdatedAt) / 1000)
  ) {
    await revokeFamily(familyId)
    throw new RefreshTokenError('password changed after the token was issued')
  }

  const scopes =
    status === 'pending'
      ? [] // no scopes before activation
      : (await getUserRoleScopeMapping())[role]

  const token = await createToken(
    userId,
    scopes,
    WEB_USER_JWT_AUDIENCES,
    JWT_ISSUER,
    role,
    userType
  )
  const refreshToken = await signRefreshToken(
    userId,
    userType,
    familyId,
    consumed.newJti
  )

  return { token, refreshToken }
}
