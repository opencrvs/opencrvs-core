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
import { TRPCError } from '@trpc/server'
import * as z from 'zod/v4'
import { decode } from 'jsonwebtoken'
import { AuditLogEntrySchema, UUID } from '@opencrvs/commons/events'
import {
  CreateUserInput,
  getAcceptedScopesFromToken,
  getScopeOptionValue,
  JurisdictionFilter,
  UserOrSystemSummary,
  logger,
  maskEmail,
  maskSms,
  TokenWithBearer,
  User,
  UserOrSystem,
  UpdateUserInput,
  CreateUserInputInternal,
  UserOrSystemSummaryWithStatus,
  parseDocumentPath,
  userAttachmentPath
} from '@opencrvs/commons'
import {
  canAccessUserWithScopes,
  canCreateUserWithScopes,
  canSearchUsers,
  canUpdateUser,
  canUploadUserAttachment,
  userCanReadOtherUser
} from '@events/router/middleware'
import {
  internalProcedure,
  router,
  userAndSystemProcedure,
  userOnlyProcedure
} from '@events/router/trpc'
import {
  getPublicApplicationConfig,
  getInMemoryRoles
} from '@events/service/config/config'
import { generateHash } from '@events/service/auth/hash'
import {
  getUploadKey,
  presignFiles,
  presignUpload,
  PresignUploadFields,
  UploadUrl
} from '@events/service/files'
import { getReadableUserFiles } from '@events/service/users/files'
import {
  getUserRoleAndStatus,
  updatePasswordHash,
  updateUserById
} from '@events/storage/postgres/events/users'
import {
  queryClientAuditLog,
  writeAuditLog
} from '@events/storage/postgres/events/auditLog'
import { fileExists } from '@events/service/files'
import {
  activateUser,
  createUser,
  getCredentials,
  getUser,
  getUsersById,
  isUser,
  searchUsers,
  searchUsersAll,
  updateUser,
  sendUsernameReminder,
  sendResetPasswordInvite,
  resendInvite,
  verifyPasswordById
} from '@events/service/users/api'
import {
  checkVerificationCode,
  generateAndSendVerificationCode,
  generateNonce
} from '@events/service/verifyCode'
import { userCanReadUserAudit } from '../middleware'

// Used for changing password, since the initial password does not necessarily have to comply with the password rules.
const PasswordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .regex(/\d/, 'Password must contain at least one number')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')

const UserSearch = z.object({
  username: z.string().optional(),
  mobile: z.string().optional(),
  email: z.string().optional(),
  status: z.string().optional(),
  primaryOfficeId: z.string().optional(),
  count: z
    .number()
    .min(0)
    .optional()
    .describe(
      'Optional count of users to return. When omitted, the endpoint returns every matching user (no limit).'
    ),
  skip: z
    .number()
    .min(0)
    .default(0)
    .describe(
      'Optional skip of users to return. When omitted, the endpoint returns the first page of users.'
    ),
  sortBy: z
    .enum([
      'createdAt',
      'firstname',
      'surname',
      'username',
      'email',
      'status',
      'role'
    ])
    .default('createdAt'),
  sortOrder: z.enum(['asc', 'desc'])
})

const AuditLogSubject = z.object({
  sub: z.string(),
  userType: z.enum(['system', 'user']).optional()
})

function getAuditLogIdentifiers(token: TokenWithBearer) {
  const withoutBearer = token.replace('Bearer ', '')
  const decoded = decode(withoutBearer)

  return AuditLogSubject.parse(decoded)
}

const TokenIssuedAt = z.object({ iat: z.number() })

/**
 * Returns true when the token was issued before the user's credentials last
 * changed. `iat` has whole seconds, so a token from the same second as the
 * change is also refused, because it could come from just before the change.
 * The refresh check in auth uses the same rule.
 */
async function isTokenOlderThanCredentials(
  token: TokenWithBearer,
  userId: UUID
) {
  const user = await getUserRoleAndStatus(userId)
  if (!user?.credentialsUpdatedAt) {
    return false
  }

  const payload = TokenIssuedAt.safeParse(decode(token.replace('Bearer ', '')))
  if (!payload.success) {
    return true
  }

  return (
    payload.data.iat <= Math.floor(Date.parse(user.credentialsUpdatedAt) / 1000)
  )
}

async function validateMobile(mobile: string) {
  const config = await getPublicApplicationConfig()
  let pattern: RegExp
  try {
    pattern = new RegExp(config.PHONE_NUMBER_PATTERN)
  } catch {
    logger.error(
      `PHONE_NUMBER_PATTERN "${config.PHONE_NUMBER_PATTERN}" is not a valid regex — skipping mobile validation`
    )
    return
  }
  if (!pattern.test(mobile)) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `INVALID_MOBILE: "${mobile}" does not match the configured pattern ${config.PHONE_NUMBER_PATTERN}`
    })
  }
}

export async function handleCreateUser(
  input: CreateUserInput | CreateUserInputInternal,
  ctx: { token: TokenWithBearer }
): Promise<User> {
  if (
    'id' in input &&
    input.id &&
    (await getUsersById([input.id])).length > 0
  ) {
    logger.error(`The id ${input.id} is already in use`)
    throw new TRPCError({ code: 'CONFLICT', message: 'DUPLICATE_ID' })
  }

  if (input.mobile) {
    await validateMobile(input.mobile)
    const existingWithMobile = await searchUsers({
      mobile: input.mobile,
      count: 1,
      skip: 0,
      sortOrder: 'asc',
      sortBy: 'createdAt'
    })
    if (existingWithMobile.length > 0) {
      logger.error(
        `Phone number ${maskSms(input.mobile)} is already in use by another user`
      )
      throw new TRPCError({ code: 'CONFLICT', message: 'DUPLICATE_MOBILE' })
    }
  }

  if (input.email) {
    const existingWithEmail = await searchUsers({
      email: input.email,
      count: 1,
      skip: 0,
      sortOrder: 'asc',
      sortBy: 'createdAt'
    })
    if (existingWithEmail.length > 0) {
      logger.error(
        `Email ${maskEmail(input.email)} is already in use by another user`
      )
      throw new TRPCError({ code: 'CONFLICT', message: 'DUPLICATE_EMAIL' })
    }
  }

  /*
   * The client uploads the signature in the background, so the upload can still
   * be in progress. The client sends the request again until the file exists.
   */
  const signature = 'signature' in input ? input.signature : undefined

  if (signature && !(await fileExists(signature.path, ctx.token))) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: `File not found: ${signature.path}`
    })
  }

  const user = await createUser(input)

  const auditLogIdentifiers = getAuditLogIdentifiers(ctx.token)
  await writeAuditLog({
    ...input,
    clientId: auditLogIdentifiers.sub,
    clientType: auditLogIdentifiers.userType ?? 'system',
    operation: 'user.create_user',
    requestData: {
      subjectId: user.id,
      role: user.role,
      primaryOfficeId: user.primaryOfficeId
    }
  })

  return user
}

// A user may have multiple user.search scopes — use the most permissive access level across all of them.
const ACCESS_LEVEL_PRIORITY: JurisdictionFilter[] = [
  JurisdictionFilter.enum.all,
  JurisdictionFilter.enum.administrativeArea,
  JurisdictionFilter.enum.location
]

function getMostPermissiveAccessLevel(
  scopes: ReturnType<typeof getAcceptedScopesFromToken>
): JurisdictionFilter {
  const levels = scopes.map(
    (s) => getScopeOptionValue(s, 'accessLevel') ?? JurisdictionFilter.enum.all
  )
  return (
    ACCESS_LEVEL_PRIORITY.find((level) => levels.includes(level)) ??
    JurisdictionFilter.enum.all
  )
}

export function searchUsersRoute(
  procedure: typeof internalProcedure | typeof userAndSystemProcedure
) {
  return procedure
    .input(UserSearch)
    .output(z.array(UserOrSystemSummaryWithStatus))
    .query(async ({ input, ctx }) => {
      const primaryOfficeId = input.primaryOfficeId
        ? UUID.parse(input.primaryOfficeId)
        : undefined

      if (!('user' in ctx)) {
        return searchUsers({ ...input, primaryOfficeId })
      }

      const acceptedScopes = getAcceptedScopesFromToken(ctx.token, [
        'user.search'
      ])
      const accessLevel = getMostPermissiveAccessLevel(acceptedScopes)

      if (
        accessLevel === JurisdictionFilter.enum.administrativeArea &&
        ctx.user.administrativeAreaId
      ) {
        const allUsers = await searchUsersAll({
          ...input,
          primaryOfficeId: primaryOfficeId,
          administrativeAreaId: ctx.user.administrativeAreaId
        })
        return allUsers.slice(
          input.skip,
          input.count === undefined ? undefined : input.skip + input.count
        )
      }

      if (accessLevel === JurisdictionFilter.enum.location) {
        return searchUsers({
          ...input,
          primaryOfficeId: ctx.user.primaryOfficeId
        })
      }

      return searchUsers({ ...input, primaryOfficeId })
    })
}

const UserAuditListQuery = z.object({
  userId: UUID,
  skip: z.number().optional().default(0),
  count: z.number().optional().default(10),
  timeStart: z.string().optional(),
  timeEnd: z.string().optional(),
  excludeOperations: z.array(z.string()).optional().default([])
})

function getUpdateAuditOperation(status: UpdateUserInput['status']) {
  if (status === 'deactivated') {
    return 'user.deactivate'
  }

  if (status === 'active') {
    return 'user.reactivate'
  }

  return 'user.edit_user'
}

const auditRouter = router({
  list: userOnlyProcedure
    .input(UserAuditListQuery)
    .output(
      z.object({ results: z.array(AuditLogEntrySchema), total: z.number() })
    )
    .use(userCanReadUserAudit)
    .query(async ({ input }) => {
      const { results, total } = await queryClientAuditLog({
        clientId: input.userId,
        skip: input.skip,
        count: input.count,
        timeStart: input.timeStart,
        timeEnd: input.timeEnd,
        excludeOperations: input.excludeOperations
      })
      return {
        results: results.map((r) => AuditLogEntrySchema.parse(r)),
        total
      }
    })
})

export const userRouter = router({
  get: userOnlyProcedure
    .input(UUID)
    .use(userCanReadOtherUser)
    .output(UserOrSystem)
    .query(async ({ input }) => {
      const users = await getUsersById([input])
      if (users.length === 0) {
        throw new TRPCError({ code: 'NOT_FOUND' })
      }

      return users[0]
    }),
  create: userAndSystemProcedure
    .input(CreateUserInput)
    .use(canCreateUserWithScopes(['user.create']))
    .output(User)
    .mutation(async ({ input, ctx }) => handleCreateUser(input, ctx)),
  update: userAndSystemProcedure
    .input(UpdateUserInput)
    .use(canUpdateUser)
    .output(User)
    .mutation(async ({ input, ctx }) => {
      if (input.mobile) {
        await validateMobile(input.mobile)
        const existingWithMobile = await searchUsers({
          mobile: input.mobile,
          count: 1,
          skip: 0,
          sortBy: 'createdAt',
          sortOrder: 'asc'
        })
        if (
          existingWithMobile.length > 0 &&
          existingWithMobile[0].id !== input.id
        ) {
          logger.error(
            `Phone number ${maskSms(input.mobile)} is already in use by another user`
          )
          throw new TRPCError({ code: 'CONFLICT', message: 'DUPLICATE_PHONE' })
        }
      }
      if (input.email) {
        const existingWithEmail = await searchUsers({
          email: input.email,
          count: 1,
          skip: 0,
          sortBy: 'createdAt',
          sortOrder: 'asc'
        })
        if (
          existingWithEmail.length > 0 &&
          existingWithEmail[0].id !== input.id
        ) {
          logger.error(
            `Email ${maskEmail(input.email)} is already in use by another user`
          )
          throw new TRPCError({ code: 'CONFLICT', message: 'DUPLICATE_EMAIL' })
        }
      }

      const user = await updateUser(input, ctx.token)

      await writeAuditLog({
        operation: getUpdateAuditOperation(input.status),
        requestData: { subjectId: input.id },
        clientId: ctx.user.id,
        clientType: ctx.user.type
      })
      return user
    }),
  list: userOnlyProcedure
    // Limit to prevent user enumeration with arbitrarily large IN (...) queries
    .input(z.array(z.string()).max(100))
    .output(z.array(UserOrSystemSummary))
    .query(async ({ input }) => getUsersById(input)),
  search: searchUsersRoute(userAndSystemProcedure.use(canSearchUsers)),
  roles: router({
    list: userOnlyProcedure.query(async () => getInMemoryRoles())
  }),
  changePassword: userOnlyProcedure
    .input(
      z.object({
        existingPassword: z.string(),
        password: PasswordSchema
      })
    )
    .mutation(async ({ input, ctx }) => {
      const userId = UUID.parse(ctx.user.id)
      const record = await getCredentials(userId)

      const existingHash = await generateHash(
        input.existingPassword,
        record.salt
      )
      if (existingHash !== record.passwordHash) {
        logger.error(`Password didn't match for given userid: ${ctx.user.id}`)
        // Don't return a 404 as this gives away that this user account exists
        throw new TRPCError({ code: 'UNAUTHORIZED' })
      }

      const newHash = await generateHash(input.password, record.salt)
      await updatePasswordHash(userId, newHash)
      void writeAuditLog({
        clientId: userId,
        clientType: 'user',
        operation: 'user.password_changed',
        requestData: { subjectId: userId }
      })
    }),
  requestEmailChange: userOnlyProcedure
    .input(z.object({ email: z.string() }))
    .output(z.object({ nonce: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const existing = await searchUsers({
        email: input.email,
        count: 1,
        skip: 0,
        sortBy: 'createdAt',
        sortOrder: 'asc'
      })
      if (existing.length > 0 && existing[0].id !== ctx.user.id) {
        throw new TRPCError({ code: 'CONFLICT', message: 'DUPLICATE_EMAIL' })
      }

      const nonce = generateNonce()
      const user = await getUser(ctx.user.id)

      await generateAndSendVerificationCode({
        nonce,
        notificationEvent: 'change-email-address',
        recipientName: user.name,
        phoneNumber: user.mobile,
        email: user.email
      })

      return { nonce }
    }),
  requestPhoneChange: userOnlyProcedure
    .input(z.object({ phoneNumber: z.string() }))
    .output(z.object({ nonce: z.string() }))
    .mutation(async ({ input, ctx }) => {
      const existing = await searchUsers({
        mobile: input.phoneNumber,
        count: 1,
        skip: 0,
        sortBy: 'createdAt',
        sortOrder: 'asc'
      })
      if (existing.length > 0 && existing[0].id !== ctx.user.id) {
        throw new TRPCError({ code: 'CONFLICT', message: 'DUPLICATE_PHONE' })
      }

      const nonce = generateNonce()
      const user = await getUser(ctx.user.id)

      await generateAndSendVerificationCode({
        nonce,
        notificationEvent: 'change-phone-number',
        recipientName: user.name,
        phoneNumber: user.mobile,
        email: user.email
      })

      return { nonce }
    }),
  changePhone: userOnlyProcedure
    .input(
      z.object({
        userId: UUID,
        phoneNumber: z.string(),
        nonce: z.string(),
        verifyCode: z.string()
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (input.userId !== ctx.user.id) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: "Not allowed to change another user's phone number"
        })
      }
      try {
        checkVerificationCode(input.nonce, input.verifyCode)
      } catch (err) {
        logger.error(
          `Phone number change verification failed for user ${input.userId}: ${(err as Error).message}`
        )
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `Verification failed: ${(err as Error).message}`
        })
      }

      const [user] = await getUsersById([input.userId])

      if (!isUser(user)) {
        logger.error(`Failed to change phone number: Subject is a system user`)
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `Failed to change phone number: Subject is a system user`
        })
      }

      if (user.status !== 'active') {
        logger.error(
          `User is not in active state for given userid: ${ctx.user.id}`
        )
        throw new TRPCError({ code: 'UNAUTHORIZED' })
      }

      if (!user.email) {
        logger.error(
          `Failed to change phone number for user ${ctx.user.id}: User has no email address to send verification code to`
        )
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `Failed to change phone number: User has no email address to send verification code to`
        })
      }

      await validateMobile(input.phoneNumber)

      const userWithDuplicateNumber = await searchUsers({
        mobile: input.phoneNumber,
        count: 1,
        skip: 0,
        sortBy: 'createdAt',
        sortOrder: 'asc'
      })

      if (
        userWithDuplicateNumber.length > 0 &&
        userWithDuplicateNumber[0].id !== input.userId
      ) {
        logger.error(
          `Phone number ${maskSms(input.phoneNumber)} is already in use by another user`
        )
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'Phone number is already in use'
        })
      }

      await updateUserById(UUID.parse(ctx.user.id), {
        mobile: input.phoneNumber
      })
      await writeAuditLog({
        operation: 'user.phone_number_changed',
        requestData: { subjectId: ctx.user.id },
        responseSummary: { phoneNumber: input.phoneNumber },
        clientId: ctx.user.id,
        clientType: ctx.user.type
      })
    }),
  changeEmail: userOnlyProcedure
    .input(
      z.object({
        userId: z.string(),
        email: z.string(),
        nonce: z.string(),
        verifyCode: z.string()
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (input.userId !== ctx.user.id) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: "Not allowed to change another user's email"
        })
      }
      try {
        checkVerificationCode(input.nonce, input.verifyCode)
      } catch (err) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `Verification failed: ${(err as Error).message}`
        })
      }

      const subject = await getUser(ctx.user.id)
      if (subject.status !== 'active') {
        logger.error(
          `User is not in active state for given userid: ${ctx.user.id}`
        )
        throw new TRPCError({ code: 'UNAUTHORIZED' })
      }

      const userWithDuplicateEmail = await searchUsers({
        email: input.email,
        count: 1,
        skip: 0,
        sortBy: 'createdAt',
        sortOrder: 'asc'
      })

      if (
        userWithDuplicateEmail.length > 0 &&
        userWithDuplicateEmail[0].id !== input.userId
      ) {
        logger.error(
          `Email ${maskEmail(input.email)} is already in use by another user`
        )
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'Email is already in use'
        })
      }

      await updateUserById(UUID.parse(ctx.user.id), { email: input.email })
      await writeAuditLog({
        operation: 'user.email_address_changed',
        requestData: { subjectId: ctx.user.id },
        responseSummary: { email: input.email },
        clientId: ctx.user.id,
        clientType: ctx.user.type
      })
    }),
  changeAvatar: userOnlyProcedure
    .input(
      z.object({
        userId: z.string(),
        avatar: z.string()
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (input.userId !== ctx.user.id) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: "Not allowed to change another user's avatar"
        })
      }
      const subject = await getUser(ctx.user.id)
      if (subject.status !== 'active') {
        logger.error(
          `User is not in active state for given userid: ${ctx.user.id}`
        )
        throw new TRPCError({ code: 'UNAUTHORIZED' })
      }
      // Avatars are readable by every user, so only the caller's own files may become one
      const avatar = parseDocumentPath(input.avatar)
      if (avatar?.kind !== 'user' || avatar.userId !== ctx.user.id) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: "Avatar must be a file under the user's own users/ path"
        })
      }
      await updateUserById(UUID.parse(ctx.user.id), {
        profileImagePath: input.avatar
      })
    }),
  resendInvite: userAndSystemProcedure
    .input(UUID)
    .use(canAccessUserWithScopes(['user.edit']))
    .mutation(async ({ input, ctx }) => {
      const userId = UUID.parse(input)

      await resendInvite(userId)
      const auditLogIdentifiers = getAuditLogIdentifiers(ctx.token)
      await writeAuditLog({
        operation: 'user.resend_invite',
        requestData: { subjectId: userId },
        clientId: auditLogIdentifiers.sub,
        clientType: auditLogIdentifiers.userType ?? 'system'
      })
    }),
  activate: userOnlyProcedure
    .input(
      z.object({
        userId: UUID,
        password: z.string(),
        securityQNAs: z.array(
          z.object({
            questionKey: z.string(),
            answer: z.string()
          })
        )
      })
    )
    .mutation(async ({ input, ctx }) => {
      // Ensure the user is activating their own account
      if (input.userId !== ctx.user.id) {
        throw new TRPCError({
          code: 'FORBIDDEN',
          message: "Not allowed to activate another user's account"
        })
      }

      // A password reset ends every session that started before it. Without
      // this check, such a session could still activate the account and take
      // it over.
      if (await isTokenOlderThanCredentials(ctx.token, ctx.user.id)) {
        throw new TRPCError({
          code: 'UNAUTHORIZED',
          message: 'The session started before the last password change'
        })
      }

      return activateUser(input)
    }),
  sendUsernameReminder: userAndSystemProcedure
    .input(UUID)
    .use(canAccessUserWithScopes(['user.edit']))
    .mutation(async ({ input, ctx }) => {
      const userId = UUID.parse(input)
      await sendUsernameReminder(userId)
      const auditLogIdentifiers = getAuditLogIdentifiers(ctx.token)
      await writeAuditLog({
        operation: 'user.username_reminder_by_admin',
        requestData: { subjectId: userId },
        clientId: auditLogIdentifiers.sub,
        clientType: auditLogIdentifiers.userType ?? 'system'
      })
    }),
  sendResetPasswordInvite: userAndSystemProcedure
    .input(UUID)
    .use(canAccessUserWithScopes(['user.edit']))
    .mutation(async ({ input, ctx }) => {
      const userId = UUID.parse(input)
      const auditLogIdentifiers = getAuditLogIdentifiers(ctx.token)
      const adminUser = await getUser(auditLogIdentifiers.sub)
      await sendResetPasswordInvite(userId, {
        id: adminUser.id,
        name: adminUser.name,
        role: adminUser.role
      })
      await writeAuditLog({
        operation: 'user.password_reset_by_admin',
        requestData: { subjectId: userId },
        clientId: auditLogIdentifiers.sub,
        clientType: auditLogIdentifiers.userType ?? 'system'
      })
    }),
  verifyLoggedInUserPassword: userOnlyProcedure
    .input(z.object({ password: z.string() }))
    .output(
      z.object({
        mobile: z.string().optional(),
        status: z.string(),
        username: z.string(),
        id: z.string()
      })
    )
    .mutation(async ({ input, ctx }) => {
      return verifyPasswordById(ctx.user.id, input.password)
    }),
  files: router({
    /**
     * Presigned URLs for the users' avatars, and (unless `avatarsOnly`) for
     * the signatures the caller may read, keyed by the path stored on the user.
     */
    presign: userOnlyProcedure
      .input(
        z.object({
          // Same limit as user.list
          userIds: z.array(UUID).min(1).max(100),
          avatarsOnly: z.boolean().optional()
        })
      )
      .output(z.record(z.string(), z.string()))
      .query(async ({ input, ctx }) =>
        presignFiles(
          await getReadableUserFiles(ctx, input.userIds, {
            avatarsOnly: input.avatarsOnly
          }),
          ctx.token
        )
      ),
    /**
     * Gives the client a URL to upload the avatar or the signature of a user
     * directly to the object store.
     */
    createUploadUrl: userOnlyProcedure
      .input(PresignUploadFields.extend({ userId: UUID }))
      .output(UploadUrl)
      .use(canUploadUserAttachment)
      .mutation(async ({ input, ctx }) => {
        const path = getUploadKey(userAttachmentPath(input.userId), input)
        const upload = await presignUpload(path, input, ctx.token)

        await writeAuditLog({
          clientId: ctx.user.id,
          clientType: ctx.user.type,
          operation: 'user.files.createUploadUrl',
          requestData: {
            transactionId: input.transactionId,
            userId: input.userId,
            path
          },
          responseSummary: null
        })

        return { ...upload, path }
      })
  }),
  audit: auditRouter
})
