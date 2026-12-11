import express from 'express';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SESSION_COOKIE_NAME,
  buildClearSessionCookie,
  buildSessionCookie,
  parseCookies,
  signSessionToken,
  verifySessionToken,
} from './auth.js';
import { createEmailSender } from './mailer.js';
import { createHrRouter } from './hrRoutes.js';
import { ROLES, createEmployeeStore } from './store.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, '..', 'public');
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeCsvCell(value) {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replaceAll('"', '""')}"`;
}

function buildEmployeesCsv(employees) {
  const headers = ['Employee ID', 'Name', 'Email', 'Phone Number', 'Gender', 'Address', 'Submitted At'];
  const rows = employees.map((emp) => [
    emp.employeeId,
    emp.name,
    emp.email,
    emp.phone,
    emp.gender,
    emp.address,
    emp.createdAt instanceof Date ? emp.createdAt.toISOString() : String(emp.createdAt || ''),
  ]);
  return [headers, ...rows]
    .map((row) => row.map(sanitizeCsvCell).join(','))
    .join('\r\n');
}

/**
 * Create and configure the Express application.
 */
export function createApp({
  databaseUrl,
  prisma,
  sendEmail,
  sessionSecret = process.env.SESSION_SECRET || 'employeeform-dev-session-secret',
  appUrl = process.env.APP_URL || 'http://localhost:3000',
} = {}) {
  const app = express();
  const store = createEmployeeStore({ databaseUrl, prisma });
  const mailer = sendEmail ?? createEmailSender();

  app.use(express.json());

  function getSession(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    return verifySessionToken(token, sessionSecret);
  }

  function isEmployeeRole(role) {
    return role === ROLES.EMPLOYEE || role === 'EMPLOYEE';
  }

  function requireSuperAdminApi(req, res, next) {
    const session = getSession(req);
    if (!session) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (session.role !== ROLES.SUPER_ADMIN) {
      res.status(403).json({ error: 'Forbidden: super_admin role required.' });
      return;
    }
    req.session = session;
    next();
  }

  // Strictly guard admin UI routes before static file serving
  app.get(['/admin', '/admin.html'], (req, res, next) => {
    const session = getSession(req);
    if (!session) {
      res.redirect('/admin-login.html');
      return;
    }
    if (session.role !== ROLES.SUPER_ADMIN) {
      res.status(403).send('Forbidden: super_admin role required.');
      return;
    }
    if (req.path === '/admin') {
      res.sendFile(join(PUBLIC_DIR, 'admin.html'));
      return;
    }
    next();
  });

  app.get(['/employee', '/employee.html'], (req, res, next) => {
    const session = getSession(req);
    if (!session) {
      res.redirect('/login.html');
      return;
    }
    if (session.role === ROLES.SUPER_ADMIN) {
      res.redirect('/admin.html');
      return;
    }
    if (!isEmployeeRole(session.role)) {
      res.status(403).send('Forbidden.');
      return;
    }
    if (req.path === '/employee') {
      res.sendFile(join(PUBLIC_DIR, 'employee.html'));
      return;
    }
    next();
  });

  app.get('/admin-login', (_req, res) => {
    res.sendFile(join(PUBLIC_DIR, 'admin-login.html'));
  });

  app.get(['/login', '/login.html'], (_req, res) => {
    res.sendFile(join(PUBLIC_DIR, 'index.html'));
  });

  app.get(['/signup', '/signup.html', '/register', '/register.html'], (_req, res) => {
    res.sendFile(join(PUBLIC_DIR, 'signup.html'));
  });

  app.use(express.static(PUBLIC_DIR));

  app.get('/api/health', async (_req, res) => {
    try {
      await store.checkConnection();
      res.json({ status: 'ok', database: 'connected' });
    } catch {
      res.status(503).json({ status: 'error', database: 'disconnected' });
    }
  });

  app.get('/api/employees/next-id', async (_req, res, next) => {
    try {
      const preview = await store.getNextEmployeeIdPreview();
      res.json(preview);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/employees/serial-ids', requireSuperAdminApi, async (_req, res, next) => {
    try {
      const employees = await store.listSerialIds();
      res.json({ employees });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/admin/login-history', requireSuperAdminApi, async (_req, res, next) => {
    try {
      const logs = await store.listLoginHistory();
      res.json({ logs });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/auth/me', async (req, res, next) => {
    try {
      const session = getSession(req);
      if (!session) {
        res.status(401).json({ error: 'Not authenticated.' });
        return;
      }
      const user = await store.findById(session.sub);
      if (!user) {
        res.setHeader('Set-Cookie', buildClearSessionCookie());
        res.status(401).json({ error: 'Session expired.' });
        return;
      }
      res.json({ user });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/employee/login', async (req, res, next) => {
    try {
      const identifier =
        typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
      const password =
        typeof req.body?.password === 'string' ? req.body.password : '';

      const details = {};
      if (!identifier) details.identifier = 'Email or Employee ID is required.';
      if (!password) details.password = 'Password is required.';
      if (Object.keys(details).length > 0) {
        res.status(400).json({ error: 'Please fill in all required fields.', details });
        return;
      }

      const { user, reason } = await store.authenticateDetailed({
        identifier,
        password,
        role: ROLES.EMPLOYEE,
      });

      await store.recordLoginEvent({
        user,
        identifier,
        role: ROLES.EMPLOYEE,
        portal: 'employee',
        status: user ? 'success' : 'failed',
        reason,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      if (!user) {
        const errorMessage =
          reason === 'no_password'
            ? 'No password is set for this account yet. Use Forgot password below to set your password.'
            : 'Invalid employee credentials.';
        res.status(401).json({ error: errorMessage });
        return;
      }

      const token = signSessionToken({ userId: user.id, role: ROLES.EMPLOYEE }, sessionSecret);
      res.setHeader('Set-Cookie', buildSessionCookie(token));
      res.json({ user });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/admin/login', async (req, res, next) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      const details = {};
      if (!EMAIL_REGEX.test(email)) details.email = 'Please enter a valid work email.';
      if (!password) details.password = 'Password is required.';
      if (Object.keys(details).length > 0) {
        res.status(400).json({ error: 'Please fix the highlighted validation errors.', details });
        return;
      }

      const { user, reason } = await store.authenticateDetailed({
        identifier: email,
        password,
        role: ROLES.SUPER_ADMIN,
      });

      await store.recordLoginEvent({
        user,
        identifier: email,
        role: ROLES.SUPER_ADMIN,
        portal: 'admin',
        status: user ? 'success' : 'failed',
        reason,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      if (!user) {
        res.status(401).json({ error: 'Invalid administrator credentials.' });
        return;
      }

      const token = signSessionToken({ userId: user.id, role: ROLES.SUPER_ADMIN }, sessionSecret);
      res.setHeader('Set-Cookie', buildSessionCookie(token));
      res.json({ user });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.setHeader('Set-Cookie', buildClearSessionCookie());
    res.status(204).end();
  });

  app.post('/api/auth/forgot-password', async (req, res, next) => {
    try {
      const identifierInput =
        typeof (req.body?.identifier ?? req.body?.email) === 'string'
          ? (req.body.identifier ?? req.body.email).trim()
          : '';
      const portal = req.body?.portal === 'admin' ? 'admin' : 'employee';

      if (!identifierInput || (portal === 'admin' && !EMAIL_REGEX.test(identifierInput.toLowerCase()))) {
        res.status(400).json({
          error:
            portal === 'admin'
              ? 'Please enter a valid admin email address.'
              : 'Please enter your Work Email or Employee ID.',
          details: {
            email:
              portal === 'admin'
                ? 'Please enter a valid admin email address.'
                : 'Please enter your Work Email or Employee ID.',
          },
        });
        return;
      }

      const role = portal === 'admin' ? ROLES.SUPER_ADMIN : ROLES.EMPLOYEE;
      const resetData = await store.createPasswordResetToken({
        identifier: identifierInput,
        role,
      });

      if (resetData) {
        const requestOrigin = req.get('host')
          ? `${req.protocol}://${req.get('host')}`
          : appUrl;
        const cleanBase = requestOrigin.replace(/\/+$/, '');
        const resetUrl = `${cleanBase}/reset-password.html?token=${encodeURIComponent(
          resetData.rawToken
        )}&portal=${portal}`;

        try {
          await mailer({
            to: resetData.user.email,
            name: resetData.user.name,
            portal,
            resetUrl,
            otpCode: resetData.otpCode,
          });
        } catch (mailError) {
          const err = new Error(mailError.message || 'Unable to send reset email.');
          err.status = 502;
          throw err;
        }
      }

      res.json({
        message:
          'If an account matching that email/ID exists, a 6-digit reset code and link have been sent to the registered email.',
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/reset-password', async (req, res, next) => {
    try {
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const identifier =
        typeof (req.body?.identifier ?? req.body?.email) === 'string'
          ? (req.body.identifier ?? req.body.email).trim()
          : '';
      const otpCode = typeof req.body?.otpCode === 'string' ? req.body.otpCode.trim() : '';
      const portal = req.body?.portal === 'admin' ? 'admin' : req.body?.portal === 'employee' ? 'employee' : undefined;
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

      const details = {};
      if (!token && (!identifier || !/^\d{6}$/.test(otpCode))) {
        if (!token && !otpCode) {
          details.otpCode = 'Enter the 6-digit verification code from your email.';
        } else if (!token && !/^\d{6}$/.test(otpCode)) {
          details.otpCode = 'Verification code must be 6 digits.';
        }
        if (!token && !identifier) {
          details.email = 'Email or Employee ID is required.';
        }
      }
      if (password.length < 8) details.password = 'Password must be at least 8 characters.';
      if (password !== confirmPassword) {
        details.confirmPassword = 'Passwords do not match.';
      }

      if (Object.keys(details).length > 0) {
        res.status(400).json({
          error: 'Please fix the highlighted validation errors.',
          details,
        });
        return;
      }

      const role = portal === 'admin' ? ROLES.SUPER_ADMIN : portal === 'employee' ? ROLES.EMPLOYEE : undefined;
      const updatedUser = await store.resetPasswordWithToken({
        rawToken: token || undefined,
        identifier: identifier || undefined,
        otpCode: otpCode || undefined,
        role,
        newPassword: password,
      });

      res.json({
        message: 'Your password has been updated. You can now sign in.',
        portal: updatedUser.role === ROLES.SUPER_ADMIN ? 'admin' : 'employee',
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/auth/change-password', async (req, res, next) => {
    try {
      const session = getSession(req);
      if (!session) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      const currentPassword =
        typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

      const details = {};
      if (!currentPassword) {
        details.currentPassword = 'Current password is required.';
      }
      if (password.length < 8) {
        details.password = 'New password must be at least 8 characters.';
      }
      if (password !== confirmPassword) {
        details.confirmPassword = 'Passwords do not match.';
      }

      if (Object.keys(details).length > 0) {
        res.status(400).json({
          error: 'Please fix the highlighted validation errors.',
          details,
        });
        return;
      }

      await store.changePassword({
        userId: session.sub,
        currentPassword,
        newPassword: password,
      });

      res.json({ message: 'Password updated successfully.' });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/employees', requireSuperAdminApi, async (_req, res, next) => {
    try {
      const employees = await store.list();
      res.json({ employees });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/employees/export', requireSuperAdminApi, async (_req, res, next) => {
    try {
      const employees = await store.list();
      const csv = buildEmployeesCsv(employees);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="employees-submissions.csv"'
      );
      res.send(csv);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/employees', async (req, res, next) => {
    try {
      const employee = await store.create(req.body);
      res.status(201).json({ employee });
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/employees/:id', requireSuperAdminApi, async (req, res, next) => {
    try {
      const employee = await store.update(req.params.id, req.body);
      if (!employee) {
        res.status(404).json({ error: 'Employee not found.' });
        return;
      }
      res.json({ employee });
    } catch (error) {
      next(error);
    }
  });

  app.delete('/api/employees/:id', requireSuperAdminApi, async (req, res, next) => {
    try {
      const deleted = await store.remove(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Employee not found.' });
        return;
      }
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  app.use(
    '/api/hr',
    createHrRouter({
      prisma: store.prisma,
      getSession,
      requireSuperAdminApi,
    })
  );

  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    const body = { error: err.message || 'Internal server error' };
    if (err.details) {
      body.details = err.details;
    }
    res.status(status).json(body);
  });

  app.store = store;
  app.close = () => store.close();

  return app;
}
