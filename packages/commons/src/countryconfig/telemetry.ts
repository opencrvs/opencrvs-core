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

import * as z from 'zod/v4'

/**
 * A single telemetry value. Numbers land in `metrics.value` server-side;
 * strings and booleans land in `metrics.value_text`. Nested objects are not
 * allowed — breakdowns are folded into the dotted key instead
 * (e.g. `declarations.registered.birth`).
 */
const TelemetryMetricValue = z.union([z.number(), z.string(), z.boolean()])

/** Flat map of dotted metric keys to primitive values. */
export const TelemetryMetrics = z.record(z.string(), TelemetryMetricValue)
export type TelemetryMetrics = z.infer<typeof TelemetryMetrics>

/**
 * The report that the events service sends to `POST /trigger/telemetry` on
 * country config. Country config decides whether telemetry is enabled, adds
 * the identity of the instance (country code, domain, environment, application
 * name) and sends it to the status service as the toolkit `TelemetryReport`.
 * Core does not know any of that.
 */
export const CoreTelemetryReport = z.object({
  reported_at: z.iso.datetime(),
  app_version: z.string().optional(),
  metrics: TelemetryMetrics
})
export type CoreTelemetryReport = z.infer<typeof CoreTelemetryReport>
