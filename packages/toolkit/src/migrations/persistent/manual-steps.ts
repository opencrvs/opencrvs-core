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

/**
 * Upgrade step: list again, at the end of the upgrade, each change that the
 * steps could not make.
 *
 * Why:
 *   The steps print a warning for each change to make by hand, between many
 *   lines of progress. One list at the end is easier to read and to keep.
 *
 * What it does:
 *   - `recordWarnings()` keeps a copy of each warning that the steps print
 *     with `console.warn`
 *   - `printManualSteps()` prints these warnings again, as one list
 */

import { format } from 'util'

const WARNING_SIGN = /^⚠️\s*/

/** Starts to keep a copy of each warning. */
export function recordWarnings() {
  const warnings: string[] = []
  const warn = console.warn

  console.warn = (...args: unknown[]) => {
    warnings.push(format(...args).trim())
    warn(...args)
  }

  return {
    /** Stops the recording, and returns the warnings. */
    stop() {
      console.warn = warn
      return warnings.filter((warning) => warning !== '')
    }
  }
}

/**
 * Prints the warnings as the list of changes to make by hand.
 *
 * @param version the major.minor that the country config was upgraded to.
 */
export function printManualSteps(warnings: string[], version: string) {
  if (warnings.length === 0) {
    console.log(
      '\nThe upgrade made all the changes. Nothing is left to do by hand.'
    )
    return
  }

  console.log(
    `\n⚠️  Make these ${warnings.length} change(s) by hand. Also search your code for "TODO(OpenCRVS ${version}", and read the version upgrade guide.\n`
  )
  for (const warning of warnings) {
    console.log(`  ${warning.replace(WARNING_SIGN, '- ')}`)
  }
}
