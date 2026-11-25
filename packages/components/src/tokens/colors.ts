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
 * The colour palette. New code does not use a primitive. It uses a semantic
 * token, for example `theme.colors.text.primary`.
 */
export const primitives = {
  white: '#FFFFFF',
  black: '#000000',
  grey: {
    50: '#F8FAFC',
    100: '#F1F5F9',
    200: '#E2E8F0',
    300: '#CBD5E1',
    400: '#94A3B8',
    500: '#64748B',
    600: '#475569',
    700: '#334155',
    800: '#1E293B',
    900: '#0F172A',
    950: '#020617'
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
} as const

const { white, grey, blue, green, ocean, orange, purple, red, yellow, brand } =
  primitives

/**
 * The semantic tokens give one colour for each purpose, in seven groups. The
 * values are for light mode. Example: `theme.colors.action.primaryHover`.
 */
export const semantic = {
  surface: {
    page: grey[50],
    default: white,
    raised: white,
    inset: grey[100],
    inverse: grey[900],
    brand: brand.blue,
    hover: grey[100],
    pressed: grey[200],
    selected: blue[50],
    selectedHover: blue[100],
    selectedPressed: blue[200],
    positive: green[50],
    warning: orange[50],
    negative: red[50],
    info: blue[50],
    neutral: grey[100]
  },
  action: {
    primary: blue[500],
    primaryHover: blue[800],
    primaryPressed: blue[900],
    neutral: white,
    neutralHover: grey[100],
    neutralPressed: grey[200],
    positive: green[700],
    positiveHover: green[800],
    positivePressed: green[900],
    negative: red[500],
    negativeHover: red[600],
    negativePressed: red[800],
    disabled: grey[200]
  },
  border: {
    subtlest: grey[100],
    subtle: grey[200],
    default: grey[300],
    strong: grey[500],
    emphasis: grey[900],
    action: blue[500],
    actionHover: blue[800],
    positive: green[700],
    warning: orange[700],
    negative: red[500],
    negativeHover: red[800],
    info: blue[500],
    disabled: grey[300]
  },
  text: {
    primary: grey[900],
    secondary: grey[600],
    tertiary: grey[500],
    disabled: grey[400],
    onAction: white,
    inverse: white,
    link: blue[500],
    selected: blue[500],
    positive: green[800],
    warning: orange[800],
    negative: red[800],
    info: blue[800],
    neutral: grey[800]
  },
  icon: {
    action: blue[500],
    positive: green[700],
    warning: orange[700],
    negative: red[500],
    info: blue[500],
    disabled: grey[400]
  },
  focus: {
    indicator: yellow[500],
    text: grey[900]
  },
  overlay: {
    // grey[900] at 54 %
    scrim: 'rgba(15, 23, 42, 0.54)',
    // grey[900] at 24 %
    subtle: 'rgba(15, 23, 42, 0.24)'
  }
} as const

// An old key is an alias of a primitive, not of a semantic token, because a
// semantic value changes in dark mode. A grey key follows its primitive, so it
// has the slate value. A key with a hex value has no primitive with that value.
export const colors = {
  // Primary Blue
  /** @deprecated Fill: action.primary. Text: text.link. Line: border.action. */
  primary: blue[500],
  /** @deprecated Use action.primaryHover. */
  primaryDark: '#0D3691',
  /** @deprecated Use action.primaryPressed. */
  primaryDarker: blue[900],
  /** @deprecated Use surface.selectedHover. */
  primaryLight: blue[100],
  /** @deprecated Use surface.selected. */
  primaryLighter: '#E7F0FC',
  /** @deprecated Not in use. Use a semantic token. */
  primaryBlue: brand.blue,

  // Secondary Purple
  /** @deprecated Not in use. Use a semantic token. */
  purple: purple[500],
  /** @deprecated Not in use. Use a semantic token. */
  purpleDark: '#45288A',
  /** @deprecated Use surface.brand, the default login background. */
  purpleDarker: purple[900],
  /** @deprecated Not in use. Use a semantic token. */
  purpleLight: purple[100],
  /** @deprecated Not in use. Use a semantic token. */
  purpleLighter: purple[50],

  // Secondary Orange
  /** @deprecated Icon: icon.warning. Text: text.warning. */
  orange: '#E99B63',
  /** @deprecated Use text.warning. */
  orangeDark: '#B65618',
  /** @deprecated No token. Ask design. */
  orangeDarker: orange[900],
  /** @deprecated Use surface.warning. */
  orangeLight: orange[100],
  /** @deprecated Use surface.warning. */
  orangeLighter: orange[50],

  // Secondary Green
  /**
   * @deprecated Icon: icon.positive. Text: text.positive.
   * Fill: action.positive.
   */
  green: green[500],
  /** @deprecated Use text.positive. */
  greenDark: '#1D7E5E',
  /** @deprecated Not in use. Use a semantic token. */
  greenDarker: green[900],
  /** @deprecated Use surface.positive. */
  greenLight: green[100],
  /** @deprecated Use surface.positive. */
  greenLighter: green[50],

  // Secondary Red
  /**
   * @deprecated Icon: icon.negative. Text: text.negative.
   * Fill: action.negative. Line: border.negative.
   */
  red: red[500],
  /** @deprecated Text: text.negative. Pressed: action.negativePressed. */
  redDark: '#B02525',
  /** @deprecated Not in use. Use a semantic token. */
  redDarker: red[900],
  /** @deprecated Use surface.negative. */
  redLight: '#FCE4E4',
  /** @deprecated Use surface.negative. */
  redLighter: red[50],

  // Secondary Yellow
  /**
   * @deprecated Ring on a field, and fill on a focused button or link:
   * focus.indicator. Text and the dark edge on it: focus.text.
   */
  yellow: '#FBD91E',
  /** @deprecated Not in use. Use a semantic token. */
  yellowDark: '#E2B605',
  /** @deprecated Not in use. Use a semantic token. */
  yellowDarker: '#85530E',
  /** @deprecated Not in use. Use a semantic token. */
  yellowLight: '#FEFCC3',
  /** @deprecated Not in use. Use a semantic token. */
  yellowLighter: '#FEFDE8',

  // Secondary Teal
  /**
   * @deprecated Alert info: icon.info and text.info. Charts: no token,
   * because the charts are deprecated.
   */
  teal: '#4A8AD7',
  /** @deprecated Not in use. Use a semantic token. */
  tealDark: '#2B70C3',
  /** @deprecated Not in use. Use a semantic token. */
  tealDarker: ocean[900],
  /** @deprecated Charts only. No token, because the charts are deprecated. */
  tealLight: '#9EC0E9',
  /** @deprecated Not in use. Use a semantic token. */
  tealLighter: '#DCE8F7',

  // Grey
  /**
   * @deprecated Fill: surface.default. Text on a filled control:
   * text.onAction.
   */
  white,
  /** @deprecated Use surface.page. */
  grey50: grey[50],
  /**
   * @deprecated Fill: surface.inset or surface.hover. On a button:
   * action.neutralHover. Line: border.subtlest.
   */
  grey100: grey[100],
  /**
   * @deprecated Hover ring: border.subtle. Fill: surface.pressed or
   * action.disabled. On a button: action.neutralPressed. Divider:
   * border.default.
   */
  grey200: grey[200],
  /** @deprecated Line: border.default. */
  grey300: grey[300],
  /**
   * @deprecated Text: text.disabled. Icon: icon.disabled. Fill of a disabled
   * control: action.disabled.
   */
  grey400: grey[400],
  /**
   * @deprecated Text: text.tertiary, or text.secondary where the
   * design-system component uses it. Control outline: border.strong.
   */
  grey500: grey[500],
  /**
   * @deprecated Text: text.primary. Line: border.emphasis.
   * Fill: surface.inverse.
   */
  grey600: grey[900],

  // Utility
  /**
   * @deprecated Icon: icon.positive. Text: text.positive.
   * Fill: action.positive.
   */
  positive: green[500],
  /** @deprecated Use text.positive. */
  positiveDark: '#1D7E5E',
  /** @deprecated Use action.positivePressed. */
  positiveDarker: green[900],
  /** @deprecated Not in use. Use a semantic token. */
  positiveLight: green[100],
  /** @deprecated Not in use. Use a semantic token. */
  positiveLighter: green[50],
  /** @deprecated Not in use. Use a semantic token. */
  neutral: orange[500],
  /** @deprecated Not in use. Use a semantic token. */
  neutralDark: '#B65618',
  /** @deprecated Not in use. Use a semantic token. */
  neutralDarker: orange[900],
  /** @deprecated Not in use. Use a semantic token. */
  neutralLight: orange[100],
  /** @deprecated Not in use. Use a semantic token. */
  neutralLighter: orange[50],
  /**
   * @deprecated Icon: icon.negative. Text: text.negative.
   * Fill: action.negative. Line: border.negative.
   */
  negative: red[500],
  /** @deprecated Text: text.negative. Pressed: action.negativePressed. */
  negativeDark: '#B02525',
  /** @deprecated No token. Ask design. */
  negativeDarker: red[900],
  /** @deprecated Not in use. Use a semantic token. */
  negativeLight: '#E79393',
  /** @deprecated Not in use. Use a semantic token. */
  negativeLighter: '#FAE6E6',
  /** @deprecated Not in use. Use a semantic token. */
  opacity24: 'rgba(41, 47, 51, 0.24)',
  /** @deprecated Use overlay.scrim. */
  opacity54: 'rgba(41, 47, 51, 0.54)',
  /**
   * @deprecated Text: text.primary. Line: border.emphasis.
   * Fill: surface.inverse.
   */
  copy: grey[900],
  /**
   * @deprecated Text: text.tertiary, or text.secondary where the
   * design-system component uses it. Control outline: border.strong.
   */
  supportingCopy: grey[500],
  /** @deprecated Use text.tertiary. */
  placeholderCopy: grey[400],
  /**
   * @deprecated Text: text.disabled. Icon: icon.disabled. Fill of a disabled
   * control: action.disabled.
   */
  disabled: grey[400],
  /** @deprecated Use surface.page. */
  background: grey[50],

  ...semantic
}

export const gradients = {
  primary: 'background: linear-gradient(180deg, #42506B 0%, #485F88 100%)'
}

export const shadows = {
  light: 'box-shadow: 0px 2px 6px rgba(53, 67, 93, 0.32)',
  heavy: 'box-shadow: 0px 2px 8px rgba(53, 67, 93, 0.54)'
}

type Semantic = typeof semantic

/** @deprecated Use SemanticColor. */
export type IColor = Exclude<keyof typeof colors, keyof Semantic>

/** The path of a semantic token, for example `'text.primary'`. */
export type SemanticColor = {
  [Group in keyof Semantic]: `${Group}.${Extract<keyof Semantic[Group], string>}`
}[keyof Semantic]
