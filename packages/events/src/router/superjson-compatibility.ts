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
import { AsyncLocalStorage } from 'node:async_hooks'
import type { CombinedDataTransformer } from '@trpc/server'

/**
 * Older clients, for example country configs on an older `@opencrvs/toolkit`,
 * encode requests with `superjson` as `{ json, meta }`. The events service
 * accepts this format, and answers these requests in the same format.
 * Other requests and responses are plain JSON.
 */
interface SuperjsonPayload {
  json: unknown
  meta?: { values?: unknown }
}

interface RequestFormat {
  superjson: boolean
}

const requestFormat = new AsyncLocalStorage<RequestFormat>()

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function hasOwnProperty(value: object, key: string) {
  return Object.prototype.hasOwnProperty.call(value, key)
}

function isSuperjsonPayload(value: unknown): value is SuperjsonPayload {
  return (
    isRecord(value) &&
    !Array.isArray(value) &&
    'json' in value &&
    Object.keys(value).every((key) => key === 'json' || key === 'meta')
  )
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
 * Inputs are plain JSON, so only `undefined` annotations are restored.
 */
function unwrapSuperjsonPayload({ json, meta }: SuperjsonPayload): unknown {
  const values = meta?.values
  if (Array.isArray(values)) {
    return values[0] === 'undefined' ? undefined : json
  }
  if (!isRecord(values)) {
    return json
  }
  for (const [path, annotation] of Object.entries(values)) {
    if (Array.isArray(annotation) && annotation[0] === 'undefined') {
      removeValueAtPath(json, parsePath(path))
    }
  }
  return json
}

export const superjsonCompatibleTransformer: CombinedDataTransformer = {
  input: {
    serialize: (value) => value,
    deserialize: (value: unknown) => {
      if (!isSuperjsonPayload(value)) {
        return value
      }
      const store = requestFormat.getStore()
      if (store) {
        store.superjson = true
      }
      return unwrapSuperjsonPayload(value)
    }
  },
  output: {
    serialize: (value: unknown) =>
      requestFormat.getStore()?.superjson ? { json: value } : value,
    deserialize: (value) => value
  }
}

/**
 * Runs a request handler with its own request format. Responses are plain
 * JSON, unless `superjson` is true or the request input is a superjson payload.
 */
export function runWithRequestFormat<T>(handler: () => T, superjson = false) {
  return requestFormat.run({ superjson }, handler)
}

/**
 * tRPC reads the input only when a procedure needs it. A middleware can throw,
 * for example on a missing token, before that. Read the input of each call
 * first, so that the error also uses the format of the request.
 */
export async function readRequestInputs(info: {
  calls: { getRawInput: () => Promise<unknown> }[]
}) {
  await Promise.all(info.calls.map(async (call) => call.getRawInput()))
}
