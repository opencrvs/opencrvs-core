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

export const derivedVariables = [
  {
    name: 'ACTIVATE_USERS',
    valueLabel: 'ACTIVATE_USERS',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'COUNTRY_CONFIG_HOST',
    valueLabel: 'COUNTRY_CONFIG_HOST',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'GATEWAY_HOST',
    valueLabel: 'GATEWAY_HOST',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'CONTENT_SECURITY_POLICY_WILDCARD',
    valueLabel: 'CONTENT_SECURITY_POLICY_WILDCARD',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'CLIENT_APP_URL',
    valueLabel: 'CLIENT_APP_URL',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'LOGIN_URL',
    valueLabel: 'LOGIN_URL',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'ELASTICSEARCH_SUPERUSER_PASSWORD',
    valueLabel: 'ELASTICSEARCH_SUPERUSER_PASSWORD',
    valueType: 'SECRET',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'KIBANA_SYSTEM_PASSWORD',
    valueLabel: 'KIBANA_SYSTEM_PASSWORD',
    valueType: 'SECRET',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'S3_ADMIN_ACCESS_KEY',
    valueLabel: 'S3_ADMIN_ACCESS_KEY',
    legacyValueLabel: 'MINIO_ROOT_USER',
    valueType: 'SECRET',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'S3_ADMIN_SECRET_KEY',
    valueLabel: 'S3_ADMIN_SECRET_KEY',
    legacyValueLabel: 'MINIO_ROOT_PASSWORD',
    valueType: 'SECRET',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'POSTGRES_USER',
    valueLabel: 'POSTGRES_USER',
    valueType: 'SECRET',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'POSTGRES_PASSWORD',
    valueLabel: 'POSTGRES_PASSWORD',
    valueType: 'SECRET',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'COUNTRYCONFIG_INTEGRATION_CLIENT_ID',
    valueLabel: 'COUNTRYCONFIG_INTEGRATION_CLIENT_ID',
    valueType: 'SECRET',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'COUNTRYCONFIG_INTEGRATION_CLIENT_SECRET',
    valueLabel: 'COUNTRYCONFIG_INTEGRATION_CLIENT_SECRET',
    valueType: 'SECRET',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'SUPER_USER_PASSWORD',
    valueLabel: 'SUPER_USER_PASSWORD',
    valueType: 'SECRET',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'ENCRYPTION_KEY',
    valueLabel: 'ENCRYPTION_KEY',
    valueType: 'SECRET',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'GH_ENCRYPTION_PASSWORD',
    valueLabel: 'GH_ENCRYPTION_PASSWORD',
    valueType: 'SECRET',
    type: 'disabled',
    scope: 'REPOSITORY'
  },
  {
    name: 'BACKUP_ENCRYPTION_PASSPHRASE',
    valueLabel: 'BACKUP_ENCRYPTION_PASSPHRASE',
    valueType: 'SECRET',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'BACKUP_HOST_PRIVATE_KEY',
    valueLabel: 'BACKUP_HOST_PRIVATE_KEY',
    valueType: 'SECRET',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'BACKUP_HOST_PUBLIC_KEY',
    valueLabel: 'BACKUP_HOST_PUBLIC_KEY',
    valueType: 'SECRET',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'RESTORE_ENVIRONMENT_NAME',
    valueLabel: 'RESTORE_ENVIRONMENT_NAME',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'RESTORE_ENVIRONMENT_MODE',
    valueLabel: 'RESTORE_ENVIRONMENT_MODE',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'RESTORE_HOST',
    valueLabel: 'RESTORE_HOST',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'NOTIFICATION_TRANSPORT',
    valueLabel: 'NOTIFICATION_TRANSPORT',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'TWO_FA_ENABLED',
    valueLabel: 'TWO_FA_ENABLED',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'MONITORING_ENABLED',
    valueLabel: 'MONITORING_ENABLED',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'RUSTFS_HOST_DATA_PATH',
    valueLabel: 'RUSTFS_HOST_DATA_PATH',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'E2E_ENABLED',
    valueLabel: 'E2E_ENABLED',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  },
  {
    name: 'INTEGRATION_NAMES',
    valueLabel: 'INTEGRATION_NAMES',
    valueType: 'VARIABLE',
    type: 'disabled',
    scope: 'ENVIRONMENT'
  }
] as const
