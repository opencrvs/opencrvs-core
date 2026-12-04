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

import {
  useTypedParams,
  useTypedSearchParams
} from 'react-router-typesafe-routes/dom'
import { useIntl } from 'react-intl'
import styled from 'styled-components'
import { FloatingActionButton } from '@opencrvs/components/legacy'
import { PlusTransparentWhite } from '@opencrvs/components/icons'
import { precompileActionSchemas } from '@opencrvs/commons/client'
import { useEventConfigurations } from '@client/v2-events/features/events/useEventConfiguration'

import { ROUTES } from '@client/v2-events/routes'
import { useWorkqueue } from '@client/v2-events/hooks/useWorkqueue'
import { CoreWorkqueues } from '@client/v2-events/utils'
import { SearchResultComponent } from '../events/Search/SearchResult/SearchResult'
import { useCountryConfigWorkqueueConfigurations } from '../events/useCountryConfigWorkqueueConfigurations'
import { useOutbox } from '../events/useEvents/outbox'
import { useEventFormNavigation } from '../events/useEventFormNavigation'
import { useUserMayCreateEvents } from '../../layouts/workqueues'
import { Outbox } from './Outbox'
import { Draft } from './Draft'
import { SavedWorkqueuePage } from './SavedWorkqueue'
import { isSavedWorkqueueSlug } from './savedWorkqueues'

const FabContainer = styled.div`
  position: fixed;
  right: 40px;
  bottom: 55px;
  @media (min-width: ${({ theme }) => theme.grid.breakpoints.lg}px) {
    display: none;
  }
`
function ConfigurableWorkqueue({ workqueueSlug }: { workqueueSlug: string }) {
  const [searchParams] = useTypedSearchParams(ROUTES.V2.WORKQUEUES.WORKQUEUE)
  const eventConfigs = useEventConfigurations()

  // If actions are not precompiled, every rendered item pays the cost of resolving action configuration conditionals, which can be expensive when there are many items in a list view.
  precompileActionSchemas(eventConfigs)

  const workqueues = useCountryConfigWorkqueueConfigurations()
  const workqueueConfig = workqueues.find(({ slug }) => slug === workqueueSlug)

  if (!workqueueConfig) {
    throw new Error('Workqueue configuration not found for' + workqueueSlug)
  }

  const { getResult } = useWorkqueue(workqueueSlug)
  const outbox = useOutbox()

  const data = getResult({
    offset: searchParams.offset || 0,
    limit: 10
  }).useSuspenseQuery()

  const { total, results } = data

  const intl = useIntl()

  const events = useMemo(
    () => results.filter((event) => !outbox.find(({ id }) => id === event.id)),
    [results, outbox]
  )

  if (!workqueueConfig) {
    throw new Error('Workqueue configuration not found for' + workqueueSlug)
  }

  return (
    <SearchResultComponent
      key={workqueueSlug}
      action={workqueueConfig.action}
      columns={workqueueConfig.columns}
      emptyMessage={workqueueConfig.emptyMessage}
      queryData={events}
      title={intl.formatMessage(workqueueConfig.name)}
      totalResults={total}
      {...searchParams}
    />
  )
}

function WorkqueueContent() {
  const { slug: workqueueSlug } = useTypedParams(ROUTES.V2.WORKQUEUES.WORKQUEUE)
  if (!workqueueSlug) {
    throw new Error('Workqueue slug is required')
  }
  if (workqueueSlug === CoreWorkqueues.OUTBOX) {
    return <Outbox />
  }
  if (workqueueSlug === CoreWorkqueues.DRAFT) {
    return <Draft />
  }
  if (isSavedWorkqueueSlug(workqueueSlug)) {
    return <SavedWorkqueuePage key={workqueueSlug} slug={workqueueSlug} />
  }
  /*
   * Key by slug so switching workqueues remounts the data component and the search query.
   */
  return (
    <ConfigurableWorkqueue key={workqueueSlug} workqueueSlug={workqueueSlug} />
  )
}

export function WorkqueueContainer() {
  const { createNewDeclaration } = useEventFormNavigation()
  const mayCreateEvents = useUserMayCreateEvents()
  return (
    <>
      <WorkqueueContent />
      {mayCreateEvents && (
        <FabContainer>
          <FloatingActionButton
            icon={() => <PlusTransparentWhite />}
            id="new_event_declaration"
            onClick={createNewDeclaration}
          />
        </FabContainer>
      )}
    </>
  )
}
