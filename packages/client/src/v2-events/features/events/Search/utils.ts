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
/* eslint-disable max-lines */
import { isArray, isNil, isPlainObject, isString } from 'lodash'
import { parse as parseQuery, stringify } from 'qs'
import { validate as validateEmail } from 'email-validator'
import {
  FormConditionalContext,
  EventConfig,
  FieldConfig,
  FieldReference,
  AdministrativeAreas,
  QueryInputType,
  AdvancedSearchField,
  EventFieldId,
  QueryType,
  SearchQueryParams,
  EventState,
  FieldType,
  QueryExpression,
  FieldValue,
  NameFieldValue,
  DateRangeFieldValue,
  SelectDateRangeValue,
  AddressFieldValue,
  AddressField,
  AdministrativeAreaField,
  Country as CountryField,
  AddressType,
  field as fieldHelper,
  HiddenField,
  FieldGroup,
  FieldGroupValue,
  timePeriodToDateRange,
  EventStatus,
  AdvancedSearchConfigWithFieldsResolved,
  METADATA_FIELD_PREFIX,
  getAcceptedScopesByType,
  scopeUsesFullOptions,
  user,
  EncodedScope,
  FieldUpdateValue,
  validateFieldInput
} from '@opencrvs/commons/client'
import { getAllUniqueFields } from '@opencrvs/commons/client'
import { isVersionedLocation } from '@client/v2-events/VersionedLocation'
import { AdminStructureItem } from '@client/utils/referenceApi'
import { generateAddressFields } from '@client/v2-events/features/events/registered-fields/Address'
import { Name } from '@client/v2-events/features/events/registered-fields/Name'
import {
  IntlErrors,
  getStructuralValidationErrorsForForm
} from '@client/v2-events/components/forms/validation'
import { toLocationId } from '@client/v2-events/utils'
import { countries } from '@client/utils/countries'
import { statusOptions, timePeriodOptions } from './EventMetadataSearchOptions'

function isNameFieldValue(value: unknown): value is NameFieldValue {
  return NameFieldValue.validate(value)
}

function isFieldGroupValue(value: unknown): value is FieldGroupValue {
  return FieldGroupValue.validate(value)
}

export function getAdvancedSearchFieldErrors(
  sections: AdvancedSearchConfigWithFieldsResolved[],
  values: EventState,
  conditionalContext: FormConditionalContext
) {
  return sections.reduce(
    (acc, section) => ({
      ...acc,
      ...getStructuralValidationErrorsForForm(
        section.fields,
        values,
        conditionalContext
      )
    }),
    {} as IntlErrors
  )
}

const defaultSearchFieldGenerator: Record<
  EventFieldId,
  (config: AdvancedSearchField) => FieldConfig
> = {
  'event.legalStatuses.REGISTERED.createdAtLocation': (_) => ({
    id: 'event.legalStatuses.REGISTERED.createdAtLocation',
    type: FieldType.LOCATION,
    label: {
      defaultMessage: 'Place of registration',
      description: 'Label for place of registration field',
      id: 'advancedSearch.registeredAtLocation'
    },
    helperText: {
      defaultMessage: 'Search for a province, district or registration office',
      description: 'Helper text for place of registration field',
      id: 'advancedSearch.registeredAtLocation.helperText'
    },
    configuration: {
      allowedLocations: user.jurisdiction(
        user.scope('record.search').attribute('registeredIn')
      )
    }
  }),
  'event.legalStatuses.REGISTERED.acceptedAt': (_) => ({
    id: 'event.legalStatuses.REGISTERED.acceptedAt',
    type: FieldType.DATE_RANGE,
    label: {
      defaultMessage: 'Date of the registration was accepted',
      description: 'Label for date of registration field',
      id: 'advancedSearch.registeredAt'
    }
  }),
  'event.updatedAt': (_) => {
    if (_.config.type === 'range') {
      return {
        id: 'event.updatedAt',
        type: FieldType.SELECT_DATE_RANGE,
        label: {
          defaultMessage: 'Time period',
          description: 'Label for date of update field',
          id: 'advancedSearch.updatedAt'
        },
        helperText: {
          defaultMessage: 'Period of time since the record status changed',
          description: 'Helper text for date of update field',
          id: 'advancedSearch.updatedAt.helperText'
        },
        options: timePeriodOptions
      }
    } else {
      return {
        id: 'event.updatedAt',
        type: FieldType.DATE_RANGE,
        label: {
          defaultMessage: 'Time period',
          description: 'Label for date of update field',
          id: 'advancedSearch.updatedAt'
        },
        helperText: {
          defaultMessage: 'Period of time since the record status changed',
          description: 'Helper text for date of update field',
          id: 'advancedSearch.updatedAt.helperText'
        }
      }
    }
  },
  'event.trackingId': (_) => ({
    id: 'event.trackingId',
    type: FieldType.TEXT,
    label: {
      defaultMessage: 'Tracking ID',
      description: 'Label for tracking ID field',
      id: 'advancedSearch.trackingId'
    }
  }),
  'event.status': (_) => ({
    id: 'event.status',
    type: FieldType.SELECT,
    label: {
      defaultMessage: 'Status of record',
      description: 'Label for status field',
      id: 'advancedSearch.status'
    },
    options: statusOptions
  }),
  'event.legalStatuses.REGISTERED.registrationNumber': (_) => ({
    id: 'event.legalStatuses.REGISTERED.registrationNumber',
    type: FieldType.TEXT,
    label: {
      defaultMessage: 'Registration number',
      description: 'Label for registration number field',
      id: 'advancedSearch.registrationNumber'
    }
  })
} satisfies Record<EventFieldId, (config: AdvancedSearchField) => FieldConfig>

function isEventFieldId(id: string): id is EventFieldId {
  return EventFieldId.validate(id)
}

export const getMetadataFieldConfigs = (
  fields: AdvancedSearchField[]
): FieldConfig[] => {
  const searchFields: FieldConfig[] = []
  fields.forEach((fieldConfig) => {
    const fieldId = fieldConfig.fieldId
    if (isEventFieldId(fieldId)) {
      const generator = defaultSearchFieldGenerator[fieldId]
      searchFields.push(generator(fieldConfig))
    }
  })

  return searchFields
}

const MatchType = {
  fuzzy: 'fuzzy',
  exact: 'exact',
  within: 'within',
  anyOf: 'anyOf',
  range: 'range'
} as const

type Condition =
  | { type: 'fuzzy'; term: string }
  | { type: 'within'; location: string }
  | { type: 'exact'; term: string }
  | { type: 'range'; gte: string; lte: string }
  | { type: 'anyOf'; terms: string[] }

/**
 * Represents advanced search behavior where **all conditions must match**.
 * Used to build ElasticSearch queries with `must` clauses (logical AND).
 */
const AND_SEARCH_KEY = 'and' as const
/**
 * Represents quick search behavior where **any condition may match**.
 * Used to build ElasticSearch queries with `should` clauses (logical OR).
 */
const OR_SEARCH_KEY = 'or' as const

export function toAdvancedSearchQueryType(
  searchParams: QueryInputType,
  searchFieldConfigs: AdvancedSearchField[],
  eventType?: string
): QueryType {
  const metadata: Record<string, unknown> = {}
  const declaration: Record<string, unknown> = {}

  const searchFieldMap = searchFieldConfigs.reduce(
    (acc, field) => {
      acc[field.fieldId] = field
      return acc
    },
    {} as Record<string, AdvancedSearchField>
  )

  Object.entries(searchParams).forEach(([key, value]) => {
    if (key.startsWith(METADATA_FIELD_PREFIX)) {
      metadata[key.replace(METADATA_FIELD_PREFIX, '')] = value
    } else {
      declaration[key] = value
    }
  })

  const clauses: (QueryExpression | QueryType)[] = []

  clauses.push({
    ...metadata,
    eventType
  })

  Object.entries(declaration).forEach(([formFieldId, fieldValue]) => {
    const searchField = searchFieldMap[formFieldId]
    const searchFields = searchField.config.searchFields

    if (searchFields && searchFields.length > 0) {
      const orClauses: QueryExpression[] = searchFields.map((dbFieldId) => ({
        data: { [dbFieldId]: fieldValue }
      }))

      clauses.push({
        type: OR_SEARCH_KEY,
        clauses: orClauses
      } as QueryType)
    } else {
      const targetFieldId = formFieldId
      clauses.push({
        data: { [targetFieldId]: fieldValue }
      })
    }
  })

  return {
    type: AND_SEARCH_KEY,
    clauses:
      clauses.length > 0
        ? clauses
        : [
            {
              ...metadata,
              eventType,
              data: {}
            }
          ]
  }
}

function buildSearchClause(
  value: string,
  type: keyof typeof MatchType = 'exact'
): Condition {
  switch (type) {
    case MatchType.fuzzy:
      return { type: 'fuzzy', term: value }
    case MatchType.exact:
      return { type: 'exact', term: value }
    case MatchType.anyOf:
      return { type: 'anyOf', terms: value.split(',') }
    case MatchType.range:
      const [gte, lte] = value.split(',')
      return { type: 'range', gte, lte }
    case MatchType.within:
      return { type: 'within', location: value }
    default:
      return { type: 'exact', term: value } // Fallback to exact match
  }
}

function toRangeDateString(value: DateRangeFieldValue): string {
  const parsedValue = DateRangeFieldValue.parse(value)
  if (typeof parsedValue === 'string') {
    return `${parsedValue},${parsedValue}`
  }
  return `${parsedValue.start},${parsedValue.end}`
}

function timePeriodToRangeString(value: SelectDateRangeValue): string {
  const { startDate, endDate } = timePeriodToDateRange(value)
  return `${startDate},${endDate}`
}

/**
 * Builds a condition object for querying data based on a set of search keys and raw input values.
 *
 * This function:
 * - Formats raw values depending on the field configuration (e.g., formats date ranges).
 * - Transforms `event.status` with value "ALL" into a special status condition.
 * - Converts other values into query conditions based on their configured match type (e.g., exact, range).
 * - Normalizes field keys by replacing dots (`.`) with double underscores (`____`) to align with query system format.
 *
 * @param {Array<{
 *   fieldId: string,
 *   config?: { type: keyof typeof MatchType },
 *   fieldType: 'field' | 'event',
 *   fieldConfig?: FieldConfig
 * }>} searchConfigurations - The list of fields with their metadata used to build query conditions.
 *
 * @param {EventState} searchInput - The user input or query parameters in flat key-value form.
 *
 * @returns {Record<string, Condition>} A mapping of transformed field keys to their respective query conditions.
 */

/**
 * Folds an address search group back into the {@link AddressFieldValue} shape
 * the events service indexes: the deepest level picked becomes
 * `administrativeArea`, and every entry that is not a level becomes a street
 * detail.
 *
 * Version pins are stripped here — the version is display-only and must never
 * reach a query term.
 */
function toAddressQueryValue(
  value: FieldValue | undefined,
  group: FieldGroup,
  addressField: AddressField | undefined
): AddressFieldValue | undefined {
  const candidate: unknown = value

  if (!isFieldGroupValue(candidate)) {
    return undefined
  }

  // This trick is needed for the 'proper' inference.
  const entries = candidate
  const country =
    typeof entries.country === 'string' ? entries.country : undefined

  if (!country) {
    return undefined
  }

  const adminLevelIds = group.fields
    .filter((subfield) => subfield.type === FieldType.ADMINISTRATIVE_AREA)
    .map((subfield) => subfield.id)

  const streetLevelDetails = (
    addressField?.configuration?.streetAddressForm ?? []
  ).reduce<Record<string, string>>((details, streetField) => {
    const entry = entries[streetField.id]

    return typeof entry === 'string' && entry
      ? { ...details, [streetField.id]: entry }
      : details
  }, {})

  if (country !== (window.config.COUNTRY || 'FAR')) {
    return {
      country,
      addressType: AddressType.INTERNATIONAL,
      streetLevelDetails
    }
  }

  const leaf = adminLevelIds
    .map((level) => entries[level])
    .filter((level) => typeof level === 'string' && level.length > 0)
    .pop()

  if (typeof leaf !== 'string') {
    return undefined
  }

  return {
    country,
    addressType: AddressType.DOMESTIC,
    administrativeArea: toLocationId(leaf),
    streetLevelDetails
  }
}

/**
 * Strips the version off a pinned location. The version is display-only and
 * must never reach a query term.
 */
function toQueryableValue(value: FieldValue | undefined) {
  return isVersionedLocation(value) ? toLocationId(value) : value
}

function isAddressSearchGroup(
  field: FieldConfig,
  addressFields: Map<string, AddressField>
): field is FieldGroup {
  return field.type === FieldType.FIELD_GROUP && addressFields.has(field.id)
}

function buildSearchQueryFields(
  searchConfigurations: {
    fieldId: string
    searchType: keyof typeof MatchType
    fieldConfig: FieldConfig
  }[],
  searchInput: EventState, // values from UI or query string
  addressFields: Map<string, AddressField>
): Record<string, Condition> {
  return searchConfigurations.reduce(
    (result: Record<string, Condition>, config) => {
      const value = toQueryableValue(searchInput[config.fieldId])
      const fieldId = config.fieldId

      const searchType = config.searchType

      if (!value) {
        return result
      }

      if (config.fieldId === 'event.status' && value === 'ALL') {
        return {
          ...result,
          [fieldId]: buildSearchClause(EventStatus.options.join(','), 'anyOf')
        }
      }

      if (config.fieldId === 'event.updatedAt') {
        return {
          ...result,
          [fieldId]: buildSearchClause(
            timePeriodToRangeString(SelectDateRangeValue.parse(value)),
            'range'
          )
        }
      }

      if (config.fieldConfig.type === FieldType.NAME) {
        if (isNameFieldValue(value)) {
          const name = Name.stringify(value)

          if (name === '') {
            return result
          }
          return {
            ...result,
            [fieldId]: buildSearchClause(name, searchType)
          }
        }
      }

      if (config.fieldConfig.type === FieldType.ADDRESS) {
        if (!AddressFieldValue.validate(value)) {
          return result
        }

        return {
          ...result,
          [fieldId]: buildSearchClause(JSON.stringify(value), searchType)
        }
      }

      if (isAddressSearchGroup(config.fieldConfig, addressFields)) {
        const address = toAddressQueryValue(
          value,
          config.fieldConfig,
          addressFields.get(config.fieldId)
        )

        if (!address || !AddressFieldValue.validate(address)) {
          return result
        }

        return {
          ...result,
          [fieldId]: buildSearchClause(JSON.stringify(address), searchType)
        }
      }

      /* If the field is of DATE_RANGE type we treat the input as a range,
       * regardless of whether the user entered a single date (e.g., "2023-01-01")
       * or a date range (e.g., { start: "2023-01-01" end: "2024-01-01" }).
       * In both cases, we convert the local date(s) into a UTC-based range to ensure
       * accurate matching in Elasticsearch, which stores these metadata dates in UTC.
       */
      if (config.fieldConfig.type === FieldType.DATE_RANGE) {
        return {
          ...result,
          [fieldId]: buildSearchClause(
            toRangeDateString(DateRangeFieldValue.parse(value)),
            'range'
          )
        }
      }

      return {
        ...result,
        [fieldId]: buildSearchClause(value.toString(), searchType)
      }
    },
    {}
  )
}

/**
 * @returns the field with the default value its search field asks for: the
 * form's (omitted or true), none (false), or the given value
 */
function withSearchDefaultValue(
  field: FieldConfig,
  searchField: AdvancedSearchField
): FieldConfig {
  if (
    searchField.fieldType !== 'field' ||
    searchField.defaultValue === undefined ||
    searchField.defaultValue === true
  ) {
    return field
  }
  if (searchField.defaultValue === false) {
    return { ...field, defaultValue: undefined } as FieldConfig
  }
  // Event config validation only lets a value through for field types that take it
  return { ...field, defaultValue: searchField.defaultValue } as FieldConfig
}

/**
 * @returns the field configuration with overrides applied from the search field
 */
function applySearchFieldOverridesToFieldConfig(
  formField: FieldConfig,
  searchField: AdvancedSearchField
): FieldConfig {
  const field = withSearchDefaultValue(formField, searchField)
  const commonConfig = {
    conditionals: searchField.conditionals ?? field.conditionals,
    validation: searchField.validations ?? field.validation,
    required: false as const
  }
  if (field.type === FieldType.DATE && searchField.config.type === 'range') {
    return {
      ...field,
      ...commonConfig,
      validation: [],
      type: FieldType.DATE_RANGE,
      defaultValue: undefined
    }
  }
  if (field.type === FieldType.ADDRESS) {
    const fields = field.configuration?.fields?.map((subfield) => ({
      ...subfield,
      required: false
    }))
    const streetAddressForm = field.configuration?.streetAddressForm?.map(
      (subfield) => ({
        ...subfield,
        required: false
      })
    )

    return {
      ...field,
      ...commonConfig,
      configuration: {
        ...field.configuration,
        fields,
        streetAddressForm
      }
    }
  }
  if (field.type === FieldType.NAME) {
    return {
      ...field,
      ...commonConfig,
      configuration: {
        ...field.configuration,
        name: {
          firstname: {
            ...field.configuration?.name?.firstname,
            required: false
          },
          surname: {
            ...field.configuration?.name?.surname,
            required: false
          },
          middlename: field.configuration?.name?.middlename
            ? {
                ...field.configuration.name.middlename,
                required: false
              }
            : undefined
        }
      }
    }
  }
  if (field.type === FieldType.SELECT) {
    return {
      ...field,
      ...commonConfig,
      ...(searchField.options && { options: searchField.options })
    }
  }
  if (
    field.type === FieldType.LOCATION ||
    field.type === FieldType.ADMINISTRATIVE_AREA
  ) {
    return {
      ...field,
      ...commonConfig,
      ...(searchField.allowedLocations && {
        configuration: {
          ...field.configuration,
          allowedLocations: searchField.allowedLocations
        }
      })
    } as FieldConfig
  }
  return { ...field, ...commonConfig }
}

/**
 * @returns the unique field configurations with search overrides applied for
 * the given event
 */
function getFieldConfigsWithSearchOverrides(
  eventConfig: EventConfig,
  fields: FieldConfig[]
) {
  const searchFieldMap = eventConfig.advancedSearch
    .flatMap((section) => section.fields)
    .reduce(
      (acc, field) => {
        acc[field.fieldId] = field
        return acc
      },
      {} as Record<string, AdvancedSearchField | undefined>
    )
  return fields.map((field) => {
    const searchField = searchFieldMap[field.id]
    if (searchField) {
      return applySearchFieldOverridesToFieldConfig(field, searchField)
    }
    return field
  })
}

function generateSearchFieldConfig(
  searchField: AdvancedSearchField
): FieldConfig {
  const baseFieldConfig: FieldConfig = {
    id: searchField.fieldId,
    type: searchField.type,
    label: searchField.label,
    conditionals: [],
    validation: []
  } as FieldConfig

  return applySearchFieldOverridesToFieldConfig(baseFieldConfig, searchField)
}

/**
 * Gives address group fields a default value from the whole address field.
 * This ensures a search form still opens pre-filled with the user's own area.
 */
function withAddressDefault<T extends CountryField | AdministrativeAreaField>(
  subfield: T,
  addressDefault: AddressField['defaultValue']
): T {
  if (!addressDefault || !('country' in addressDefault)) {
    return subfield
  }

  if (subfield.type === FieldType.COUNTRY) {
    return { ...subfield, defaultValue: addressDefault.country }
  }

  const area =
    'administrativeArea' in addressDefault
      ? addressDefault.administrativeArea
      : undefined

  if (!area || typeof area === 'string') {
    return subfield
  }

  return {
    ...subfield,
    defaultValue: { ...area, $location: subfield.id }
  }
}

/**
 * The `addressType` an address group carries, as a hidden field.
 *
 * Nobody types an address type and no input renders one: it follows from the
 * country, and exists only because an address field works it out when it stores
 * its value. A group stores one value per field and works out nothing, yet a
 * country's street fields are guarded on it (`isDomesticAddress()`), so the
 * group has to produce it.
 *
 * `value` rather than `defaultValue`, and referenced by its full path rather
 * than a bare id, so that changing the country reaches it: a listener is
 * registered under the path its parent is named by, and the referenced value is
 * resolved again every time that parent changes.
 */
function addressTypeField(
  groupId: string,
  countryFieldId: string
): HiddenField {
  const country = fieldHelper(groupId).get(countryFieldId)

  return {
    id: 'addressType',
    type: FieldType.ALPHA_HIDDEN,
    label: {
      id: 'messages.emptyString',
      defaultMessage: '',
      description: 'empty string'
    },
    parent: country,
    value: country.customClientEvaluation((countryValue) =>
      countryValue === (window.config.COUNTRY || 'FAR')
        ? 'DOMESTIC'
        : 'INTERNATIONAL'
    )
  }
}

/**
 * Resets a subfield of the address group when one of `parents` changes.
 * In a field group, a parent must be named by its full path, or the reset never fires.
 */
function resetOn<T extends FieldConfig>(
  subfield: T,
  parents: FieldReference[]
): T {
  return { ...subfield, parent: parents }
}

/**
 * The country, admin levels and street fields an address filter is made of,
 * flattened into a FIELD_GROUP under the address field's own id.
 *
 * A declaration keeps only the leaf id; a filter needs every level to remember
 * the name it was picked under. {@link toAddressQueryValue} reverses it.
 */
function toAddressSearchGroup(
  field: AddressField,
  adminStructure: AdminStructureItem[]
): FieldGroup {
  const { countryField, domesticFields, streetAddressFields } =
    generateAddressFields(
      {
        ...field,
        configuration: {
          ...field.configuration,
          activeOnly: true,
          anchorToDateOfEvent: false
        }
      },
      adminStructure
    )

  const subfield = (id: string) => fieldHelper(field.id).get(id)
  const country = subfield(countryField.id)
  // A reset does not cascade, so each level also listens to every level above it.
  const levelsAbove = (index: number) =>
    domesticFields.slice(0, index).map(({ id }) => subfield(id))

  return {
    id: field.id,
    type: FieldType.FIELD_GROUP,
    label: field.label,
    hideLabel: true,
    conditionals: field.conditionals,
    required: false,
    configuration: { separator: ', ', hideEmptyFields: true },
    fields: [
      withAddressDefault(countryField, field.defaultValue),
      addressTypeField(field.id, countryField.id),
      ...domesticFields.map((level, index) =>
        resetOn(withAddressDefault(level, field.defaultValue), [
          country,
          ...levelsAbove(index)
        ])
      ),
      ...streetAddressFields.map((street) =>
        resetOn(street, [country, ...[street.parent ?? []].flat()])
      )
    ]
  }
}

/**
 * Stamps advanced-search behaviour onto a resolved location/admin-area field
 * so the (presentational) selectors know to list every historical name and,
 * for admin structures, offer only currently-active areas. This is where the
 * search view "amends" the field config rather than the country configuring it.
 */
export function withSearchLocationBehaviour(
  field: FieldConfig,
  adminStructure: AdminStructureItem[]
): FieldConfig {
  if (field.type === FieldType.LOCATION) {
    // Offices / health facilities: keep inactive ones listed, so a record filed
    // at a since-closed facility stays findable.
    return {
      ...field,
      configuration: {
        ...field.configuration,
        activeOnly: false,
        anchorToDateOfEvent: false
      }
    }
  }

  if (field.type === FieldType.ADMINISTRATIVE_AREA) {
    return {
      ...field,
      configuration: {
        ...field.configuration,
        activeOnly:
          field.configuration.type === AdministrativeAreas.enum.ADMIN_STRUCTURE,
        anchorToDateOfEvent: false
      }
    }
  }

  if (field.type === FieldType.ADDRESS) {
    return toAddressSearchGroup(field, adminStructure)
  }

  return field
}

/**
 * @param fields - The fields that the search can use. Defaults to those of `eventConfig`.
 * Search screens pass the fields of all versions, from `useSearchableFields`.
 */
export function resolveAdvancedSearchConfig(
  eventConfig: EventConfig,
  adminStructure: AdminStructureItem[],
  fields: FieldConfig[] = getAllUniqueFields(eventConfig)
): AdvancedSearchConfigWithFieldsResolved[] {
  const declarationFieldsMap = fields.reduce(
    (acc, field) => {
      acc[field.id] = field
      return acc
    },
    {} as Record<string, FieldConfig>
  )
  return eventConfig.advancedSearch.map((section) => {
    return {
      ...section,
      fields: section.fields.map((field) => {
        let resolved: FieldConfig
        if (isEventFieldId(field.fieldId)) {
          resolved = defaultSearchFieldGenerator[field.fieldId](field)
        } else if (
          field.config.searchFields &&
          field.config.searchFields.length > 0
        ) {
          resolved = generateSearchFieldConfig(field)
        } else {
          resolved = applySearchFieldOverridesToFieldConfig(
            declarationFieldsMap[field.fieldId],
            field
          )
        }
        return withSearchLocationBehaviour(resolved, adminStructure)
      })
    }
  })
}

interface SearchParamsInput {
  eventConfig: EventConfig
  searchParams: SearchQueryParams
  adminStructure: AdminStructureItem[]
  /** The fields that the search can use. Defaults to those of `eventConfig`. A search screen passes those of every version (`useSearchableFields`). */
  fields?: FieldConfig[]
}

/**
 * @returns field configurations for advanced search fields (@see EventFieldId) and declaration fields that are in the search parameters.
 */
export function getSearchParamsFieldConfigs({
  eventConfig,
  searchParams,
  adminStructure,
  fields = getAllUniqueFields(eventConfig)
}: SearchParamsInput): FieldConfig[] {
  // Flatten all advanced search fields across all sections
  const allSearchFields = eventConfig.advancedSearch.flatMap(
    (section) => section.fields
  )
  const declarationFieldConfigs = getFieldConfigsWithSearchOverrides(
    eventConfig,
    fields
  )
  const metadataFieldConfigs = getMetadataFieldConfigs(allSearchFields)

  const searchOnlyFieldConfigs = allSearchFields
    .filter(
      (field) =>
        field.config.searchFields && field.config.searchFields.length > 0
    )
    .map(generateSearchFieldConfig)
  const searchFieldConfigs = [
    ...metadataFieldConfigs,
    ...declarationFieldConfigs,
    ...searchOnlyFieldConfigs
  ]
    .filter((field) => {
      return Object.keys(searchParams).some((key) => key === field.id)
    })
    .map((field) => withSearchLocationBehaviour(field, adminStructure))

  return searchFieldConfigs
}

/**
 * Builds a data condition object based on the provided event state and configuration.
 *
 * This function:
 * - Extracts default metadata fields and advanced search fields from the event configuration.
 * - Constructs a list of search keys by resolving the matching field configurations.
 * - Filters out any search keys that don't have corresponding values in the raw input (`flat`).
 * - Uses the filtered search keys and raw input to construct a query-compatible condition.
 *
 *
 * @param input.formValues - A flat key-value object representing the current search
 * @param input.resolvedFieldConfigs - The resolved field configurations
 * for an advanced search form, including both metadata and declaration
 * fields.
 * @param input.searchFieldConfigs - The search field configurations
 * the advanced search form
 * @param input.fields - The fields that the search can use. Defaults to those of
 * `eventConfig`. A search screen passes those of every version (`useSearchableFields`).
 * @returns {QueryInputType} A query object representing the current search condition,
 *                           ready to be used for filtering or querying data.
 */
export function buildSearchQuery({
  formValues,
  resolvedFieldConfigs,
  searchFieldConfigs,
  eventConfig,
  fields = getAllUniqueFields(eventConfig)
}: {
  formValues: EventState
  resolvedFieldConfigs: FieldConfig[]
  searchFieldConfigs: AdvancedSearchField[]
  eventConfig: EventConfig
  fields?: FieldConfig[]
}): QueryInputType {
  const addressFields = new Map(
    fields
      .filter((field) => field.type === FieldType.ADDRESS)
      .map((field) => [field.id, field])
  )

  const fieldsMap = searchFieldConfigs.reduce(
    (acc, config) => {
      acc[config.fieldId] = config
      return acc
    },
    {} as Record<string, AdvancedSearchField>
  )

  const searchConfigs = resolvedFieldConfigs.map((fieldConfig) => ({
    fieldId: fieldConfig.id,
    searchType: fieldsMap[fieldConfig.id].config.type,
    fieldConfig
  }))

  // Generate the final query condition object from the filtered keys and raw input
  return buildSearchQueryFields(searchConfigs, formValues, addressFields)
}

const searchFieldTypeMapping = {
  [FieldType.NAME]: 'fuzzy',
  [FieldType.ID]: 'exact',
  [FieldType.EMAIL]: 'exact',
  [FieldType.PHONE]: 'exact'
} as const

const searchFields = Object.keys(
  searchFieldTypeMapping
) as (keyof typeof searchFieldTypeMapping)[]

function metadataFieldTypeMapping(value: string) {
  return [
    {
      trackingId: {
        term: value,
        type: 'exact' as const
      },
      'legalStatuses.REGISTERED.registrationNumber': {
        term: value,
        type: 'exact' as const
      }
    }
  ]
}

function addMetadataFieldsInQuickSearchQuery(
  clauses: QueryExpression[],
  term: string
): QueryExpression[] {
  const mappings = metadataFieldTypeMapping(term)

  const metadataClauses = mappings.flatMap((mapping) =>
    Object.entries(mapping).map(([field, config]) => ({ [field]: config }))
  )

  return [...clauses, ...metadataClauses]
}

function buildQueryFromQuickSearchFields(
  searchableFields: FieldConfig[],
  term: string
): QueryType {
  let clauses: QueryExpression[] = []
  for (const field of searchableFields) {
    const matchType =
      searchFieldTypeMapping[field.type as keyof typeof searchFieldTypeMapping]

    const queryClause: QueryExpression = Object.keys(
      searchFieldTypeMapping
    ).includes(field.type) // Check if the field type is in the mapping to determine if it's a declaration field
      ? { data: { [field.id]: { type: matchType, term } } }
      : { [field.id]: { type: matchType, term } }

    clauses.push(queryClause)
  }

  if (!validateEmail(term)) {
    // Add metadata fields for non-email terms only
    clauses = addMetadataFieldsInQuickSearchQuery(clauses, term)
  }

  return {
    type: OR_SEARCH_KEY,
    clauses
  } as QueryType
}

/**
 * Builds a quick search query for Elasticsearch based on the provided search parameters and event configurations.
 *
 * Quick search is designed for user-friendly, broad matching. It performs:
 * - `fuzzy` matches on fields like name.
 * - `exact` matches on fields like ID, email, phone.
 * - additional exact matches on metadata fields like `trackingId` and `registrationNumber`.
 *
 * The resulting query uses `OR` logic (`type: 'or'`), meaning any matching clause is sufficient.
 *
 * @param term - The term the user typed.
 * @param fieldsOfEvents - The fields to search: those of every version of each event (`useSearchableFields`).
 * @returns QueryType - A structured query used to hit Elasticsearch.
 */
export function buildQuickSearchQuery(
  term: string,
  fieldsOfEvents: FieldConfig[]
): QueryType {
  const isEmailTerm = validateEmail(term)

  // Filter fields to only include those that are supported in quick search
  const fieldsToSearch = fieldsOfEvents
    .filter((field) =>
      searchFields.includes(field.type as keyof typeof searchFieldTypeMapping)
    )
    // Skip email terms for non-email fields https://github.com/opencrvs/opencrvs-core/issues/11199
    .filter((field) => !isEmailTerm || field.type === FieldType.EMAIL)

  // Delegate to the actual query builder
  return buildQueryFromQuickSearchFields(fieldsToSearch, term)
}

/**
 * @returns a boolean indicating whether the given scopes allow searching for an event
 */
export function checkScopeForEventSearch(
  eventId: string,
  scopes: EncodedScope[] | null
) {
  const searchScopes = getAcceptedScopesByType({
    acceptedScopes: ['record.search'],
    scopes: scopes ?? []
  })

  const isEventSearchAllowed = searchScopes.some((scope) => {
    if (!scopeUsesFullOptions(scope)) {
      return false
    }

    // Unless specified, event search is allowed for all events
    return (
      scope.options?.event?.includes(eventId) ||
      scope.options?.event === undefined
    )
  })

  return isEventSearchAllowed
}

function serializeValue(value: unknown) {
  if (isArray(value)) {
    return value.length > 0
      ? value.map((v) => (isPlainObject(v) ? JSON.stringify(v) : v))
      : undefined
  }
  if (isPlainObject(value)) {
    return JSON.stringify(value)
  }

  return value
}

export function serializeSearchParams(
  eventState: Record<string, unknown>
): string {
  const simplifiedValue = Object.entries(eventState).reduce(
    (acc, [key, value]) => {
      const serialized = serializeValue(value)
      // If we don't care about the empty objects, we might be able to keep it as simple as this:
      if (!isNil(serialized) && !(serialized === '')) {
        acc[key] = serialized
      }

      return acc
    },
    {} as Record<string, unknown>
  )
  return stringify(simplifiedValue, {
    // Configs are to match query-string behavior. qs adds indices by default for arrays. Otherwise they are arbitrary.
    indices: false,
    sort: (a, b) => a.localeCompare(b)
  })
}

function tryParse(value: unknown): unknown {
  if (!isString(value)) {
    return value
  }

  try {
    if (isArray(value)) {
      return value.map(tryParse)
    } else {
      const parsed = JSON.parse(value)
      // Only return parsed if it's an object or array (i.e., something we stringified before)
      if (typeof parsed === 'object' && parsed !== null) {
        return parsed
      }
    }
  } catch {}

  return value
}
const LOCATION_FIELD_TYPES: FieldType[] = [
  FieldType.LOCATION,
  FieldType.ADMINISTRATIVE_AREA,
  FieldType.FACILITY,
  FieldType.OFFICE
]

/**
 * The schema of these fields accepts any text, so it does not check that the value is
 * an option, a country or a location that exists.
 */
function isKnownValue(
  field: FieldConfig,
  value: unknown,
  locationIds: ReadonlySet<string>
): boolean {
  if (field.type === FieldType.SELECT || field.type === FieldType.RADIO_GROUP) {
    return field.options.some((option) => option.value === value)
  }
  if (field.type === FieldType.COUNTRY) {
    return countries.some((country) => country.value === value)
  }
  if (LOCATION_FIELD_TYPES.includes(field.type)) {
    const locationId = toLocationId(value)
    return locationId !== undefined && locationIds.has(locationId)
  }
  if (field.type === FieldType.FIELD_GROUP && isPlainObject(value)) {
    const entries = value as Record<string, unknown>
    return field.fields.every((subfield) => {
      const entry = entries[subfield.id]
      return (
        isNil(entry) ||
        entry === '' ||
        isKnownValue(subfield, entry, locationIds)
      )
    })
  }
  return true
}

function fitsField(
  field: FieldConfig,
  value: unknown,
  locationIds: ReadonlySet<string>
) {
  return (
    isKnownValue(field, value, locationIds) &&
    validateFieldInput({ field, value: value as FieldUpdateValue }).length === 0
  )
}

/**
 * A link holds every value as text, and `deserializeSearchParams` turns back only
 * objects and arrays. So a NUMBER field's `5` comes back as `"5"`, and a boolean as
 * `"true"`. When the text does not fit the field, it is read as JSON, and kept as that
 * value if it fits. Without this, a valid number filter would be dropped as not fitting.
 */
function toFieldValue(
  field: FieldConfig,
  value: unknown,
  locationIds: ReadonlySet<string>
) {
  if (!isString(value) || fitsField(field, value, locationIds)) {
    return value
  }
  try {
    const parsed: unknown = JSON.parse(value)
    return fitsField(field, parsed, locationIds) ? parsed : value
  } catch {
    return value
  }
}

/**
 * Splits the search params of a link into the values that fit their field, and the ids
 * of the fields whose value no longer fits, e.g. after the field's type changed.
 * Params that name none of `fields` are left out.
 *
 * @param locationIds - The ids of the locations and administrative areas that exist.
 * A location value must be one of them.
 */
export function splitSearchParamsByFit(
  fields: FieldConfig[],
  params: Record<string, unknown>,
  locationIds: ReadonlySet<string>
): { values: EventState; unfitFieldIds: string[] } {
  const values: EventState = {}
  const unfitFieldIds: string[] = []

  for (const field of fields) {
    if (!(field.id in params)) {
      continue
    }
    const value = toFieldValue(field, params[field.id], locationIds)
    if (fitsField(field, value, locationIds)) {
      values[field.id] = value as FieldValue
    } else {
      unfitFieldIds.push(field.id)
    }
  }

  return { values, unfitFieldIds }
}

/**
 * @returns the search parameters that are fields of the event and fit them, and the ids
 * of the fields whose value no longer fits (see `splitSearchParamsByFit`).
 */
export function parseFieldSearchParams(
  input: SearchParamsInput,
  locationIds: ReadonlySet<string>
) {
  return splitSearchParamsByFit(
    getSearchParamsFieldConfigs(input),
    input.searchParams,
    locationIds
  )
}

export function deserializeSearchParams(
  queryParams: string
): Record<string, unknown> {
  const parsedParams = parseQuery(queryParams, {
    ignoreQueryPrefix: true
  })

  const deserialized = Object.entries(parsedParams).reduce(
    (acc, [key, value]) => {
      if (isArray(value)) {
        acc[key] = value.map(tryParse)
      } else {
        acc[key] = tryParse(value)
      }

      return acc
    },
    {} as Record<string, unknown>
  )

  return deserialized
}
