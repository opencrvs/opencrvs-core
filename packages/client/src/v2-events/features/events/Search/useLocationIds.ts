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
import { useLocations } from '@client/v2-events/hooks/useLocations'
import { useAdministrativeAreas } from '@client/v2-events/hooks/useAdministrativeAreas'

/** The ids of all locations and administrative areas that the client has, inactive ones included. */
export function useLocationIds(): ReadonlySet<string> {
  const locations = useLocations().getLocations.useSuspenseQuery()
  const administrativeAreas =
    useAdministrativeAreas().getAdministrativeAreas.useSuspenseQuery()

  return useMemo(
    () => new Set<string>([...locations.keys(), ...administrativeAreas.keys()]),
    [locations, administrativeAreas]
  )
}
