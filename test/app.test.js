import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app.js';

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
  url.pathname = '/employeesform_api_test';
  return url.toString();
}

function extractCookie(setCookieHeader) {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0];
}

describe('EmployeesForm API, Serial IDs & RBAC (Prisma + MongoDB)', () => {
  let prisma;
  let app;
  let server;
  let baseUrl;
  let sentEmails;

  before(async () => {
    prisma = new PrismaClient({
      datasources: { db: { url: getTestDatabaseUrl() } },
    });
    sentEmails = [];

    app = createApp({
      prisma,
      sessionSecret: 'test-session-secret',
      appUrl: 'http://localhost:3000',
      sendEmail: async (message) => {
        sentEmails.push(message);
      },
    });

    await app.store.checkConnection();

    server = await new Promise((resolveServer) => {
      const s = app.listen(0, '127.0.0.1', () => resolveServer(s));
    });

    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  beforeEach(async () => {
    sentEmails = [];
    await prisma.loginHistory.deleteMany();
    await prisma.passwordResetToken.deleteMany();
    await prisma.sequenceCounter.deleteMany();
    await prisma.employee.deleteMany();
    await app.store.ensureDefaultAdmin({
      employeeId: 'ADMIN-001',
      name: 'Super Administrator',
      email: 'admin@simpleinvoicing.in',
      password: 'AdminPassword123',
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolveClose) => server.close(resolveClose));
    }
    await prisma?.$disconnect();
  });

  it('auto-generates serial Employee IDs, checks DB health, and enforces super_admin RBAC', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { status: 'ok', database: 'connected' });

    const nextRes = await fetch(`${baseUrl}/api/employees/next-id`);
    assert.equal(nextRes.status, 200);
    assert.equal((await nextRes.json()).nextEmployeeId, 'EMP-0001');

    const unauthAdminPage = await fetch(`${baseUrl}/admin.html`, {
      redirect: 'manual',
    });
    assert.equal(unauthAdminPage.status, 302);
    assert.equal(unauthAdminPage.headers.get('location'), '/admin-login.html');

    const unauthListRes = await fetch(`${baseUrl}/api/employees`);
    assert.equal(unauthListRes.status, 401);

    const create1 = await fetch(`${baseUrl}/api/employees`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Ada Lovelace',
        email: 'Ada@Example.com',
        phone: '+1 555 010 9988',
        gender: 'Female',
        address: '10 Analytical Engine Way, London',
      }),
    });
    assert.equal(create1.status, 201);
    const created1 = await create1.json();
    assert.equal(created1.employee.employeeId, 'EMP-0001');
    assert.equal(created1.employee.serialNumber, 1);

    const create2 = await fetch(`${baseUrl}/api/employees`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alan Turing',
        email: 'alan@example.com',
        phone: '+1 555 010 8877',
        gender: 'Male',
        address: '20 Bletchley Park, Milton Keynes',
      }),
    });
    assert.equal(create2.status, 201);
    const created2 = await create2.json();
    assert.equal(created2.employee.employeeId, 'EMP-0002');
    assert.equal(created2.employee.serialNumber, 2);

    const unauthSerialIdsRes = await fetch(`${baseUrl}/api/employees/serial-ids`);
    assert.equal(unauthSerialIdsRes.status, 401);

    const landingHtml = await (await fetch(`${baseUrl}/`)).text();
    assert.match(landingHtml, /Employee Sign In/);
    assert.match(landingHtml, /corner-admin-btn/);
    assert.doesNotMatch(landingHtml, /System Directory/);

    const signupHtml = await (await fetch(`${baseUrl}/signup.html`)).text();
    assert.match(signupHtml, /Employee Sign Up/);

    const adminLoginRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@simpleinvoicing.in',
        password: 'AdminPassword123',
      }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminCookie = extractCookie(adminLoginRes.headers.get('set-cookie'));

    const serialIdsRes = await fetch(`${baseUrl}/api/employees/serial-ids`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(serialIdsRes.status, 200);
    const serialIdsBody = await serialIdsRes.json();
    assert.deepEqual(
      serialIdsBody.employees.map((e) => e.employeeId),
      ['EMP-0001', 'EMP-0002']
    );

    const updateRes = await fetch(
      `${baseUrl}/api/employees/${created1.employee.id}`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
        },
        body: JSON.stringify({
          name: 'Ada King-Noel',
          email: 'ada@example.com',
          phone: '+1 555 010 0000',
          gender: 'Female',
          address: '12 Analytical Engine Way, London',
        }),
      }
    );
    assert.equal(updateRes.status, 200);
    const updatedBody = await updateRes.json();
    assert.equal(updatedBody.employee.employeeId, 'EMP-0001');
    assert.equal(updatedBody.employee.name, 'Ada King-Noel');

    const exportRes = await fetch(`${baseUrl}/api/employees/export`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(exportRes.status, 200);
    const csvText = await exportRes.text();
    assert.match(csvText, /"EMP-0001","Ada King-Noel","ada@example\.com"/);

    const loginHistoryRes = await fetch(`${baseUrl}/api/admin/login-history`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(loginHistoryRes.status, 200);
    const loginHistoryBody = await loginHistoryRes.json();
    assert.equal(loginHistoryBody.logs.length, 1);
    assert.equal(loginHistoryBody.logs[0].portal, 'admin');
    assert.equal(loginHistoryBody.logs[0].status, 'success');

    const delRes = await fetch(
      `${baseUrl}/api/employees/${created1.employee.id}`,
      { method: 'DELETE', headers: { Cookie: adminCookie } }
    );
    assert.equal(delRes.status, 204);
  });

  it('blocks employee role from admin endpoints/pages and supports forgot/reset password login by serial ID', async () => {
    const empCreateRes = await fetch(`${baseUrl}/api/employees`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Grace Hopper',
        email: 'grace@example.com',
        phone: '+1 555 011 2233',
        gender: 'Female',
        address: '42 Compiler Rd, Arlington, VA',
      }),
    });
    const { employee } = await empCreateRes.json();
    assert.equal(employee.employeeId, 'EMP-0001');

    const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'EMP-0001',
        portal: 'employee',
      }),
    });
    assert.equal(forgotRes.status, 200);
    assert.equal(sentEmails.length, 1);
    assert.match(sentEmails[0].otpCode, /^\d{6}$/);

    const resetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        portal: 'employee',
        identifier: 'EMP-0001',
        otpCode: sentEmails[0].otpCode,
        password: 'NewPassword99',
        confirmPassword: 'NewPassword99',
      }),
    });
    assert.equal(resetRes.status, 200);

    const loginRes = await fetch(`${baseUrl}/api/auth/employee/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'EMP-0001',
        password: 'NewPassword99',
      }),
    });
    assert.equal(loginRes.status, 200);
    const empCookie = extractCookie(loginRes.headers.get('set-cookie'));

    const changePwRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: empCookie },
      body: JSON.stringify({
        currentPassword: 'NewPassword99',
        password: 'FinalPassword100',
        confirmPassword: 'FinalPassword100',
      }),
    });
    assert.equal(changePwRes.status, 200);

    const reloginRes = await fetch(`${baseUrl}/api/auth/employee/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'grace@example.com',
        password: 'FinalPassword100',
      }),
    });
    assert.equal(reloginRes.status, 200);

    const forbiddenAdminPage = await fetch(`${baseUrl}/admin.html`, {
      headers: { Cookie: empCookie },
      redirect: 'manual',
    });
    assert.equal(forbiddenAdminPage.status, 403);

    const forbiddenList = await fetch(`${baseUrl}/api/employees`, {
      headers: { Cookie: empCookie },
    });
    assert.equal(forbiddenList.status, 403);

    const forbiddenSerialIds = await fetch(`${baseUrl}/api/employees/serial-ids`, {
      headers: { Cookie: empCookie },
    });
    assert.equal(forbiddenSerialIds.status, 403);
  });

  it('rejects invalid employee payloads', async () => {
    const invalidEmployeeRes = await fetch(`${baseUrl}/api/employees`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'A',
        email: 'not-an-email',
        phone: '12',
        gender: '',
        address: 'abc',
      }),
    });
    assert.equal(invalidEmployeeRes.status, 400);
    const body = await invalidEmployeeRes.json();
    assert.ok(body.details.name);
    assert.ok(body.details.email);
    assert.ok(body.details.phone);
    assert.ok(body.details.gender);
    assert.ok(body.details.address);
  });
});
