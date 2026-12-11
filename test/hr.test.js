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
  url.pathname = '/employeesform_hr_test';
  return url.toString();
}

function extractCookie(setCookieHeader) {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0];
}

describe('HR Portal 9-Module Suite & RBAC (Prisma + MongoDB)', () => {
  let prisma;
  let app;
  let server;
  let baseUrl;

  before(async () => {
    prisma = new PrismaClient({
      datasources: { db: { url: getTestDatabaseUrl() } },
    });
    app = createApp({
      prisma,
      sessionSecret: 'test-hr-secret',
      sendEmail: async () => {},
    });
    await app.store.checkConnection();
    server = await new Promise((resolveServer) => {
      const s = app.listen(0, '127.0.0.1', () => resolveServer(s));
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(async () => {
    await prisma.supportTicket.deleteMany();
    await prisma.recognitionPost.deleteMany();
    await prisma.learningEnrollment.deleteMany();
    await prisma.performanceReview.deleteMany();
    await prisma.expenseClaim.deleteMany();
    await prisma.payrollRecord.deleteMany();
    await prisma.attendanceRecord.deleteMany();
    await prisma.leaveRequest.deleteMany();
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

  it('supports all 9 HR modules end-to-end with strict RBAC', async () => {
    const unauth = await fetch(`${baseUrl}/api/hr/leaves`);
    assert.equal(unauth.status, 401);

    // Create two employees with passwords
    const emp1Res = await fetch(`${baseUrl}/api/employees`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alice Employee',
        email: 'alice@company.com',
        phone: '555-111-2222',
        gender: 'Female',
        address: '100 Main St, Austin, TX',
        password: 'Password123',
      }),
    });
    const { employee: emp1 } = await emp1Res.json();

    const emp2Res = await fetch(`${baseUrl}/api/employees`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Bob Colleague',
        email: 'bob@company.com',
        phone: '555-333-4444',
        gender: 'Male',
        address: '200 Oak Ave, Austin, TX',
        password: 'Password123',
      }),
    });
    const { employee: emp2 } = await emp2Res.json();

    // Sign in as Alice (employee) and Super Admin
    const aliceLogin = await fetch(`${baseUrl}/api/auth/employee/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: emp1.employeeId, password: 'Password123' }),
    });
    const aliceCookie = extractCookie(aliceLogin.headers.get('set-cookie'));

    const bobLogin = await fetch(`${baseUrl}/api/auth/employee/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: emp2.employeeId, password: 'Password123' }),
    });
    const bobCookie = extractCookie(bobLogin.headers.get('set-cookie'));

    const adminLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@simpleinvoicing.in',
        password: 'AdminPassword123',
      }),
    });
    const adminCookie = extractCookie(adminLogin.headers.get('set-cookie'));

    // 1. Leave Management + RBAC
    const leaveCreate = await fetch(`${baseUrl}/api/hr/leaves`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        leaveType: 'Annual',
        startDate: '2026-12-20',
        endDate: '2026-12-22',
        reason: 'Family holiday trip',
      }),
    });
    assert.equal(leaveCreate.status, 201);
    const { request: leaveReq } = await leaveCreate.json();
    assert.equal(leaveReq.days, 3);

    const forbiddenLeaveReview = await fetch(
      `${baseUrl}/api/hr/leaves/${leaveReq.id}/review`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
        body: JSON.stringify({ status: 'approved' }),
      }
    );
    assert.equal(forbiddenLeaveReview.status, 403);

    const adminLeaveApprove = await fetch(
      `${baseUrl}/api/hr/leaves/${leaveReq.id}/review`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ status: 'approved', reviewerNote: 'Enjoy!' }),
      }
    );
    assert.equal(adminLeaveApprove.status, 200);

    const aliceLeaves = await (
      await fetch(`${baseUrl}/api/hr/leaves`, { headers: { Cookie: aliceCookie } })
    ).json();
    assert.equal(aliceLeaves.balances.find((b) => b.leaveType === 'Annual').remaining, 17);

    const bobLeaves = await (
      await fetch(`${baseUrl}/api/hr/leaves`, { headers: { Cookie: bobCookie } })
    ).json();
    assert.equal(bobLeaves.requests.length, 0);

    // 2. Attendance Management
    const checkIn = await fetch(`${baseUrl}/api/hr/attendance/check-in`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ status: 'remote', notes: 'Working from home' }),
    });
    assert.equal(checkIn.status, 201);
    const checkOut = await fetch(`${baseUrl}/api/hr/attendance/check-out`, {
      method: 'POST',
      headers: { Cookie: aliceCookie },
    });
    assert.equal(checkOut.status, 200);

    // 3. Payroll Management
    const forbiddenPay = await fetch(`${baseUrl}/api/hr/payroll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ employeeId: emp1.id, payPeriod: '2026-12', baseSalary: 5000 }),
    });
    assert.equal(forbiddenPay.status, 403);

    const createPay = await fetch(`${baseUrl}/api/hr/payroll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        employeeId: emp1.id,
        payPeriod: '2026-12',
        baseSalary: 6000,
        allowances: 500,
        deductions: 300,
        status: 'paid',
      }),
    });
    assert.equal(createPay.status, 201);
    const { record: payRec } = await createPay.json();
    assert.equal(payRec.netPay, 6200);

    const bobPay = await (
      await fetch(`${baseUrl}/api/hr/payroll`, { headers: { Cookie: bobCookie } })
    ).json();
    assert.equal(bobPay.records.length, 0);

    // 4. Travel & Expense Management
    const expCreate = await fetch(`${baseUrl}/api/hr/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        title: 'Client Flight',
        category: 'Travel',
        amount: 320.5,
        expenseDate: '2026-12-05',
        description: 'Round trip flight',
      }),
    });
    assert.equal(expCreate.status, 201);
    const { claim } = await expCreate.json();

    const expReview = await fetch(`${baseUrl}/api/hr/expenses/${claim.id}/review`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ status: 'reimbursed' }),
    });
    assert.equal(expReview.status, 200);

    // 5. Performance Management
    const perfCreate = await fetch(`${baseUrl}/api/hr/performance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ cycle: '2026-Q4', goalTitle: 'Ship HR Portal' }),
    });
    assert.equal(perfCreate.status, 201);
    const { review: goal } = await perfCreate.json();

    const perfPatch = await fetch(`${baseUrl}/api/hr/performance/${goal.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ progress: 100, status: 'submitted' }),
    });
    assert.equal(perfPatch.status, 200);

    // 6. Learning & Development (LMS)
    const enroll = await fetch(`${baseUrl}/api/hr/learning/enroll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ courseCode: 'SEC-101' }),
    });
    assert.equal(enroll.status, 201);
    const { enrollment } = await enroll.json();

    const lmsProgress = await fetch(`${baseUrl}/api/hr/learning/${enrollment.id}/progress`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({ progress: 100 }),
    });
    assert.equal(lmsProgress.status, 200);
    assert.equal((await lmsProgress.json()).enrollment.status, 'completed');

    // 7. Engagement & Recognition
    const kudos = await fetch(`${baseUrl}/api/hr/recognitions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        recipientId: emp2.id,
        title: 'Great Teamwork!',
        message: 'Thanks Bob for helping with the deployment.',
      }),
    });
    assert.equal(kudos.status, 201);
    const { post } = await kudos.json();
    const likeRes = await fetch(`${baseUrl}/api/hr/recognitions/${post.id}/like`, {
      method: 'POST',
      headers: { Cookie: bobCookie },
    });
    assert.equal((await likeRes.json()).post.likes, 1);

    // 8. Directory & Org Chart (non-PII + admin assignment)
    const orgPatch = await fetch(`${baseUrl}/api/hr/directory/${emp2.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        department: 'Engineering',
        jobTitle: 'Staff Engineer',
        managerId: emp1.id,
      }),
    });
    assert.equal(orgPatch.status, 200);

    const dirRes = await (
      await fetch(`${baseUrl}/api/hr/directory`, { headers: { Cookie: aliceCookie } })
    ).json();
    const bobEntry = dirRes.directory.find((d) => d.id === emp2.id);
    assert.equal(bobEntry.department, 'Engineering');
    assert.equal(bobEntry.managerId, emp1.id);
    assert.equal('phone' in bobEntry, false);
    assert.equal('address' in bobEntry, false);

    // 9. Service Desk & Tickets
    const tktRes = await fetch(`${baseUrl}/api/hr/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: aliceCookie },
      body: JSON.stringify({
        category: 'IT',
        priority: 'high',
        subject: 'VPN token expired',
        description: 'Unable to connect to corporate VPN.',
      }),
    });
    assert.equal(tktRes.status, 201);
    const { ticket } = await tktRes.json();
    assert.equal(ticket.ticketNumber, 'TKT-0001');

    const tktResolve = await fetch(`${baseUrl}/api/hr/tickets/${ticket.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ status: 'resolved', resolutionNote: 'Renewed VPN token' }),
    });
    assert.equal(tktResolve.status, 200);
    assert.equal((await tktResolve.json()).ticket.status, 'resolved');
  });
});
