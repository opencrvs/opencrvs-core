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
import { v4 as uuid } from 'uuid'
import {
  EventIndex,
  findActionDialogCopy,
  getActionFormFields,
  ActionType,
  getOrThrow
} from '@opencrvs/commons/client'
import { useEventFileUpload } from '@client/v2-events/features/files/useEventFileUpload'
import { useEvents } from '@client/v2-events/features/events/useEvents/useEvents'
import { findLocalEventDocument } from '@client/v2-events/features/events/useEvents/api'
import { useModal } from '@client/v2-events/hooks/useModal'
import {
  Review as ReviewComponent,
  RejectActionModalResult
} from '@client/v2-events/features/events/components/Review'
import { useEventConfigurationForRecord } from '@client/v2-events/features/events/useEventConfiguration'

export function useRejectionModal(event: EventIndex) {
  const eventId = event.id
  const [modal, openModal] = useModal()
  const onUpload = useEventFileUpload(eventId)
  const events = useEvents()
  const { eventConfiguration } = useEventConfigurationForRecord(event)
  const dialogCopy = findActionDialogCopy(eventConfiguration, ActionType.REJECT)
  const fields = getActionFormFields(eventConfiguration, ActionType.REJECT)

  async function handleRejection(onClose: () => void) {
    const modalResult = await openModal<RejectActionModalResult | null>(
      (close) => (
        <ReviewComponent.ActionModal.Reject
          close={close}
          dialogCopy={dialogCopy}
          event={getOrThrow(
            findLocalEventDocument(eventId),
            'The event must be downloaded before it is rejected'
          )}
          eventConfiguration={eventConfiguration}
          fields={fields}
          onUpload={onUpload}
        />
      )
    )

    if (modalResult) {
      events.actions.reject.mutate({
        eventId,
        declaration: {},
        transactionId: uuid(),
        annotation: modalResult.values,
        content: { reason: modalResult.reason }
      })

      onClose()
      return
    }
  }

  return {
    rejectionModal: modal,
    handleRejection
  }
}
