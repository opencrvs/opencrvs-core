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

import React from 'react'
import { useIntl } from 'react-intl'
import { get, omit } from 'lodash'
import styled, { keyframes } from 'styled-components'
import { useField, useFormikContext } from 'formik'
import {
  FormConditionalContext,
  EventState,
  FieldConfig,
  FieldValue,
  isAddressFieldType,
  isAdministrativeAreaFieldType,
  isFacilityFieldType,
  isBulletListFieldType,
  isCheckboxFieldType,
  isCountryFieldType,
  isDateFieldType,
  isDateRangeFieldType,
  isDividerFieldType,
  isFileFieldType,
  isFileFieldWithOptionType,
  isLocationFieldType,
  isOfficeFieldType,
  isPageHeaderFieldType,
  isParagraphFieldType,
  isHeadingFieldType,
  isRadioGroupFieldType,
  isSelectFieldType,
  isSignatureFieldType,
  isTextAreaFieldType,
  isTextFieldType,
  isNumberFieldType,
  isEmailFieldType,
  isDataFieldType,
  isNameFieldType,
  isPhoneFieldType,
  isIdFieldType,
  getValidatorsForField,
  DateRangeFieldValue,
  isSelectDateRangeFieldType,
  isTimeFieldType,
  isButtonFieldType,
  isPrintButtonFieldType,
  isHttpFieldType,
  isSearchFieldType,
  isLinkButtonFieldType,
  isVerificationStatusType,
  isQueryParamReaderFieldType,
  isIdReaderFieldType,
  isQrReaderFieldType,
  isLoaderFieldType,
  isAgeFieldType,
  isNumberWithUnitFieldType,
  isFieldGroupFieldType,
  FieldType,
  EventConfig,
  isFieldVisible,
  IndexMap,
  FormState,
  flattenFieldReference,
  flattenFormState,
  ConditionalType,
  isConditionMet,
  SelectOption,
  isCustomFieldType,
  isHiddenFieldType,
  isImageViewFieldType,
  isAutocompleteFieldType,
  isUserRoleFieldType,
  todayISO,
  AttachmentPath,
  EventDocument,
  FormValues
} from '@opencrvs/commons/client'
import { InputField } from '@client/components/form/InputField'
import { countries } from '@client/utils/countries'
import {
  BulletList,
  Checkbox,
  AgeField,
  DateField,
  RadioGroup,
  LocationSearch,
  Select,
  SelectCountry,
  Text,
  Number,
  AdministrativeArea,
  Divider,
  PageHeader,
  Paragraph,
  Heading,
  SelectDateRangeField,
  TimeField,
  Button,
  AlphaPrintButton,
  Http,
  LinkButton,
  VerificationStatus,
  ImageView,
  UserRole
} from '@client/v2-events/features/events/registered-fields'
import { Address } from '@client/v2-events/features/events/registered-fields/Address'
import { Data } from '@client/v2-events/features/events/registered-fields/Data'
import { File } from '@client/v2-events/components/forms/inputs/FileInput/FileInput'
import { FileWithOption } from '@client/v2-events/components/forms/inputs/FileInput/DocumentUploaderWithOption'
import { DateRangeField } from '@client/v2-events/features/events/registered-fields/DateRangeField'
import { Name } from '@client/v2-events/features/events/registered-fields/Name'
import { Search } from '@client/v2-events/features/events/registered-fields/Search'
import { IdReader } from '@client/v2-events/features/events/registered-fields/IdReader'
import { QrReader } from '@client/v2-events/features/events/registered-fields/QrReader'
import { QueryParamReader } from '@client/v2-events/features/events/registered-fields/QueryParamReader'
import { Loader } from '@client/v2-events/features/events/registered-fields/Loader'
import { NumberWithUnit } from '@client/v2-events/features/events/registered-fields/NumberWithUnit'
import { Custom } from '@client/v2-events/features/events/registered-fields/Custom'
import { Hidden } from '@client/v2-events/features/events/registered-fields/Hidden'
import { TextArea } from '@client/v2-events/features/events/registered-fields/TextArea'
import { Autocomplete } from '@client/v2-events/features/events/registered-fields/Autocomplete'
import { liveAnchorDate } from '@client/v2-events/utils'
import {
  FormContextValues,
  formForConditionals,
  mergeFormValues
} from '@client/v2-events/components/forms/formValues'
import {
  makeFormFieldIdFormikCompatible,
  makeFormikFieldIdOpenCRVSCompatible
} from '../utils'
import { SignatureField } from '../inputs/SignatureField'
import { parseFieldReferencesInConfiguration } from './utils'

const fadeIn = keyframes`
  from { opacity: 0; }
  to { opacity: 1; }
`

export const FormItem = styled.div<{
  ignoreBottomMargin?: boolean
}>`
  animation: ${fadeIn} 500ms;
  margin-bottom: ${({ ignoreBottomMargin }) =>
    ignoreBottomMargin ? '0px' : '22px'};
`

interface GeneratedInputFieldProps<T extends FieldConfig>
  extends FormContextValues {
  /**
   * a formik compatible name where '.' means a nested object
   */
  name: string
  fieldDefinition: T
  eventConfig?: EventConfig
  /** non-native onChange. Updates Formik state by updating the value and its dependencies.
   * `null` explicitly clears the value when the declaration is submitted (PATCH semantics),
   * whereas `undefined` keeps the previously persisted value untouched. */
  onFieldValueChange: (
    name: string,
    value: FieldValue | null | undefined
  ) => void
  /** Optional callback that is called whenever any field value changes.
   * This is useful for cases where the parent component needs to know about
   * changes in the form state.
   */
  onBatchFieldValueChange: (
    values: Array<{ name: string; value: FieldValue | undefined }>
  ) => void
  ocrvsFullForm: EventState
  /**
   * onBlur is used to set the touched state of the field
   */
  onBlur: (formikFieldId: string, newTouched?: FormState<boolean>) => void
  disabled?: boolean
  readonlyMode?: boolean
  searchMode?: boolean
  allKnownFields: FieldConfig[]
  conditionalContext: FormConditionalContext
  attachmentPath: AttachmentPath | null
}

/**
 * A file field has to know which prefix its uploads belong to. Rendering one
 * without an attachment path meant uploading to the bucket root, where the file
 * belongs to no record and no deletion or sweep can reach it.
 */
function requireAttachmentPath(
  attachmentPath: AttachmentPath | null,
  fieldId: string
): AttachmentPath {
  if (attachmentPath === null) {
    throw new Error(
      `Field ${fieldId} uploads files, but the form around it was rendered without an attachmentPath`
    )
  }

  return attachmentPath
}

/**
 * The print button prints the record it is rendered for. Rendering one without
 * an event in context leaves nothing to print, so the field is misconfigured
 * rather than merely empty.
 */
function requireEvent(
  event: EventDocument | null,
  fieldId: string
): EventDocument {
  if (!event) {
    throw new Error(
      `Field ${fieldId} prints a record, but the form around it was rendered without an event`
    )
  }

  return event
}

function resolveOptions(
  options: SelectOption[],
  form: FormValues,
  conditionalContext: FormConditionalContext
) {
  return options
    .filter((option) => {
      const showConditionals = (option.conditionals ?? []).filter(
        (c) => c.type === ConditionalType.SHOW
      )
      if (showConditionals.length === 0) {
        return true
      }
      return showConditionals.some((c) =>
        isConditionMet(c.conditional, form, conditionalContext)
      )
    })
    .map(({ conditionals, ...option }) => {
      const enableConditionals = (conditionals ?? []).filter(
        (c) => c.type === ConditionalType.ENABLE
      )
      if (enableConditionals.length === 0) {
        return option
      }
      const isEnabled = enableConditionals.some((c) =>
        isConditionMet(c.conditional, form, conditionalContext)
      )
      return { ...option, disabled: !isEnabled }
    })
}

export const GeneratedInputField = <T extends FieldConfig>(
  props: GeneratedInputFieldProps<T>
) => {
  const {
    fieldDefinition,
    eventConfig,
    name,
    conditionalContext,
    onFieldValueChange,
    onBatchFieldValueChange,
    onBlur,
    allKnownFields,
    ocrvsFullForm,
    annotates,
    siblingValues,
    disabled,
    attachmentPath,
    readonlyMode,
    searchMode
  } = props
  const form = formForConditionals(ocrvsFullForm, annotates, siblingValues)
  // The inner form of a field, e.g. a name or an address, reads the values around the field.
  const innerFormSiblingValues = { ...siblingValues, ...ocrvsFullForm }
  const intl = useIntl()
  const [input, meta] = useField<FieldValue>(name)
  const { touched: allTouched } = useFormikContext<EventState>()
  const error = disabled ? '' : meta.error
  // If label is hidden or default message is empty, we don't need to render label
  const label =
    fieldDefinition.hideLabel || !fieldDefinition.label.defaultMessage
      ? undefined
      : intl.formatMessage(fieldDefinition.label)

  const inputFieldProps = {
    id: name,
    // If label is hidden or default message is empty, we don't need to render label
    label,
    required:
      typeof fieldDefinition.required === 'boolean'
        ? fieldDefinition.required
        : !!fieldDefinition.required,
    disabled: readonlyMode,
    helperText: fieldDefinition.helperText
      ? intl.formatMessage(fieldDefinition.helperText)
      : undefined,
    error,
    touched: meta.touched
  }

  function handleBlur<E>(_: React.FocusEvent<E>) {
    onBlur(name)
  }

  /**
   * The date a location field resolves its options against. Fields that opt
   * in via `anchorToDateOfEvent` anchor to the event's date-of-event field
   * (read live off the form being filled in, falling back to the record's
   * creation date); all others keep resolving against today, unchanged.
   */
  function resolveLocationAnchor(configuration?: {
    anchorToDateOfEvent?: boolean
  }) {
    if (!configuration?.anchorToDateOfEvent) {
      return todayISO()
    }

    return liveAnchorDate({
      dateOfEvent: eventConfig?.dateOfEvent,
      form: mergeFormValues(form),
      createdAt: conditionalContext.eventDocument?.createdAt ?? todayISO()
    })
  }

  const inputProps = {
    disabled: disabled || readonlyMode,
    error: Boolean(error),
    id: name,
    name,
    onBlur: handleBlur,
    onChange: onFieldValueChange.bind(null, name),
    placeholder:
      fieldDefinition.placeholder &&
      intl.formatMessage(fieldDefinition.placeholder),
    touched: meta.touched
  }

  /**
   * Combines the field definition with the current value and input field props
   * USED FOR: rendering the correct input field based on the FieldConfig guards
   *
   * A null value marks a field explicitly cleared by the user (kept in the
   * form state so the value gets removed on submit). Input components only
   * handle missing values as undefined, so normalize before rendering.
   */
  const field = {
    inputFieldProps,
    config: fieldDefinition,
    value: input.value ?? undefined
  }
  if (isFieldGroupFieldType(field)) {
    const groupTouched =
      (get(allTouched, name) as IndexMap<FormState<boolean>> | undefined) ?? {}

    const anySubfieldTouched = flattenFormState(groupTouched).some(
      ([, nestedTouched]) => nestedTouched
    )

    const parentInputFieldProps = {
      ...field.inputFieldProps,
      touched: anySubfieldTouched,
      // only forward error if it is coming from the group custom validations
      error: typeof error === 'string' ? error : ''
    }

    /*
     * A group's subfields reference each other by their own ids — `partOf` on an
     * admin level, or the SHOW conditional on a street field waiting for a
     * district. e.g: `not(field('district').isUndefined())`.
     * Those ids do not exist in the outer form, where the whole group
     * sits under a single key, so the group's own values are laid over it to
     * give the subfields the scope they expect.
     */
    const groupValue: Record<string, FieldValue> = field.value ?? {}

    const groupScope = {
      ...ocrvsFullForm,
      ...groupValue
    }

    return (
      <InputField {...parentInputFieldProps}>
        {field.config.fields.map((subfield) => {
          if (
            !isFieldVisible(
              subfield,
              formForConditionals(groupScope, annotates, siblingValues),
              conditionalContext
            )
          ) {
            return null
          }
          const subfieldName = makeFormFieldIdFormikCompatible(subfield.id)
          const subfieldFullName = `${name}.${subfieldName}`
          return (
            <FormItem
              key={subfieldFullName}
              ignoreBottomMargin={subfield.type === FieldType.PAGE_HEADER}
            >
              <GeneratedInputField
                {...props}
                fieldDefinition={subfield}
                name={subfieldFullName}
                ocrvsFullForm={groupScope}
              />
            </FormItem>
          )
        })}
      </InputField>
    )
  }

  if (isNameFieldType(field)) {
    const validation = getValidatorsForField(
      makeFormikFieldIdOpenCRVSCompatible(field.config.id),
      field.config.validation || []
    )
    const groupTouched =
      (get(allTouched, name) as IndexMap<FormState<boolean>> | undefined) ?? {}

    const anySubfieldTouched = flattenFormState(groupTouched).some(
      ([, nestedTouched]) => nestedTouched
    )

    const nameInputFieldProps = {
      ...field.inputFieldProps,
      touched: anySubfieldTouched,
      // skip when nested errors are there
      error: field.config.configuration?.showParentFieldError
        ? field.inputFieldProps.error
        : undefined
    }

    return (
      // We are showing errors to underlying text input, so we need to ignore them here
      <InputField {...nameInputFieldProps}>
        <Name.Input
          annotates={annotates}
          conditionalContext={conditionalContext}
          configuration={field.config.configuration}
          disabled={disabled}
          eventConfig={eventConfig}
          id={fieldDefinition.id}
          name={name}
          siblingValues={innerFormSiblingValues}
          touched={groupTouched}
          validation={validation}
          value={field.value}
          onBlur={onBlur}
          onChange={(val) => onFieldValueChange(name, val)}
        />
      </InputField>
    )
  }

  if (isPhoneFieldType(field)) {
    return (
      <InputField {...field.inputFieldProps}>
        <Text.Input
          {...inputProps}
          isDisabled={inputProps.disabled}
          type="text"
          value={field.value}
        />
      </InputField>
    )
  }

  if (isIdFieldType(field)) {
    return (
      <InputField {...field.inputFieldProps}>
        <Text.Input
          {...inputProps}
          isDisabled={inputProps.disabled}
          type="text"
          value={field.value}
        />
      </InputField>
    )
  }

  if (isDateFieldType(field)) {
    return (
      <InputField {...field.inputFieldProps}>
        <DateField.Input {...inputProps} value={field.value} />
      </InputField>
    )
  }

  if (isAgeFieldType(field)) {
    return (
      <InputField
        {...inputFieldProps}
        postfix={
          field.config.configuration.postfix &&
          intl.formatMessage(field.config.configuration.postfix)
        }
        prefix={
          field.config.configuration.prefix &&
          intl.formatMessage(field.config.configuration.prefix)
        }
      >
        <AgeField.Input
          {...inputProps}
          asOfDateRef={field.config.configuration.asOfDate.$$field}
          value={field.value?.age}
        />
      </InputField>
    )
  }

  if (isTimeFieldType(field)) {
    return (
      <InputField {...inputFieldProps}>
        <TimeField.Input
          {...inputProps}
          use12HourFormat={field.config.configuration?.use12HourFormat}
          value={field.value}
        />
      </InputField>
    )
  }

  if (isDateRangeFieldType(field)) {
    const parsed = DateRangeFieldValue.validate(field.value)
      ? field.value
      : undefined
    return (
      <InputField {...field.inputFieldProps}>
        <DateRangeField.Input {...inputProps} value={parsed} />
      </InputField>
    )
  }

  if (isSelectDateRangeFieldType(field)) {
    return (
      <InputField {...field.inputFieldProps}>
        <SelectDateRangeField.Input
          {...inputProps}
          options={field.config.options}
          value={field.value}
        />
      </InputField>
    )
  }

  if (isPageHeaderFieldType(field)) {
    return (
      <PageHeader.Input>
        {intl.formatMessage(fieldDefinition.label)}
      </PageHeader.Input>
    )
  }

  if (isImageViewFieldType(field)) {
    return (
      <ImageView.Input
        configuration={field.config.configuration}
        value={field.value}
      />
    )
  }

  if (isParagraphFieldType(field)) {
    return (
      <Paragraph.Input
        configuration={field.config.configuration}
        message={intl.formatMessage(fieldDefinition.label)}
      />
    )
  }

  if (isHeadingFieldType(field)) {
    return (
      <Heading.Input
        configuration={field.config.configuration}
        message={intl.formatMessage(fieldDefinition.label)}
      />
    )
  }

  if (isTextFieldType(field)) {
    return (
      <InputField
        {...inputFieldProps}
        postfix={
          field.config.configuration?.postfix &&
          intl.formatMessage(field.config.configuration.postfix)
        }
        prefix={
          field.config.configuration?.prefix &&
          intl.formatMessage(field.config.configuration.prefix)
        }
      >
        <Text.Input
          {...inputProps}
          isDisabled={disabled}
          maxLength={field.config.configuration?.maxLength}
          type={field.config.configuration?.type ?? 'text'}
          value={field.value}
        />
      </InputField>
    )
  }

  if (isEmailFieldType(field)) {
    return (
      <InputField {...inputFieldProps}>
        <Text.Input
          {...inputProps}
          isDisabled={inputProps.disabled}
          maxLength={field.config.configuration?.maxLength}
          type="email"
          value={field.value}
        />
      </InputField>
    )
  }
  if (isNumberFieldType(field)) {
    return (
      <InputField
        {...inputFieldProps}
        postfix={
          field.config.configuration?.postfix &&
          intl.formatMessage(field.config.configuration.postfix)
        }
        prefix={
          field.config.configuration?.prefix &&
          intl.formatMessage(field.config.configuration.prefix)
        }
      >
        <Number.Input
          {...inputProps}
          integer={field.config.configuration?.integer}
          max={field.config.configuration?.max}
          min={field.config.configuration?.min}
          value={field.value}
        />
      </InputField>
    )
  }
  if (isNumberWithUnitFieldType(field)) {
    const resolvedOptions = resolveOptions(
      field.config.options,
      form,
      conditionalContext
    )
    return (
      <InputField {...inputFieldProps}>
        <NumberWithUnit.Input
          {...inputProps}
          configuration={field.config.configuration}
          options={resolvedOptions}
          value={field.value}
        />
      </InputField>
    )
  }

  if (isTextAreaFieldType(field)) {
    return (
      <InputField
        {...inputFieldProps}
        postfix={
          field.config.configuration?.postfix &&
          intl.formatMessage(field.config.configuration.postfix)
        }
        prefix={
          field.config.configuration?.prefix &&
          intl.formatMessage(field.config.configuration.prefix)
        }
      >
        <TextArea.Input
          {...inputProps}
          maxLength={field.config.configuration?.maxLength}
          value={field.value}
          onChange={(val) => onFieldValueChange(name, val)}
        />
      </InputField>
    )
  }

  if (isFileFieldType(field)) {
    const uploadedFileNameLabel = field.config.configuration.fileName
      ? intl.formatMessage(field.config.configuration.fileName)
      : intl.formatMessage(field.config.label)

    return (
      <InputField {...inputFieldProps}>
        <File.Input
          {...inputProps}
          acceptedFileTypes={field.config.configuration.acceptedFileTypes}
          disabled={disabled}
          error={inputFieldProps.error}
          filePath={requireAttachmentPath(attachmentPath, name)}
          label={uploadedFileNameLabel}
          maxFileSize={field.config.configuration.maxFileSize}
          maxImageSize={field.config.configuration.maxImageSize}
          value={field.value}
          width={field.config.configuration.style?.width}
        />
      </InputField>
    )
  }
  if (isBulletListFieldType(field)) {
    return (
      <InputField {...inputFieldProps}>
        <BulletList.Input {...field.config} />
      </InputField>
    )
  }
  if (isAddressFieldType(field)) {
    const groupTouched =
      (get(allTouched, name) as IndexMap<FormState<boolean>> | undefined) ?? {}
    return (
      // We are showing errors to underlying inputs, so we need to ignore them here
      <InputField {...omit(field.inputFieldProps, 'error')}>
        <Address.Input
          annotates={annotates}
          conditionalContext={conditionalContext}
          config={field.config}
          disabled={disabled}
          eventConfig={eventConfig}
          id={field.config.id}
          name={name}
          siblingValues={innerFormSiblingValues}
          touched={groupTouched}
          value={field.value}
          onBlur={onBlur}
          onChange={(val) => onFieldValueChange(name, val)}
        />
      </InputField>
    )
  }
  if (isSelectFieldType(field)) {
    const resolvedOptions = resolveOptions(
      field.config.options,
      form,
      conditionalContext
    )

    return (
      <InputField {...inputFieldProps}>
        <Select.Input
          {...inputProps}
          noOptionsMessage={field.config.noOptionsMessage}
          options={resolvedOptions}
          value={field.value}
        />
      </InputField>
    )
  }
  if (isCountryFieldType(field)) {
    const overrides = field.config.optionOverrides
    const resolvedCountryOptions = overrides
      ? resolveOptions(
          (countries as SelectOption[]).map((country) => {
            const override = overrides.find((o) => o.value === country.value)
            return override
              ? { ...country, conditionals: override.conditionals }
              : country
          }),
          form,
          conditionalContext
        )
      : undefined

    return (
      <InputField {...inputFieldProps}>
        <SelectCountry.Input
          {...inputProps}
          options={resolvedCountryOptions}
          value={field.value}
        />
      </InputField>
    )
  }
  if (isCheckboxFieldType(field)) {
    return (
      <Checkbox.Input
        {...field.config}
        disabled={disabled}
        value={field.value}
        onChange={(val) => onFieldValueChange(name, val)}
      />
    )
  }
  if (isRadioGroupFieldType(field)) {
    const resolvedOptions = resolveOptions(
      field.config.options,
      form,
      conditionalContext
    )
    return (
      <InputField {...inputFieldProps}>
        <RadioGroup.Input
          {...field.config}
          disabled={disabled}
          options={resolvedOptions}
          value={field.value}
          onChange={(val) => onFieldValueChange(name, val)}
        />
      </InputField>
    )
  }

  if (isSignatureFieldType(field)) {
    return (
      <InputField {...inputFieldProps}>
        <SignatureField.Input
          {...field.config}
          disabled={disabled}
          filePath={requireAttachmentPath(attachmentPath, name)}
          maxFileSize={field.config.configuration.maxFileSize}
          modalTitle={intl.formatMessage(field.config.signaturePromptLabel)}
          name={name}
          required={inputFieldProps.required}
          value={field.value}
          onChange={(val) => onFieldValueChange(name, val)}
        />
      </InputField>
    )
  }

  if (isAdministrativeAreaFieldType(field)) {
    const partOfRef = field.config.configuration.partOf

    const partOf =
      partOfRef && get(ocrvsFullForm, flattenFieldReference(partOfRef))

    return (
      <InputField {...inputFieldProps} htmlFor={name}>
        <AdministrativeArea.Input
          {...inputProps}
          anchor={resolveLocationAnchor(field.config.configuration)}
          configuration={field.config.configuration}
          eventType={eventConfig?.id}
          partOf={typeof partOf === 'string' ? partOf : null}
          searchMode={searchMode}
          value={field.value}
        />
      </InputField>
    )
  }

  if (isLocationFieldType(field)) {
    return (
      <InputField {...inputFieldProps}>
        <LocationSearch.Input
          {...field.config}
          anchor={resolveLocationAnchor(field.config.configuration)}
          disabled={disabled}
          eventType={eventConfig?.id}
          locationTypes={field.config.configuration?.locationTypes}
          searchMode={searchMode}
          value={field.value}
          onBlur={handleBlur}
          onChange={(val) => onFieldValueChange(name, val)}
        />
      </InputField>
    )
  }

  if (isOfficeFieldType(field)) {
    return (
      <InputField {...inputFieldProps}>
        <LocationSearch.Input
          {...field.config}
          anchor={todayISO()}
          disabled={disabled}
          eventType={eventConfig?.id}
          locationTypes={['CRVS_OFFICE']}
          value={field.value}
          onBlur={handleBlur}
          onChange={(val) => onFieldValueChange(name, val)}
        />
      </InputField>
    )
  }

  if (isFacilityFieldType(field)) {
    return (
      <InputField {...inputFieldProps}>
        <LocationSearch.Input
          {...field.config}
          anchor={todayISO()}
          disabled={disabled}
          eventType={eventConfig?.id}
          locationTypes={['CRVS_OFFICE']}
          value={field.value}
          onBlur={handleBlur}
          onChange={(val) => onFieldValueChange(name, val)}
        />
      </InputField>
    )
  }

  if (isDividerFieldType(field)) {
    return <Divider.Input />
  }

  if (isFileFieldWithOptionType(field)) {
    const resolvedOptions = resolveOptions(
      field.config.options,
      form,
      conditionalContext
    )
    return (
      <InputField {...inputFieldProps}>
        <FileWithOption.Input
          {...inputProps}
          acceptedFileTypes={field.config.configuration.acceptedFileTypes}
          error={inputFieldProps.error}
          filePath={requireAttachmentPath(attachmentPath, name)}
          maxFileSize={field.config.configuration.maxFileSize}
          maxImageSize={field.config.configuration.maxImageSize}
          options={resolvedOptions}
          value={field.value}
          onChange={(val) => onFieldValueChange(name, val)}
        />
      </InputField>
    )
  }

  if (isDataFieldType(field)) {
    return (
      <Data.Input
        {...field.config}
        allKnownFields={allKnownFields}
        conditionalContext={conditionalContext}
        formData={mergeFormValues(form)}
        onChange={(val) => onFieldValueChange(name, val)}
      />
    )
  }

  if (isPrintButtonFieldType(field)) {
    return (
      <AlphaPrintButton.Input
        buttonLabel={field.config.configuration.buttonLabel}
        disabled={disabled}
        event={requireEvent(conditionalContext.eventDocument, name)}
        id={name}
        template={field.config.configuration.template}
        onChange={(val) => onFieldValueChange(name, val)}
      />
    )
  }

  if (isButtonFieldType(field)) {
    return (
      // Button can be always 'touched' to show errors.
      // Button doesn't have a similar `onBlur -> FocusEvent -> touched -> errors` flow as other InputFields
      <InputField {...inputFieldProps} touched={true}>
        <Button.Input
          configuration={field.config.configuration}
          disabled={inputProps.disabled}
          id={field.config.id}
          value={field.value}
          onChange={(clicks) => onFieldValueChange(name, clicks)}
        />
      </InputField>
    )
  }

  if (isHttpFieldType(field)) {
    return (
      <Http.Input
        key={name}
        configuration={parseFieldReferencesInConfiguration(
          field.config.configuration,
          ocrvsFullForm
        )}
        form={ocrvsFullForm}
        trigger={
          field.config.configuration.trigger
            ? {
                mode: 'onChange',
                value: ocrvsFullForm[field.config.configuration.trigger.$$field]
              }
            : { mode: 'onMount' }
        }
        onChange={(val) => onFieldValueChange(name, val)}
      />
    )
  }

  if (isAutocompleteFieldType(field)) {
    return (
      <InputField {...inputFieldProps}>
        <Autocomplete.Input
          {...field.config}
          key={fieldDefinition.id}
          value={field.value}
          onChange={(val) => onFieldValueChange(fieldDefinition.id, val)}
        />
      </InputField>
    )
  }

  if (isSearchFieldType(field)) {
    const {
      label: inputLabel,
      helperText,
      ...restInputFieldProps
    } = inputFieldProps

    return (
      <InputField {...restInputFieldProps}>
        <Search.Input
          key={name}
          configuration={field.config.configuration}
          disabled={inputProps.disabled}
          form={ocrvsFullForm}
          helperText={fieldDefinition.helperText}
          label={inputLabel}
          placeholder={inputProps.placeholder}
          value={field.value}
          onChange={(val) => onFieldValueChange(name, val)}
        />
      </InputField>
    )
  }

  if (isLinkButtonFieldType(field)) {
    return (
      <LinkButton.Input
        configuration={field.config.configuration}
        disabled={inputProps.disabled}
        id={field.config.id}
      />
    )
  }

  if (isVerificationStatusType(field)) {
    return (
      <VerificationStatus.Input
        configuration={field.config.configuration}
        id={field.config.id}
        label={inputFieldProps.label}
        required={inputFieldProps.required}
        value={field.value}
        onReset={() => {
          if (Array.isArray(fieldDefinition.parent)) {
            // Revoke clears a parent only if it is also in `value`,
            // so that it does not clear a parent such as the informant type
            // TODO: Rework how Revoke uses `value` and `parent`. https://github.com/opencrvs/opencrvs-core/issues/14767
            const valueFields = [fieldDefinition.value ?? []].flat()
            const inValue = ({ $$field }: { $$field: string }) =>
              valueFields.length === 0 ||
              valueFields.some((valueField) => valueField.$$field === $$field)
            onBatchFieldValueChange([
              ...fieldDefinition.parent.filter(inValue).map((parentField) => ({
                name: makeFormFieldIdFormikCompatible(parentField.$$field),
                value: undefined
              })),
              { name, value: null }
            ])
          } else if (fieldDefinition.parent) {
            onBatchFieldValueChange([
              {
                name: makeFormFieldIdFormikCompatible(
                  fieldDefinition.parent.$$field
                ),
                value: undefined
              },
              { name, value: null }
            ])
          }
        }}
      />
    )
  }

  if (isQueryParamReaderFieldType(field)) {
    return (
      <QueryParamReader.Input
        configuration={field.config.configuration}
        onChange={(val) => onFieldValueChange(name, val)}
      />
    )
  }

  if (isIdReaderFieldType(field)) {
    return (
      <InputField variant="highlighted" {...inputFieldProps}>
        <IdReader.Input
          annotates={annotates}
          conditionalContext={conditionalContext}
          id={field.config.id}
          methods={field.config.methods}
          siblingValues={innerFormSiblingValues}
          onChange={(val) => onFieldValueChange(name, val)}
        />
      </InputField>
    )
  }

  if (isQrReaderFieldType(field)) {
    return (
      <QrReader.Input
        configuration={field.config.configuration}
        onChange={(val) => onFieldValueChange(name, val)}
      />
    )
  }

  if (isLoaderFieldType(field)) {
    return (
      <InputField {...inputFieldProps} variant={field.config.variant}>
        <Loader.Input
          configuration={field.config.configuration}
          id={field.config.id}
        />
      </InputField>
    )
  }

  if (isCustomFieldType(field)) {
    return (
      <InputField {...inputFieldProps}>
        <Custom.Input
          {...field.config}
          configuration={field.config.configuration}
          disabled={disabled}
          id={field.config.id}
          value={field.value}
          onBlur={handleBlur}
          onChange={(val) => onFieldValueChange(fieldDefinition.id, val)}
        />
      </InputField>
    )
  }

  if (isHiddenFieldType(field)) {
    return (
      <Hidden.Input {...inputProps} value={field.value as string | undefined} />
    )
  }

  if (isUserRoleFieldType(field)) {
    return (
      <InputField {...inputFieldProps}>
        <UserRole.Input {...inputProps} value={field.value} />
      </InputField>
    )
  }

  throw new Error(`Unsupported field ${JSON.stringify(fieldDefinition)}`)
}

GeneratedInputField.displayName = 'MemoizedGeneratedInputField'
