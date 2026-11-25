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

// The Figma Primitives collection. Each test below takes its values from this
// object. To change a colour, change it here once: for example, the 11 values
// of `grey`.
const figmaPrimitives = {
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
}

const { white, grey, blue, green, ocean, orange, purple, red, brand, yellow } =
  figmaPrimitives

// The colour of the two overlays. Change it here, as for the primitives.
const overlay = (opacity: number) => `rgba(34, 34, 34, ${opacity})`

// A value that a primitive has is written as that primitive, as in colors.ts.
// Then an old key changes when its primitive changes. The type makes tsc
// reject a missing or an extra old key.
const valuesOfOldKeys: Record<IColor, string> = {
  primary: blue[500],
  primaryDark: '#0D3691',
  primaryDarker: blue[900],
  primaryLight: blue[100],
  primaryLighter: '#E7F0FC',
  primaryBlue: brand.blue,
  purple: purple[500],
  purpleDark: '#45288A',
  purpleDarker: purple[900],
  purpleLight: purple[100],
  purpleLighter: purple[50],
  orange: '#E99B63',
  orangeDark: '#B65618',
  orangeDarker: orange[900],
  orangeLight: orange[100],
  orangeLighter: orange[50],
  green: green[500],
  greenDark: '#1D7E5E',
  greenDarker: green[900],
  greenLight: green[100],
  greenLighter: green[50],
  red: red[500],
  redDark: '#B02525',
  redDarker: red[900],
  redLight: '#FCE4E4',
  redLighter: red[50],
  yellow: '#FBD91E',
  yellowDark: '#E2B605',
  yellowDarker: '#85530E',
  yellowLight: '#FEFCC3',
  yellowLighter: '#FEFDE8',
  teal: '#4A8AD7',
  tealDark: '#2B70C3',
  tealDarker: ocean[900],
  tealLight: '#9EC0E9',
  tealLighter: '#DCE8F7',
  white,
  grey50: grey[50],
  grey100: grey[100],
  grey200: grey[200],
  grey300: grey[300],
  grey400: grey[400],
  grey500: grey[500],
  grey600: grey[900],
  positive: green[500],
  positiveDark: '#1D7E5E',
  positiveDarker: green[900],
  positiveLight: green[100],
  positiveLighter: green[50],
  neutral: orange[500],
  neutralDark: '#B65618',
  neutralDarker: orange[900],
  neutralLight: orange[100],
  neutralLighter: orange[50],
  negative: red[500],
  negativeDark: '#B02525',
  negativeDarker: red[900],
  negativeLight: '#E79393',
  negativeLighter: '#FAE6E6',
  opacity24: 'rgba(41, 47, 51, 0.24)',
  opacity54: 'rgba(41, 47, 51, 0.54)',
  copy: grey[900],
  supportingCopy: grey[500],
  placeholderCopy: grey[400],
  disabled: grey[400],
  background: grey[50]
}

// The Figma Semantic collection, Light mode. The type makes tsc reject a
// missing or an extra token.
const valuesOfSemanticTokens: Record<SemanticColor, string> = {
  'surface.page': grey[50],
  'surface.default': white,
  'surface.raised': white,
  'surface.inset': grey[100],
  'surface.inverse': grey[900],
  'surface.brand': brand.blue,
  'surface.hover': grey[100],
  'surface.pressed': grey[200],
  'surface.selected': blue[50],
  'surface.selectedHover': blue[100],
  'surface.selectedPressed': blue[200],
  'surface.positive': green[50],
  'surface.warning': orange[50],
  'surface.negative': red[50],
  'surface.info': blue[50],
  'surface.neutral': grey[100],
  'action.primary': blue[500],
  'action.primaryHover': blue[800],
  'action.primaryPressed': blue[900],
  'action.neutral': white,
  'action.neutralHover': grey[100],
  'action.neutralPressed': grey[200],
  'action.positive': green[700],
  'action.positiveHover': green[800],
  'action.positivePressed': green[900],
  'action.negative': red[500],
  'action.negativeHover': red[600],
  'action.negativePressed': red[800],
  'action.disabled': grey[200],
  'border.subtlest': grey[100],
  'border.subtle': grey[200],
  'border.default': grey[300],
  'border.strong': grey[500],
  'border.emphasis': grey[900],
  'border.action': blue[500],
  'border.actionHover': blue[800],
  'border.positive': green[700],
  'border.warning': orange[700],
  'border.negative': red[500],
  'border.negativeHover': red[800],
  'border.info': blue[500],
  'border.disabled': grey[300],
  'text.primary': grey[900],
  'text.secondary': grey[600],
  'text.tertiary': grey[500],
  'text.disabled': grey[400],
  'text.onAction': white,
  'text.inverse': white,
  'text.link': blue[500],
  'text.selected': blue[500],
  'text.positive': green[800],
  'text.warning': orange[800],
  'text.negative': red[800],
  'text.info': blue[800],
  'text.neutral': grey[800],
  'icon.action': blue[500],
  'icon.positive': green[700],
  'icon.warning': orange[700],
  'icon.negative': red[500],
  'icon.info': blue[500],
  'icon.disabled': grey[400],
  'focus.indicator': yellow[500],
  'focus.text': grey[900],
  'overlay.scrim': overlay(0.54),
  'overlay.subtle': overlay(0.24)
}

describe('colour tokens', () => {
  it('has the 84 primitives of the Figma Primitives collection', () => {
    expect(primitives).toEqual(figmaPrimitives)
  })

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
