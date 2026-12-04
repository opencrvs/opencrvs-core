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
import {
  useTypedParams,
  useTypedSearchParams
} from 'react-router-typesafe-routes/dom'
import { useIntl } from 'react-intl'
import { useLocation, useNavigate } from 'react-router-dom'
import { mandatoryColumns, ActionType } from '@opencrvs/commons/client'
import { Button, Icon } from '@opencrvs/components'
import { ROUTES } from '@client/v2-events/routes'
import { useEvents } from '@client/v2-events/features/events/useEvents/useEvents'
import { SearchCriteriaPanel } from '@client/v2-events/features/events/Search/SearchCriteriaPanel'
import { useModal } from '@client/v2-events/hooks/useModal'
import { useSavedWorkqueues } from '@client/v2-events/features/workqueues/savedWorkqueues'
import {
  SaveWorkqueueDialog,
  SaveWorkqueueResult
} from '@client/v2-events/features/workqueues/SaveWorkqueueDialog'
import { useUnfitSearchCriteriaNotice } from '../useUnfitSearchCriteriaNotice'
import { useAdvancedSearchQuery } from '../useAdvancedSearchQuery'
import { SearchResultComponent } from './SearchResult'

/** The search criteria of the URL, without the pagination. */
function getSearchCriteria(search: string) {
  const params = new URLSearchParams(search)
  params.delete('offset')
  params.delete('limit')
  return params.toString()
}

export const SearchResultIndex = () => {
  const intl = useIntl()
  const navigate = useNavigate()
  const [typedSearchParams] = useTypedSearchParams(ROUTES.V2.SEARCH_RESULT)
  const { searchEvent } = useEvents()
  const { eventType } = useTypedParams(ROUTES.V2.SEARCH_RESULT)
  const location = useLocation()
  const [modal, openModal] = useModal()
  const { save } = useSavedWorkqueues()

  const { eventConfig, formValues, unfitFieldIds, query } =
    useAdvancedSearchQuery(eventType, location.search)

  // Warns when values of the link were left out because they no longer fit their field.
  useUnfitSearchCriteriaNotice(unfitFieldIds)

  /*
   * useSuspenseQuery unmounts the component causing the searchQuery to be
   * re-evaluated, which leads to an infinite loop.
   */
  const queryData = searchEvent.useQuery({ query, ...typedSearchParams }, [
    'adhoc'
  ]).data ?? {
    results: [],
    total: 0
  }

  async function saveAsWorkqueue() {
    const result = await openModal<SaveWorkqueueResult>((close) => (
      <SaveWorkqueueDialog close={close} />
    ))

    if (!result) {
      return
    }

    const slug = save({
      ...result,
      eventType,
      search: getSearchCriteria(location.search)
    })
    navigate(ROUTES.V2.WORKQUEUES.WORKQUEUE.buildPath({ slug }))
  }

  return (
    <>
      <SearchResultComponent
        action={{ type: ActionType.READ }}
        columns={mandatoryColumns}
        queryData={queryData.results}
        tabBarContent={
          <SearchCriteriaPanel
            eventConfig={eventConfig}
            formValues={formValues}
          />
        }
        title={intl.formatMessage(
          {
            id: 'search.advancedSearch.result.title',
            description: 'Advanced search result title',
            defaultMessage: 'Search results ({count})'
          },
          {
            count: queryData.total
          }
        )}
        topActionButtons={[
          <Button
            key="save-as-workqueue"
            id="save_as_workqueue"
            size="medium"
            type="secondary"
            onClick={saveAsWorkqueue}
          >
            <Icon name="Star" size="small" />
            {'Save as workqueue'}
          </Button>
        ]}
        totalResults={queryData.total}
        {...typedSearchParams}
      />
      {modal}
    </>
  )
}
