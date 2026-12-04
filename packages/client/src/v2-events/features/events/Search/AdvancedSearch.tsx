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
import React, { useCallback, useState } from 'react'
import { defineMessages, useIntl } from 'react-intl'
import { useLocation } from 'react-router-dom'
import { useSelector } from 'react-redux'
import {
  Content,
  ContentSize,
  FormTabs,
  IFormTabProps
} from '@opencrvs/components'
import {
  EventState,
  FieldValue,
  SearchQueryParams
} from '@opencrvs/commons/client'
import {
  useEventConfigurations,
  useSearchableFields
} from '@client/v2-events/features/events/useEventConfiguration'
import { useAdminStructure } from '@client/v2-events/hooks/useAdminStructure'
import { getScope } from '@client/profile/profileSelectors'
import { TabSearch } from './TabSearch'
import { useUnfitSearchCriteriaNotice } from './useUnfitSearchCriteriaNotice'
import { useLocationIds } from './useLocationIds'
import {
  checkScopeForEventSearch,
  parseFieldSearchParams,
  deserializeSearchParams
} from './utils'

const advancedSearchMessages = {
  advancedSearch: {
    id: 'config.advanced.search',
    defaultMessage: 'Advanced Search',
    description: 'This is used for the advanced search'
  },
  advancedSearchInstruction: {
    id: 'config.advanced.search.instruction',
    defaultMessage:
      'Select the options to build an advanced search. A minimum of two search parameters is required.',
    description: 'This is used for the advanced search'
  }
}

const messages = defineMessages(advancedSearchMessages)

export function AdvancedSearch() {
  const intl = useIntl()
  const allEvents = useEventConfigurations()
  const location = useLocation()
  const scopes = useSelector(getScope)

  /*
   * Deliberately not parsed with `SearchQueryParams`. Its catchall is a plain
   * union of every field-value shape, and some members are objects whose keys
   * are all optional. Those match any object and strip it to `{}`. An address
   * filter is held as a FIELD_GROUP value, so it would not survive.
   *
   * Safe to skip: `parseFieldSearchParams` below keeps only the keys that name
   * a field of the event being searched.
   */
  const searchParams = deserializeSearchParams(
    location.search
  ) as SearchQueryParams

  const advancedSearchEvents = allEvents.filter(
    (event) =>
      event.advancedSearch.length > 0 &&
      checkScopeForEventSearch(event.id, scopes)
  )

  const adminStructure = useAdminStructure()
  const getSearchableFields = useSearchableFields()
  const locationIds = useLocationIds()
  const [{ formValuesByTabId: initialFormValuesByTabId, unfitFieldIds }] =
    useState(() => {
      const initialState: Record<string, EventState> = {}
      let unfit: string[] = []
      const currentEvent = advancedSearchEvents.find(
        (e) => e.id === searchParams.eventType
      )
      for (const event of advancedSearchEvents) {
        if (currentEvent && currentEvent.id === event.id) {
          const parsedParams = parseFieldSearchParams(
            {
              eventConfig: event,
              searchParams,
              adminStructure,
              fields: getSearchableFields(event.id)
            },
            locationIds
          )
          initialState[event.id] = parsedParams.values
          unfit = parsedParams.unfitFieldIds
        } else {
          initialState[event.id] = {}
        }
      }
      return { formValuesByTabId: initialState, unfitFieldIds: unfit }
    })

  // Warns when values of the link were left out because they no longer fit their field.
  useUnfitSearchCriteriaNotice(unfitFieldIds)

  const [formValuesByTabId, setFormValuesByTabId] = useState<
    Record<string, EventState>
  >(initialFormValuesByTabId)

  const formTabSections = advancedSearchEvents.map((a) => ({
    id: a.id,
    title: intl.formatMessage(a.label)
  })) satisfies IFormTabProps['sections']

  const selectedTabId =
    formTabSections.find((tab) => tab.id === searchParams.eventType)?.id ??
    formTabSections[0]?.id

  const [activeTabId, setActiveTabId] = useState<string>(selectedTabId)

  const handleFormChange = useCallback(
    (updatedForm: Record<string, FieldValue>) => {
      setFormValuesByTabId((prev) => ({
        ...prev,
        [activeTabId]: updatedForm
      }))
    },
    [activeTabId]
  )

  const currentEvent = allEvents.find((e) => e.id === activeTabId)
  if (!currentEvent) {
    return null
  }

  const currentTabSections = currentEvent.advancedSearch
  const currentFormValues = formValuesByTabId[activeTabId]

  const handleTabClick = (tabId: string) => {
    setActiveTabId(tabId)
  }

  return (
    <Content
      size={ContentSize.SMALL}
      subtitle={intl.formatMessage(messages.advancedSearchInstruction)}
      tabBarContent={
        <FormTabs
          activeTabId={activeTabId}
          sections={formTabSections}
          onTabClick={handleTabClick}
        />
      }
      title={intl.formatMessage(messages.advancedSearch)}
      titleColor={'copy'}
    >
      {currentTabSections.length > 0 && (
        <TabSearch
          key={currentEvent.id}
          currentEvent={currentEvent}
          fieldValues={currentFormValues}
          onChange={handleFormChange}
        />
      )}
    </Content>
  )
}
