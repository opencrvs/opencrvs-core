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
import { useSelector } from 'react-redux'
import { Button, Icon } from '@opencrvs/components'
import {
  ActionStatus,
  ActionType,
  getAcceptedActions,
  getUUID,
  EventDocument,
  EventState,
  TokenUserType,
  User
} from '@opencrvs/commons/client'
import { getUserDetails } from '@client/profile/profileSelectors'
import { usePrintableCertificate } from '@client/v2-events/hooks/usePrintableCertificate'
import { useEventConfigurationForRecord } from '@client/v2-events/features/events/useEventConfiguration'
import { useUsers } from '@client/v2-events/hooks/useUsers'
import { useLocations } from '@client/v2-events/hooks/useLocations'
import { useAppConfig } from '@client/v2-events/hooks/useAppConfig'
import { withSuspense } from '@client/v2-events/components/withSuspense'
import { useEventFormData } from '../useEventFormData'
import { useActionAnnotation } from '../useActionAnnotation'
import { useAdministrativeAreas } from '../../../hooks/useAdministrativeAreas'

interface PrintButtonProps {
  id: string
  template: string
  /** Record the certificate is printed from. */
  event: EventDocument
  buttonLabel?: { id: string; defaultMessage: string }
  disabled?: boolean
  /**
   * Optional callback to set a form value when the print action completes.
   * This allows satisfying a "required" constraint for this field.
   */
  onChange?: (value: string) => void
}

const addedButtonLabel = { id: 'buttons.print', defaultMessage: 'Print' }

const DECLARATION_ACTION_UPDATE = 'UPDATE' as const

/**
 * Adds a client-only action for the action that is in progress, so that the
 * certificate can show e.g. the details of the current user. A record that is
 * not declared yet gets a DECLARE action, so that the certificate shows the
 * values of the review page, e.g. the signature of the informant.
 */
export function withActionInProgress(
  event: EventDocument,
  {
    declaration,
    annotation,
    user
  }: {
    declaration: EventState
    annotation: EventState
    user: User
  }
) {
  const actions = getAcceptedActions(event)
  const isDeclared = actions.some(({ type }) => type === ActionType.DECLARE)

  return {
    ...event,
    actions: [
      ...actions,
      {
        type: isDeclared ? DECLARATION_ACTION_UPDATE : ActionType.DECLARE,
        id: getUUID(),
        transactionId: getUUID(),
        createdByUserType: TokenUserType.enum.user,
        createdAt: new Date().toISOString(),
        createdBy: user.id,
        createdByRole: user.role,
        status: ActionStatus.Accepted,
        declaration,
        annotation,
        originalActionId: null,
        createdBySignature: user.signature,
        createdAtLocation: user.primaryOfficeId
      }
    ]
  } as EventDocument
}

function AlphaPrintButtonInput({
  id,
  template,
  event,
  buttonLabel,
  disabled,
  onChange
}: PrintButtonProps) {
  const intl = useIntl()
  const { certificateTemplates, language } = useAppConfig()
  const { getUsers } = useUsers()
  const { getLocations } = useLocations()
  const { getAdministrativeAreas } = useAdministrativeAreas()
  const users = getUsers.getAllCached()
  const locations = getLocations.useSuspenseQuery()
  const administrativeAreas = getAdministrativeAreas.useSuspenseQuery()

  const { eventConfiguration } = useEventConfigurationForRecord(event)
  const formDeclaration = useEventFormData((state) => state.getFormValues())
  const annotation = useActionAnnotation((state) => state.annotation) ?? {}

  const userDetails = useSelector(getUserDetails)

  // Find the certificate template configuration
  const certificateConfig = certificateTemplates.find(
    (cert) => cert.id === template
  )

  if (!userDetails) {
    throw new Error('User details are not available')
  }

  const eventWithActionInProgress = withActionInProgress(event, {
    declaration: formDeclaration,
    annotation,
    user: userDetails
  })

  const { preparePdfCertificate } = usePrintableCertificate({
    event: eventWithActionInProgress,
    config: eventConfiguration,
    locations,
    administrativeAreas,
    users,
    certificateConfig,
    language
  })

  const handlePrint = async () => {
    if (!certificateConfig || !language || !preparePdfCertificate) {
      return
    }

    onChange?.(new Date().toISOString())

    // Follow the new print flow: prepare first, then mutate, then print in the prepared window
    const openPreparedPdf = await preparePdfCertificate(
      eventWithActionInProgress
    )
    // Defer recording print action to the dedicated review flow; button just opens prepared PDF
    openPreparedPdf()
  }

  const label = buttonLabel
    ? intl.formatMessage(buttonLabel)
    : intl.formatMessage(addedButtonLabel)

  return (
    <Button
      disabled={disabled || !certificateConfig}
      id={id}
      size="medium"
      type="secondary"
      onClick={handlePrint}
    >
      <Icon name="Printer" />
      {label}
    </Button>
  )
}

export const AlphaPrintButton = {
  Input: withSuspense(AlphaPrintButtonInput),
  Output: ({ value }: { value?: string }) => <>{value?.toString() || ''}</>
}
