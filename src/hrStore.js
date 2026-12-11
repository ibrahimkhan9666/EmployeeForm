const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const LEAVE_TYPES = ['Annual', 'Sick', 'Casual', 'Unpaid'];
export const LEAVE_ALLOWANCE = {
  Annual: 20,
  Sick: 10,
  Casual: 8,
  Unpaid: 30,
};
export const ATTENDANCE_STATUSES = ['present', 'remote', 'half_day', 'absent'];
export const EXPENSE_CATEGORIES = ['Travel', 'Lodging', 'Meals', 'Equipment', 'Other'];
export const TICKET_CATEGORIES = ['HR', 'IT', 'Payroll', 'Facilities'];
export const TICKET_PRIORITIES = ['low', 'medium', 'high'];

export const COURSE_CATALOG = [
  {
    courseCode: 'SEC-101',
    courseTitle: 'Information Security & Data Privacy',
    category: 'Compliance',
    provider: 'Security Academy',
  },
  {
    courseCode: 'DEI-105',
    courseTitle: 'Inclusive Workplace & Ethics',
    category: 'Culture',
    provider: 'People Ops',
  },
  {
    courseCode: 'LEAD-201',
    courseTitle: 'High-Impact Engineering & Team Leadership',
    category: 'Leadership',
    provider: 'Executive Learning',
  },
  {
    courseCode: 'FIN-110',
    courseTitle: 'Corporate Travel & Expense Policy',
    category: 'Finance',
    provider: 'Finance Ops',
  },
  {
    courseCode: 'TECH-301',
    courseTitle: 'Cloud Reliability & Incident Response',
    category: 'Technical',
    provider: 'Platform Engineering',
  },
];

function createHttpError(status, message, details) {
  const err = new Error(message);
  err.status = status;
  if (details) err.details = details;
  return err;
}

function isValidObjectId(value) {
  return OBJECT_ID_REGEX.test(String(value || ''));
}

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function computeDaysInclusive(startDate, endDate) {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  return Math.floor((end - start) / 86400000) + 1;
}

const employeeSummarySelect = {
  id: true,
  employeeId: true,
  name: true,
  department: true,
  jobTitle: true,
};

/**
 * Create a Prisma-backed store covering all 9 HR Portal modules.
 */
export function createHrStore({ prisma }) {
  let ticketQueue = Promise.resolve();
  function enqueueTicket(fn) {
    const next = ticketQueue.then(fn, fn);
    ticketQueue = next.catch(() => {});
    return next;
  }

  async function allocateTicketNumber() {
    const existing = await prisma.sequenceCounter.findUnique({
      where: { id: 'ticket' },
    });
    let num;
    if (!existing) {
      const count = await prisma.supportTicket.count();
      num = count + 1;
      await prisma.sequenceCounter.create({
        data: { id: 'ticket', nextValue: num + 1 },
      });
    } else {
      const updated = await prisma.sequenceCounter.update({
        where: { id: 'ticket' },
        data: { nextValue: { increment: 1 } },
      });
      num = updated.nextValue - 1;
    }
    return `TKT-${String(num).padStart(4, '0')}`;
  }

  return {
    // 1. Leave Management
    async getLeaveBalances(userId) {
      const records = await prisma.leaveRequest.findMany({
        where: {
          employeeId: userId,
          status: { in: ['pending', 'approved'] },
        },
        select: { leaveType: true, days: true, status: true },
      });

      return LEAVE_TYPES.map((type) => {
        const allowance = LEAVE_ALLOWANCE[type];
        const used = records
          .filter((r) => r.leaveType === type && r.status === 'approved')
          .reduce((sum, r) => sum + r.days, 0);
        const pending = records
          .filter((r) => r.leaveType === type && r.status === 'pending')
          .reduce((sum, r) => sum + r.days, 0);
        return {
          leaveType: type,
          allowance,
          used,
          pending,
          remaining: Math.max(0, allowance - used - pending),
        };
      });
    },

    async listLeaveRequests({ userId, isAdmin }) {
      return prisma.leaveRequest.findMany({
        where: isAdmin ? undefined : { employeeId: userId },
        include: { employee: { select: employeeSummarySelect } },
        orderBy: { createdAt: 'desc' },
      });
    },

    async createLeaveRequest(userId, payload) {
      const leaveType = String(payload?.leaveType || '').trim();
      const startDate = String(payload?.startDate || '').trim();
      const endDate = String(payload?.endDate || '').trim();
      const reason = String(payload?.reason || '').trim();

      const details = {};
      if (!LEAVE_TYPES.includes(leaveType)) details.leaveType = 'Select a valid leave type.';
      if (!DATE_REGEX.test(startDate) || Number.isNaN(Date.parse(startDate))) {
        details.startDate = 'Enter a valid start date (YYYY-MM-DD).';
      }
      if (!DATE_REGEX.test(endDate) || Number.isNaN(Date.parse(endDate))) {
        details.endDate = 'Enter a valid end date (YYYY-MM-DD).';
      }
      if (!details.startDate && !details.endDate && endDate < startDate) {
        details.endDate = 'End date must be on or after start date.';
      }
      if (reason.length < 3 || reason.length > 300) {
        details.reason = 'Reason must be between 3 and 300 characters.';
      }
      if (Object.keys(details).length > 0) {
        throw createHttpError(400, 'Please fix leave request validation errors.', details);
      }

      const days = computeDaysInclusive(startDate, endDate);
      return prisma.leaveRequest.create({
        data: {
          employeeId: userId,
          leaveType,
          startDate,
          endDate,
          days,
          reason,
          status: 'pending',
        },
        include: { employee: { select: employeeSummarySelect } },
      });
    },

    async reviewLeaveRequest(id, { status, reviewerNote }) {
      if (!isValidObjectId(id)) return null;
      if (!['approved', 'rejected'].includes(status)) {
        throw createHttpError(400, 'Status must be approved or rejected.');
      }
      try {
        return await prisma.leaveRequest.update({
          where: { id },
          data: {
            status,
            reviewerNote: typeof reviewerNote === 'string' ? reviewerNote.trim() : null,
            reviewedAt: new Date(),
          },
          include: { employee: { select: employeeSummarySelect } },
        });
      } catch (err) {
        if (err?.code === 'P2025') return null;
        throw err;
      }
    },

    async cancelLeaveRequest(id, userId) {
      if (!isValidObjectId(id)) return null;
      const record = await prisma.leaveRequest.findUnique({ where: { id } });
      if (!record || record.employeeId !== userId) return null;
      if (record.status !== 'pending') {
        throw createHttpError(400, 'Only pending leave requests can be cancelled.');
      }
      return prisma.leaveRequest.update({
        where: { id },
        data: { status: 'cancelled' },
      });
    },

    // 2. Attendance Management
    async listAttendance({ userId, isAdmin }) {
      return prisma.attendanceRecord.findMany({
        where: isAdmin ? undefined : { employeeId: userId },
        include: { employee: { select: employeeSummarySelect } },
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      });
    },

    async checkIn(userId, payload) {
      const date = todayIsoDate();
      const status = ATTENDANCE_STATUSES.includes(payload?.status)
        ? payload.status
        : 'present';
      const notes = typeof payload?.notes === 'string' ? payload.notes.trim() : null;

      const existing = await prisma.attendanceRecord.findUnique({
        where: { employeeId_date: { employeeId: userId, date } },
      });
      if (existing?.checkIn) {
        throw createHttpError(409, `Already checked in for ${date}.`);
      }

      if (existing) {
        return prisma.attendanceRecord.update({
          where: { id: existing.id },
          data: { checkIn: new Date(), status, notes },
        });
      }

      return prisma.attendanceRecord.create({
        data: {
          employeeId: userId,
          date,
          checkIn: new Date(),
          status,
          notes,
        },
      });
    },

    async checkOut(userId) {
      const date = todayIsoDate();
      const existing = await prisma.attendanceRecord.findUnique({
        where: { employeeId_date: { employeeId: userId, date } },
      });
      if (!existing || !existing.checkIn) {
        throw createHttpError(400, `You have not checked in yet today (${date}).`);
      }
      if (existing.checkOut) {
        throw createHttpError(409, `Already checked out for ${date}.`);
      }
      return prisma.attendanceRecord.update({
        where: { id: existing.id },
        data: { checkOut: new Date() },
      });
    },

    // 3. Payroll Management
    async listPayroll({ userId, isAdmin }) {
      return prisma.payrollRecord.findMany({
        where: isAdmin ? undefined : { employeeId: userId },
        include: { employee: { select: employeeSummarySelect } },
        orderBy: [{ payPeriod: 'desc' }, { createdAt: 'desc' }],
      });
    },

    async createPayrollRecord(payload) {
      const employeeId = String(payload?.employeeId || '').trim();
      const payPeriod = String(payload?.payPeriod || '').trim();
      const baseSalary = Number(payload?.baseSalary);
      const allowances = Number(payload?.allowances || 0);
      const deductions = Number(payload?.deductions || 0);
      const status = ['draft', 'processed', 'paid'].includes(payload?.status)
        ? payload.status
        : 'processed';

      const details = {};
      if (!isValidObjectId(employeeId)) details.employeeId = 'Select a valid employee.';
      if (!/^\d{4}-\d{2}$/.test(payPeriod)) details.payPeriod = 'Pay period must be YYYY-MM.';
      if (!Number.isFinite(baseSalary) || baseSalary <= 0) {
        details.baseSalary = 'Base salary must be greater than 0.';
      }
      if (!Number.isFinite(allowances) || allowances < 0) {
        details.allowances = 'Allowances cannot be negative.';
      }
      if (!Number.isFinite(deductions) || deductions < 0) {
        details.deductions = 'Deductions cannot be negative.';
      }
      if (Object.keys(details).length > 0) {
        throw createHttpError(400, 'Please fix payroll validation errors.', details);
      }

      const netPay = Math.max(0, Number((baseSalary + allowances - deductions).toFixed(2)));
      return prisma.payrollRecord.create({
        data: {
          employeeId,
          payPeriod,
          baseSalary,
          allowances,
          deductions,
          netPay,
          status,
          paidAt: status === 'paid' ? new Date() : null,
        },
        include: { employee: { select: employeeSummarySelect } },
      });
    },

    async updatePayrollStatus(id, status) {
      if (!isValidObjectId(id)) return null;
      if (!['draft', 'processed', 'paid'].includes(status)) {
        throw createHttpError(400, 'Invalid payroll status.');
      }
      try {
        return await prisma.payrollRecord.update({
          where: { id },
          data: {
            status,
            paidAt: status === 'paid' ? new Date() : null,
          },
          include: { employee: { select: employeeSummarySelect } },
        });
      } catch (err) {
        if (err?.code === 'P2025') return null;
        throw err;
      }
    },

    // 4. Travel & Expense Management
    async listExpenses({ userId, isAdmin }) {
      return prisma.expenseClaim.findMany({
        where: isAdmin ? undefined : { employeeId: userId },
        include: { employee: { select: employeeSummarySelect } },
        orderBy: { createdAt: 'desc' },
      });
    },

    async createExpenseClaim(userId, payload) {
      const title = String(payload?.title || '').trim();
      const category = String(payload?.category || '').trim();
      const amount = Number(payload?.amount);
      const expenseDate = String(payload?.expenseDate || '').trim();
      const description = String(payload?.description || '').trim();

      const details = {};
      if (title.length < 3 || title.length > 100) {
        details.title = 'Title must be between 3 and 100 characters.';
      }
      if (!EXPENSE_CATEGORIES.includes(category)) {
        details.category = 'Select a valid expense category.';
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        details.amount = 'Amount must be greater than 0.';
      }
      if (!DATE_REGEX.test(expenseDate) || Number.isNaN(Date.parse(expenseDate))) {
        details.expenseDate = 'Enter a valid expense date (YYYY-MM-DD).';
      }
      if (description.length < 3 || description.length > 300) {
        details.description = 'Description must be between 3 and 300 characters.';
      }
      if (Object.keys(details).length > 0) {
        throw createHttpError(400, 'Please fix expense validation errors.', details);
      }

      return prisma.expenseClaim.create({
        data: {
          employeeId: userId,
          title,
          category,
          amount: Number(amount.toFixed(2)),
          expenseDate,
          description,
          status: 'pending',
        },
        include: { employee: { select: employeeSummarySelect } },
      });
    },

    async reviewExpenseClaim(id, { status, reviewerNote }) {
      if (!isValidObjectId(id)) return null;
      if (!['approved', 'rejected', 'reimbursed'].includes(status)) {
        throw createHttpError(400, 'Invalid expense review status.');
      }
      try {
        return await prisma.expenseClaim.update({
          where: { id },
          data: {
            status,
            reviewerNote: typeof reviewerNote === 'string' ? reviewerNote.trim() : null,
          },
          include: { employee: { select: employeeSummarySelect } },
        });
      } catch (err) {
        if (err?.code === 'P2025') return null;
        throw err;
      }
    },

    // 5. Performance Management
    async listPerformance({ userId, isAdmin }) {
      return prisma.performanceReview.findMany({
        where: isAdmin ? undefined : { employeeId: userId },
        include: { employee: { select: employeeSummarySelect } },
        orderBy: { createdAt: 'desc' },
      });
    },

    async createPerformanceGoal(targetEmployeeId, payload) {
      const cycle = String(payload?.cycle || '').trim();
      const goalTitle = String(payload?.goalTitle || '').trim();
      const progress = payload?.progress === undefined ? 0 : Number(payload.progress);
      const feedback = typeof payload?.feedback === 'string' ? payload.feedback.trim() : null;
      const rating =
        payload?.rating === undefined || payload?.rating === '' || payload?.rating === null
          ? null
          : Number(payload.rating);

      const details = {};
      if (!isValidObjectId(targetEmployeeId)) details.employeeId = 'Select a valid employee.';
      if (cycle.length < 2 || cycle.length > 40) details.cycle = 'Cycle is required (e.g. 2026-Q4).';
      if (goalTitle.length < 3 || goalTitle.length > 140) {
        details.goalTitle = 'Goal title must be between 3 and 140 characters.';
      }
      if (!Number.isInteger(progress) || progress < 0 || progress > 100) {
        details.progress = 'Progress must be between 0 and 100.';
      }
      if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) {
        details.rating = 'Rating must be between 1 and 5.';
      }
      if (Object.keys(details).length > 0) {
        throw createHttpError(400, 'Please fix performance goal validation errors.', details);
      }

      return prisma.performanceReview.create({
        data: {
          employeeId: targetEmployeeId,
          cycle,
          goalTitle,
          progress,
          rating,
          feedback,
          status: rating !== null ? 'reviewed' : 'in_progress',
        },
        include: { employee: { select: employeeSummarySelect } },
      });
    },

    async updatePerformanceGoal(id, { userId, isAdmin }, payload) {
      if (!isValidObjectId(id)) return null;
      const existing = await prisma.performanceReview.findUnique({ where: { id } });
      if (!existing) return null;
      if (!isAdmin && existing.employeeId !== userId) {
        throw createHttpError(403, 'You can only update your own performance goals.');
      }

      const data = {};
      if (payload?.progress !== undefined) {
        const progress = Number(payload.progress);
        if (!Number.isInteger(progress) || progress < 0 || progress > 100) {
          throw createHttpError(400, 'Progress must be between 0 and 100.');
        }
        data.progress = progress;
      }
      if (typeof payload?.status === 'string') {
        const allowed = isAdmin
          ? ['in_progress', 'submitted', 'reviewed']
          : ['in_progress', 'submitted'];
        if (allowed.includes(payload.status)) {
          data.status = payload.status;
        }
      }
      if (isAdmin && payload?.rating !== undefined && payload?.rating !== null && payload?.rating !== '') {
        const rating = Number(payload.rating);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
          throw createHttpError(400, 'Rating must be between 1 and 5.');
        }
        data.rating = rating;
        data.status = 'reviewed';
      }
      if (isAdmin && typeof payload?.feedback === 'string') {
        data.feedback = payload.feedback.trim();
      }

      return prisma.performanceReview.update({
        where: { id },
        data,
        include: { employee: { select: employeeSummarySelect } },
      });
    },

    // 6. Learning & Development (LMS)
    async listEnrollments({ userId, isAdmin }) {
      return prisma.learningEnrollment.findMany({
        where: isAdmin ? undefined : { employeeId: userId },
        include: { employee: { select: employeeSummarySelect } },
        orderBy: { createdAt: 'desc' },
      });
    },

    async enrollCourse(targetEmployeeId, payload) {
      const courseCode = String(payload?.courseCode || '').trim().toUpperCase();
      const catalogMatch = COURSE_CATALOG.find((c) => c.courseCode === courseCode);
      const courseTitle = String(
        payload?.courseTitle || catalogMatch?.courseTitle || ''
      ).trim();
      const category = String(payload?.category || catalogMatch?.category || 'General').trim();
      const provider = String(
        payload?.provider || catalogMatch?.provider || 'Internal Academy'
      ).trim();

      const details = {};
      if (!isValidObjectId(targetEmployeeId)) details.employeeId = 'Select a valid employee.';
      if (courseCode.length < 2 || courseCode.length > 20) {
        details.courseCode = 'Course code is required.';
      }
      if (courseTitle.length < 3 || courseTitle.length > 120) {
        details.courseTitle = 'Course title must be between 3 and 120 characters.';
      }
      if (Object.keys(details).length > 0) {
        throw createHttpError(400, 'Please fix course enrollment validation errors.', details);
      }

      const duplicate = await prisma.learningEnrollment.findFirst({
        where: { employeeId: targetEmployeeId, courseCode },
      });
      if (duplicate) {
        throw createHttpError(409, `Already enrolled in ${courseCode}.`);
      }

      return prisma.learningEnrollment.create({
        data: {
          employeeId: targetEmployeeId,
          courseCode,
          courseTitle,
          category,
          provider,
          progress: 0,
          status: 'enrolled',
        },
        include: { employee: { select: employeeSummarySelect } },
      });
    },

    async updateEnrollmentProgress(id, { userId, isAdmin }, progressInput) {
      if (!isValidObjectId(id)) return null;
      const existing = await prisma.learningEnrollment.findUnique({ where: { id } });
      if (!existing) return null;
      if (!isAdmin && existing.employeeId !== userId) {
        throw createHttpError(403, 'You can only update your own course progress.');
      }

      const progress = Number(progressInput);
      if (!Number.isInteger(progress) || progress < 0 || progress > 100) {
        throw createHttpError(400, 'Course progress must be between 0 and 100.');
      }

      const status =
        progress === 100 ? 'completed' : progress > 0 ? 'in_progress' : 'enrolled';

      return prisma.learningEnrollment.update({
        where: { id },
        data: {
          progress,
          status,
          completedAt: progress === 100 ? new Date() : null,
        },
        include: { employee: { select: employeeSummarySelect } },
      });
    },

    // 7. Employee Engagement & Recognition
    async listRecognitions() {
      return prisma.recognitionPost.findMany({
        include: {
          author: { select: employeeSummarySelect },
          recipient: { select: employeeSummarySelect },
        },
        orderBy: { createdAt: 'desc' },
        take: 40,
      });
    },

    async createRecognition(authorId, { isAdmin }, payload) {
      const requestedKind = payload?.kind === 'announcement' ? 'announcement' : 'kudos';
      const kind = isAdmin ? requestedKind : 'kudos';
      const title = String(payload?.title || '').trim();
      const message = String(payload?.message || '').trim();
      const recipientId = payload?.recipientId ? String(payload.recipientId).trim() : null;

      const details = {};
      if (title.length < 3 || title.length > 100) {
        details.title = 'Title must be between 3 and 100 characters.';
      }
      if (message.length < 3 || message.length > 400) {
        details.message = 'Message must be between 3 and 400 characters.';
      }
      if (recipientId && !isValidObjectId(recipientId)) {
        details.recipientId = 'Invalid colleague selected.';
      }
      if (Object.keys(details).length > 0) {
        throw createHttpError(400, 'Please fix recognition post validation errors.', details);
      }

      return prisma.recognitionPost.create({
        data: {
          authorId,
          recipientId: recipientId || null,
          kind,
          title,
          message,
        },
        include: {
          author: { select: employeeSummarySelect },
          recipient: { select: employeeSummarySelect },
        },
      });
    },

    async likeRecognition(id) {
      if (!isValidObjectId(id)) return null;
      try {
        return await prisma.recognitionPost.update({
          where: { id },
          data: { likes: { increment: 1 } },
          include: {
            author: { select: employeeSummarySelect },
            recipient: { select: employeeSummarySelect },
          },
        });
      } catch (err) {
        if (err?.code === 'P2025') return null;
        throw err;
      }
    },

    // 8. Employee Directory & Organization Chart (Non-PII directory view)
    async getDirectory() {
      return prisma.employee.findMany({
        select: {
          id: true,
          employeeId: true,
          name: true,
          department: true,
          jobTitle: true,
          managerId: true,
          role: true,
        },
        orderBy: [{ role: 'desc' }, { serialNumber: 'asc' }, { name: 'asc' }],
      });
    },

    async updateOrgProfile(id, payload) {
      if (!isValidObjectId(id)) return null;
      const department =
        typeof payload?.department === 'string' ? payload.department.trim() || null : null;
      const jobTitle =
        typeof payload?.jobTitle === 'string' ? payload.jobTitle.trim() || null : null;
      const managerIdRaw =
        typeof payload?.managerId === 'string' ? payload.managerId.trim() : '';

      if (managerIdRaw) {
        if (!isValidObjectId(managerIdRaw)) {
          throw createHttpError(400, 'Invalid reporting manager selected.');
        }
        if (managerIdRaw === id) {
          throw createHttpError(400, 'An employee cannot report to themselves.');
        }
      }

      try {
        return await prisma.employee.update({
          where: { id },
          data: {
            department,
            jobTitle,
            managerId: managerIdRaw || null,
          },
          select: {
            id: true,
            employeeId: true,
            name: true,
            department: true,
            jobTitle: true,
            managerId: true,
            role: true,
          },
        });
      } catch (err) {
        if (err?.code === 'P2025') return null;
        throw err;
      }
    },

    // 9. Service Desk & Ticket Management
    async listTickets({ userId, isAdmin }) {
      return prisma.supportTicket.findMany({
        where: isAdmin ? undefined : { employeeId: userId },
        include: { employee: { select: employeeSummarySelect } },
        orderBy: { createdAt: 'desc' },
      });
    },

    async createTicket(userId, payload) {
      const category = String(payload?.category || '').trim();
      const priority = TICKET_PRIORITIES.includes(payload?.priority)
        ? payload.priority
        : 'medium';
      const subject = String(payload?.subject || '').trim();
      const description = String(payload?.description || '').trim();

      const details = {};
      if (!TICKET_CATEGORIES.includes(category)) {
        details.category = 'Select a valid ticket category.';
      }
      if (subject.length < 3 || subject.length > 120) {
        details.subject = 'Subject must be between 3 and 120 characters.';
      }
      if (description.length < 5 || description.length > 500) {
        details.description = 'Description must be between 5 and 500 characters.';
      }
      if (Object.keys(details).length > 0) {
        throw createHttpError(400, 'Please fix ticket validation errors.', details);
      }

      return enqueueTicket(async () => {
        const ticketNumber = await allocateTicketNumber();
        return prisma.supportTicket.create({
          data: {
            ticketNumber,
            employeeId: userId,
            category,
            priority,
            subject,
            description,
            status: 'open',
          },
          include: { employee: { select: employeeSummarySelect } },
        });
      });
    },

    async updateTicket(id, { status, resolutionNote }) {
      if (!isValidObjectId(id)) return null;
      if (!['open', 'in_progress', 'resolved', 'closed'].includes(status)) {
        throw createHttpError(400, 'Invalid ticket status.');
      }
      try {
        return await prisma.supportTicket.update({
          where: { id },
          data: {
            status,
            resolutionNote:
              typeof resolutionNote === 'string' ? resolutionNote.trim() || null : null,
          },
          include: { employee: { select: employeeSummarySelect } },
        });
      } catch (err) {
        if (err?.code === 'P2025') return null;
        throw err;
      }
    },
  };
}
