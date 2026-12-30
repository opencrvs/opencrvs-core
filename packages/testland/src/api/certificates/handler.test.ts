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
import { readFileSync } from 'fs'
import { basename, join } from 'path'
import { Request, ResponseToolkit } from '@hapi/hapi'
import { describe, expect, it } from 'vitest'
import { certificateHandler, ICertificateConfigData } from './handler'

async function getCertificateConfigs() {
  const configs = await certificateHandler(
    { params: {} } as unknown as Request,
    {} as unknown as ResponseToolkit
  )
  return configs as ICertificateConfigData[]
}

function fontFamiliesIn(svg: string) {
  return [...svg.matchAll(/font-family="([^"]*)"/g)].map(([, value]) =>
    value.split(',').map((family) => family.trim().replace(/^['"]|['"]$/g, ''))
  )
}

describe('v2 birth and death certificate configs', async () => {
  const configs = (await getCertificateConfigs()).filter(({ id }) =>
    /^v2\.(birth|death)/.test(id)
  )

  it('include the birth and death certificates', () => {
    expect(configs.map(({ id }) => id)).toEqual(
      expect.arrayContaining([
        'v2.birth-certificate',
        'v2.birth-certified-certificate',
        'v2.death-certificate',
        'v2.death-certified-certificate'
      ])
    )
  })

  it.each(configs.map((config) => [config.id, config] as const))(
    '%s registers every font family that its template uses',
    (_, config) => {
      const svg = readFileSync(
        join(__dirname, 'source', basename(config.svgUrl)),
        'utf8'
      )
      const registered = Object.keys(config.fonts ?? {})

      for (const families of fontFamiliesIn(svg)) {
        expect(
          families.some((family) => registered.includes(family)),
          `font-family="${families.join(', ')}" is not registered`
        ).toBe(true)
      }
      // The client uses the first registered font when the template names a font that is not registered.
      expect(registered[0]).toBe('Noto Sans')
    }
  )
})
