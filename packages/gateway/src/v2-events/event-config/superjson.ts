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

/*
 * Older `@opencrvs/toolkit` clients encode tRPC inputs and outputs with
 * `superjson` 1.9. The events service sends and accepts plain JSON. The
 * functions in this file convert between the two formats in the gateway, so
 * that the older clients continue to work.
 */
import { z } from 'zod'

const SuperjsonPayload = z.strictObject({
  json: z.unknown(),
  meta: z
    .object({
      values: z
        .union([z.array(z.unknown()), z.record(z.string(), z.unknown())])
        .optional()
    })
    .optional()
})
type SuperjsonPayload = z.infer<typeof SuperjsonPayload>

const BatchInput = z.record(z.string(), z.unknown())

const ResponseItem = z.looseObject({
  result: z.looseObject({ data: z.unknown().optional() }).optional(),
  error: z.unknown().optional()
})

/** The superjson 1.9 form of `undefined`. */
const SUPERJSON_UNDEFINED = { json: null, meta: { values: ['undefined'] } }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function hasOwnProperty(value: object, key: string) {
  return Object.prototype.hasOwnProperty.call(value, key)
}

/** Splits a superjson path such as `a.b\.c` into `['a', 'b.c']`. */
function parsePath(path: string) {
  const segments: string[] = []
  let segment = ''
  for (let i = 0; i < path.length; i++) {
    if (path[i] === '\\' && path[i + 1] === '.') {
      segment += '.'
      i++
    } else if (path[i] === '.') {
      segments.push(segment)
      segment = ''
    } else {
      segment += path[i]
    }
  }
  segments.push(segment)
  return segments
}

function removeValueAtPath(root: unknown, path: string[]) {
  const key = path[path.length - 1]
  let parent = root
  for (const segment of path.slice(0, -1)) {
    parent =
      isRecord(parent) && hasOwnProperty(parent, segment)
        ? parent[segment]
        : undefined
  }

  if (!isRecord(parent) || !hasOwnProperty(parent, key)) {
    return
  }
  if (Array.isArray(parent)) {
    parent[Number(key)] = undefined
  } else {
    Reflect.deleteProperty(parent, key)
  }
}

/**
 * superjson sends `undefined` as `null` and lists its path in `meta.values`.
 * Inputs are plain JSON, so only the `undefined` annotations are restored.
 */
function unwrapPayload({ json, meta }: SuperjsonPayload): unknown {
  const values = meta?.values
  if (Array.isArray(values)) {
    return values[0] === 'undefined' ? undefined : json
  }
  for (const [path, annotation] of Object.entries(values ?? {})) {
    if (Array.isArray(annotation) && annotation[0] === 'undefined') {
      removeValueAtPath(json, parsePath(path))
    }
  }
  return json
}

/**
 * Removes the superjson wrapper from the input of a tRPC request. The input of
 * a batch request is an object with one input for each call.
 *
 * @returns `undefined` if the input does not use the superjson format.
 */
export function unwrapSuperjsonInput(
  input: unknown,
  isBatch: boolean
): { input: unknown } | undefined {
  if (!isBatch) {
    const payload = SuperjsonPayload.safeParse(input)
    return payload.success ? { input: unwrapPayload(payload.data) } : undefined
  }

  const batch = BatchInput.safeParse(input)
  if (!batch.success) {
    return undefined
  }
  let superjson = false
  const unwrapped: Record<string, unknown> = {}
  for (const [index, callInput] of Object.entries(batch.data)) {
    const payload = SuperjsonPayload.safeParse(callInput)
    superjson ||= payload.success
    unwrapped[index] = payload.success ? unwrapPayload(payload.data) : callInput
  }
  return superjson ? { input: unwrapped } : undefined
}

function wrapResponseItem(item: unknown) {
  const parsed = ResponseItem.safeParse(item)
  if (!parsed.success) {
    return item
  }
  const { result, error } = parsed.data
  if (error !== undefined) {
    return { ...parsed.data, error: { json: error } }
  }
  if (result) {
    // JSON has no `undefined`. The events service leaves out `data` when the
    // procedure returns `undefined`.
    const data =
      result.data === undefined ? SUPERJSON_UNDEFINED : { json: result.data }
    return { ...parsed.data, result: { ...result, data } }
  }
  return item
}

/**
 * Wraps the result data and the error of each item of a tRPC response in the
 * superjson format.
 */
export function wrapSuperjsonResponse(body: unknown) {
  return Array.isArray(body)
    ? body.map(wrapResponseItem)
    : wrapResponseItem(body)
}
