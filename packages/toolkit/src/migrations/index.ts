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
import { main as addE2ETests } from './add-e2e-tests'
import { main as addTranslations } from './persistent/add-translations'
import { main as moveDeclarationToDeclareAction } from './move-declaration-to-declare-action'
import { main as addNotifyConfig } from './add-notify-config'
import { main as addCountryConfigClient } from './add-country-config-client'
import { main as moveSupportingCopyToDialogCopy } from './move-supporting-copy-to-dialog-copy'
import { main as readDeclarationThroughHelper } from './read-declaration-through-helper'
import { main as resolveVersionedEventConfig } from './resolve-versioned-event-config'
import { main as updateToolkitDependency } from './persistent/update-toolkit-dependency'
import { main as replaceIncompleteFlag } from './replace-incomplete-flag'
import { main as requireCoreSignature } from './require-core-signature'
import { main as removeReindexScope } from './remove-reindex-scope'
import { main as removeUnknownActionIcons } from './remove-unknown-action-icons'
import { main as upgradeTilt } from './upgrade-tilt'
import { main as addConfigVersionId } from './add-config-version-id'
import { main as addMosipEventId } from './add-mosip-event-id'
import { main as markIntegrationCreation } from './mark-integration-creation'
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
 *   `2.2.0` or `2.2.0-rc.1`. The country config is upgraded to its major.minor.
 */
export async function runUpgrade(toolkitVersion: string) {
  const [major, minor] = toolkitVersion.split('.')
  // Before any step, so that only the files that the upgrade changes are formatted
  const sources = snapshotSources()

  const recording = recordWarnings()
  let manualSteps: string[]

  try {
    await moveDeclarationToDeclareAction()
    // After moving `declaration` onto DECLARE, where it copies it from
    await addNotifyConfig()
    // After addNotifyConfig, which may add the NOTIFY action that receives the notify copy
    await moveSupportingCopyToDialogCopy()
    // Before readDeclarationThroughHelper, which rewrites the declaration reads it
    // routes through resolveEventConfig
    await resolveVersionedEventConfig()
    await readDeclarationThroughHelper()
    await addTranslations(`${major}.${minor}`)
    await replaceIncompleteFlag()
    await addConfigVersionId()
    await addMosipEventId()
    // Before requireCoreSignature, which points its TODO comments at the token
    // helper that this step adds
    await addCountryConfigClient()
    await requireCoreSignature()
    await markIntegrationCreation()
    await removeReindexScope()
    await removeUnknownActionIcons()
    await upgradeTilt()
    await addE2ETests()
    await formatChangedFiles(sources)
    // Last, so a failed upgrade leaves the version it upgrades from in place
    await updateToolkitDependency(toolkitVersion)
  } finally {
    manualSteps = recording.stop()
  }

  printManualSteps(manualSteps, `${major}.${minor}`)
}
