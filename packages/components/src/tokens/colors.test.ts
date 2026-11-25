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
import { describe, expect, it } from 'vitest'
import get from 'lodash/get'
import { IColor, primitives, SemanticColor } from './colors'
import { getTheme } from './theme'

const { colors } = getTheme()

// The type makes tsc reject a missing or an extra old key.
const valuesOfOldKeys: Record<IColor, string> = {
  primary: '#1447B9',
  primaryDark: '#0D3691',
  primaryDarker: '#0E225D',
  primaryLight: '#C7DDFF',
  primaryLighter: '#E7F0FC',
  primaryBlue: '#1470FF',
  purple: '#785AE6',
  purpleDark: '#45288A',
  purpleDarker: '#373050',
  purpleLight: '#D8D3F8',
  purpleLighter: '#F0ECF9',
  orange: '#E99B63',
  orangeDark: '#B65618',
  orangeDarker: '#753919',
  orangeLight: '#F9DFAF',
  orangeLighter: '#FEF9EE',
  green: '#39AB7F',
  greenDark: '#1D7E5E',
  greenDarker: '#15503F',
  greenLight: '#B3E7CE',
  greenLighter: '#EFFAF5',
  red: '#D53F3F',
  redDark: '#B02525',
  redDarker: '#792323',
  redLight: '#FCE4E4',
  redLighter: '#FDF3F3',
  yellow: '#FBD91E',
  yellowDark: '#E2B605',
  yellowDarker: '#85530E',
  yellowLight: '#FEFCC3',
  yellowLighter: '#FEFDE8',
  teal: '#4A8AD7',
  tealDark: '#2B70C3',
  tealDarker: '#0A3944',
  tealLight: '#9EC0E9',
  tealLighter: '#DCE8F7',
  white: '#FFFFFF',
  grey50: '#F8F8F8',
  grey100: '#F2F2F2',
  grey200: '#E1E1E1',
  grey300: '#CECECE',
  grey400: '#B5B5B5',
  grey500: '#6B6B6B',
  grey600: '#222222',
  positive: '#39AB7F',
  positiveDark: '#1D7E5E',
  positiveDarker: '#15503F',
  positiveLight: '#B3E7CE',
  positiveLighter: '#EFFAF5',
  neutral: '#EA8A25',
  neutralDark: '#B65618',
  neutralDarker: '#753919',
  neutralLight: '#F9DFAF',
  neutralLighter: '#FEF9EE',
  negative: '#D53F3F',
  negativeDark: '#B02525',
  negativeDarker: '#792323',
  negativeLight: '#E79393',
  negativeLighter: '#FAE6E6',
  opacity24: 'rgba(41, 47, 51, 0.24)',
  opacity54: 'rgba(41, 47, 51, 0.54)',
  copy: '#222222',
  supportingCopy: '#6B6B6B',
  placeholderCopy: '#B5B5B5',
  disabled: '#B5B5B5',
  background: '#F8F8F8'
}

// The Figma Semantic collection, Light mode. The type makes tsc reject a
// missing or an extra token.
const valuesOfSemanticTokens: Record<SemanticColor, string> = {
  'surface.page': '#F8F8F8',
  'surface.default': '#FFFFFF',
  'surface.raised': '#FFFFFF',
  'surface.inset': '#F2F2F2',
  'surface.inverse': '#222222',
  'surface.brand': '#1470FF',
  'surface.hover': '#F2F2F2',
  'surface.pressed': '#E1E1E1',
  'surface.selected': '#F4F8FE',
  'surface.selectedHover': '#C7DDFF',
  'surface.selectedPressed': '#99B7F0',
  'surface.positive': '#EFFAF5',
  'surface.warning': '#FEF9EE',
  'surface.negative': '#FDF3F3',
  'surface.info': '#F4F8FE',
  'surface.neutral': '#F2F2F2',
  'action.primary': '#1447B9',
  'action.primaryHover': '#112B73',
  'action.primaryPressed': '#0E225D',
  'action.neutral': '#FFFFFF',
  'action.neutralHover': '#F2F2F2',
  'action.neutralPressed': '#E1E1E1',
  'action.positive': '#257C5F',
  'action.positiveHover': '#1C664F',
  'action.positivePressed': '#15503F',
  'action.negative': '#D53F3F',
  'action.negativeHover': '#BD3838',
  'action.negativePressed': '#8F2A2A',
  'action.disabled': '#E1E1E1',
  'border.subtlest': '#F2F2F2',
  'border.subtle': '#E1E1E1',
  'border.default': '#CECECE',
  'border.strong': '#6B6B6B',
  'border.emphasis': '#222222',
  'border.action': '#1447B9',
  'border.actionHover': '#112B73',
  'border.positive': '#257C5F',
  'border.warning': '#AF5F23',
  'border.negative': '#D53F3F',
  'border.negativeHover': '#8F2A2A',
  'border.info': '#1447B9',
  'border.disabled': '#CECECE',
  'text.primary': '#222222',
  'text.secondary': '#525252',
  'text.tertiary': '#6B6B6B',
  'text.disabled': '#B5B5B5',
  'text.onAction': '#FFFFFF',
  'text.inverse': '#FFFFFF',
  'text.link': '#1447B9',
  'text.selected': '#1447B9',
  'text.positive': '#1C664F',
  'text.warning': '#924B1E',
  'text.negative': '#8F2A2A',
  'text.info': '#112B73',
  'text.neutral': '#2A2A2A',
  'icon.action': '#1447B9',
  'icon.positive': '#257C5F',
  'icon.warning': '#AF5F23',
  'icon.negative': '#D53F3F',
  'icon.info': '#1447B9',
  'icon.disabled': '#B5B5B5',
  'focus.indicator': '#EAB308',
  'focus.text': '#222222',
  'overlay.scrim': 'rgba(34, 34, 34, 0.54)',
  'overlay.subtle': 'rgba(34, 34, 34, 0.24)'
}

describe('colour tokens', () => {
  it('keeps the value of each old key', () => {
    expect(colors).toMatchObject(valuesOfOldKeys)
  })

  it('puts each semantic token on the theme at its Figma path', () => {
    const valuesOnTheme = Object.fromEntries(
      Object.keys(valuesOfSemanticTokens).map((path) => [
        path,
        get(colors, path)
      ])
    )
    expect(valuesOnTheme).toEqual(valuesOfSemanticTokens)
  })

  it('has the 84 primitives of the Figma Primitives collection', () => {
    expect(primitives).toEqual({
      white: '#FFFFFF',
      black: '#000000',
      grey: {
        50: '#F8F8F8',
        100: '#F2F2F2',
        200: '#E1E1E1',
        300: '#CECECE',
        400: '#B5B5B5',
        500: '#6B6B6B',
        600: '#525252',
        700: '#3F3F3F',
        800: '#2A2A2A',
        900: '#222222',
        950: '#0E0E0E'
      },
      blue: {
        50: '#F4F8FE',
        100: '#C7DDFF',
        200: '#99B7F0',
        300: '#6B92E0',
        400: '#406ECD',
        500: '#1447B9',
        600: '#143DA1',
        700: '#13348A',
        800: '#112B73',
        900: '#0E225D'
      },
      green: {
        50: '#EFFAF5',
        100: '#B3E7CE',
        200: '#94D8BB',
        300: '#76C9A7',
        400: '#5ABA93',
        500: '#39AB7F',
        600: '#2E936F',
        700: '#257C5F',
        800: '#1C664F',
        900: '#15503F'
      },
      ocean: {
        50: '#EBF7FA',
        100: '#AEDFEA',
        200: '#8AC7D4',
        300: '#66AFBE',
        400: '#4597A8',
        500: '#1E7F93',
        600: '#196D7E',
        700: '#145B6A',
        800: '#0F4A57',
        900: '#0A3944'
      },
      orange: {
        50: '#FEF9EE',
        100: '#F9DFAF',
        200: '#F5C889',
        300: '#F1B162',
        400: '#EE9E46',
        500: '#EA8A25',
        600: '#CC7425',
        700: '#AF5F23',
        800: '#924B1E',
        900: '#753919'
      },
      purple: {
        50: '#F0ECF9',
        100: '#D8D3F8',
        200: '#C0B5F4',
        300: '#A896EF',
        400: '#9079EB',
        500: '#785AE6',
        600: '#6850BE',
        700: '#584597',
        800: '#473B73',
        900: '#373050'
      },
      red: {
        50: '#FDF3F3',
        100: '#FAD1D0',
        200: '#F4AFAD',
        300: '#EC8D8A',
        400: '#E16966',
        500: '#D53F3F',
        600: '#BD3838',
        700: '#A63131',
        800: '#8F2A2A',
        900: '#792323'
      },
      brand: { blue: '#1470FF' },
      yellow: {
        50: '#FEFCE8',
        100: '#FEF9C3',
        200: '#FEF08A',
        300: '#FDE047',
        400: '#F4C92D',
        500: '#EAB308',
        600: '#CE920C',
        700: '#B07411',
        800: '#915813',
        900: '#713F12'
      }
    })
  })

  // tsc checks this test: `test:compilation` fails if an error below goes away.
  it('rejects a group name as an old key, and a token that does not exist', () => {
    // @ts-expect-error 'text' is a group of semantic tokens, not an old key.
    const groupName: IColor = 'text'
    // @ts-expect-error The text group has no token 'primry'.
    const misspeltToken = colors.text.primry

    expect(groupName).toBe('text')
    expect(misspeltToken).toBeUndefined()
  })
})
