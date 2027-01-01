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
import { useIntl } from 'react-intl'
import { isSelectableAtAnchor, todayISO } from '@opencrvs/commons/client'
import { errorMessages, buttonMessages } from '@client/i18n/messages'
import { buildLoginUrl } from '@client/components/VersionMismatchModal'
import { useLocations } from '@client/v2-events/hooks/useLocations'
import { throwStructuredError } from '@client/v2-events/routes/TRPCErrorBoundary'

// How often to re-check whether the logged-in user's office has gone inactive.
const OFFICE_STATUS_POLL_INTERVAL_MS = 5 * 60 * 1000

export function OfficeStatusWatcher({ officeId }: { officeId: string }) {
  const intl = useIntl()
  const { getLocation } = useLocations()
  // The office is cached for a day like other locations, so a cached copy
  // looks fresh long after the office was deactivated. Fetch it again
  // whenever the client may have missed a change: at app start, when the
  // network comes back and when the app returns to the foreground. The poll
  // does not run while the app is in the background.
  const { data: office } = getLocation.useQuery(officeId, {
    refetchInterval: OFFICE_STATUS_POLL_INTERVAL_MS,
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: 'always'
  })

  if (office && !isSelectableAtAnchor(office.versions, todayISO())) {
    throwStructuredError({
      title: intl.formatMessage(errorMessages.officeInactive),
      message: intl.formatMessage(errorMessages.officeInactiveDescription),
      redirection: {
        label: intl.formatMessage(buttonMessages.backToLogin),
        path: buildLoginUrl(intl.locale)
      },
      variant: 'notice'
    })
  }

  return null
}
