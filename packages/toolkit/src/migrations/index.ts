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
import {
  main as formatChangedFiles,
  snapshotSources
} from './persistent/format-changed-files'
import { printManualSteps, recordWarnings } from './persistent/manual-steps'

/**
 * Run the upgrade process for the country config in the current working
 * directory.
 *
 * @param toolkitVersion the version of the toolkit running the upgrade, e.g.
 *   `2.3.0` or `2.3.0-rc.1`. The country config is upgraded to its major.minor.
 */
export async function runUpgrade(toolkitVersion: string) {
  const [major, minor] = toolkitVersion.split('.')
  // Before any step, so that only the files that the upgrade changes are formatted
  const sources = snapshotSources()

  const recording = recordWarnings()
  let manualSteps: string[]

  try {
    // Add the steps of the 2.2 -> 2.3 upgrade here
    await addTranslations(`${major}.${minor}`)
    await upgradeNodeVersion()
    await formatChangedFiles(sources)
    // Last, so a failed upgrade leaves the version it upgrades from in place
    await updateToolkitDependency(toolkitVersion)
  } finally {
    manualSteps = recording.stop()
  }

  printManualSteps(manualSteps, `${major}.${minor}`)
}
