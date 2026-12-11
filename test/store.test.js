import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { ROLES, createEmployeeStore, validateEmployeeInput } from '../src/store.js';

try {
  process.loadEnvFile();
} catch (error) {
  if (error?.code !== 'ENOENT') {
    throw error;
  }
}

function getTestDatabaseUrl() {
  if (process.env.TEST_DATABASE_URL) {
    return process.env.TEST_DATABASE_URL;
  }
  const url = new URL(process.env.DATABASE_URL || 'mongodb://127.0.0.1:27017/employeesform');
  url.pathname = '/employeesform_store_test';
  return url.toString();
}

describe('Employee Store (Prisma + MongoDB)', () => {
  let prisma;
  let store;

  before(async () => {
    prisma = new PrismaClient({
      datasources: { db: { url: getTestDatabaseUrl() } },
    });
    store = createEmployeeStore({ prisma });
    await store.checkConnection();
  });

  beforeEach(async () => {
    await prisma.loginHistory.deleteMany();
    await prisma.passwordResetToken.deleteMany();
    await prisma.sequenceCounter.deleteMany();
    await prisma.employee.deleteMany();
  });

  after(async () => {
    await prisma?.$disconnect();
  });

  it('verifies database connectivity', async () => {
    assert.equal(await store.checkConnection(), true);
  });

  it('normalizes valid employee input across all 5 user-supplied fields', () => {
    const result = validateEmployeeInput({
      name: '  Grace Hopper  ',
      email: ' GRACE@EXAMPLE.COM ',
      phone: ' +1 (555) 234-5678 ',
      gender: 'Female',
      address: '  42 Computing Way, Arlington, VA  ',
    });

    assert.equal(result.valid, true);
    assert.deepEqual(result.value, {
      name: 'Grace Hopper',
      email: 'grace@example.com',
      phone: '+1 (555) 234-5678',
      gender: 'Female',
      address: '42 Computing Way, Arlington, VA',
    });
  });

  it('rejects invalid input for all required fields', () => {
    const result = validateEmployeeInput({
      name: 'A',
      email: 'bad-email',
      phone: '123',
      gender: 'Other',
      address: '123',
    });

    assert.equal(result.valid, false);
    assert.ok(result.errors.name);
    assert.ok(result.errors.email);
    assert.ok(result.errors.phone);
    assert.ok(result.errors.gender);
    assert.ok(result.errors.address);
  });

  it('generates sequential unique Employee IDs, rolls back counter on duplicate email, and supports CRUD', async () => {
    const preview1 = await store.getNextEmployeeIdPreview();
    assert.equal(preview1.nextEmployeeId, 'EMP-0001');

    const first = await store.create({
      name: 'First User',
      email: 'first@example.com',
      phone: '555-234-5678',
      gender: 'Male',
      address: '100 First Ave, New York, NY',
    });
    assert.equal(first.serialNumber, 1);
    assert.equal(first.employeeId, 'EMP-0001');
    assert.equal(first.role, ROLES.EMPLOYEE);
    assert.equal('passwordHash' in first, false);

    await assert.rejects(
      () =>
        store.create({
          name: 'Duplicate Email User',
          email: 'first@example.com',
          phone: '555-111-2222',
          gender: 'Female',
          address: '300 Third Rd, Seattle, WA',
        }),
      (err) => err.status === 409 && Boolean(err.details?.email)
    );

    const [second, third] = await Promise.all([
      store.create({
        name: 'Second User',
        email: 'second@example.com',
        phone: '555-876-5432',
        gender: 'Non-binary',
        address: '200 Second St, Austin, TX',
      }),
      store.create({
        name: 'Third User',
        email: 'third@example.com',
        phone: '555-999-0000',
        gender: 'Female',
        address: '300 Third Ave, Boston, MA',
      }),
    ]);

    assert.equal(second.employeeId, 'EMP-0002');
    assert.equal(third.employeeId, 'EMP-0003');

    const serialList = await store.listSerialIds();
    assert.deepEqual(
      serialList.map((e) => e.employeeId),
      ['EMP-0001', 'EMP-0002', 'EMP-0003']
    );

    const updated = await store.update(first.id, {
      name: 'First User Updated',
      email: 'first@example.com',
      phone: '555-234-9999',
      gender: 'Male',
      address: '101 Updated Ave, New York, NY',
    });
    assert.equal(updated.employeeId, 'EMP-0001');
    assert.equal(updated.name, 'First User Updated');

    const removed = await store.remove(first.id);
    assert.equal(removed, true);
    assert.equal(await store.remove('non-existent'), false);

    const fourth = await store.create({
      name: 'Fourth User',
      email: 'fourth@example.com',
      phone: '555-333-4444',
      gender: 'Male',
      address: '400 Fourth Blvd, Chicago, IL',
    });
    assert.equal(fourth.employeeId, 'EMP-0004');
  });

  it('authenticates employees by generated serial ID and supports password reset tokens', async () => {
    const admin = await store.ensureDefaultAdmin({
      employeeId: 'ADMIN-001',
      name: 'Super Admin',
      email: 'admin@example.com',
      password: 'AdminPassword1',
    });
    assert.equal(admin.role, ROLES.SUPER_ADMIN);

    const ada = await store.create({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      phone: '555-222-3333',
      gender: 'Female',
      address: '10 Engine Way, London',
      password: 'InitialPassword1',
    });
    assert.equal(ada.employeeId, 'EMP-0001');

    const empAuthById = await store.authenticate({
      identifier: 'emp-0001',
      password: 'InitialPassword1',
      role: ROLES.EMPLOYEE,
    });
    assert.equal(empAuthById?.email, 'ada@example.com');

    const crossRoleAttempt = await store.authenticate({
      identifier: 'ada@example.com',
      password: 'InitialPassword1',
      role: ROLES.SUPER_ADMIN,
    });
    assert.equal(crossRoleAttempt, null);

    const reset = await store.createPasswordResetToken({
      email: 'ada@example.com',
      role: ROLES.EMPLOYEE,
    });
    assert.ok(reset?.rawToken);
    assert.match(reset?.otpCode, /^\d{6}$/);

    await store.resetPasswordWithToken({
      identifier: 'EMP-0001',
      otpCode: reset.otpCode,
      role: ROLES.EMPLOYEE,
      newPassword: 'UpdatedPassword2',
    });

    await store.changePassword({
      userId: ada.id,
      currentPassword: 'UpdatedPassword2',
      newPassword: 'ChangedPassword3',
    });

    assert.equal(
      (
        await store.authenticate({
          identifier: 'EMP-0001',
          password: 'ChangedPassword3',
          role: ROLES.EMPLOYEE,
        })
      )?.employeeId,
      'EMP-0001'
    );

    await store.recordLoginEvent({
      user: ada,
      identifier: 'EMP-0001',
      role: ROLES.EMPLOYEE,
      portal: 'employee',
      status: 'success',
      reason: 'ok',
    });
    const logs = await store.listLoginHistory();
    assert.equal(logs.length, 1);
    assert.equal(logs[0].employeeId, 'EMP-0001');
    const refreshedAda = await store.findById(ada.id);
    assert.ok(refreshedAda.lastLoginAt);

    await assert.rejects(
      () =>
        store.resetPasswordWithToken({
          rawToken: reset.rawToken,
          newPassword: 'AnotherPassword3',
        }),
      (err) => err.status === 400
    );
  });
});
