import { Router } from 'express';
import { COURSE_CATALOG, createHrStore } from './hrStore.js';
import { ROLES } from './store.js';

/**
 * Create Express router for all 9 HR Portal modules with strict RBAC.
 */
export function createHrRouter({ prisma, getSession, requireSuperAdminApi }) {
  const router = Router();
  const hr = createHrStore({ prisma });

  function requireAuth(req, res, next) {
    const session = getSession(req);
    if (!session) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    req.session = session;
    req.isAdmin = session.role === ROLES.SUPER_ADMIN;
    next();
  }

  router.use(requireAuth);

  // 1. Leave Management
  router.get('/leaves', async (req, res, next) => {
    try {
      const [requests, balances] = await Promise.all([
        hr.listLeaveRequests({ userId: req.session.sub, isAdmin: req.isAdmin }),
        req.isAdmin ? Promise.resolve([]) : hr.getLeaveBalances(req.session.sub),
      ]);
      res.json({ requests, balances });
    } catch (error) {
      next(error);
    }
  });

  router.post('/leaves', async (req, res, next) => {
    try {
      const request = await hr.createLeaveRequest(req.session.sub, req.body);
      res.status(201).json({ request });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/leaves/:id/review', requireSuperAdminApi, async (req, res, next) => {
    try {
      const request = await hr.reviewLeaveRequest(req.params.id, req.body || {});
      if (!request) {
        res.status(404).json({ error: 'Leave request not found.' });
        return;
      }
      res.json({ request });
    } catch (error) {
      next(error);
    }
  });

  router.post('/leaves/:id/cancel', async (req, res, next) => {
    try {
      const request = await hr.cancelLeaveRequest(req.params.id, req.session.sub);
      if (!request) {
        res.status(404).json({ error: 'Leave request not found.' });
        return;
      }
      res.json({ request });
    } catch (error) {
      next(error);
    }
  });

  // 2. Attendance Management
  router.get('/attendance', async (req, res, next) => {
    try {
      const records = await hr.listAttendance({
        userId: req.session.sub,
        isAdmin: req.isAdmin,
      });
      res.json({ records });
    } catch (error) {
      next(error);
    }
  });

  router.post('/attendance/check-in', async (req, res, next) => {
    try {
      const record = await hr.checkIn(req.session.sub, req.body);
      res.status(201).json({ record });
    } catch (error) {
      next(error);
    }
  });

  router.post('/attendance/check-out', async (req, res, next) => {
    try {
      const record = await hr.checkOut(req.session.sub);
      res.json({ record });
    } catch (error) {
      next(error);
    }
  });

  // 3. Payroll Management
  router.get('/payroll', async (req, res, next) => {
    try {
      const records = await hr.listPayroll({
        userId: req.session.sub,
        isAdmin: req.isAdmin,
      });
      res.json({ records });
    } catch (error) {
      next(error);
    }
  });

  router.post('/payroll', requireSuperAdminApi, async (req, res, next) => {
    try {
      const record = await hr.createPayrollRecord(req.body);
      res.status(201).json({ record });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/payroll/:id/status', requireSuperAdminApi, async (req, res, next) => {
    try {
      const record = await hr.updatePayrollStatus(req.params.id, req.body?.status);
      if (!record) {
        res.status(404).json({ error: 'Payroll record not found.' });
        return;
      }
      res.json({ record });
    } catch (error) {
      next(error);
    }
  });

  // 4. Travel & Expense Management
  router.get('/expenses', async (req, res, next) => {
    try {
      const claims = await hr.listExpenses({
        userId: req.session.sub,
        isAdmin: req.isAdmin,
      });
      res.json({ claims });
    } catch (error) {
      next(error);
    }
  });

  router.post('/expenses', async (req, res, next) => {
    try {
      const claim = await hr.createExpenseClaim(req.session.sub, req.body);
      res.status(201).json({ claim });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/expenses/:id/review', requireSuperAdminApi, async (req, res, next) => {
    try {
      const claim = await hr.reviewExpenseClaim(req.params.id, req.body || {});
      if (!claim) {
        res.status(404).json({ error: 'Expense claim not found.' });
        return;
      }
      res.json({ claim });
    } catch (error) {
      next(error);
    }
  });

  // 5. Performance Management
  router.get('/performance', async (req, res, next) => {
    try {
      const reviews = await hr.listPerformance({
        userId: req.session.sub,
        isAdmin: req.isAdmin,
      });
      res.json({ reviews });
    } catch (error) {
      next(error);
    }
  });

  router.post('/performance', async (req, res, next) => {
    try {
      const targetEmployeeId =
        req.isAdmin && req.body?.employeeId ? req.body.employeeId : req.session.sub;
      const review = await hr.createPerformanceGoal(targetEmployeeId, req.body);
      res.status(201).json({ review });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/performance/:id', async (req, res, next) => {
    try {
      const review = await hr.updatePerformanceGoal(
        req.params.id,
        { userId: req.session.sub, isAdmin: req.isAdmin },
        req.body || {}
      );
      if (!review) {
        res.status(404).json({ error: 'Performance goal not found.' });
        return;
      }
      res.json({ review });
    } catch (error) {
      next(error);
    }
  });

  // 6. Learning & Development (LMS)
  router.get('/learning', async (req, res, next) => {
    try {
      const enrollments = await hr.listEnrollments({
        userId: req.session.sub,
        isAdmin: req.isAdmin,
      });
      res.json({ catalog: COURSE_CATALOG, enrollments });
    } catch (error) {
      next(error);
    }
  });

  router.post('/learning/enroll', async (req, res, next) => {
    try {
      const targetEmployeeId =
        req.isAdmin && req.body?.employeeId ? req.body.employeeId : req.session.sub;
      const enrollment = await hr.enrollCourse(targetEmployeeId, req.body);
      res.status(201).json({ enrollment });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/learning/:id/progress', async (req, res, next) => {
    try {
      const enrollment = await hr.updateEnrollmentProgress(
        req.params.id,
        { userId: req.session.sub, isAdmin: req.isAdmin },
        req.body?.progress
      );
      if (!enrollment) {
        res.status(404).json({ error: 'Enrollment not found.' });
        return;
      }
      res.json({ enrollment });
    } catch (error) {
      next(error);
    }
  });

  // 7. Employee Engagement & Recognition
  router.get('/recognitions', async (_req, res, next) => {
    try {
      const posts = await hr.listRecognitions();
      res.json({ posts });
    } catch (error) {
      next(error);
    }
  });

  router.post('/recognitions', async (req, res, next) => {
    try {
      const post = await hr.createRecognition(
        req.session.sub,
        { isAdmin: req.isAdmin },
        req.body
      );
      res.status(201).json({ post });
    } catch (error) {
      next(error);
    }
  });

  router.post('/recognitions/:id/like', async (req, res, next) => {
    try {
      const post = await hr.likeRecognition(req.params.id);
      if (!post) {
        res.status(404).json({ error: 'Post not found.' });
        return;
      }
      res.json({ post });
    } catch (error) {
      next(error);
    }
  });

  // 8. Employee Directory & Organization Chart
  router.get('/directory', async (_req, res, next) => {
    try {
      const directory = await hr.getDirectory();
      res.json({ directory });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/directory/:id', requireSuperAdminApi, async (req, res, next) => {
    try {
      const member = await hr.updateOrgProfile(req.params.id, req.body || {});
      if (!member) {
        res.status(404).json({ error: 'Employee not found.' });
        return;
      }
      res.json({ member });
    } catch (error) {
      next(error);
    }
  });

  // 9. Service Desk & Ticket Management
  router.get('/tickets', async (req, res, next) => {
    try {
      const tickets = await hr.listTickets({
        userId: req.session.sub,
        isAdmin: req.isAdmin,
      });
      res.json({ tickets });
    } catch (error) {
      next(error);
    }
  });

  router.post('/tickets', async (req, res, next) => {
    try {
      const ticket = await hr.createTicket(req.session.sub, req.body);
      res.status(201).json({ ticket });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/tickets/:id', requireSuperAdminApi, async (req, res, next) => {
    try {
      const ticket = await hr.updateTicket(req.params.id, req.body || {});
      if (!ticket) {
        res.status(404).json({ error: 'Support ticket not found.' });
        return;
      }
      res.json({ ticket });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
