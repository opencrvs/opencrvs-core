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
import styled from 'styled-components'
import { useNavigate } from 'react-router-dom'
import {
  Icon,
  NavigationGroup,
  NavigationItem,
  Text
} from '@opencrvs/components'
import { ROUTES } from '@client/v2-events/routes'
import {
  SavedWorkqueue,
  useSavedWorkqueues
} from '@client/v2-events/features/workqueues/savedWorkqueues'
import { useSavedWorkqueueResult } from '@client/v2-events/features/workqueues/SavedWorkqueue'

const GroupTitle = styled(Text)`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 8px 4px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
`

function SavedWorkqueueItem({
  workqueue,
  isSelected,
  menuCollapse
}: {
  workqueue: SavedWorkqueue
  isSelected: boolean
  menuCollapse?: () => void
}) {
  const navigate = useNavigate()
  const { data } = useSavedWorkqueueResult(workqueue)

  return (
    <NavigationItem
      count={data.total}
      data-testid={`navigation_workqueue_${workqueue.slug}`}
      icon={() => <Icon color="purple" name={workqueue.icon} size="small" />}
      id={`navigation_workqueue_${workqueue.slug}`}
      isSelected={isSelected}
      label={workqueue.name}
      onClick={() => {
        navigate(
          ROUTES.V2.WORKQUEUES.WORKQUEUE.buildPath({ slug: workqueue.slug })
        )
        menuCollapse?.()
      }}
    />
  )
}

/** DEMO: advanced searches that the user saved as workqueues. */
export function SavedWorkqueuesNavigationGroup({
  currentWorkqueueSlug,
  menuCollapse
}: {
  currentWorkqueueSlug?: string
  menuCollapse?: () => void
}) {
  const { workqueues } = useSavedWorkqueues()

  if (workqueues.length === 0) {
    return null
  }

  return (
    <NavigationGroup>
      <GroupTitle color="purple" element="span" variant="bold12">
        <Icon color="purple" name="User" size="small" />
        {'My workqueues'}
      </GroupTitle>
      {workqueues.map((workqueue) => (
        <SavedWorkqueueItem
          key={workqueue.slug}
          isSelected={workqueue.slug === currentWorkqueueSlug}
          menuCollapse={menuCollapse}
          workqueue={workqueue}
        />
      ))}
    </NavigationGroup>
  )
}
