import { attachFormValidation, wirePasswordToggle } from '/validation.js';

const headingEl = document.getElementById('portal-heading');
const subtitleEl = document.getElementById('employee-subtitle');
const gridEl = document.getElementById('profile-grid');
const logoutBtn = document.getElementById('logout-btn');

const changePwForm = document.getElementById('change-password-form');
const changePwStatus = document.getElementById('change-pw-status');
const changePwBtn = document.getElementById('change-pw-btn');
const toggleNewPwBtn = document.getElementById('toggle-new-password');
const newPwInput = document.getElementById('new-password');

wirePasswordToggle(toggleNewPwBtn, newPwInput);

let directoryList = [];
const loadedTabs = new Set(['profile']);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function statusBadge(status) {
  const s = String(status || '').toLowerCase();
  const cls =
    ['approved', 'paid', 'reimbursed', 'completed', 'resolved', 'present', 'reviewed'].includes(s)
      ? 'badge-success'
      : ['rejected', 'cancelled', 'absent', 'high'].includes(s)
        ? 'badge-danger'
        : 'badge-neutral';
  return el('span', cls, s.replaceAll('_', ' '));
}

function formatTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatCurrency(val) {
  return `$${Number(val || 0).toFixed(2)}`;
}

async function apiJson(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || 'Request failed');
    err.details = data.details;
    throw err;
  }
  return data;
}

// Tab switching
for (const btn of document.querySelectorAll('.tab-btn')) {
  btn.addEventListener('click', async () => {
    const target = btn.getAttribute('data-tab');
    for (const b of document.querySelectorAll('.tab-btn')) {
      b.classList.toggle('active', b === btn);
    }
    for (const panel of document.querySelectorAll('.tab-panel')) {
      panel.hidden = panel.getAttribute('data-panel') !== target;
    }
    if (!loadedTabs.has(target)) {
      loadedTabs.add(target);
      await loadTabData(target);
    }
  });
}

async function loadTabData(tab) {
  if (tab === 'leave') await loadLeaveTab();
  else if (tab === 'attendance') await loadAttendanceTab();
  else if (tab === 'payroll') await loadPayrollTab();
  else if (tab === 'expenses') await loadExpensesTab();
  else if (tab === 'performance') await loadPerformanceTab();
  else if (tab === 'learning') await loadLearningTab();
  else if (tab === 'engagement') await loadEngagementTab();
  else if (tab === 'directory') await loadDirectoryTab();
  else if (tab === 'tickets') await loadTicketsTab();
}

// 0. Profile & Change Password
function createProfileItem(label, value) {
  const card = el('div', 'profile-item');
  card.append(el('p', 'profile-label', label), el('p', 'profile-value', value || '—'));
  return card;
}

attachFormValidation({
  form: changePwForm,
  statusEl: changePwStatus,
  validators: {
    currentPassword: (v) => (v.length >= 1 ? '' : 'Current password is required.'),
    password: (v) => (v.length >= 8 ? '' : 'New password must be at least 8 characters.'),
    confirmPassword: (v, f) =>
      v === f.elements.password.value ? '' : 'Passwords do not match.',
  },
  async onValidSubmit({ setStatus, showServerErrors, clearValidation }) {
    changePwBtn.disabled = true;
    try {
      const data = await apiJson('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: changePwForm.elements.currentPassword.value,
          password: newPwInput.value,
          confirmPassword: changePwForm.elements.confirmPassword.value,
        }),
      });
      changePwForm.reset();
      clearValidation();
      setStatus(data.message, 'success');
    } catch (err) {
      showServerErrors(err.details);
      setStatus(err.message, 'error');
    } finally {
      changePwBtn.disabled = false;
    }
  },
});

// 1. Leave Management
const leaveForm = document.getElementById('leave-form');
const leaveStatus = document.getElementById('leave-status');
const leaveBalancesEl = document.getElementById('leave-balances');
const leaveTbody = document.getElementById('leave-tbody');

async function loadLeaveTab() {
  const { requests, balances } = await apiJson('/api/hr/leaves');
  leaveBalancesEl.replaceChildren(
    ...balances.map((b) => {
      const card = el('article', 'kpi-card');
      card.append(
        el('p', 'kpi-label', `${b.leaveType} Leave`),
        el('p', 'kpi-value', `${b.remaining}d`),
        el('p', 'muted', `${b.used} used · ${b.pending} pending · ${b.allowance} total`)
      );
      return card;
    })
  );

  leaveTbody.replaceChildren();
  if (requests.length === 0) {
    const tr = document.createElement('tr');
    const td = el('td', 'muted', 'No leave requests submitted yet.');
    td.colSpan = 5;
    tr.appendChild(td);
    leaveTbody.appendChild(tr);
    return;
  }

  for (const req of requests) {
    const tr = document.createElement('tr');
    const stTd = document.createElement('td');
    stTd.appendChild(statusBadge(req.status));
    if (req.reviewerNote) {
      stTd.appendChild(el('div', 'muted', req.reviewerNote));
    }
    const actTd = document.createElement('td');
    if (req.status === 'pending') {
      const cancelBtn = el('button', 'btn-secondary btn-sm', 'Cancel');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', async () => {
        await apiJson(`/api/hr/leaves/${encodeURIComponent(req.id)}/cancel`, { method: 'POST' });
        await loadLeaveTab();
      });
      actTd.appendChild(cancelBtn);
    } else {
      actTd.textContent = '—';
    }
    tr.append(
      el('td', '', req.leaveType),
      el('td', '', `${req.startDate} → ${req.endDate}`),
      el('td', '', String(req.days)),
      stTd,
      actTd
    );
    leaveTbody.appendChild(tr);
  }
}

attachFormValidation({
  form: leaveForm,
  statusEl: leaveStatus,
  validators: {
    leaveType: (v) => (v ? '' : 'Select leave type.'),
    startDate: (v) => (v ? '' : 'Start date is required.'),
    endDate: (v, f) =>
      !v ? 'End date is required.' : v < f.elements.startDate.value ? 'Must be on or after start date.' : '',
    reason: (v) => (v.trim().length >= 3 ? '' : 'Enter at least 3 characters.'),
  },
  async onValidSubmit({ setStatus, showServerErrors, clearValidation }) {
    try {
      await apiJson('/api/hr/leaves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leaveType: leaveForm.elements.leaveType.value,
          startDate: leaveForm.elements.startDate.value,
          endDate: leaveForm.elements.endDate.value,
          reason: leaveForm.elements.reason.value.trim(),
        }),
      });
      leaveForm.reset();
      clearValidation();
      setStatus('Leave request submitted.', 'success');
      await loadLeaveTab();
    } catch (err) {
      showServerErrors(err.details);
      setStatus(err.message, 'error');
    }
  },
});

// 2. Attendance Management
const attStatusEl = document.getElementById('att-status');
const attTbody = document.getElementById('attendance-tbody');

async function loadAttendanceTab() {
  const { records } = await apiJson('/api/hr/attendance');
  attTbody.replaceChildren();
  if (records.length === 0) {
    const tr = document.createElement('tr');
    const td = el('td', 'muted', 'No attendance records yet.');
    td.colSpan = 5;
    tr.appendChild(td);
    attTbody.appendChild(tr);
    return;
  }
  for (const r of records) {
    const tr = document.createElement('tr');
    const modeTd = document.createElement('td');
    modeTd.appendChild(statusBadge(r.status));
    tr.append(
      el('td', '', r.date),
      modeTd,
      el('td', '', formatTime(r.checkIn)),
      el('td', '', formatTime(r.checkOut)),
      el('td', '', r.notes || '—')
    );
    attTbody.appendChild(tr);
  }
}

document.getElementById('check-in-btn').addEventListener('click', async () => {
  attStatusEl.textContent = '';
  try {
    await apiJson('/api/hr/attendance/check-in', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: document.getElementById('att-mode').value,
        notes: document.getElementById('att-notes').value.trim(),
      }),
    });
    attStatusEl.textContent = 'Clocked in for today.';
    attStatusEl.className = 'status success';
    await loadAttendanceTab();
  } catch (err) {
    attStatusEl.textContent = err.message;
    attStatusEl.className = 'status error';
  }
});

document.getElementById('check-out-btn').addEventListener('click', async () => {
  attStatusEl.textContent = '';
  try {
    await apiJson('/api/hr/attendance/check-out', { method: 'POST' });
    attStatusEl.textContent = 'Clocked out for today.';
    attStatusEl.className = 'status success';
    await loadAttendanceTab();
  } catch (err) {
    attStatusEl.textContent = err.message;
    attStatusEl.className = 'status error';
  }
});

// 3. Payroll Management
async function loadPayrollTab() {
  const tbody = document.getElementById('payroll-tbody');
  const { records } = await apiJson('/api/hr/payroll');
  tbody.replaceChildren();
  if (records.length === 0) {
    const tr = document.createElement('tr');
    const td = el('td', 'muted', 'No payslips issued yet.');
    td.colSpan = 6;
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }
  for (const p of records) {
    const tr = document.createElement('tr');
    const stTd = document.createElement('td');
    stTd.appendChild(statusBadge(p.status));
    tr.append(
      el('td', '', p.payPeriod),
      el('td', '', formatCurrency(p.baseSalary)),
      el('td', '', formatCurrency(p.allowances)),
      el('td', '', formatCurrency(p.deductions)),
      el('td', '', formatCurrency(p.netPay)),
      stTd
    );
    tbody.appendChild(tr);
  }
}

// 4. Travel & Expense
const expenseForm = document.getElementById('expense-form');
const expenseStatus = document.getElementById('expense-status');
const expenseTbody = document.getElementById('expense-tbody');

async function loadExpensesTab() {
  const { claims } = await apiJson('/api/hr/expenses');
  expenseTbody.replaceChildren();
  if (claims.length === 0) {
    const tr = document.createElement('tr');
    const td = el('td', 'muted', 'No expense claims submitted yet.');
    td.colSpan = 5;
    tr.appendChild(td);
    expenseTbody.appendChild(tr);
    return;
  }
  for (const c of claims) {
    const tr = document.createElement('tr');
    const stTd = document.createElement('td');
    stTd.appendChild(statusBadge(c.status));
    if (c.reviewerNote) stTd.appendChild(el('div', 'muted', c.reviewerNote));
    tr.append(
      el('td', '', c.title),
      el('td', '', c.category),
      el('td', '', c.expenseDate),
      el('td', '', formatCurrency(c.amount)),
      stTd
    );
    expenseTbody.appendChild(tr);
  }
}

attachFormValidation({
  form: expenseForm,
  statusEl: expenseStatus,
  validators: {
    title: (v) => (v.trim().length >= 3 ? '' : 'Enter at least 3 characters.'),
    category: (v) => (v ? '' : 'Select a category.'),
    amount: (v) => (Number(v) > 0 ? '' : 'Enter an amount greater than 0.'),
    expenseDate: (v) => (v ? '' : 'Date is required.'),
    description: (v) => (v.trim().length >= 3 ? '' : 'Enter at least 3 characters.'),
  },
  async onValidSubmit({ setStatus, showServerErrors, clearValidation }) {
    try {
      await apiJson('/api/hr/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: expenseForm.elements.title.value.trim(),
          category: expenseForm.elements.category.value,
          amount: Number(expenseForm.elements.amount.value),
          expenseDate: expenseForm.elements.expenseDate.value,
          description: expenseForm.elements.description.value.trim(),
        }),
      });
      expenseForm.reset();
      clearValidation();
      setStatus('Expense claim submitted.', 'success');
      await loadExpensesTab();
    } catch (err) {
      showServerErrors(err.details);
      setStatus(err.message, 'error');
    }
  },
});

// 5. Performance Management
const perfForm = document.getElementById('perf-form');
const perfStatus = document.getElementById('perf-status');
const perfListEl = document.getElementById('perf-list');

async function loadPerformanceTab() {
  const { reviews } = await apiJson('/api/hr/performance');
  perfListEl.replaceChildren();
  if (reviews.length === 0) {
    perfListEl.appendChild(el('div', 'empty-state', 'No goals created yet.'));
    return;
  }
  for (const g of reviews) {
    const card = el('article', 'feed-card');
    const hdr = el('div', 'feed-card-header');
    hdr.append(
      el('strong', '', `${g.cycle}: ${g.goalTitle}`),
      statusBadge(g.status)
    );
    const barWrap = el('div', 'progress-bar-wrap');
    const barFill = el('div', 'progress-bar-fill');
    barFill.style.width = `${g.progress}%`;
    barWrap.appendChild(barFill);

    const meta = el('p', 'muted', `Progress: ${g.progress}%${g.rating ? ` · Rating: ${g.rating}/5` : ''}`);
    card.append(hdr, barWrap, meta);
    if (g.feedback) card.appendChild(el('p', 'employee-meta', `Manager Feedback: ${g.feedback}`));

    if (g.status !== 'reviewed') {
      const actions = el('div', 'actions');
      actions.style.marginTop = '0.6rem';
      const bumpBtn = el('button', 'btn-secondary btn-sm', '+25% Progress');
      bumpBtn.type = 'button';
      bumpBtn.addEventListener('click', async () => {
        const next = Math.min(100, g.progress + 25);
        await apiJson(`/api/hr/performance/${encodeURIComponent(g.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ progress: next }),
        });
        await loadPerformanceTab();
      });
      const submitBtn = el('button', 'btn-primary btn-sm', 'Submit for Review');
      submitBtn.type = 'button';
      submitBtn.addEventListener('click', async () => {
        await apiJson(`/api/hr/performance/${encodeURIComponent(g.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'submitted' }),
        });
        await loadPerformanceTab();
      });
      actions.append(bumpBtn, submitBtn);
      card.appendChild(actions);
    }
    perfListEl.appendChild(card);
  }
}

attachFormValidation({
  form: perfForm,
  statusEl: perfStatus,
  validators: {
    cycle: (v) => (v.trim().length >= 2 ? '' : 'Cycle is required.'),
    goalTitle: (v) => (v.trim().length >= 3 ? '' : 'Goal title is required.'),
  },
  async onValidSubmit({ setStatus, showServerErrors, clearValidation }) {
    try {
      await apiJson('/api/hr/performance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cycle: perfForm.elements.cycle.value.trim(),
          goalTitle: perfForm.elements.goalTitle.value.trim(),
        }),
      });
      perfForm.elements.goalTitle.value = '';
      clearValidation();
      setStatus('Performance goal added.', 'success');
      await loadPerformanceTab();
    } catch (err) {
      showServerErrors(err.details);
      setStatus(err.message, 'error');
    }
  },
});

// 6. Learning & Development (LMS)
async function loadLearningTab() {
  const { catalog, enrollments } = await apiJson('/api/hr/learning');
  const enrolledCodes = new Set(enrollments.map((e) => e.courseCode));

  const catalogEl = document.getElementById('lms-catalog');
  catalogEl.replaceChildren();
  for (const c of catalog) {
    const card = el('article', 'feed-card');
    const hdr = el('div', 'feed-card-header');
    hdr.append(el('strong', '', `${c.courseCode} · ${c.courseTitle}`), el('span', 'badge', c.category));
    card.append(hdr, el('p', 'muted', `Provider: ${c.provider}`));
    const btn = el(
      'button',
      enrolledCodes.has(c.courseCode) ? 'btn-secondary btn-sm' : 'btn-primary btn-sm',
      enrolledCodes.has(c.courseCode) ? 'Enrolled' : 'Enroll Now'
    );
    btn.type = 'button';
    btn.disabled = enrolledCodes.has(c.courseCode);
    btn.style.marginTop = '0.55rem';
    btn.addEventListener('click', async () => {
      await apiJson('/api/hr/learning/enroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(c),
      });
      await loadLearningTab();
    });
    card.appendChild(btn);
    catalogEl.appendChild(card);
  }

  const enrollEl = document.getElementById('lms-enrollments');
  enrollEl.replaceChildren();
  if (enrollments.length === 0) {
    enrollEl.appendChild(el('div', 'empty-state', 'Enroll in a course from the catalog to get started.'));
    return;
  }
  for (const e of enrollments) {
    const card = el('article', 'feed-card');
    const hdr = el('div', 'feed-card-header');
    hdr.append(el('strong', '', `${e.courseCode} · ${e.courseTitle}`), statusBadge(e.status));
    const barWrap = el('div', 'progress-bar-wrap');
    const barFill = el('div', 'progress-bar-fill');
    barFill.style.width = `${e.progress}%`;
    barWrap.appendChild(barFill);
    card.append(hdr, barWrap, el('p', 'muted', `Completion: ${e.progress}%`));
    if (e.progress < 100) {
      const btn = el('button', 'btn-primary btn-sm', 'Advance +50%');
      btn.type = 'button';
      btn.style.marginTop = '0.5rem';
      btn.addEventListener('click', async () => {
        await apiJson(`/api/hr/learning/${encodeURIComponent(e.id)}/progress`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ progress: Math.min(100, e.progress + 50) }),
        });
        await loadLearningTab();
      });
      card.appendChild(btn);
    }
    enrollEl.appendChild(card);
  }
}

// 7. Engagement & Recognition
const kudosForm = document.getElementById('kudos-form');
const kudosStatus = document.getElementById('kudos-status');
const kudosRecipient = document.getElementById('kudos-recipient');
const kudosFeedEl = document.getElementById('kudos-feed');

async function ensureDirectoryLoaded() {
  if (directoryList.length > 0) return;
  const data = await apiJson('/api/hr/directory');
  directoryList = data.directory || [];
}

async function loadEngagementTab() {
  await ensureDirectoryLoaded();
  const prev = kudosRecipient.value;
  kudosRecipient.replaceChildren(el('option', '', 'Entire Team'));
  kudosRecipient.firstChild.value = '';
  for (const person of directoryList) {
    const opt = el('option', '', `${person.name} (${person.employeeId})`);
    opt.value = person.id;
    kudosRecipient.appendChild(opt);
  }
  kudosRecipient.value = prev;

  const { posts } = await apiJson('/api/hr/recognitions');
  kudosFeedEl.replaceChildren();
  if (posts.length === 0) {
    kudosFeedEl.appendChild(el('div', 'empty-state', 'No recognitions posted yet.'));
    return;
  }
  for (const p of posts) {
    const card = el('article', 'feed-card');
    const hdr = el('div', 'feed-card-header');
    hdr.append(el('strong', '', p.title), el('span', 'badge', p.kind));
    const sub = p.recipient
      ? `From ${p.author?.name || 'Team'} → ${p.recipient.name}`
      : `From ${p.author?.name || 'Team'}`;
    const likeBtn = el('button', 'btn-secondary btn-sm', `👏 Applaud (${p.likes})`);
    likeBtn.type = 'button';
    likeBtn.style.marginTop = '0.5rem';
    likeBtn.addEventListener('click', async () => {
      await apiJson(`/api/hr/recognitions/${encodeURIComponent(p.id)}/like`, { method: 'POST' });
      await loadEngagementTab();
    });
    card.append(hdr, el('p', 'muted', sub), el('p', '', p.message), likeBtn);
    kudosFeedEl.appendChild(card);
  }
}

attachFormValidation({
  form: kudosForm,
  statusEl: kudosStatus,
  validators: {
    title: (v) => (v.trim().length >= 3 ? '' : 'Headline is required.'),
    message: (v) => (v.trim().length >= 3 ? '' : 'Message is required.'),
  },
  async onValidSubmit({ setStatus, showServerErrors, clearValidation }) {
    try {
      await apiJson('/api/hr/recognitions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipientId: kudosRecipient.value || null,
          title: kudosForm.elements.title.value.trim(),
          message: kudosForm.elements.message.value.trim(),
        }),
      });
      kudosForm.reset();
      clearValidation();
      setStatus('Recognition posted!', 'success');
      await loadEngagementTab();
    } catch (err) {
      showServerErrors(err.details);
      setStatus(err.message, 'error');
    }
  },
});

// 8. Directory & Organization Chart
const dirSearch = document.getElementById('dir-search');

function renderDirectoryAndOrgChart() {
  const query = dirSearch.value.trim().toLowerCase();
  const tbody = document.getElementById('directory-tbody');
  const filtered = directoryList.filter((m) =>
    [m.employeeId, m.name, m.department || '', m.jobTitle || ''].join(' ').toLowerCase().includes(query)
  );
  tbody.replaceChildren();
  for (const m of filtered) {
    const tr = document.createElement('tr');
    const idTd = document.createElement('td');
    idTd.appendChild(el('span', 'badge', m.employeeId));
    tr.append(
      idTd,
      el('td', '', m.name),
      el('td', '', m.department || 'Unassigned'),
      el('td', '', m.jobTitle || (m.role === 'super_admin' ? 'Administrator' : 'Team Member'))
    );
    tbody.appendChild(tr);
  }

  const orgTreeEl = document.getElementById('org-tree');
  const byManager = new Map();
  const idSet = new Set(directoryList.map((m) => m.id));
  for (const m of directoryList) {
    const key = m.managerId && idSet.has(m.managerId) ? m.managerId : '__root__';
    if (!byManager.has(key)) byManager.set(key, []);
    byManager.get(key).push(m);
  }

  function buildBranch(managerKey, isRoot = false) {
    const members = byManager.get(managerKey) || [];
    if (members.length === 0) return null;
    const ul = el('ul', isRoot ? 'org-node-list root' : 'org-node-list');
    for (const member of members) {
      const li = document.createElement('li');
      const card = el('div', 'org-node-card');
      const left = document.createElement('div');
      left.append(
        el('strong', '', member.name),
        el('div', 'muted', `${member.jobTitle || 'Team Member'} · ${member.department || 'General'}`)
      );
      card.append(left, el('span', 'badge', member.employeeId));
      li.appendChild(card);
      const childrenUl = buildBranch(member.id, false);
      if (childrenUl) li.appendChild(childrenUl);
      ul.appendChild(li);
    }
    return ul;
  }

  const tree = buildBranch('__root__', true);
  orgTreeEl.replaceChildren(tree || el('div', 'empty-state', 'No organization members found.'));
}

dirSearch.addEventListener('input', renderDirectoryAndOrgChart);

async function loadDirectoryTab() {
  const data = await apiJson('/api/hr/directory');
  directoryList = data.directory || [];
  renderDirectoryAndOrgChart();
}

// 9. Service Desk & Tickets
const ticketForm = document.getElementById('ticket-form');
const ticketStatus = document.getElementById('ticket-status');
const ticketTbody = document.getElementById('ticket-tbody');

async function loadTicketsTab() {
  const { tickets } = await apiJson('/api/hr/tickets');
  ticketTbody.replaceChildren();
  if (tickets.length === 0) {
    const tr = document.createElement('tr');
    const td = el('td', 'muted', 'No support tickets opened yet.');
    td.colSpan = 5;
    tr.appendChild(td);
    ticketTbody.appendChild(tr);
    return;
  }
  for (const t of tickets) {
    const tr = document.createElement('tr');
    const numTd = document.createElement('td');
    numTd.appendChild(el('span', 'badge', t.ticketNumber));
    const priTd = document.createElement('td');
    priTd.appendChild(statusBadge(t.priority));
    const stTd = document.createElement('td');
    stTd.appendChild(statusBadge(t.status));
    if (t.resolutionNote) stTd.appendChild(el('div', 'muted', t.resolutionNote));
    tr.append(numTd, el('td', '', t.subject), el('td', '', t.category), priTd, stTd);
    ticketTbody.appendChild(tr);
  }
}

attachFormValidation({
  form: ticketForm,
  statusEl: ticketStatus,
  validators: {
    category: (v) => (v ? '' : 'Select category.'),
    priority: (v) => (v ? '' : 'Select priority.'),
    subject: (v) => (v.trim().length >= 3 ? '' : 'Subject must be at least 3 characters.'),
    description: (v) => (v.trim().length >= 5 ? '' : 'Description must be at least 5 characters.'),
  },
  async onValidSubmit({ setStatus, showServerErrors, clearValidation }) {
    try {
      await apiJson('/api/hr/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: ticketForm.elements.category.value,
          priority: ticketForm.elements.priority.value,
          subject: ticketForm.elements.subject.value.trim(),
          description: ticketForm.elements.description.value.trim(),
        }),
      });
      ticketForm.reset();
      clearValidation();
      setStatus('Support ticket created.', 'success');
      await loadTicketsTab();
    } catch (err) {
      showServerErrors(err.details);
      setStatus(err.message, 'error');
    }
  },
});

async function init() {
  const res = await fetch('/api/auth/me');
  if (!res.ok) {
    window.location.href = '/';
    return;
  }

  const { user } = await res.json();
  if (user.role === 'super_admin') {
    window.location.href = '/admin.html';
    return;
  }

  headingEl.textContent = `Welcome, ${user.name}`;
  subtitleEl.textContent = `Signed in as ${user.employeeId}${user.department ? ` · ${user.department}` : ''}`;

  gridEl.replaceChildren(
    createProfileItem('Employee ID', user.employeeId),
    createProfileItem('Name', user.name),
    createProfileItem('Email', user.email),
    createProfileItem('Phone Number', user.phone),
    createProfileItem('Gender', user.gender),
    createProfileItem('Department', user.department || 'Unassigned'),
    createProfileItem('Job Title', user.jobTitle || 'Team Member'),
    createProfileItem('Address', user.address)
  );
}

logoutBtn.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = '/';
});

init().catch(() => {
  window.location.href = '/';
});
