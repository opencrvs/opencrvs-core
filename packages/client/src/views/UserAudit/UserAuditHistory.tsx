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
import { messages } from '@client/i18n/messages/views/userSetup'
import styled, { withTheme } from 'styled-components'
import React, { useState } from 'react'
import { injectIntl, WrappedComponentProps } from 'react-intl'
import { useQuery } from '@tanstack/react-query'

import {
  Pagination,
  Table,
  ITheme,
  ColumnContentAlignment,
  Dialog,
  Text,
  useWindowSize,
  Link
} from '@opencrvs/components'
import { ArrowDownBlue } from '@opencrvs/components/icons'
import { GenericErrorToast } from '@client/components/GenericErrorToast'
import { DateRangePicker } from '@client/components/DateRangePicker'
import { getUserAuditDescription } from '@client/views/SysAdmin/Team/utils'
import { orderBy } from 'lodash'

import subMonths from 'date-fns/subMonths'
import endOfDay from 'date-fns/endOfDay'

import format from '@client/utils/date-formatting'
import { useTRPC } from '@client/v2-events/trpc'
import { useNavigate } from 'react-router-dom'
import { ROUTES } from '@client/v2-events/routes'
import {
  ActionType,
  AuditLogEntry,
  AuditLogParams,
  EventActionAuditLog,
  EventCustomActionAuditLog,
  getAcceptedScopesByType,
  getActionConfig,
  getEventConfigById,
  getEventConfigsInLookupOrder,
  maybeUuid
} from '@opencrvs/commons/client'

/** Audit log entries that carry a full event response summary (eventId, trackingId). */
type EventActionLikeAuditLogParams = (
  | EventActionAuditLog
  | EventCustomActionAuditLog
) &
  Pick<AuditLogParams, 'clientId' | 'clientType'>
import { useSelector } from 'react-redux'
import { getScope } from '@client/profile/profileSelectors'
import { useVersionedEventConfigurations } from '@client/v2-events/features/events/useEventConfiguration'
import { useCountryToday } from '@client/v2-events/hooks/useCountryToday'

const DEFAULT_LIST_SIZE = 10
const POLL_INTERVAL = 20000

const OPERATIONS_TO_HIDE = [
  'event.search',
  'event.actions.assign.request',
  'event.actions.unassign.request',
  'locations.create',
  'locations.update',
  'locations.withdrawVersion',
  'administrativeAreas.create',
  'administrativeAreas.update',
  'administrativeAreas.withdrawVersion',
  // Written each time a record's documents load; kept for investigations only
  'event.files.presign',
  'event.file.getPresignedUrl',
  // Written for each file that the user uploads; kept for investigations only
  'event.files.createUploadUrl',
  'user.files.createUploadUrl'
]

const TableDiv = styled.div`
  overflow: auto;
`

const HistoryHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
`

const RecentActionsHolder = styled.div`
  margin-top: 24px;
  border-top: 1px solid ${({ theme }) => theme.colors.grey200};
`

const AuditContent = styled.div`
  color: ${({ theme }) => theme.colors.grey600};
`

const LinkLeftAligned = styled(Link)`
  text-align: left;
`

interface IBaseProp {
  userId: string
  userName: string | null | undefined
}

type Props = WrappedComponentProps &
  IBaseProp & {
    theme: ITheme
  }

enum SORTED_COLUMN {
  ACTION = 'actionDescriptionString',
  RECORD = 'trackingId',
  DATE = 'auditTimeValue'
}

enum SORT_ORDER {
  ASCENDING = 'asc',
  DESCENDING = 'desc'
}

type State = {
  timeStart: Date
  timeEnd: Date
  viewportWidth: number
  sortOrder: SORT_ORDER
  sortedColumn: SORTED_COLUMN
  currentPageNumber: number
  showModal: boolean
  actionDetailsData: AuditLogEntry | null
}

function UserAuditHistoryComponent(props: Props) {
  const versionedEventConfigurations = useVersionedEventConfigurations()
  const today = useCountryToday()

  const scopes = useSelector(getScope) ?? []
  const hasRecordRead =
    getAcceptedScopesByType({
      acceptedScopes: ['record.read'],
      scopes
    }).length > 0

  const [state, setState] = useState<State>({
    timeStart: subMonths(new Date(Date.now()), 1),
    timeEnd: new Date(Date.now()),
    viewportWidth: useWindowSize().width,
    currentPageNumber: 1,
    sortOrder: SORT_ORDER.DESCENDING,
    sortedColumn: SORTED_COLUMN.DATE,
    showModal: false,
    actionDetailsData: null
  })

  const navigate = useNavigate()
  const trpc = useTRPC()
  const { data, isLoading, isError } = useQuery(
    trpc.user.audit.list.queryOptions(
      {
        userId: props.userId,
        timeStart: state.timeStart.toISOString(),
        // The browser clock can be behind the server clock that stamps the entries
        timeEnd: endOfDay(state.timeEnd).toISOString(),
        skip: (state.currentPageNumber - 1) * DEFAULT_LIST_SIZE,
        excludeOperations: OPERATIONS_TO_HIDE,
        count: DEFAULT_LIST_SIZE
      },
      { refetchInterval: POLL_INTERVAL }
    )
  )

  function setDateRangePickerValues(startDate: Date, endDate: Date) {
    setState((prevState) => ({
      ...prevState,
      timeStart: startDate,
      timeEnd: endDate,
      currentPageNumber: 1
    }))
  }

  function toggleSortOrder(columnName: SORTED_COLUMN) {
    setState((prevState) => ({
      ...prevState,
      sortedColumn: columnName,
      sortOrder:
        prevState.sortOrder === SORT_ORDER.DESCENDING
          ? SORT_ORDER.ASCENDING
          : SORT_ORDER.DESCENDING
    }))
  }

  function getAuditColumns() {
    const { intl } = props
    return [
      {
        label: intl.formatMessage(messages.auditActionColumnTitle),
        width: 40,
        isSortable: true,
        icon: <ArrowDownBlue />,
        key: 'actionDescription',
        sortFunction: () => toggleSortOrder(SORTED_COLUMN.ACTION)
      },
      {
        label: intl.formatMessage(messages.auditTrackingIDColumnTitle),
        width: 30,
        isSortable: true,
        icon: <ArrowDownBlue />,
        key: 'trackingId',
        sortFunction: () => toggleSortOrder(SORTED_COLUMN.RECORD)
      },
      {
        label: intl.formatMessage(messages.auditDateColumnTitle),
        width: 30,
        key: 'auditTime',
        isSortable: true,
        isSorted: true,
        icon: <ArrowDownBlue />,
        alignment: ColumnContentAlignment.RIGHT,
        sortFunction: () => toggleSortOrder(SORTED_COLUMN.DATE)
      }
    ]
  }

  const toggleActionDetails = (actionItem: AuditLogEntry | null) => {
    setState((prevState) => ({
      ...prevState,
      actionDetailsData: actionItem,
      showModal: !state.showModal
    }))
  }

  function getTrackingIdAndEventId(entry: AuditLogEntry) {
    if (entry.operation === 'event.create') {
      return {
        trackingId: entry.responseSummary.trackingId || '-',
        eventId: maybeUuid(entry.responseSummary.eventId)
      }
    }
    if (entry.operation === 'event.get') {
      return {
        trackingId: entry.responseSummary.trackingId || '-',
        eventId: maybeUuid(entry.requestData.eventId)
      }
    }
    if (isEventActionEntry(entry)) {
      return {
        trackingId: entry.requestData.trackingId || '-',
        eventId: maybeUuid(entry.requestData.eventId)
      }
    }
    return {
      trackingId: '-'
    }
  }

  function isEventActionEntry(
    entry: AuditLogEntry
  ): entry is EventActionLikeAuditLogParams & { createdAt: string } {
    return entry.operation.startsWith('event.actions.')
  }

  function getActionMessage(entry: AuditLogEntry) {
    if (entry.operation === 'event.actions.custom.request') {
      const versionedConfig = getEventConfigById(
        versionedEventConfigurations,
        entry.requestData.eventType
      )

      // The entry does not name the config version of the record, and the
      // action can exist only in an older version. So look in every version.
      const actionConfig = getEventConfigsInLookupOrder(versionedConfig, today)
        .map((eventConfiguration) =>
          getActionConfig({
            eventConfiguration,
            actionType: ActionType.CUSTOM,
            customActionType: entry.requestData.customAction
          })
        )
        .find((config) => config !== undefined)

      if (actionConfig) {
        return props.intl.formatMessage(actionConfig.auditHistoryLabel)
      }

      return entry.requestData.customAction
    }

    const actionDescriptor = getUserAuditDescription(entry.operation)
    return actionDescriptor
      ? props.intl.formatMessage(actionDescriptor)
      : entry.operation
  }

  function getAuditData(results: AuditLogEntry[]) {
    return orderBy(
      results.map((entry) => ({
        actionDescription: (
          <LinkLeftAligned
            font="bold14"
            onClick={() => toggleActionDetails(entry)}
          >
            {getActionMessage(entry)}
          </LinkLeftAligned>
        ),
        actionDescriptionString: getActionMessage(entry),
        trackingId: (() => {
          const { trackingId, eventId } = getTrackingIdAndEventId(entry)
          if (trackingId === '-' || !eventId) return trackingId
          if (!hasRecordRead) return trackingId
          return (
            <Link
              font="bold14"
              onClick={() =>
                navigate(ROUTES.V2.EVENTS.EVENT.RECORD.buildPath({ eventId }))
              }
            >
              {trackingId}
            </Link>
          )
        })(),
        auditTime: format(new Date(entry.createdAt), 'MMMM dd, yyyy hh:mm a'),
        auditTimeValue: new Date(entry.createdAt)
      })),
      [state.sortedColumn],
      [state.sortOrder]
    )
  }

  function getLoadingAuditListView(hasError?: boolean) {
    return (
      <>
        <Table
          id="loading-audit-list"
          isLoading={true}
          columns={getAuditColumns()}
          content={[]}
          noResultText={props.intl.formatMessage(messages.noAuditFound)}
          hideTableHeader={
            state.viewportWidth <= props.theme.grid.breakpoints.md
          }
        />
        {hasError && <GenericErrorToast />}
      </>
    )
  }

  const { intl, theme } = props
  const { timeStart, timeEnd, currentPageNumber } = state

  return (
    <RecentActionsHolder id="user-audit-list">
      <HistoryHeader>
        <Text variant="h3" element="h3" color="copy">
          {intl.formatMessage(messages.auditSectionTitle)}
        </Text>
        <DateRangePicker
          startDate={timeStart}
          endDate={timeEnd}
          onDatesChange={({ startDate, endDate }) => {
            setDateRangePickerValues(startDate, endDate)
          }}
        />
      </HistoryHeader>
      {isError || !data ? (
        getLoadingAuditListView(isError)
      ) : (
        <TableDiv>
          <Table
            columns={getAuditColumns()}
            content={getAuditData(data.results as AuditLogEntry[])}
            noResultText={intl.formatMessage(messages.noAuditFound)}
            fixedWidth={1088}
            isLoading={isLoading}
            hideTableHeader={state.viewportWidth <= theme.grid.breakpoints.md}
            pageSize={DEFAULT_LIST_SIZE}
          />
          <Pagination
            currentPage={currentPageNumber}
            totalPages={Math.ceil(data.total / DEFAULT_LIST_SIZE)}
            onPageChange={(page: number) =>
              setState((prevState) => ({
                ...prevState,
                currentPageNumber: page
              }))
            }
          />
          {state.actionDetailsData && (
            <Dialog
              actions={[]}
              onClose={() => toggleActionDetails(null)}
              isOpen={state.showModal}
              title={getActionMessage(state.actionDetailsData)}
              width={1024}
              variant="large"
            >
              <AuditContent>
                {props.userName} -{' '}
                {format(
                  new Date(state.actionDetailsData.createdAt),
                  'MMMM dd, yyyy hh:mm a'
                )}
              </AuditContent>
            </Dialog>
          )}
        </TableDiv>
      )}
    </RecentActionsHolder>
  )
}

export const UserAuditHistory = withTheme(injectIntl(UserAuditHistoryComponent))
