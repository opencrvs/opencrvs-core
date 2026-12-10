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

import { randomUUID } from 'crypto'
import { Octokit } from '@octokit/core'
import kleur from 'kleur'
import prompts, { PromptObject } from 'prompts'

async function confirm(options: any): Promise<boolean> {
  const inquirer = await import('@inquirer/prompts')
  return inquirer.confirm(options)
}

async function select<Value = string>(options: any): Promise<Value> {
  const inquirer = await import('@inquirer/prompts')
  return inquirer.select(options)
}

async function input(options: any): Promise<string> {
  const inquirer = await import('@inquirer/prompts')
  return inquirer.input(options)
}

import {
  Secret,
  Variable,
  createEnvironment,
  createEnvironmentSecret,
  createRepositorySecret,
  createRepositoryVariable,
  createEnvironmentVariable,
  getRepositoryId,
  listEnvironmentSecrets,
  listEnvironmentVariables,
  listRepositorySecrets,
  listRepositoryVariables,
  updateEnvironmentVariable,
  updateRepositoryVariable,
  getRepositoryEnvironments
} from './github'

import { derivedVariables } from './derived-variables'
import {
  generateLongPassword,
  findExistingValue,
  getInfrastructureTag
} from './utils'
import {
  generateIntegrationSecret,
  getIntegrationSecretNames,
  parseIntegrationNames
} from './integrations'

import { error, log, warn, separator } from './logger'
import { generateInventory, copyChartsValues } from './templates'
import { generateSSHKeyPair } from './ssh-keygen'
import { updateWorkflowEnvironments } from './update-workflows'
import {
  registryQuestions,
  githubQuestions,
  githubTokenQuestion,
  githubOtherQuestions,
  githubApprovalRequiredQuestion,
  githubApproversQuestion,
  infrastructureQuestions,
  staticSSLCertQuestions,
  countryQuestions,
  databaseAndMonitoringQuestions,
  diskQuestions,
  sentryQuestions,
  emailQuestions,
  metabaseAdminQuestions,
  backupQuestions,
  e2eQuestions
} from './questions'

import {
  Question,
  QuestionDescriptor,
  SecretAnswer,
  VariableAnswer,
  Answer,
  Answers,
  AnswerWithNullValue
} from './custom-types'

import { askQuestionWithEditor } from './editor-questions'
import { selectWithCustom, getIndexFromChoices } from './questions-helper'
import { validateRegistryCredentials } from './registry'
import { manageUsers } from './manage-users'
import { getEnvironmentInventoryPath } from './paths'

function questionToPrompt<T extends string>({
  valueType,

  valueLabel,

  legacyValueLabel,

  scope,
  ...promptOptions
}: Question<T>): PromptObject<T> {
  return promptOptions
}

const ALL_QUESTIONS: Array<QuestionDescriptor<any>> = []
const ALL_ANSWERS: Array<Record<string, string>> = []

function getAnswers(existingValues: (Secret | Variable)[]): Answers {
  return ALL_ANSWERS.flatMap((answerObject) => {
    const questionsThatAreSecretsOrVariables = Object.entries(
      answerObject
    ).filter(([key, value]) => {
      if (value === '') {
        return false
      }
      const existingQuestion = ALL_QUESTIONS.find(
        (question) => question.name === key
      )
      const valueType = existingQuestion?.valueType
      return valueType === 'VARIABLE' || valueType === 'SECRET'
    })

    return questionsThatAreSecretsOrVariables.map(([key, value]) => {
      const existingQuestion = ALL_QUESTIONS.find(
        (question) => question.name === key
      )
      if (
        !existingQuestion?.valueLabel ||
        (existingQuestion.valueType !== 'SECRET' &&
          existingQuestion.valueType !== 'VARIABLE')
      ) {
        throw new Error(`No secret or variable question found for ${key}`)
      }

      const { valueLabel, valueType, scope } = existingQuestion

      if (valueType === 'SECRET') {
        const existingSecret = findExistingValue(
          valueLabel,
          'SECRET',
          scope,
          existingValues
        )
        return {
          type: valueType,
          name: valueLabel,
          value: value.toString(),
          didExist: existingSecret,
          scope
        }
      }
      const existingVariable = findExistingValue(
        valueLabel,
        valueType,
        scope,
        existingValues
      )
      return {
        type: valueType,
        name: valueLabel,
        didExist: findExistingValue(
          valueLabel,
          valueType,
          scope,
          existingValues
        ),
        value: value.toString() || existingVariable?.value || '',
        scope
      }
    })
  })
}

// The value of a variable that exists, as the initial value of its question.
// A select question takes the index of the choice.
function getInitialValue(
  question: QuestionDescriptor<any>,
  variable: Variable
): string | number {
  if (question.type === 'select' && Array.isArray(question.choices)) {
    return getIndexFromChoices(question.choices, variable.value)
  }
  return variable.value
}

async function promptAndStoreAnswer(
  questions: Array<QuestionDescriptor<any>>,
  existingValues: Array<Secret | Variable>
) {
  log('')
  const processedQuestions = questions.flatMap((question) => {
    const questionWithVariableLabel = {
      ...question,
      message: `${kleur.cyan(question.valueLabel || '')}: ${question.message}`
    }
    if (!questionWithVariableLabel.valueLabel) {
      return questionWithVariableLabel
    }

    if (questionWithVariableLabel.valueType === 'VARIABLE') {
      const existingVariable = findExistingValue(
        questionWithVariableLabel.valueLabel,
        'VARIABLE',
        questionWithVariableLabel.scope,
        existingValues
      )
      // Unlike a secret, the value of a variable can be read, so one that only exists
      // under its previous name is the default of the question
      const legacyVariable =
        !existingVariable && questionWithVariableLabel.legacyValueLabel
          ? findExistingValue(
              questionWithVariableLabel.legacyValueLabel,
              'VARIABLE',
              questionWithVariableLabel.scope,
              existingValues
            )
          : undefined

      if (legacyVariable) {
        return {
          ...questionWithVariableLabel,
          message: `${questionWithVariableLabel.message} ${kleur.gray(
            `(default taken from ${legacyVariable.name}, the previous name of this variable)`
          )}`,
          initial: getInitialValue(questionWithVariableLabel, legacyVariable)
        }
      }

      if (existingVariable) {
        return [
          {
            name: 'overWrite' + questionWithVariableLabel.name,
            type: 'confirm' as const,
            scope: questionWithVariableLabel.scope,
            message: `${kleur.yellow(
              `Variable ${kleur.cyan(
                existingVariable.name
              )} already exists in Github. Do you want to update it?`
            )}`
          },
          {
            ...questionWithVariableLabel,
            type: ((prev: boolean) =>
              prev ? questionWithVariableLabel.type : null) as any,
            initial: getInitialValue(
              questionWithVariableLabel,
              existingVariable
            )
          }
        ]
      }
    }

    if (questionWithVariableLabel.valueType === 'SECRET') {
      const existingSecret = findExistingValue(
        questionWithVariableLabel.valueLabel,
        'SECRET',
        questionWithVariableLabel.scope,
        existingValues
      )
      // The value of a secret that only exists under its previous name can't be read, so
      // it is left to the secrets migration workflow, unless a new value is entered here
      const legacySecret =
        !existingSecret && questionWithVariableLabel.legacyValueLabel
          ? findExistingValue(
              questionWithVariableLabel.legacyValueLabel,
              'SECRET',
              questionWithVariableLabel.scope,
              existingValues
            )
          : undefined

      if (legacySecret) {
        return [
          {
            name: 'overWrite' + questionWithVariableLabel.name,
            type: 'confirm' as const,
            scope: questionWithVariableLabel.scope,
            message: `${kleur.yellow(
              `${
                legacySecret.scope === 'REPOSITORY'
                  ? 'Repository secret'
                  : 'Secret'
              } ${kleur.cyan(
                legacySecret.name
              )} already exists in Github under the previous name of ${kleur.cyan(
                questionWithVariableLabel.valueLabel
              )}. The secrets migration workflow copies it. Do you want to enter a new value instead?`
            )}`
          },
          {
            ...questionWithVariableLabel,
            type: ((prev: boolean) =>
              prev ? questionWithVariableLabel.type : null) as any
          }
        ]
      }

      if (existingSecret) {
        return [
          {
            name: 'overWrite' + questionWithVariableLabel.name,
            type: 'confirm' as const,
            scope: questionWithVariableLabel.scope,
            message: `${kleur.yellow(
              `${
                existingSecret.scope === 'REPOSITORY'
                  ? 'Repository secret'
                  : 'Secret'
              } ${kleur.cyan(
                existingSecret.name
              )} already exists in Github. Do you want to update it?`
            )}`
          },
          {
            ...questionWithVariableLabel,
            type: ((prev: boolean) =>
              prev ? questionWithVariableLabel.type : null) as any
          }
        ]
      }
    }
    return questionWithVariableLabel
  })

  const promptQuestions = processedQuestions.map(questionToPrompt)

  const result = await prompts(promptQuestions, {
    onCancel: () => {
      process.exit(1)
    }
  })

  ALL_ANSWERS.push(result)

  const existingValuesForQuestions = questions
    // Only variables can have previous values we can use
    .filter((question) => question.valueType === 'VARIABLE')
    .map((question) => [
      question.name,
      findExistingValue(
        question.valueLabel!,
        'VARIABLE',
        question.scope,
        existingValues
      )?.value
    ])

  return { ...Object.fromEntries(existingValuesForQuestions), ...result }
}

/**
 * The value of a secret or variable that is generated rather than asked for, or
 * null when it exists. One that only exists under its previous name counts as
 * existing: the secrets migration workflow copies it, and a generated value
 * would replace the credential that is in use.
 */
function defineIfMissing(
  existingValues: Array<Secret | Variable>,
  name: string,
  type: 'SECRET' | 'VARIABLE',
  scope: 'REPOSITORY' | 'ENVIRONMENT',
  newValue: string
) {
  if (findExistingValue(name, type, scope, existingValues)) {
    return null
  }

  const legacyName = ALL_QUESTIONS.find(
    (question) =>
      question.valueLabel === name &&
      question.valueType === type &&
      question.scope === scope
  )?.legacyValueLabel
  if (
    legacyName &&
    findExistingValue(legacyName, type, scope, existingValues)
  ) {
    log(
      kleur.bold().green('✔'),
      kleur
        .bold()
        .yellow(
          `${legacyName} exists, the secrets migration workflow copies it to ${name}`
        )
    )
    return null
  }

  return process.env[name] || newValue
}

async function promptAndValidateRegistry(
  existingValues: Array<Secret | Variable>
) {
  const answers = await promptAndStoreAnswer(registryQuestions, existingValues)
  const result = await validateRegistryCredentials(
    answers.registryHost,
    answers.registryOrganisation,
    answers.registryRepository,
    answers.registryUsername,
    answers.registryToken
  )
  if (result.status === 'valid' || result.status === 'skipped') {
    return
  }

  error(`\n${result.status}: ${result.reason || 'Generic error'}\n`)
  const continueNotValidated = await confirm({
    message:
      'Container registry credentials are not validated. Continue anyway?',
    default: false
  })
  if (!continueNotValidated) {
    process.exit(1)
  }
}

ALL_QUESTIONS.push(
  ...githubTokenQuestion,
  ...githubOtherQuestions,
  ...registryQuestions,
  ...diskQuestions,
  ...infrastructureQuestions,
  ...backupQuestions,
  ...countryQuestions,
  ...databaseAndMonitoringQuestions,
  ...emailQuestions,
  ...sentryQuestions,
  ...derivedVariables,
  ...metabaseAdminQuestions,
  ...e2eQuestions
)
export async function runSetupEnvironment() {
  log('\n', kleur.bold().underline('Github'), '\n')
  const { githubOrganisation, githubRepository } = await prompts(
    githubQuestions.map(questionToPrompt),
    {
      onCancel: () => {
        process.exit(1)
      }
    }
  )

  const { githubToken } = await promptAndStoreAnswer(githubTokenQuestion, [])

  const octokit = new Octokit({
    auth: githubToken
  })
  log(kleur.green('\nSuccessfully logged in to Github\n'))
  const existingEnvironments = await getRepositoryEnvironments(
    octokit,
    githubOrganisation,
    githubRepository
  )

  const defaultChoices = [
    { name: 'Development', value: 'development' },
    { name: 'Quality assurance (no PII data)', value: 'qa' },
    {
      name: 'Staging (hosts PII data, no backups)',
      value: 'staging'
    },
    {
      name: 'Production (hosts PII data, requires frequent backups)',
      value: 'production'
    }
  ]
  // Add only environments that are not already present
  const choices = [
    ...defaultChoices,
    ...existingEnvironments
      .filter((env) => !defaultChoices.some((choice) => choice.value === env))
      .map((env) => ({
        name: env,
        value: env
      }))
  ]
  const environment = await selectWithCustom({
    message: 'Choose a name and purpose for the environment?',
    choices: choices
  })
  let environment_type = 'non-production'
  if (['development', 'qa'].includes(environment)) {
    environment_type = 'non-production'
  } else if (['staging', 'production'].includes(environment)) {
    environment_type = 'production'
  } else {
    environment_type = await select({
      message: 'Purpose for the environment?',
      choices: [
        {
          name: 'Development/Quality assurance/Testing (no PII data)',
          value: 'non-production'
        },
        {
          name: 'Staging/Production (hosts PII data, requires frequent backups)',
          value: 'production'
        }
      ]
    })
  }

  const environment_exists = existingEnvironments
    .map((e) => e.trim())
    .includes(environment)
  if (!environment) {
    process.exit(1)
  }

  await createEnvironment(
    octokit,
    environment,
    githubOrganisation,
    githubRepository
  )

  const repositoryId = await getRepositoryId(
    octokit,
    githubOrganisation,
    githubRepository
  )

  const existingRepositorySecrets = await listRepositorySecrets(
    octokit,
    githubOrganisation,
    githubRepository
  )
  const existingRepositoryVariables = await listRepositoryVariables(
    octokit,
    githubOrganisation,
    githubRepository
  )
  const existingEnvironmentVariables = await listEnvironmentVariables(
    octokit,
    repositoryId,
    environment
  )

  const existingEnvironmentSecrets = await listEnvironmentSecrets(
    octokit,
    githubOrganisation,
    repositoryId,
    environment
  )

  const existingValues = [
    ...existingEnvironmentVariables,
    ...existingRepositoryVariables,
    ...existingRepositorySecrets,
    ...existingEnvironmentSecrets
  ]

  log('\n', kleur.bold().underline('Two-factor authentication (2FA)'))

  const existingTwoFaEnabled = findExistingValue(
    'TWO_FA_ENABLED',
    'VARIABLE',
    'ENVIRONMENT',
    existingValues
  )

  const twoFaDefault = process.env.TWO_FA_ENABLED || existingTwoFaEnabled?.value
  const two_fa_enabled = await confirm({
    message:
      'Enable two-factor authentication (2FA)? This should be enabled for any environment that hosts PII data.',
    default: twoFaDefault
      ? twoFaDefault === 'true'
      : environment_type === 'production'
  })

  if (!two_fa_enabled && environment_type === 'production') {
    warn(
      '2FA is disabled on a production-like environment. Logins will accept the fixed test code 000000, exposing real citizen data. Only do this if you know what you are doing.'
    )
  }

  log('\n', kleur.bold().underline('End-to-end (E2E) tests'))

  const existingE2EEnabled = findExistingValue(
    'E2E_ENABLED',
    'VARIABLE',
    'ENVIRONMENT',
    existingValues
  )
  // E2E tests create records, so they are never offered on environments that host PII data
  const e2e_enabled =
    environment_type !== 'production' &&
    (await confirm({
      message:
        'Would you like to configure e2e tests for this environment? Tests run after every deployment and create test records.',
      default: process.env.E2E_ENABLED
        ? process.env.E2E_ENABLED === 'true'
        : existingE2EEnabled?.value === 'true'
    }))

  if (environment_type === 'production') {
    log(
      kleur.bold().green('✔'),
      kleur
        .bold()
        .grey(
          existingE2EEnabled?.value === 'true'
            ? 'Environment hosts PII data, E2E_ENABLED will be set to false'
            : 'Environment hosts PII data, skipping e2e tests configuration'
        )
    )
  }

  if (e2e_enabled) {
    if (two_fa_enabled) {
      warn(
        'E2E tests usually sign in with the fixed 2FA code 000000, which is only accepted when 2FA is disabled.'
      )
    }
    await promptAndStoreAnswer(e2eQuestions, existingValues)
  }

  if (
    existingEnvironmentVariables.length > 0 ||
    existingEnvironmentSecrets.length > 0
  ) {
    log(
      '\nEnvironment with the name',
      environment,
      'already exists in Github.',
      '\nFound',
      existingEnvironmentVariables.length,
      'existing variables and',
      existingEnvironmentSecrets.length,
      'secrets'
    )
  }
  if (environment_type === 'production') {
    log(
      '\n',
      kleur
        .yellow()
        .bold(
          'WARNING! You are setting up a production environment.\n Make sure you have read the deployment guide carefully before proceeding.\n'
        )
    )
  }

  log('\n', kleur.bold().underline('Workflow approvals'))
  // The workflows require approval unless APPROVAL_REQUIRED is 'false'
  const { approvalRequired } = await promptAndStoreAnswer(
    [
      {
        ...githubApprovalRequiredQuestion,
        initial: getIndexFromChoices(
          githubApprovalRequiredQuestion.choices,
          process.env.APPROVAL_REQUIRED ||
            (environment_type === 'production' ? 'true' : 'false')
        )
      }
    ],
    existingValues
  )
  if (approvalRequired !== 'false') {
    await promptAndStoreAnswer([githubApproversQuestion], existingValues)
  }

  log('\n', kleur.bold().underline('Container registry'))
  await promptAndValidateRegistry(existingValues)

  log('\n', kleur.bold().underline('Kubernetes & Runtime'))

  const infrastructure = await promptAndStoreAnswer(
    infrastructureQuestions,
    existingValues
  )
  const kubeWorkerNodes = infrastructure.kubeWorkerNodes
    ? infrastructure.kubeWorkerNodes.split(',').map((ip: string) => ip.trim())
    : []

  log('\n', kleur.bold().underline('SSH Users'), '\n')
  const users = await manageUsers(getEnvironmentInventoryPath(environment))

  log('\n', kleur.bold().underline('Traefik SSL Certificate'), '\n')
  const sslCertExists = findExistingValue(
    'SSL_CRT',
    'SECRET',
    'ENVIRONMENT',
    existingValues
  )

  let ssl_answers: AnswerWithNullValue[] = []
  const traefikConfOption = (
    await prompts([
      {
        name: 'traefikConfOption',
        type: 'select' as const,
        message: 'Choose option to configure Traefik SSL Certificate',
        choices: [
          { title: "Let's Encrypt certificate", value: 'lets_encrypt' },
          { title: 'Static SSL certificate', value: 'static_ssl' },
          { title: 'Custom configuration', value: 'custom' }
        ],
        initial: sslCertExists ? 1 : 0
      }
    ])
  ).traefikConfOption
  if (traefikConfOption === 'static_ssl') {
    ssl_answers = await askQuestionWithEditor(
      staticSSLCertQuestions,
      existingEnvironmentSecrets
    )
  }

  log('\n', kleur.bold().underline('Storage'), '\n')

  let enableEncryption = false
  const encryption_key_defined = findExistingValue(
    'ENCRYPTION_KEY',
    'SECRET',
    'ENVIRONMENT',
    existingValues
  )
  if (!encryption_key_defined && !environment_exists) {
    const answers_enable_encryption = await prompts(
      [
        {
          name: 'enableEncryption',
          type: 'confirm' as const,
          message: 'Do you want to enable disk encryption?',
          scope: 'ENVIRONMENT' as const,
          initial: Boolean(process.env.ENABLE_ENCRYPTION)
        }
      ].map(questionToPrompt)
    )
    enableEncryption = answers_enable_encryption.enableEncryption
  }
  if (enableEncryption && !encryption_key_defined && !environment_exists) {
    log(
      kleur.bold().green('✔'),
      kleur.bold().yellow(' Disk encryption is enabled')
    )
    await promptAndStoreAnswer(diskQuestions, existingValues)
  } else {
    if (!enableEncryption && !encryption_key_defined && environment_exists) {
      log(
        kleur.bold().green('✔'),
        kleur
          .bold()
          .grey(
            `Environment ${environment} is already configured, skipping disk encryption question`
          )
      )
    }
    const DISK_SPACE = findExistingValue(
      'DISK_SPACE',
      'VARIABLE',
      'ENVIRONMENT',
      existingValues
    )
    if (!DISK_SPACE) {
      log(
        kleur.bold().green('✔'),
        kleur.bold().grey('All available disk space at /data will be used')
      )
    } else {
      log(
        kleur.bold().green('✔'),
        kleur
          .bold()
          .yellow('Variable DISK_SPACE is read-only, allocated space:'),
        DISK_SPACE?.value
      )
    }
  }

  // Where RustFS keeps its data. A new environment starts on RustFS in
  // /data/rustfs. An environment that already exists ran MinIO, so RustFS takes over
  // /data/minio in place. The directory is not renamed, because the running MinIO
  // would lose it before the deployment replaces it. The value is decided once and
  // read back on the next run, otherwise an environment created on RustFS would
  // look like an existing one from then on.
  const existingRustfsHostDataPath = findExistingValue(
    'RUSTFS_HOST_DATA_PATH',
    'VARIABLE',
    'ENVIRONMENT',
    existingValues
  )
  const rustfs_host_data_path =
    existingRustfsHostDataPath?.value ||
    (environment_exists ? '/data/minio' : '/data/rustfs')
  // The PVC that RustFS uses follows the same decision. The name `minio` makes RustFS
  // take over the PVC of MinIO, so it does not depend on the storage type.
  const rustfs_pvc_name = rustfs_host_data_path.endsWith('/minio')
    ? 'minio'
    : 'rustfs'

  // Backup and restore configuration
  let backupHost =
    findExistingValue('BACKUP_HOST', 'VARIABLE', 'ENVIRONMENT', existingValues)
      ?.value || ''
  let backupType = ''

  let restoreEnvironmentName = findExistingValue(
    'RESTORE_ENVIRONMENT_NAME',
    'VARIABLE',
    'ENVIRONMENT',
    existingValues
  )?.value
  let restoreHost =
    findExistingValue('RESTORE_HOST', 'VARIABLE', 'ENVIRONMENT', existingValues)
      ?.value || ''
  let restoreType =
    findExistingValue(
      'RESTORE_ENVIRONMENT_MODE',
      'VARIABLE',
      'ENVIRONMENT',
      existingValues
    )?.value ||
    process.env.RESTORE_ENVIRONMENT_MODE ||
    'dump'

  log('\n', kleur.bold().underline('Backup'))
  let configureBackup = backupHost ? true : false
  // Ask question only if backup and restore are not configured
  if (!configureBackup && !restoreEnvironmentName) {
    configureBackup = await confirm({
      message: 'Do you want to configure backup?',
      default: Boolean(process.env.CONFIGURE_BACKUP)
    })
  }

  let backupHostPrivateKey = ''
  let backupHostPublicKey = ''
  if (configureBackup) {
    const backupAnswers = await promptAndStoreAnswer(
      backupQuestions,
      existingValues
    )
    const backupHostPrivateKeyExists = findExistingValue(
      'BACKUP_HOST_PRIVATE_KEY',
      'SECRET',
      'ENVIRONMENT',
      existingValues
    )
    backupType = backupAnswers.backupType
    backupHost = backupAnswers.backupHost || backupHost
    if (!backupHostPrivateKeyExists) {
      const { publicKey, privateKey } = generateSSHKeyPair()
      backupHostPublicKey = publicKey
      backupHostPrivateKey = privateKey
      log(
        kleur.bold().green('✔'),
        kleur
          .bold()
          .yellow(`Generated new SSH key pair for backup host: ${backupHost}`)
      )
    }
  } else {
    log(kleur.bold().green('✔'), kleur.bold().yellow('Backup is disabled'))
  }

  log('\n', kleur.bold().underline('Restore'))
  let configureRestore = restoreEnvironmentName ? true : false
  if (!restoreEnvironmentName && !configureBackup) {
    configureRestore = await confirm({
      message: 'Do you want to configure restore?',
      default: Boolean(process.env.CONFIGURE_RESTORE)
    })
  }
  if (configureRestore) {
    const env_list_filtered = existingEnvironments.filter(
      (env) => env !== environment
    )
    restoreEnvironmentName = await selectWithCustom({
      message: 'What is the name of your environment to restore?',
      choices: env_list_filtered.map((env) => ({
        name: env,
        value: env
      })),
      initial: restoreEnvironmentName
    })
    restoreType = await select({
      message: `Select ${kleur.yellow().bold(restoreEnvironmentName)} environment backup mode`,
      default: restoreType,
      choices: [
        {
          name: 'Full dump (daily full database backup)',
          value: 'dump'
        },
        {
          name: 'Differential (weekly full, daily diff backup)',
          value: 'differential'
        }
      ]
    })
    restoreHost = await input({
      message: 'What is the host/IP address of the restore backup server?',
      default: restoreHost
    })
  } else {
    log(kleur.bold().green('✔'), kleur.bold().yellow('Restore is disabled'))
  }

  log('\n', kleur.bold().underline('Monitoring'))
  const existingMonitoringEnabled = findExistingValue(
    'MONITORING_ENABLED',
    'VARIABLE',
    'ENVIRONMENT',
    existingValues
  )
  const monitoringDefault =
    process.env.MONITORING_ENABLED || existingMonitoringEnabled?.value
  const monitoring_enabled = await confirm({
    message:
      'Enable monitoring (Kibana, APM, Filebeat, Metricbeat, Elastalert, OpenTelemetry Collector and tracing)? Disable it if this environment does not need its own monitoring stack.',
    default: monitoringDefault ? monitoringDefault === 'true' : true
  })

  if (monitoring_enabled) {
    await promptAndStoreAnswer(databaseAndMonitoringQuestions, existingValues)
  } else {
    log(kleur.bold().green('✔'), kleur.bold().yellow('Monitoring is disabled'))
  }
  const sentryDSNExists = findExistingValue(
    'SENTRY_DSN',
    'SECRET',
    'ENVIRONMENT',
    existingValues
  )

  log('\n', kleur.bold().underline('Sentry'))
  if (sentryDSNExists) {
    await promptAndStoreAnswer(sentryQuestions, existingValues)
  } else {
    const { useSentry } = await prompts([
      {
        name: 'useSentry',
        type: 'confirm' as const,
        message: 'Do you want to use Sentry?',
        initial: Boolean(process.env.SENTRY_DNS)
      }
    ])

    if (useSentry) {
      await promptAndStoreAnswer(sentryQuestions, existingValues)
    }
  }

  log('\n', kleur.bold().underline('METABASE ADMIN'))
  await promptAndStoreAnswer(metabaseAdminQuestions, existingValues)

  log('\n', kleur.bold().underline('SMTP'))
  await promptAndStoreAnswer(emailQuestions, existingValues)

  log('\n', kleur.bold().underline('INTEGRATIONS'))
  const existingIntegrationNames = findExistingValue(
    'INTEGRATION_NAMES',
    'VARIABLE',
    'ENVIRONMENT',
    existingValues
  )
  const integrationNames =
    parseIntegrationNames(
      await input({
        message: `${kleur.cyan('INTEGRATION_NAMES')}: Which integrations does the country configuration declare in GET /config/integrations? Write the names with commas between them, for example MOSIP,DHIS2. Leave it empty if there are none.`,
        default:
          process.env.INTEGRATION_NAMES ??
          existingIntegrationNames?.value ??
          '',
        validate: (value: string) =>
          parseIntegrationNames(value) !== null ||
          'Use only capital letters, digits and underscores in each name, for example MOSIP or DHIS2.'
      })
    ) ?? []

  const allAnswers = ALL_ANSWERS.reduce((acc, answer) => {
    return { ...acc, ...answer }
  })

  /*
   * Variables the user doesn't need to set manually
   */
  const answerOrExisting = (
    variable: string | undefined,
    existingValue: Variable | undefined,

    fn: (value: string | undefined) => string
  ) => fn(variable || existingValue?.value) || ''

  const findExistingOrDefine = (
    name: string,
    type: 'SECRET' | 'VARIABLE',
    scope: 'REPOSITORY' | 'ENVIRONMENT',
    newValue: string
  ) => defineIfMissing(existingValues, name, type, scope, newValue)

  const derivedUpdates: AnswerWithNullValue[] = [
    {
      name: 'GH_ENCRYPTION_PASSWORD',
      type: 'SECRET' as const,
      didExist: findExistingValue(
        'GH_ENCRYPTION_PASSWORD',
        'SECRET',
        'REPOSITORY',
        existingValues
      ),
      value: findExistingOrDefine(
        'GH_ENCRYPTION_PASSWORD',
        'SECRET',
        'REPOSITORY',
        generateLongPassword()
      ),
      scope: 'REPOSITORY' as const
    }
  ]
  derivedUpdates.push({
    name: 'NOTIFICATION_TRANSPORT',
    type: 'VARIABLE' as const,
    didExist: findExistingValue(
      'NOTIFICATION_TRANSPORT',
      'VARIABLE',
      'ENVIRONMENT',
      existingValues
    ),
    value: findExistingOrDefine(
      'NOTIFICATION_TRANSPORT',
      'VARIABLE',
      'ENVIRONMENT',
      'email'
    ),
    scope: 'ENVIRONMENT' as const
  })
  derivedUpdates.push({
    name: 'TWO_FA_ENABLED',
    type: 'VARIABLE' as const,
    didExist: existingTwoFaEnabled,
    // Always stored, so the next run defaults to the current answer
    value: two_fa_enabled ? 'true' : 'false',
    scope: 'ENVIRONMENT' as const
  })
  // Read by the deployment workflows (vars.MONITORING_ENABLED) to decide
  // whether the OpenTelemetry Collector is installed
  derivedUpdates.push({
    name: 'MONITORING_ENABLED',
    type: 'VARIABLE' as const,
    didExist: existingMonitoringEnabled,
    value: monitoring_enabled ? 'true' : 'false',
    scope: 'ENVIRONMENT' as const
  })
  derivedUpdates.push({
    name: 'E2E_ENABLED',
    type: 'VARIABLE' as const,
    didExist: existingE2EEnabled,
    // Only store 'false' to switch off an environment that previously had e2e enabled
    value: e2e_enabled ? 'true' : existingE2EEnabled ? 'false' : null,
    scope: 'ENVIRONMENT' as const
  })
  // Read back on the next run, to keep the volume of MinIO for an environment
  // that migrated
  derivedUpdates.push({
    name: 'RUSTFS_HOST_DATA_PATH',
    type: 'VARIABLE' as const,
    didExist: existingRustfsHostDataPath,
    value: rustfs_host_data_path,
    scope: 'ENVIRONMENT' as const
  })
  derivedUpdates.push(...ssl_answers)
  derivedUpdates.push({
    name: 'INTEGRATION_NAMES',
    type: 'VARIABLE' as const,
    didExist: existingIntegrationNames,
    // Store an empty list only to clear a list that was set before
    value:
      integrationNames.length > 0 || existingIntegrationNames
        ? integrationNames.join(',')
        : null,
    scope: 'ENVIRONMENT' as const
  })
  for (const integrationName of integrationNames) {
    const { clientId, clientSecret } =
      getIntegrationSecretNames(integrationName)
    // COUNTRYCONFIG_INTEGRATION_CLIENT_* still has its own entries below. The
    // cleanup removes them and this check, and the loop then makes them.
    if (ALL_QUESTIONS.some(({ name }) => name === clientId)) {
      continue
    }
    // GitHub never returns the value of a secret, so keep the existing values
    // and make values only for a new integration
    for (const [secretName, newValue] of [
      [clientId, randomUUID()],
      [clientSecret, generateIntegrationSecret()]
    ] as const) {
      // Otherwise the script lists these secrets as unknown
      ALL_QUESTIONS.push({
        name: secretName,
        valueLabel: secretName,
        valueType: 'SECRET',
        type: 'disabled',
        scope: 'ENVIRONMENT'
      })
      derivedUpdates.push({
        name: secretName,
        type: 'SECRET' as const,
        didExist: findExistingValue(
          secretName,
          'SECRET',
          'ENVIRONMENT',
          existingValues
        ),
        value: findExistingOrDefine(
          secretName,
          'SECRET',
          'ENVIRONMENT',
          newValue
        ),
        scope: 'ENVIRONMENT' as const
      })
    }
  }
  if (configureBackup) {
    derivedUpdates.push({
      name: 'BACKUP_ENCRYPTION_PASSPHRASE',
      type: 'SECRET' as const,
      didExist: findExistingValue(
        'BACKUP_ENCRYPTION_PASSPHRASE',
        'SECRET',
        'ENVIRONMENT',
        existingValues
      ),
      value: findExistingOrDefine(
        'BACKUP_ENCRYPTION_PASSPHRASE',
        'SECRET',
        'ENVIRONMENT',
        generateLongPassword()
      ),
      scope: 'ENVIRONMENT' as const
    })
  }

  const applicationServerUpdates = [
    {
      name: 'ELASTICSEARCH_SUPERUSER_PASSWORD',
      type: 'SECRET' as const,
      didExist: findExistingValue(
        'ELASTICSEARCH_SUPERUSER_PASSWORD',
        'SECRET',
        'ENVIRONMENT',
        existingValues
      ),
      value: findExistingOrDefine(
        'ELASTICSEARCH_SUPERUSER_PASSWORD',
        'SECRET',
        'ENVIRONMENT',
        generateLongPassword()
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      name: 'KIBANA_SYSTEM_PASSWORD',
      type: 'SECRET' as const,
      didExist: findExistingValue(
        'KIBANA_SYSTEM_PASSWORD',
        'SECRET',
        'ENVIRONMENT',
        existingValues
      ),
      value: findExistingOrDefine(
        'KIBANA_SYSTEM_PASSWORD',
        'SECRET',
        'ENVIRONMENT',
        generateLongPassword()
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      name: 'S3_ADMIN_ACCESS_KEY',
      type: 'SECRET' as const,
      didExist: findExistingValue(
        'S3_ADMIN_ACCESS_KEY',
        'SECRET',
        'ENVIRONMENT',
        existingValues
      ),
      value: findExistingOrDefine(
        'S3_ADMIN_ACCESS_KEY',
        'SECRET',
        'ENVIRONMENT',
        generateLongPassword()
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      name: 'S3_ADMIN_SECRET_KEY',
      type: 'SECRET' as const,
      didExist: findExistingValue(
        'S3_ADMIN_SECRET_KEY',
        'SECRET',
        'ENVIRONMENT',
        existingValues
      ),
      value: findExistingOrDefine(
        'S3_ADMIN_SECRET_KEY',
        'SECRET',
        'ENVIRONMENT',
        generateLongPassword()
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      name: 'POSTGRES_USER',
      type: 'SECRET' as const,
      didExist: findExistingValue(
        'POSTGRES_USER',
        'SECRET',
        'ENVIRONMENT',
        existingValues
      ),
      value: findExistingOrDefine(
        'POSTGRES_USER',
        'SECRET',
        'ENVIRONMENT',
        generateLongPassword()
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      name: 'POSTGRES_PASSWORD',
      type: 'SECRET' as const,
      didExist: findExistingValue(
        'POSTGRES_PASSWORD',
        'SECRET',
        'ENVIRONMENT',
        existingValues
      ),
      value: findExistingOrDefine(
        'POSTGRES_PASSWORD',
        'SECRET',
        'ENVIRONMENT',
        generateLongPassword()
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      name: 'COUNTRYCONFIG_INTEGRATION_CLIENT_ID',
      type: 'SECRET' as const,
      didExist: findExistingValue(
        'COUNTRYCONFIG_INTEGRATION_CLIENT_ID',
        'SECRET',
        'ENVIRONMENT',
        existingValues
      ),
      value: findExistingOrDefine(
        'COUNTRYCONFIG_INTEGRATION_CLIENT_ID',
        'SECRET',
        'ENVIRONMENT',
        randomUUID()
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      name: 'COUNTRYCONFIG_INTEGRATION_CLIENT_SECRET',
      type: 'SECRET' as const,
      didExist: findExistingValue(
        'COUNTRYCONFIG_INTEGRATION_CLIENT_SECRET',
        'SECRET',
        'ENVIRONMENT',
        existingValues
      ),
      value: findExistingOrDefine(
        'COUNTRYCONFIG_INTEGRATION_CLIENT_SECRET',
        'SECRET',
        'ENVIRONMENT',
        generateLongPassword()
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      name: 'SUPER_USER_PASSWORD',
      type: 'SECRET' as const,
      didExist: findExistingValue(
        'SUPER_USER_PASSWORD',
        'SECRET',
        'ENVIRONMENT',
        existingValues
      ),
      value: findExistingOrDefine(
        'SUPER_USER_PASSWORD',
        'SECRET',
        'ENVIRONMENT',
        generateLongPassword()
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      type: 'VARIABLE' as const,
      name: 'ACTIVATE_USERS',
      value: 'production' === environment_type ? 'false' : 'true',
      didExist: findExistingValue(
        'ACTIVATE_USERS',
        'VARIABLE',
        'ENVIRONMENT',
        existingValues
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      type: 'VARIABLE' as const,
      name: 'COUNTRY_CONFIG_HOST',
      value: answerOrExisting(
        allAnswers.domain,
        findExistingValue('DOMAIN', 'VARIABLE', 'ENVIRONMENT', existingValues),
        (val) => `https://countryconfig.${val}`
      ),
      didExist: findExistingValue(
        'COUNTRY_CONFIG_HOST',
        'VARIABLE',
        'ENVIRONMENT',
        existingValues
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      type: 'VARIABLE' as const,
      name: 'GATEWAY_HOST',
      value: answerOrExisting(
        allAnswers.domain,
        findExistingValue('DOMAIN', 'VARIABLE', 'ENVIRONMENT', existingValues),
        (val) => `https://gateway.${val}`
      ),
      didExist: findExistingValue(
        'GATEWAY_HOST',
        'VARIABLE',
        'ENVIRONMENT',
        existingValues
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      type: 'VARIABLE' as const,
      name: 'CONTENT_SECURITY_POLICY_WILDCARD',
      value: answerOrExisting(
        allAnswers.domain,
        findExistingValue('DOMAIN', 'VARIABLE', 'ENVIRONMENT', existingValues),
        (val) => `*.${val}`
      ),
      didExist: findExistingValue(
        'CONTENT_SECURITY_POLICY_WILDCARD',
        'VARIABLE',
        'ENVIRONMENT',
        existingValues
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      type: 'VARIABLE' as const,
      name: 'CLIENT_APP_URL',
      value: answerOrExisting(
        allAnswers.domain,
        findExistingValue('DOMAIN', 'VARIABLE', 'ENVIRONMENT', existingValues),
        (val) => `https://register.${val}`
      ),
      didExist: findExistingValue(
        'CLIENT_APP_URL',
        'VARIABLE',
        'ENVIRONMENT',
        existingValues
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      type: 'VARIABLE' as const,
      name: 'LOGIN_URL',
      value: answerOrExisting(
        allAnswers.domain,
        findExistingValue('DOMAIN', 'VARIABLE', 'ENVIRONMENT', existingValues),
        (val) => `https://login.${val}`
      ),
      didExist: findExistingValue(
        'LOGIN_URL',
        'VARIABLE',
        'ENVIRONMENT',
        existingValues
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      type: 'VARIABLE' as const,
      name: 'RESTORE_ENVIRONMENT_NAME',
      value: answerOrExisting(
        restoreEnvironmentName,
        findExistingValue(
          'RESTORE_ENVIRONMENT_NAME',
          'VARIABLE',
          'ENVIRONMENT',
          existingValues
        ),
        (val) => val || ''
      ),
      didExist: findExistingValue(
        'RESTORE_ENVIRONMENT_NAME',
        'VARIABLE',
        'ENVIRONMENT',
        existingValues
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      type: 'VARIABLE' as const,
      name: 'RESTORE_HOST',
      value: answerOrExisting(
        restoreHost,
        findExistingValue(
          'RESTORE_HOST',
          'VARIABLE',
          'ENVIRONMENT',
          existingValues
        ),
        (val) => val || ''
      ),
      didExist: findExistingValue(
        'RESTORE_HOST',
        'VARIABLE',
        'ENVIRONMENT',
        existingValues
      ),
      scope: 'ENVIRONMENT' as const
    },
    {
      type: 'VARIABLE' as const,
      name: 'RESTORE_ENVIRONMENT_MODE',
      // Only persist the mode when restore is configured
      value: restoreEnvironmentName ? restoreType : '',
      didExist: findExistingValue(
        'RESTORE_ENVIRONMENT_MODE',
        'VARIABLE',
        'ENVIRONMENT',
        existingValues
      ),
      scope: 'ENVIRONMENT' as const
    }
  ]

  if (enableEncryption) {
    applicationServerUpdates.push({
      name: 'ENCRYPTION_KEY',
      type: 'SECRET' as const,
      didExist: findExistingValue(
        'ENCRYPTION_KEY',
        'SECRET',
        'ENVIRONMENT',
        existingValues
      ),
      value: findExistingOrDefine(
        'ENCRYPTION_KEY',
        'SECRET',
        'ENVIRONMENT',
        generateLongPassword()
      ),
      scope: 'ENVIRONMENT' as const
    })
  }

  if (configureBackup && backupHostPrivateKey && backupHostPublicKey) {
    applicationServerUpdates.push({
      name: 'BACKUP_HOST_PRIVATE_KEY',
      type: 'SECRET' as const,
      didExist: undefined,
      value: backupHostPrivateKey,
      scope: 'ENVIRONMENT' as const
    })
    applicationServerUpdates.push({
      name: 'BACKUP_HOST_PUBLIC_KEY',
      type: 'SECRET' as const,
      didExist: undefined,
      value: backupHostPublicKey,
      scope: 'ENVIRONMENT' as const
    })
  }

  derivedUpdates.push(...applicationServerUpdates)

  const updates = getAnswers(existingValues)
    .concat(
      ...derivedUpdates.filter(
        (update): update is Answer => update.value !== null
      )
    )
    .filter(
      (variable) =>
        Boolean(variable.value) &&
        // Only update values that changed
        (variable.type !== 'VARIABLE' ||
          variable.value !== variable.didExist?.value)
    )

  /*
   * List out all updates to the variables and confirm with the user
   */

  const newSecrets = updates.filter(
    (update): update is SecretAnswer =>
      update.type === 'SECRET' && !update.didExist
  )
  const updatedSecrets = updates.filter(
    (update): update is SecretAnswer =>
      update.type === 'SECRET' && Boolean(update.didExist)
  )
  const newVariables = updates.filter(
    (update): update is VariableAnswer =>
      update.type === 'VARIABLE' && !update.didExist
  )
  const updatedVariables = updates.filter(
    (update): update is VariableAnswer =>
      update.type === 'VARIABLE' && Boolean(update.didExist)
  )

  const unknownVariables = existingValues.filter((value) => {
    return !ALL_QUESTIONS.find(
      (question) =>
        (question.valueLabel === value.name ||
          question.legacyValueLabel === value.name) &&
        question.valueType === value.type &&
        question.scope === value.scope
    )
  })

  log('')

  if (newSecrets.length > 0) {
    log(
      kleur.yellow(
        `The following secrets will be added to Github for environment ${environment}:`
      )
    )
    newSecrets
      .filter(({ scope }) => scope === 'ENVIRONMENT')
      .forEach((secret) => {
        log(secret.name, '=', secret.value)
      })
    log('')
    log(
      kleur.yellow(`The following secrets will be added to Github repository:`)
    )
    newSecrets
      .filter(({ scope }) => scope === 'REPOSITORY')
      .forEach((secret) => {
        log(secret.name, '=', secret.value)
      })
    log('')
  }
  if (updatedSecrets.length > 0) {
    log(
      kleur.yellow(
        `The following secrets will be updated in Github for environment ${environment}:`
      )
    )
    updatedSecrets.forEach((secret) => {
      log(secret.name, '=', secret.value)
    })
    log('')
  }
  if (newVariables.length > 0) {
    log(
      kleur.yellow(
        `The following variables will be added to Github for environment ${environment}:`
      )
    )
    newVariables.forEach((variable) => {
      log(variable.name, '=', variable.value)
    })
    log('')
  }
  if (updatedVariables.length > 0) {
    log(
      kleur.yellow(
        `The following variables will be updated in Github for environment ${environment}:`
      )
    )

    updatedVariables.forEach((variable) => {
      log(
        variable.name,
        '=',
        variable.value,
        `(was ${variable.didExist?.value})`
      )
    })
    log('')
  }

  if (unknownVariables.length > 0) {
    log(
      kleur.yellow(
        `The following unknown variables/secrets were stored in Github are not managed by this script:`
      )
    )
    log('')
    log(kleur.blue(`Repository:`))

    unknownVariables
      .filter(({ scope }) => scope === 'REPOSITORY')
      .forEach((variable) => {
        log(kleur.cyan(variable.type) + ':', variable.name)
      })

    log('')
    log(kleur.blue(`Environment:`))

    unknownVariables
      .filter(({ scope }) => scope === 'ENVIRONMENT')
      .forEach((variable) => {
        log(kleur.cyan(variable.type) + ':', variable.name)
      })

    log('')
    log(
      kleur.yellow(
        `These variables will not be updated by this script. If you want to update them, you will need to do so manually.`
      )
    )
    log('')
  }

  if (
    ([] as Array<any>)
      .concat(newSecrets)
      .concat(updatedSecrets)
      .concat(newVariables)
      .concat(updatedVariables).length === 0
  ) {
    process.exit(0)
  }

  log(
    kleur
      .bold()
      .red(
        "⚠️  COPY THESE NOW INTO A PASSWORD MANAGER — YOU WON'T SEE THEM AGAIN"
      )
  )
  log('')

  const saveChanges = await confirm({
    message: 'Do you want to continue?',
    default: true
  })

  if (!saveChanges) {
    process.exit(0)
  }

  for (const newSecret of newSecrets) {
    log(`Creating secret ${newSecret.name} with value ${newSecret.value}`)
    if (newSecret.scope === 'ENVIRONMENT') {
      await createEnvironmentSecret(
        octokit,
        repositoryId,
        environment,
        newSecret.name,
        newSecret.value,
        githubOrganisation,
        githubRepository
      )
    } else {
      await createRepositorySecret(
        octokit,
        repositoryId,
        newSecret.name,
        newSecret.value,
        githubOrganisation,
        githubRepository
      )
    }
  }
  for (const updatedSecret of updatedSecrets) {
    log(
      `Updating secret ${updatedSecret.name} with value ${updatedSecret.value}`
    )
    if (updatedSecret.scope === 'ENVIRONMENT') {
      await createEnvironmentSecret(
        octokit,
        repositoryId,
        environment,
        updatedSecret.name,
        updatedSecret.value,
        githubOrganisation,
        githubRepository
      )
    } else {
      await createRepositorySecret(
        octokit,
        repositoryId,
        updatedSecret.name,
        updatedSecret.value,
        githubOrganisation,
        githubRepository
      )
    }
  }

  for (const newVariable of newVariables) {
    log(`Creating variable ${newVariable.name} with value ${newVariable.value}`)
    if (newVariable.scope === 'ENVIRONMENT') {
      await createEnvironmentVariable(
        octokit,
        repositoryId,
        environment,
        newVariable.name,
        newVariable.value
      )
    } else {
      await createRepositoryVariable(
        octokit,
        repositoryId,
        newVariable.name,
        newVariable.value
      )
    }
  }

  for (const updatedVariable of updatedVariables) {
    log(
      `Updating variable ${updatedVariable.name} with value ${updatedVariable.value}`
    )
    if (updatedVariable.scope === 'ENVIRONMENT') {
      await updateEnvironmentVariable(
        octokit,
        repositoryId,
        environment,
        updatedVariable.name,
        updatedVariable.value
      )
    } else {
      await updateRepositoryVariable(
        octokit,
        repositoryId,
        updatedVariable.name,
        updatedVariable.value
      )
    }
  }

  log(
    kleur.green(
      `Successfully updated Github secrets and variables for environment ${environment}`
    )
  )

  log('\n', kleur.bold().underline('Running configuration files updates'))
  generateInventory(environment, {
    kube_worker_nodes: kubeWorkerNodes,
    kube_api_host: infrastructure.kubeApiHost || '',
    backup_host: backupHost || '',
    users: users
  })
  copyChartsValues(environment, {
    env: environment,
    environment_type: environment_type,
    two_fa_enabled,
    monitoring_enabled,
    rustfs_host_data_path,
    rustfs_pvc_name,
    traefik_mode: traefikConfOption,
    restore_enabled: restoreEnvironmentName ? true : false,
    restore_environment_name: restoreEnvironmentName || '',
    restore_type: restoreType,
    restore_host: restoreHost || '',
    backup_enabled: configureBackup ? true : false,
    backup_type: backupType,
    backup_host: backupHost || ''
  })

  log('\n', kleur.bold().underline('Updating workflow files'))
  await updateWorkflowEnvironments()

  // FIXME: Move message to a separate function, and add a link to the deployment guide
  if (!environment_exists) {
    const githubTag = getInfrastructureTag()

    let master_bootstrap_command =
      kleur
        .bold()
        .yellow(
          '➡️ Run following command on Kubernetes master VM to bootstrap self-hosted runner:\n'
        ) +
      `curl -sfL https://raw.githubusercontent.com/opencrvs/infrastructure/refs/tags/${githubTag}/scripts/bootstrap/opencrvs-bootstrap.sh -o opencrvs-bootstrap.sh && \\\ \n` +
      `bash opencrvs-bootstrap.sh --owner ${githubOrganisation} \\\ \n` +
      `          --repo ${githubRepository} \\\ \n` +
      `          --env ${environment} \\\ \n` +
      `          --enable-runner\n\n`

    let worker_bootstrap_command =
      kubeWorkerNodes.length > 0
        ? kleur
            .bold()
            .yellow(
              '➡️ Run following command on Kubernetes worker VM to create provision user and setup SSH key:\n'
            ) +
          `curl -sfL https://raw.githubusercontent.com/opencrvs/infrastructure/refs/tags/${githubTag}/scripts/bootstrap/opencrvs-bootstrap.sh -o opencrvs-bootstrap.sh && \\\ \n` +
          `bash opencrvs-bootstrap.sh --ssh-public-key "${kleur.bold('[PUT PROVISION USER PUBLIC KEY FROM MASTER NODE]')}"\n\n`
        : ''

    let backup_bootstrap_command = configureBackup
      ? kleur
          .bold()
          .yellow(
            '\n➡️ Run following command on backup server to create provision user and setup SSH key:\n'
          ) +
        `curl -sfL https://raw.githubusercontent.com/opencrvs/infrastructure/refs/tags/${githubTag}/scripts/bootstrap/opencrvs-bootstrap.sh -o opencrvs-bootstrap.sh && \\\ \n` +
        `bash opencrvs-bootstrap.sh --ssh-public-key "${kleur.bold('[PUT PROVISION USER PUBLIC KEY FROM MASTER NODE]')}"\n\n`
      : ''

    log(
        kleur.yellow(separator() + '\n') +
        'Follow the steps below to complete the setup of your environment:\n' +
        kleur.yellow(separator() + '\n') +
        master_bootstrap_command +
        worker_bootstrap_command +
        backup_bootstrap_command
    )
  }
  log(
    `${kleur.yellow(separator())}\n` +
      `${kleur.bold().yellow('Please KINDLY read hints all hints')}\n` +
      '\nAll secrets and variables were printed above.\n' +
      kleur
        .bold()
        .yellow(
          'Store them in a password manager — they are not saved to disk.'
        )
  )
}
