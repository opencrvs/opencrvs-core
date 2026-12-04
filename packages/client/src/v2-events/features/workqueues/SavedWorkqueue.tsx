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
import React, { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTypedSearchParams } from 'react-router-typesafe-routes/dom'
import { ActionType, mandatoryColumns } from '@opencrvs/commons/client'
import { Button, Dialog, Icon, Text } from '@opencrvs/components'
import { ROUTES } from '@client/v2-events/routes'
import { useModal } from '@client/v2-events/hooks/useModal'
import { useEvents } from '@client/v2-events/features/events/useEvents/useEvents'
import { WORKQUEUE_POLL_INTERVAL } from '@client/v2-events/features/events/useEvents/procedures/count'
import { SearchResultComponent } from '../events/Search/SearchResult/SearchResult'
import { SearchCriteriaPanel } from '../events/Search/SearchCriteriaPanel'
import { useAdvancedSearchQuery } from '../events/Search/useAdvancedSearchQuery'
import { useCountryConfigWorkqueueConfigurations } from '../events/useCountryConfigWorkqueueConfigurations'
import { useOutbox } from '../events/useEvents/outbox'
import { SavedWorkqueue, useSavedWorkqueues } from './savedWorkqueues'

/** Gives the records of a saved workqueue. The nav and the page use the same cache key. */
export function useSavedWorkqueueResult(
  workqueue: SavedWorkqueue,
  offset = 0
) {
  const { searchEvent } = useEvents()
  const { eventConfig, formValues, query } = useAdvancedSearchQuery(
    workqueue.eventType,
    workqueue.search
  )

  const data = searchEvent.useQuery(
    {
      query,
      offset,
      limit: 10,
      sort: [{ field: 'updatedAt', direction: 'desc' }]
    },
    ['workqueue', workqueue.slug],
    { refetchInterval: WORKQUEUE_POLL_INTERVAL }
  ).data ?? { results: [], total: 0 }

  return { eventConfig, formValues, data }
}

function SavedWorkqueueContent({ workqueue }: { workqueue: SavedWorkqueue }) {
  const [searchParams] = useTypedSearchParams(ROUTES.V2.WORKQUEUES.WORKQUEUE)
  const navigate = useNavigate()
  const [modal, openModal] = useModal()
  const { remove } = useSavedWorkqueues()
  const configuredWorkqueues = useCountryConfigWorkqueueConfigurations()
  const outbox = useOutbox()

  const { eventConfig, formValues, data } = useSavedWorkqueueResult(
    workqueue,
    searchParams.offset || 0
  )

  const events = useMemo(
    () =>
      data.results.filter((event) => !outbox.find(({ id }) => id === event.id)),
    [data.results, outbox]
  )

  async function deleteWorkqueue() {
    const confirmed = await openModal<boolean>((close) => (
      <Dialog
        isOpen
        actions={[
          <Button key="cancel" type="tertiary" onClick={() => close(false)}>
            {'Cancel'}
          </Button>,
          <Button
            key="delete"
            id="confirm_delete_workqueue"
            type="negative"
            onClick={() => close(true)}
          >
            {'Delete'}
          </Button>
        ]}
        title={`Delete "${workqueue.name}"?`}
        onClose={() => close(false)}
      >
        <Text color="grey500" element="p" variant="reg16">
          {
            'The workqueue is removed from your navigation. The records stay as they are.'
          }
        </Text>
      </Dialog>
    ))

    if (!confirmed) {
      return
    }

    remove(workqueue.slug)
    navigate(
      ROUTES.V2.WORKQUEUES.WORKQUEUE.buildPath({
        slug: configuredWorkqueues[0]?.slug ?? ''
      })
    )
  }

  return (
    <>
      <SearchResultComponent
        action={{ type: ActionType.READ }}
        columns={mandatoryColumns}
        queryData={events}
        tabBarContent={
          <SearchCriteriaPanel
            eventConfig={eventConfig}
            formValues={formValues}
          />
        }
        title={workqueue.name}
        topActionButtons={[
          <Button
            key="delete-workqueue"
            id="delete_saved_workqueue"
            size="medium"
            type="secondaryNegative"
            onClick={deleteWorkqueue}
          >
            <Icon name="Trash" size="small" />
            {'Delete workqueue'}
          </Button>
        ]}
        totalResults={data.total}
        {...searchParams}
      />
      {modal}
    </>
  )
}

export function SavedWorkqueuePage({ slug }: { slug: string }) {
  const { workqueues } = useSavedWorkqueues()
  const workqueue = workqueues.find((w) => w.slug === slug)

  if (!workqueue) {
    return (
      <Text element="p" variant="reg16">
        {'This saved workqueue does not exist.'}
      </Text>
    )
  }

  return <SavedWorkqueueContent workqueue={workqueue} />
}
