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
import { convertToMSISDN } from './dataCleanse'

describe('convertToMSISDN', () => {
  it('adds the calling code of a real country', () => {
    expect(convertToMSISDN('01712345678', 'BGD')).toBe('+8801712345678')
  })

  it('uses the Zambian number format for Farajaland', () => {
    expect(convertToMSISDN('0911111111', 'FAR')).toBe('+260911111111')
  })

  it('keeps the number of a country without phone data, minus separators', () => {
    expect(convertToMSISDN('+286 7204-1836', 'XSM')).toBe('+28672041836')
  })
})
