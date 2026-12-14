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

import React, { useEffect, useState } from 'react'
import { Outlet, RouteObject } from 'react-router-dom'

import { useSelector } from 'react-redux'
import { useIntl } from 'react-intl'
import { onlineManager } from '@tanstack/react-query'
import {
  ActionType,
  isSelectableAtAnchor,
  todayISO
} from '@opencrvs/commons/client'
import { APPLICATION_VERSION } from '@client/utils/constants'
import { errorMessages, buttonMessages } from '@client/i18n/messages'
import { buildLoginUrl } from '@client/components/VersionMismatchModal'
import { useLocations } from '@client/v2-events/hooks/useLocations'
// Registers the query defaults that `PrefetchQueries` uses for the administrative area list.
// eslint-disable-next-line import/no-unassigned-import
import '@client/v2-events/hooks/useAdministrativeAreas'
import * as V1_LEGACY_ROUTES from '@client/navigation/routes'
import { Debug } from '@client/v2-events/features/debug/debug'
import { router as correctionRequestRouter } from '@client/v2-events/features/events/actions/correct/request/router'
import { router as correctionReviewRouter } from '@client/v2-events/features/events/actions/correct/review/router'
import * as Notify from '@client/v2-events/features/events/actions/notify'
import * as Declare from '@client/v2-events/features/events/actions/declare'
import * as Edit from '@client/v2-events/features/events/actions/edit'
import { DeleteEventIndex } from '@client/v2-events/features/events/actions/delete'
import * as PrintCertificate from '@client/v2-events/features/events/actions/print-certificate'
import {
  AdvancedSearch,
  SearchResult
} from '@client/v2-events/features/events/Search'
import { EventSelectionIndex } from '@client/v2-events/features/events/index'
import { EventOverviewIndex } from '@client/v2-events/features/workqueues/EventOverview/EventOverview'
import { router as workqueueRouter } from '@client/v2-events/features/workqueues/router'
import { EventOverviewLayout, WorkqueueLayout } from '@client/v2-events/layouts'
import {
  throwStructuredError,
  TRPCErrorBoundary
} from '@client/v2-events/routes/TRPCErrorBoundary'
import {
  queryClient,
  trpcOptionsProxy,
  TRPCProvider
} from '@client/v2-events/trpc'
import { DeclarationAction } from '@client/v2-events/features/events/components/Action/DeclarationAction'
import { NavigationHistoryProvider } from '@client/v2-events/components/NavigationStack'
import { ReadonlyViewIndex } from '@client/v2-events/features/events/ReadOnlyView'
import { AnnotationAction } from '@client/v2-events/features/events/components/Action/AnnotationAction'
import { QuickSearchIndex } from '@client/v2-events/features/events/Search/QuickSearchIndex'
import { getUserDetails } from '@client/profile/profileSelectors'
import { SettingsPage } from '@client/v2-events/features/settings/Settings'
import { TeamPage } from '@client/v2-events/features/team/Team'
import { OrganisationPage } from '@client/v2-events/features/organisation/Organisation'
import {
  CreateNewUser,
  EditUser,
  ReviewUser
} from '@client/views/SysAdmin/Team/user/userEditor/UserEditor'
import { RedirectToWorkqueue } from '../layouts/redirectToWorkqueue'
import { SearchLayout } from '../layouts/search'
import { useWorkqueues } from '../hooks/useWorkqueue'
import { ReviewDuplicateIndex } from '../features/events/actions/dedup/ReviewDuplicate'
import { ProtectedRoute } from '../../components/ProtectedRoute'
import { UserAudit } from '../../views/UserAudit/UserAudit'
import { SystemList } from '../../views/SysAdmin/Config/Systems/Systems'
import AllUserEmail from '../../views/SysAdmin/Communications/AllUserEmail/AllUserEmail'
import { EventHistoryIndex } from '../features/workqueues/EventOverview/components/EventHistory'
import { PerformanceDashboard } from '../features/performance/Dashboard'
import { Documents } from '../features/workqueues/EventOverview/components/Documents'
import { ROUTES } from './routes'
import { Toaster } from './Toaster'

function PrefetchQueries() {
  const { prefetch } = useWorkqueues()

  useEffect(() => {
    // No `queryFn`: the defaults from `setQueryDefaults` build the cache
    // that the list hooks read from the same key, and sync only the changed
    // rows when a cache exists. A fresh cache is not fetched again.
    void queryClient.prefetchQuery({
      queryKey: trpcOptionsProxy.locations.list.queryKey()
    })
    void queryClient.prefetchQuery({
      queryKey: trpcOptionsProxy.administrativeAreas.list.queryKey()
    })
    void prefetch()
    // NOTE: Using anything else than prefetch will trigger load for each render. Destructure rather than passing entire object.
  }, [prefetch])

  return null
}

// How often to re-check whether the logged-in user's office has gone inactive.
const OFFICE_STATUS_POLL_INTERVAL_MS = 5 * 60 * 1000

export function OfficeStatusWatcher({ officeId }: { officeId: string }) {
  const intl = useIntl()
  const { getLocation } = useLocations()
  // The office is cached for a day like other locations, so a cached copy
  // looks fresh long after the office was deactivated. Fetch it again
  // whenever the client may have missed a change: at app start, when the
  // network comes back and when the app returns to the foreground. On a phone
  // the poll alone rarely runs, because it stops in the background.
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

/**
 * Configuration for the routes of the v2-events feature.
 *
 * Each route is defined as a child of the `ROUTES.V2` route.
 */

export function useNetworkProbe() {
  const [versionMismatch, setVersionMismatch] = useState(false)
  useEffect(() => {
    let cancelled = false
    let intervalId: ReturnType<typeof setInterval> | null = null
    let probeInProgress = false
    let currentController: AbortController | null = null
    let abortTimeoutId: ReturnType<typeof setTimeout> | null = null

    onlineManager.setOnline(false)

    async function probeNetwork() {
      if (probeInProgress) {
        return
      }
      probeInProgress = true
      try {
        currentController = new AbortController()
        abortTimeoutId = setTimeout(() => currentController?.abort(), 3000)

        const res = await fetch('/api/ping', {
          method: 'GET',
          cache: 'no-store',
          signal: currentController.signal
        })

        if (!cancelled) {
          onlineManager.setOnline(res.ok)
          if (res.ok && intervalId !== null) {
            clearInterval(intervalId)
            intervalId = null
          }

          const gatewayVersion = res.headers.get('X-version')
          if (gatewayVersion && gatewayVersion !== APPLICATION_VERSION) {
            setVersionMismatch(true)
          }
        }
      } catch {
        if (!cancelled) {
          onlineManager.setOnline(false)
        }
      } finally {
        if (abortTimeoutId !== null) {
          clearTimeout(abortTimeoutId)
          abortTimeoutId = null
        }
        probeInProgress = false
        currentController = null
      }
    }

    void probeNetwork()

    intervalId = setInterval(() => {
      if (!onlineManager.isOnline()) {
        void probeNetwork()
      }
    }, 5000)

    return () => {
      cancelled = true
      currentController?.abort()
      if (abortTimeoutId !== null) {
        clearTimeout(abortTimeoutId)
      }
      if (intervalId !== null) {
        clearInterval(intervalId)
      }
    }
  }, [])

  return { versionMismatch }
}

export const routesConfig = {
  path: ROUTES.V2.path,
  Component: () => {
    const currentUser = useSelector(getUserDetails)

    if (!currentUser) {
      throw new Error(
        'V2 routes cannot be initialised without user details. Make sure user details are fetched before the routes are rendered'
      )
    }
    return (
      <NavigationHistoryProvider>
        <TRPCErrorBoundary>
          <TRPCProvider
            storeIdentifier={currentUser.id}
            userCacheKey={`${currentUser.primaryOfficeId}:${currentUser.role}`}
          >
            <Outlet />
            <Debug />
            <Toaster />
            <PrefetchQueries />
            <OfficeStatusWatcher officeId={currentUser.primaryOfficeId} />
          </TRPCProvider>
        </TRPCErrorBoundary>
      </NavigationHistoryProvider>
    )
  },
  children: [
    {
      element: <RedirectToWorkqueue />,
      index: true
    },
    workqueueRouter,
    {
      path: ROUTES.V2.EVENTS.EVENT.path,
      element: (
        <EventOverviewLayout>
          <Outlet />
        </EventOverviewLayout>
      ),
      children: [
        {
          index: true,
          element: <EventOverviewIndex />
        },
        {
          path: ROUTES.V2.EVENTS.EVENT.RECORD.path,
          element: <ReadonlyViewIndex />
        },
        {
          path: ROUTES.V2.EVENTS.EVENT.DOCUMENTS.path,
          element: <Documents />
        },
        {
          path: ROUTES.V2.EVENTS.EVENT.AUDIT.path,
          element: <EventHistoryIndex />
        }
      ]
    },
    {
      path: ROUTES.V2.EVENTS.CREATE.path,
      element: <EventSelectionIndex />
    },
    {
      path: ROUTES.V2.EVENTS.DELETE.path,
      element: <DeleteEventIndex />
    },
    {
      path: ROUTES.V2.EVENTS.NOTIFY.path,
      element: (
        <DeclarationAction actionType={ActionType.NOTIFY}>
          <Outlet />
        </DeclarationAction>
      ),
      children: [
        {
          index: true,
          element: <Notify.Pages />
        },
        {
          path: ROUTES.V2.EVENTS.NOTIFY.PAGES.path,
          element: <Notify.Pages />
        },
        {
          path: ROUTES.V2.EVENTS.NOTIFY.REVIEW.path,
          element: <Notify.Review />
        }
      ]
    },
    {
      path: ROUTES.V2.EVENTS.DECLARE.path,
      element: (
        <DeclarationAction actionType={ActionType.DECLARE}>
          <Outlet />
        </DeclarationAction>
      ),
      children: [
        {
          index: true,
          element: <Declare.Pages />
        },
        {
          path: ROUTES.V2.EVENTS.DECLARE.PAGES.path,
          element: <Declare.Pages />
        },
        {
          path: ROUTES.V2.EVENTS.DECLARE.REVIEW.path,
          element: <Declare.Review />
        }
      ]
    },
    {
      path: ROUTES.V2.EVENTS.EDIT.path,
      element: (
        <DeclarationAction actionType={ActionType.EDIT}>
          <Outlet />
        </DeclarationAction>
      ),
      children: [
        {
          index: true,
          element: <Edit.Pages />
        },
        {
          path: ROUTES.V2.EVENTS.EDIT.PAGES.path,
          element: <Edit.Pages />
        },
        {
          path: ROUTES.V2.EVENTS.EDIT.REVIEW.path,
          element: <Edit.Review />
        }
      ]
    },
    correctionRequestRouter,
    correctionReviewRouter,
    {
      path: ROUTES.V2.EVENTS.REVIEW_POTENTIAL_DUPLICATE.path,
      element: <ReviewDuplicateIndex />
    },
    {
      path: ROUTES.V2.EVENTS.PRINT_CERTIFICATE.path,
      element: (
        <AnnotationAction actionType={ActionType.PRINT_CERTIFICATE}>
          <Outlet />
        </AnnotationAction>
      ),
      children: [
        {
          index: true,
          element: <PrintCertificate.Pages />
        },
        {
          path: ROUTES.V2.EVENTS.PRINT_CERTIFICATE.PAGES.path,
          element: <PrintCertificate.Pages />
        },
        {
          path: ROUTES.V2.EVENTS.PRINT_CERTIFICATE.REVIEW.path,
          element: <PrintCertificate.Review />
        }
      ]
    },
    {
      path: ROUTES.V2.ADVANCED_SEARCH.path,
      element: (
        <SearchLayout>
          <AdvancedSearch />
        </SearchLayout>
      )
    },
    {
      path: ROUTES.V2.SEARCH_RESULT.path,
      element: (
        <SearchLayout>
          <SearchResult />
        </SearchLayout>
      )
    },
    {
      path: ROUTES.V2.SEARCH.path,
      element: (
        <SearchLayout>
          <QuickSearchIndex />
        </SearchLayout>
      )
    },
    {
      path: ROUTES.V2.SETTINGS.path,
      element: <SettingsPage />
    },
    {
      path: ROUTES.V2.SETTINGS.USER.VIEW.path,
      element: (
        <WorkqueueLayout>
          <UserAudit />
        </WorkqueueLayout>
      )
    },
    {
      path: ROUTES.V2.SETTINGS.USER.CREATE.path,
      element: <CreateNewUser />
    },
    {
      path: ROUTES.V2.SETTINGS.USER.NEW.EDIT.path,
      element: <EditUser />
    },
    {
      path: ROUTES.V2.SETTINGS.USER.NEW.REVIEW.path,
      element: <ReviewUser />
    },
    {
      path: ROUTES.V2.SETTINGS.USER.EDIT.path,
      element: <EditUser />
    },
    {
      path: ROUTES.V2.SETTINGS.USER.REVIEW.path,
      element: <ReviewUser />
    },
    {
      path: ROUTES.V2.DASHBOARD.path,
      element: (
        <ProtectedRoute scopes={['performance.read-dashboards']}>
          <PerformanceDashboard />
        </ProtectedRoute>
      )
    },
    /** LEGACY ROUTES
     * During regression testing QA discovered that we were still using old workqueues on some components.
     *  New 'WorkqueueLayout' requires TRPCProvider so we need to wrap these legacy routes inside V2 for minimal risk.
     */
    {
      path: ROUTES.V2.path + V1_LEGACY_ROUTES.TEAM_USER_LIST,
      element: (
        <ProtectedRoute scopes={['organisation.read-locations']}>
          <TeamPage />
        </ProtectedRoute>
      )
    },
    {
      path: ROUTES.V2.path + V1_LEGACY_ROUTES.ORGANISATIONS_INDEX,
      element: (
        <ProtectedRoute scopes={['organisation.read-locations']}>
          <OrganisationPage />
        </ProtectedRoute>
      )
    },
    {
      path: ROUTES.V2.path + V1_LEGACY_ROUTES.SYSTEM_LIST,
      element: (
        <ProtectedRoute scopes={['config.update-all']}>
          <WorkqueueLayout>
            <SystemList />
          </WorkqueueLayout>
        </ProtectedRoute>
      )
    },
    {
      path: ROUTES.V2.path + V1_LEGACY_ROUTES.ALL_USER_EMAIL,
      element: (
        <ProtectedRoute scopes={['config.update-all']}>
          <WorkqueueLayout>
            <AllUserEmail />
          </WorkqueueLayout>
        </ProtectedRoute>
      )
    }
  ]
} satisfies RouteObject
