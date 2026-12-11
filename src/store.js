import { PrismaClient } from '@prisma/client';
import {
  generateResetToken,
  hashOtpCode,
  hashPassword,
  hashResetToken,
  verifyPassword,
} from './auth.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_CHARS_REGEX = /^[+\d\s().-]+$/;
const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;
const EMPLOYEE_COUNTER_ID = 'employee';

export const ROLES = {
  EMPLOYEE: 'employee',
  SUPER_ADMIN: 'super_admin',
};

export const ALLOWED_GENDERS = ['Male', 'Female', 'Non-binary', 'Prefer not to say'];

export function formatEmployeeId(serialNumber) {
  return `EMP-${String(serialNumber).padStart(4, '0')}`;
}

export function sanitizeEmployee(record) {
  if (!record) return null;
  const { passwordHash: _ignored, ...safeRecord } = record;
  return safeRecord;
}

/**
 * Validate and normalize an incoming employee payload.
 * Employee ID is system-generated in serial order, so client input is not required.
 */
export function validateEmployeeInput(payload) {
  const data = payload && typeof payload === 'object' ? payload : {};
  const errors = {};

  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
  const phone = typeof data.phone === 'string' ? data.phone.trim() : '';
  const gender = typeof data.gender === 'string' ? data.gender.trim() : '';
  const address = typeof data.address === 'string' ? data.address.trim() : '';
  const password = typeof data.password === 'string' ? data.password : '';

  if (name.length < 2 || name.length > 80) {
    errors.name = 'Name must be between 2 and 80 characters.';
  }

  if (!EMAIL_REGEX.test(email)) {
    errors.email = 'Please enter a valid email address.';
  }

  const digitsOnly = phone.replace(/\D/g, '');
  if (!phone || !PHONE_CHARS_REGEX.test(phone) || digitsOnly.length < 10 || digitsOnly.length > 15) {
    errors.phone = 'Phone number must contain 10 to 15 digits.';
  }

  if (!ALLOWED_GENDERS.includes(gender)) {
    errors.gender = 'Please select a gender.';
  }

  if (address.length < 5 || address.length > 250) {
    errors.address = 'Address must be between 5 and 250 characters.';
  }

  if (password && password.length < 8) {
    errors.password = 'Password must be at least 8 characters.';
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  const value = {
    name,
    email,
    phone,
    gender,
    address,
  };
  if (password) {
    value.password = password;
  }

  return { valid: true, value };
}

function mapUniqueConstraintError(error) {
  const target = error.meta?.target;
  const targets = Array.isArray(target) ? target : [String(target || '')];

  if (targets.some((field) => field.includes('employeeId') || field.includes('serialNumber'))) {
    const conflict = new Error('Generated Employee ID conflicted; please try again.');
    conflict.status = 409;
    return conflict;
  }

  if (targets.some((field) => field.includes('email'))) {
    const conflict = new Error('An employee with this email already exists.');
    conflict.status = 409;
    conflict.details = { email: conflict.message };
    return conflict;
  }

  const conflict = new Error('An employee with these unique details already exists.');
  conflict.status = 409;
  return conflict;
}

/**
 * Create a Prisma-backed MongoDB store for employee submissions, serial ID counter, super_admin users, and password resets.
 */
export function createEmployeeStore({ databaseUrl, prisma: externalPrisma } = {}) {
  const prisma =
    externalPrisma ??
    new PrismaClient(
      databaseUrl ? { datasources: { db: { url: databaseUrl } } } : undefined
    );
  const ownsClient = !externalPrisma;

  let writeQueue = Promise.resolve();
  function enqueueWrite(fn) {
    const next = writeQueue.then(fn, fn);
    writeQueue = next.catch(() => {});
    return next;
  }

  async function computeStartingSerial() {
    const [maxSerialAgg, employeeCount] = await Promise.all([
      prisma.employee.aggregate({
        where: { role: { in: [ROLES.EMPLOYEE, 'EMPLOYEE'] } },
        _max: { serialNumber: true },
      }),
      prisma.employee.count({
        where: { role: { in: [ROLES.EMPLOYEE, 'EMPLOYEE'] } },
      }),
    ]);
    return Math.max(maxSerialAgg._max.serialNumber || 0, employeeCount) + 1;
  }

  async function allocateNextSerial() {
    const existingCounter = await prisma.sequenceCounter.findUnique({
      where: { id: EMPLOYEE_COUNTER_ID },
    });

    if (!existingCounter) {
      const assignedSerial = await computeStartingSerial();
      await prisma.sequenceCounter.create({
        data: {
          id: EMPLOYEE_COUNTER_ID,
          nextValue: assignedSerial + 1,
        },
      });
      return assignedSerial;
    }

    const updated = await prisma.sequenceCounter.update({
      where: { id: EMPLOYEE_COUNTER_ID },
      data: { nextValue: { increment: 1 } },
    });
    return updated.nextValue - 1;
  }

  return {
    prisma,
    async checkConnection() {
      await prisma.$connect();
      try {
        await prisma.$runCommandRaw({ ping: 1 });
      } catch (error) {
        if (error?.code === 'P2010') {
          await prisma.$runCommandRaw({ ping: 1 });
        } else {
          throw error;
        }
      }
      return true;
    },

    async getNextEmployeeIdPreview() {
      const counter = await prisma.sequenceCounter.findUnique({
        where: { id: EMPLOYEE_COUNTER_ID },
      });
      const nextSerial = counter
        ? counter.nextValue
        : await computeStartingSerial();
      return {
        nextSerial,
        nextEmployeeId: formatEmployeeId(nextSerial),
      };
    },

    async listSerialIds() {
      return prisma.employee.findMany({
        where: { role: { in: [ROLES.EMPLOYEE, 'EMPLOYEE'] } },
        select: {
          serialNumber: true,
          employeeId: true,
          name: true,
        },
        orderBy: [{ serialNumber: 'asc' }, { createdAt: 'asc' }],
      });
    },

    async list() {
      const records = await prisma.employee.findMany({
        where: { role: { in: [ROLES.EMPLOYEE, 'EMPLOYEE'] } },
        orderBy: [{ serialNumber: 'asc' }, { createdAt: 'asc' }],
      });
      return records.map(sanitizeEmployee);
    },

    async findById(id) {
      if (!OBJECT_ID_REGEX.test(String(id || ''))) {
        return null;
      }
      const record = await prisma.employee.findUnique({ where: { id } });
      return sanitizeEmployee(record);
    },

    async create(payload) {
      const validation = validateEmployeeInput(payload);
      if (!validation.valid) {
        const error = new Error('Please fix the highlighted validation errors.');
        error.status = 400;
        error.details = validation.errors;
        throw error;
      }

      const { password, ...employeeFields } = validation.value;
      const passwordHash = password ? await hashPassword(password) : null;

      return enqueueWrite(async () => {
        const existingEmail = await prisma.employee.findUnique({
          where: { email: employeeFields.email },
        });
        if (existingEmail) {
          const conflict = new Error('An employee with this email already exists.');
          conflict.status = 409;
          conflict.details = { email: conflict.message };
          throw conflict;
        }

        const assignedSerial = await allocateNextSerial();

        try {
          const created = await prisma.employee.create({
            data: {
              ...employeeFields,
              serialNumber: assignedSerial,
              employeeId: formatEmployeeId(assignedSerial),
              role: ROLES.EMPLOYEE,
              passwordHash,
            },
          });

          return sanitizeEmployee(created);
        } catch (error) {
          if (error?.code === 'P2002') {
            throw mapUniqueConstraintError(error);
          }
          throw error;
        }
      });
    },

    async update(id, payload) {
      if (!OBJECT_ID_REGEX.test(String(id || ''))) {
        return null;
      }
      const existing = await prisma.employee.findUnique({ where: { id } });
      if (!existing || existing.role === ROLES.SUPER_ADMIN) {
        return null;
      }

      const validation = validateEmployeeInput(payload);
      if (!validation.valid) {
        const error = new Error('Please fix the highlighted validation errors.');
        error.status = 400;
        error.details = validation.errors;
        throw error;
      }

      const { password: _ignoredPassword, ...employeeFields } = validation.value;

      try {
        const updated = await prisma.employee.update({
          where: { id },
          data: employeeFields,
        });
        return sanitizeEmployee(updated);
      } catch (error) {
        if (error?.code === 'P2002') {
          throw mapUniqueConstraintError(error);
        }
        if (error?.code === 'P2025') {
          return null;
        }
        throw error;
      }
    },

    async remove(id) {
      if (!OBJECT_ID_REGEX.test(String(id || ''))) {
        return false;
      }
      const existing = await prisma.employee.findUnique({ where: { id } });
      if (!existing || existing.role === ROLES.SUPER_ADMIN) {
        return false;
      }
      try {
        await prisma.employee.delete({ where: { id } });
        return true;
      } catch (error) {
        if (error?.code === 'P2025') {
          return false;
        }
        throw error;
      }
    },

    async ensureDefaultAdmin({ employeeId, name, email, password }) {
      const existingSuperAdmin = await prisma.employee.findFirst({
        where: { role: ROLES.SUPER_ADMIN },
      });
      if (existingSuperAdmin) {
        return sanitizeEmployee(existingSuperAdmin);
      }

      const legacyAdmin = await prisma.employee.findFirst({
        where: { role: 'ADMIN' },
      });
      if (legacyAdmin) {
        const upgraded = await prisma.employee.update({
          where: { id: legacyAdmin.id },
          data: { role: ROLES.SUPER_ADMIN },
        });
        return sanitizeEmployee(upgraded);
      }

      if (!email || !password) {
        return null;
      }

      const passwordHash = await hashPassword(password);
      const created = await prisma.employee.create({
        data: {
          employeeId: (employeeId || 'ADMIN-001').trim().toUpperCase(),
          name: name || 'Super Administrator',
          email: email.trim().toLowerCase(),
          phone: '0000000000',
          gender: 'Prefer not to say',
          address: 'Corporate Headquarters',
          role: ROLES.SUPER_ADMIN,
          passwordHash,
        },
      });
      return sanitizeEmployee(created);
    },

    async authenticateDetailed({ identifier, password, role }) {
      if (!identifier || !password) {
        return { user: null, reason: 'invalid_input' };
      }
      const trimmed = identifier.trim();
      const emailLookup = trimmed.toLowerCase();
      const employeeIdLookup = trimmed.toUpperCase();

      const user =
        role === ROLES.SUPER_ADMIN
          ? await prisma.employee.findFirst({
              where: { email: emailLookup, role: ROLES.SUPER_ADMIN },
            })
          : await prisma.employee.findFirst({
              where: {
                role: { in: [ROLES.EMPLOYEE, 'EMPLOYEE'] },
                OR: [{ email: emailLookup }, { employeeId: employeeIdLookup }],
              },
            });

      if (!user) {
        return { user: null, reason: 'not_found' };
      }
      if (!user.passwordHash) {
        return { user: null, reason: 'no_password' };
      }

      const valid = await verifyPassword(password, user.passwordHash);
      return valid
        ? { user: sanitizeEmployee(user), reason: 'ok' }
        : { user: null, reason: 'invalid_password' };
    },

    async recordLoginEvent({
      user,
      identifier,
      role,
      portal,
      status,
      reason,
      ipAddress,
      userAgent,
    }) {
      if (status === 'success' && user?.id) {
        await prisma.employee.update({
          where: { id: user.id },
          data: { lastLoginAt: new Date() },
        });
      }

      return prisma.loginHistory.create({
        data: {
          userId: user?.id ?? null,
          identifier: String(identifier || '').trim(),
          employeeId: user?.employeeId ?? null,
          email: user?.email ?? null,
          role,
          portal,
          status,
          reason: reason || null,
          ipAddress: ipAddress || null,
          userAgent: userAgent || null,
        },
      });
    },

    async listLoginHistory({ limit = 50 } = {}) {
      return prisma.loginHistory.findMany({
        orderBy: { createdAt: 'desc' },
        take: limit,
      });
    },

    async authenticate({ identifier, password, role }) {
      const result = await this.authenticateDetailed({ identifier, password, role });
      return result.user;
    },

    async createPasswordResetToken({ email, identifier, role, ttlMinutes = 30 }) {
      const rawLookup = typeof (identifier ?? email) === 'string'
        ? (identifier ?? email).trim()
        : '';
      if (!rawLookup) {
        return null;
      }

      const normalizedEmail = rawLookup.toLowerCase();
      const normalizedId = rawLookup.toUpperCase();

      const user =
        role === ROLES.SUPER_ADMIN
          ? await prisma.employee.findFirst({
              where: { email: normalizedEmail, role: ROLES.SUPER_ADMIN },
            })
          : await prisma.employee.findFirst({
              where: {
                role: { in: [ROLES.EMPLOYEE, 'EMPLOYEE'] },
                OR: [{ email: normalizedEmail }, { employeeId: normalizedId }],
              },
            });

      if (!user) {
        return null;
      }

      const { rawToken, tokenHash, otpCode, otpHash } = generateResetToken(user.id);
      const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

      await prisma.passwordResetToken.create({
        data: {
          tokenHash,
          otpHash,
          employeeId: user.id,
          expiresAt,
          usedAt: null,
        },
      });

      return { user: sanitizeEmployee(user), rawToken, otpCode };
    },

    async resetPasswordWithToken({ rawToken, email, identifier, otpCode, role, newPassword }) {
      let tokenRecord = null;

      if (rawToken) {
        const tokenHash = hashResetToken(rawToken);
        tokenRecord = await prisma.passwordResetToken.findUnique({
          where: { tokenHash },
          include: { employee: true },
        });
      } else if (otpCode && (email || identifier)) {
        const rawLookup = String(identifier ?? email).trim();
        const normalizedEmail = rawLookup.toLowerCase();
        const normalizedId = rawLookup.toUpperCase();

        const user =
          role === ROLES.SUPER_ADMIN
            ? await prisma.employee.findFirst({
                where: { email: normalizedEmail, role: ROLES.SUPER_ADMIN },
              })
            : await prisma.employee.findFirst({
                where: {
                  role: { in: [ROLES.EMPLOYEE, 'EMPLOYEE'] },
                  OR: [{ email: normalizedEmail }, { employeeId: normalizedId }],
                },
              });

        if (user) {
          const expectedOtpHash = hashOtpCode(user.id, otpCode);
          tokenRecord = await prisma.passwordResetToken.findFirst({
            where: {
              employeeId: user.id,
              otpHash: expectedOtpHash,
            },
            orderBy: { createdAt: 'desc' },
            include: { employee: true },
          });
        }
      }

      if (!tokenRecord || tokenRecord.usedAt || tokenRecord.expiresAt <= new Date()) {
        const error = new Error('This password reset code or link is invalid or has expired.');
        error.status = 400;
        throw error;
      }

      const passwordHash = await hashPassword(newPassword);

      await prisma.passwordResetToken.update({
        where: { id: tokenRecord.id },
        data: { usedAt: new Date() },
      });

      const updatedUser = await prisma.employee.update({
        where: { id: tokenRecord.employeeId },
        data: { passwordHash },
      });

      return sanitizeEmployee(updatedUser);
    },

    async changePassword({ userId, currentPassword, newPassword }) {
      if (!OBJECT_ID_REGEX.test(String(userId || ''))) {
        const error = new Error('Account not found.');
        error.status = 404;
        throw error;
      }
      const user = await prisma.employee.findUnique({ where: { id: userId } });
      if (!user) {
        const error = new Error('Account not found.');
        error.status = 404;
        throw error;
      }

      if (user.passwordHash) {
        const valid = await verifyPassword(currentPassword || '', user.passwordHash);
        if (!valid) {
          const error = new Error('Current password is incorrect.');
          error.status = 401;
          error.details = { currentPassword: 'Current password is incorrect.' };
          throw error;
        }
      }

      const passwordHash = await hashPassword(newPassword);
      const updated = await prisma.employee.update({
        where: { id: user.id },
        data: { passwordHash },
      });
      return sanitizeEmployee(updated);
    },

    async close() {
      if (ownsClient) {
        await prisma.$disconnect();
      }
    },
  };
}
