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
import { main as addTranslations } from './persistent/add-translations'
import { main as updateToolkitDependency } from './persistent/update-toolkit-dependency'
import { main as upgradeNodeVersion } from './upgrade-node-version'

/**
 * Run the upgrade process for the country config in the current working
 * directory.
 *
 * @param toolkitVersion the version of the toolkit running the upgrade, e.g.
 *   `2.3.0` or `2.3.0-rc.1`. The country config is upgraded to its major.minor.
 */
export async function runUpgrade(toolkitVersion: string) {
  const [major, minor] = toolkitVersion.split('.')

  // Add the steps of the 2.2 -> 2.3 upgrade here
  await addTranslations(`${major}.${minor}`)
  await upgradeNodeVersion()
  // Last, so a failed upgrade leaves the version it upgrades from in place
  await updateToolkitDependency(toolkitVersion)
}
