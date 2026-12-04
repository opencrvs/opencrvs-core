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
import React, { useState, useMemo, PropsWithChildren, useCallback } from 'react'
import { useIntl } from 'react-intl'
import { orderBy } from 'lodash'
import { useTheme } from 'styled-components'
import { useNavigate } from 'react-router-dom'
import styled from 'styled-components'
import { useTypedParams } from 'react-router-typesafe-routes/dom'
import {
  EventIndex,
  WorkqueueColumn,
  TranslationConfig
} from '@opencrvs/commons/client'
import {
  useWindowSize,
  ColumnContentAlignment,
  SORT_ORDER,
  Workqueue
} from '@opencrvs/components'
import { useEventConfigurationResolver } from '@client/v2-events/features/events/useEventConfiguration'
import { WorkqueueCtaType } from '@client/v2-events/features/workqueues/Actions/utils'
import { ROUTES } from '@client/v2-events/routes'
import { useEvents } from '@client/v2-events/features/events/useEvents/useEvents'
import { WQContentWrapper } from '@client/v2-events/features/workqueues/components/ContentWrapper'
import { useDrafts } from '@client/v2-events/features/drafts/useDrafts'
import { useOnlineStatus } from '@client/utils'
import { deserializeSearchParams, serializeSearchParams } from '../utils'
import { useEventTitle } from '../../useEvents/useEventTitle'
import {
  enrichEventsForWorkueue,
  COLUMNS,
  createSortFunction,
  getColumns,
  getDefaultColumns,
  getNoResultsText,
  processEventsToRows
} from './utils'

const WithTestId = styled.div.attrs({ 'data-testid': 'search-result' })``
export const SearchResultComponent = ({
  columns,
  queryData: events,
  limit = 10,
  offset = 0,
  title: contentTitle,
  tabBarContent,
  action,
  emptyMessage,
  totalResults,
  paginationVisibleOffline,
  topActionButtons
}: PropsWithChildren<{
  columns: WorkqueueColumn[]
  queryData: EventIndex[]
  limit?: number
  offset?: number
  title: string
  totalResults: number
  tabBarContent?: React.ReactNode
  action?: { type: WorkqueueCtaType }
  emptyMessage?: TranslationConfig
  paginationVisibleOffline?: boolean
  topActionButtons?: React.ReactElement[]
}>) => {
  const { slug } = useTypedParams(ROUTES.V2.WORKQUEUES.WORKQUEUE)
  const intl = useIntl()

  const navigate = useNavigate()
  const { width: windowWidth } = useWindowSize()
  const theme = useTheme()

  const isOnline = useOnlineStatus()
  const params = deserializeSearchParams(location.search) as Record<
    string,
    string
  >

  const setOffset = (newOffset: number) => {
    params.offset = String(newOffset)
    navigate(
      {
        pathname: slug
          ? ROUTES.V2.WORKQUEUES.WORKQUEUE.buildPath({ slug })
          : location.pathname,
        search: serializeSearchParams(params)
      },
      { replace: true }
    )
  }

  const { useOutbox } = useEvents()
  const { useDisplayableDrafts } = useDrafts()
  const { getEventTitle } = useEventTitle()
  const findEventConfiguration = useEventConfigurationResolver()

  const outbox = useOutbox()
  const drafts = useDisplayableDrafts()

  const [sortedCol, setSortedCol] = useState<
    (typeof COLUMNS)[keyof typeof COLUMNS]
  >(COLUMNS.LAST_UPDATED)

  const [sortOrder, setSortOrder] = useState<
    (typeof SORT_ORDER)[keyof typeof SORT_ORDER]
  >(SORT_ORDER.DESCENDING)

  const getSortFunction = useCallback(
    (column: string) =>
      createSortFunction(
        sortedCol,
        sortOrder,
        setSortedCol,
        setSortOrder
      )(column),
    [sortedCol, sortOrder]
  )

  const isWideScreen = windowWidth > theme.grid.breakpoints.lg

  const rows = useMemo(() => {
    const enrichedEvents = enrichEventsForWorkueue({
      getEventTitle,
      events,
      findEventConfiguration,
      drafts,
      outbox
    })

    const orderedEvents = orderBy(
      enrichedEvents,
      // @ts-expect-error --- default columns have non-matching keys like 'NONE' that will never be found.
      (item) => item.enrichedEvent[sortedCol] ?? '',
      sortOrder
    )

    return processEventsToRows({
      enrichedEvents: orderedEvents,
      outbox,
      action,
      isWideScreen,
      isOnline,
      intl
    })
  }, [
    events,
    findEventConfiguration,
    drafts,
    outbox,
    action,
    getEventTitle,
    isWideScreen,
    isOnline,
    intl,
    sortedCol,
    sortOrder
  ])

  const currentPageNumber = Math.floor(offset / limit) + 1
  const totalPages = totalResults ? Math.ceil(totalResults / limit) : 0

  const isShowPagination = totalPages > 1

  const noResultText = getNoResultsText({
    title: contentTitle,
    intl,
    slug,
    searchTerm: params.term
  })

  const responsiveColumns = useMemo(() => {
    if (isWideScreen) {
      return [
        ...getDefaultColumns(intl, sortedCol, getSortFunction),
        ...getColumns({
          isWideScreen,
          intl,
          columns,
          sortedCol,
          getSortFunction
        }),
        {
          width: 20,
          key: COLUMNS.ACTIONS,
          isActionColumn: true,
          alignment: ColumnContentAlignment.RIGHT
        }
      ]
    }

    return [
      {
        ...getDefaultColumns(intl, sortedCol, getSortFunction)[0],
        width: 70
      },
      {
        width: 30,
        key: COLUMNS.ACTIONS,
        isActionColumn: true,
        alignment: ColumnContentAlignment.RIGHT
      }
    ]
  }, [isWideScreen, intl, columns, sortedCol, getSortFunction])

  return (
    <WithTestId>
      <WQContentWrapper
        error={false}
        isMobileSize={windowWidth < theme.grid.breakpoints.lg}
        isShowPagination={isShowPagination}
        noContent={totalResults === 0}
        noResultText={
          emptyMessage ? intl.formatMessage(emptyMessage) : noResultText
        }
        paginationId={currentPageNumber}
        paginationVisibleOffline={paginationVisibleOffline}
        tabBarContent={tabBarContent}
        title={contentTitle}
        topActionButtons={topActionButtons}
        totalPages={totalPages}
        onPageChange={(page) => setOffset((page - 1) * limit)}
      >
        <Workqueue
          columns={responsiveColumns}
          content={rows}
          hideLastBorder={!isShowPagination}
          sortOrder={sortOrder}
        />
      </WQContentWrapper>
    </WithTestId>
  )
}
