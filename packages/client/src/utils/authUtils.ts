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
import decode from 'jwt-decode'
import { ACCESS_TOKEN_REFRESH_BUFFER_MS } from './constants'
import { authApi } from '@client/utils/authApi'
import { ITokenPayload } from '@opencrvs/commons/client'
import type { LogoutReason } from '@client/profile/profileActions'

export const isTokenStillValid = (decoded: ITokenPayload) => {
  return Number(decoded.exp) * 1000 > Date.now()
}

export function getToken(): string {
  const params = new URLSearchParams(window.location.search)
  return params.get('token') || localStorage.getItem('opencrvs') || ''
}

export function storeToken(token: string) {
  localStorage.setItem('opencrvs', token)
}

/**
 * Discards only the stored access token (not the refresh token). Used when a
 * fresh refresh token is handed off via the URL so the stale access token
 * cannot short-circuit the refresh — otherwise a still-fresh previous user's
 * access token would keep the client authenticated as that user until it
 * expired, ignoring the just-handed refresh token.
 */
export function removeAccessToken() {
  localStorage.removeItem('opencrvs')
}

export async function removeToken() {
  const token = getToken()
  const refresh = getRefreshToken()
  if (token) {
    try {
      await authApi.invalidateToken(token)
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(err)
    }
  }
  if (refresh) {
    try {
      await authApi.invalidateToken(refresh)
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(err)
    }
  }
  localStorage.removeItem('opencrvs')
  removeRefreshToken()
}

export function getRefreshToken(): string {
  const params = new URLSearchParams(window.location.search)
  return (
    params.get('refreshToken') || localStorage.getItem('opencrvs-refresh') || ''
  )
}

export function storeRefreshToken(token: string) {
  localStorage.setItem('opencrvs-refresh', token)
}

function removeRefreshToken() {
  localStorage.removeItem('opencrvs-refresh')
}

export const getTokenPayload = (token: string) => {
  if (!token) {
    return null
  }
  let decoded: ITokenPayload
  try {
    decoded = decode(token)
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err)
    return null
  }

  return decoded
}

function isAccessTokenFresh(token: string): boolean {
  const payload = getTokenPayload(token)
  if (!payload) {
    return false
  }
  const expMillis = Number(payload.exp) * 1000
  return expMillis - Date.now() > ACCESS_TOKEN_REFRESH_BUFFER_MS
}

/** The auth service refuses a refresh with 423 when the office of the user is inactive. */
const OFFICE_INACTIVE_STATUS = 423

/**
 * Thrown after the client sends the user to the login page. A caller that
 * also redirects, such as `checkAuth`, must pass `reason` on, or its redirect
 * replaces the reason in the URL.
 */
export class ReauthenticationError extends Error {
  constructor(readonly reason?: LogoutReason) {
    super('Authentication required')
    this.name = 'ReauthenticationError'
  }
}

function forceReauthentication(reason?: LogoutReason): never {
  localStorage.removeItem('opencrvs')
  removeRefreshToken()
  window.location.assign(reason ? `/login?reason=${reason}` : '/login')
  throw new ReauthenticationError(reason)
}

async function performRefresh(): Promise<void> {
  const refresh = getRefreshToken()
  if (!refresh) {
    forceReauthentication()
  }

  const res = await fetch('/api/auth/refreshToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: refresh })
  })

  if (res.status === OFFICE_INACTIVE_STATUS) {
    forceReauthentication('office-inactive')
  }

  if (!res.ok) {
    forceReauthentication()
  }

  const data = await res.json()
  storeToken(data.token)
  if (data.refreshToken) {
    storeRefreshToken(data.refreshToken)
  }
}

let inFlightRefresh: Promise<void> | null = null

export async function ensureFreshAccessToken(): Promise<void> {
  const token = getToken()
  if (token && isAccessTokenFresh(token)) {
    return
  }

  if (!inFlightRefresh) {
    inFlightRefresh = performRefresh().finally(() => {
      inFlightRefresh = null
    })
  }

  return inFlightRefresh
}

/**
 * Unlike {@link ensureFreshAccessToken}, always mints a new access token
 * regardless of whether the current one is still fresh. Used by the
 * dev-only `window.__refreshToken` helper to pick up scope/role changes
 * made server-side without waiting for the access token to near expiry.
 */
export async function forceRefreshAccessToken(): Promise<void> {
  if (!inFlightRefresh) {
    inFlightRefresh = performRefresh().finally(() => {
      inFlightRefresh = null
    })
  }

  return inFlightRefresh
}
