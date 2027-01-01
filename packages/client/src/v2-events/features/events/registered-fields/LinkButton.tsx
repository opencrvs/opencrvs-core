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

import React from 'react'
import { useIntl } from 'react-intl'
import { useSearchParams } from 'react-router-dom'
import { EventDocument, LinkButtonField } from '@opencrvs/commons/client'
import { Button, Icon } from '@opencrvs/components'
import { useOnlineStatus } from '@client/utils'
import { storeBackTo } from '@client/v2-events/features/events/backToStorage'
import { isTemporaryId } from '@client/v2-events/utils'
import { throwIfUnsupportedIcon } from './Button'

export function getCleanRedirectURI() {
  const url = new URL(window.location.href)
  url.search = ''
  url.hash = ''
  return url.toString()
}

function setRedirectURI(url: string) {
  const parsed = new URL(url)
  if (!parsed.searchParams.has('redirect_uri')) {
    // OAuth (e.g. E-Signet) requires the redirect_uri in the auth and token calls to match exactly.
    // We remove search params and fragments (e.g. ?from=review, #field)
    // because they are navigation-specific and can cause redirect URI mismatches,
    // especially with real E-Signet which validates strictly.
    // (see issue https://github.com/opencrvs/opencrvs-core/issues/11603).
    parsed.searchParams.set('redirect_uri', getCleanRedirectURI())
  }
  return parsed.toString()
}

function LinkButtonInput({
  id,
  disabled,
  configuration,
  event
}: {
  id: string
  configuration: LinkButtonField['configuration']
  disabled?: boolean
  event: EventDocument | null
}) {
  const intl = useIntl()
  const url = setRedirectURI(configuration.url)
  const isOnline = useOnlineStatus()
  // The redirect_uri contains the ID of the event. Until the event is saved, that ID is
  // temporary and it changes while the user is on the external system.
  const isUnsaved = event !== null && isTemporaryId(event.id)
  const isDisabled = disabled || !isOnline || isUnsaved
  const [searchParams] = useSearchParams()

  return (
    <Button
      fullWidth
      aria-disabled={isDisabled}
      disabled={isDisabled}
      element="a"
      // A link without href does not react to the keyboard
      href={isDisabled ? undefined : url}
      id={id}
      role="link"
      size="large"
      type="primary"
      onClick={() => storeBackTo(searchParams.get('backTo'))}
    >
      {configuration.icon && (
        <Icon
          color="currentColor"
          name={throwIfUnsupportedIcon(configuration.icon)}
          size="large"
        />
      )}
      {intl.formatMessage(configuration.text)}
    </Button>
  )
}

export const LinkButton = {
  Input: LinkButtonInput,
  Output: null
}
