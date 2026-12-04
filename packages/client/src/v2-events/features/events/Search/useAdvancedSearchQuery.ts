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
import { useMemo } from 'react'
import { getEventConfigById } from '@opencrvs/commons/client'
import {
  useEventConfigurations,
  useSearchableFields
} from '@client/v2-events/features/events/useEventConfiguration'
import { useAdminStructure } from '@client/v2-events/hooks/useAdminStructure'
import {
  buildSearchQuery,
  toAdvancedSearchQueryType,
  deserializeSearchParams,
  resolveAdvancedSearchConfig,
  splitSearchParamsByFit
} from './utils'

/**
 * Builds the search query from the URL query string of the search result page.
 */
export function useAdvancedSearchQuery(eventType: string, search: string) {
  // The search sections are shared by every version, so today's config gives them. Their fields come from every version.
  const eventConfig = getEventConfigById(useEventConfigurations(), eventType)
  const searchableFields = useSearchableFields()(eventType)
  const adminStructure = useAdminStructure()

  const fields = useMemo(() => {
    const sections = resolveAdvancedSearchConfig(
      eventConfig,
      adminStructure,
      searchableFields
    )
    return sections.flatMap((section) => section.fields)
  }, [eventConfig, adminStructure, searchableFields])

  /*
   * SelectDateRangeValue's are converted to DateTime values which would
   * return a new value on every render, hence we need to memoize.
   */
  const { values: formValues, unfitFieldIds } = useMemo(() => {
    /*
     * Deliberately not parsed with `SearchQueryParams`. Its catchall is a plain
     * union of every field-value shape, and some members are objects whose keys
     * are all optional. Those match any object and strip it to `{}`. An address
     * filter is held as a FIELD_GROUP value, so it would not survive.
     *
     * Safe to skip: `splitSearchParamsByFit` drops any key that is not a known
     * field, and any value that does not fit its field.
     */
    const searchParams = deserializeSearchParams(search)

    return splitSearchParamsByFit(fields, searchParams)
  }, [search, fields])

  const query = useMemo(() => {
    const searchFieldConfigs = eventConfig.advancedSearch.flatMap(
      (section) => section.fields
    )
    const searchQuery = buildSearchQuery({
      formValues,
      resolvedFieldConfigs: fields,
      searchFieldConfigs,
      eventConfig,
      fields: searchableFields
    })
    return toAdvancedSearchQueryType(searchQuery, searchFieldConfigs, eventType)
  }, [formValues, eventConfig, fields, searchableFields, eventType])

  return { eventConfig, formValues, unfitFieldIds, query }
}
