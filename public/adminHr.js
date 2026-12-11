function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function statusBadge(status) {
  const s = String(status || '').toLowerCase();
  const cls =
    ['approved', 'paid', 'reimbursed', 'completed', 'resolved', 'present', 'reviewed', 'success'].includes(s)
      ? 'badge-success'
      : ['rejected', 'cancelled', 'absent', 'failed', 'high'].includes(s)
        ? 'badge-danger'
        : 'badge-neutral';
  return el('span', cls, s.replaceAll('_', ' '));
}

async function apiJson(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

function formatTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function initAdminHrTabs({ getEmployees }) {
  async function loadLeaves() {
    const tbody = document.getElementById('admin-leave-tbody');
    const { requests } = await apiJson('/api/hr/leaves');
    tbody.replaceChildren();
    for (const r of requests) {
      const tr = document.createElement('tr');
      const stTd = document.createElement('td');
      stTd.appendChild(statusBadge(r.status));
      const actTd = document.createElement('td');
      const wrap = el('div', 'table-actions');
      if (r.status === 'pending') {
        const approveBtn = el('button', 'btn-primary btn-sm', 'Approve');
        approveBtn.type = 'button';
        approveBtn.addEventListener('click', async () => {
          await apiJson(`/api/hr/leaves/${encodeURIComponent(r.id)}/review`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'approved', reviewerNote: 'Approved by Super Admin' }),
          });
          await loadLeaves();
        });
        const rejectBtn = el('button', 'btn-danger btn-sm', 'Reject');
        rejectBtn.type = 'button';
        rejectBtn.addEventListener('click', async () => {
          await apiJson(`/api/hr/leaves/${encodeURIComponent(r.id)}/review`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'rejected', reviewerNote: 'Rejected by Super Admin' }),
          });
          await loadLeaves();
        });
        wrap.append(approveBtn, rejectBtn);
      } else {
        wrap.textContent = '—';
      }
      actTd.appendChild(wrap);
      tr.append(
        el('td', '', `${r.employee?.name || ''} (${r.employee?.employeeId || ''})`),
        el('td', '', r.leaveType),
        el('td', '', `${r.startDate} → ${r.endDate} (${r.days}d)`),
        el('td', '', r.reason),
        stTd,
        actTd
      );
      tbody.appendChild(tr);
    }
  }

  async function loadAttendance() {
    const tbody = document.getElementById('admin-att-tbody');
    const { records } = await apiJson('/api/hr/attendance');
    tbody.replaceChildren();
    for (const a of records) {
      const tr = document.createElement('tr');
      const mTd = document.createElement('td');
      mTd.appendChild(statusBadge(a.status));
      tr.append(
        el('td', '', `${a.employee?.name || ''} (${a.employee?.employeeId || ''})`),
        el('td', '', a.date),
        mTd,
        el('td', '', formatTime(a.checkIn)),
        el('td', '', formatTime(a.checkOut)),
        el('td', '', a.notes || '—')
      );
      tbody.appendChild(tr);
    }
  }

  const payrollForm = document.getElementById('admin-payroll-form');
  const payrollStatusEl = document.getElementById('admin-payroll-status');
  const payEmpSelect = document.getElementById('pay-emp');

  async function loadPayroll() {
    const employees = getEmployees();
    payEmpSelect.replaceChildren(
      ...employees.map((e) => {
        const opt = el('option', '', `${e.name} (${e.employeeId})`);
        opt.value = e.id;
        return opt;
      })
    );

    const tbody = document.getElementById('admin-payroll-tbody');
    const { records } = await apiJson('/api/hr/payroll');
    tbody.replaceChildren();
    for (const p of records) {
      const tr = document.createElement('tr');
      const stTd = document.createElement('td');
      stTd.appendChild(statusBadge(p.status));
      const actTd = document.createElement('td');
      if (p.status !== 'paid') {
        const paidBtn = el('button', 'btn-primary btn-sm', 'Mark Paid');
        paidBtn.type = 'button';
        paidBtn.addEventListener('click', async () => {
          await apiJson(`/api/hr/payroll/${encodeURIComponent(p.id)}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'paid' }),
          });
          await loadPayroll();
        });
        actTd.appendChild(paidBtn);
      } else {
        actTd.textContent = 'Paid';
      }
      tr.append(
        el('td', '', `${p.employee?.name || ''} (${p.employee?.employeeId || ''})`),
        el('td', '', p.payPeriod),
        el('td', '', `$${Number(p.netPay).toFixed(2)}`),
        stTd,
        actTd
      );
      tbody.appendChild(tr);
    }
  }

  payrollForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    payrollStatusEl.textContent = '';
    try {
      await apiJson('/api/hr/payroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: payEmpSelect.value,
          payPeriod: payrollForm.elements.payPeriod.value.trim(),
          baseSalary: Number(payrollForm.elements.baseSalary.value),
          allowances: Number(payrollForm.elements.allowances.value || 0),
          deductions: Number(payrollForm.elements.deductions.value || 0),
          status: payrollForm.elements.status.value,
        }),
      });
      payrollStatusEl.textContent = 'Payslip issued.';
      payrollStatusEl.className = 'status success';
      await loadPayroll();
    } catch (err) {
      payrollStatusEl.textContent = err.message;
      payrollStatusEl.className = 'status error';
    }
  });

  async function loadExpenses() {
    const tbody = document.getElementById('admin-expense-tbody');
    const { claims } = await apiJson('/api/hr/expenses');
    tbody.replaceChildren();
    for (const c of claims) {
      const tr = document.createElement('tr');
      const stTd = document.createElement('td');
      stTd.appendChild(statusBadge(c.status));
      const actTd = document.createElement('td');
      const wrap = el('div', 'table-actions');
      if (c.status === 'pending') {
        const approveBtn = el('button', 'btn-primary btn-sm', 'Approve');
        approveBtn.type = 'button';
        approveBtn.addEventListener('click', async () => {
          await apiJson(`/api/hr/expenses/${encodeURIComponent(c.id)}/review`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'approved', reviewerNote: 'Approved' }),
          });
          await loadExpenses();
        });
        const rejectBtn = el('button', 'btn-danger btn-sm', 'Reject');
        rejectBtn.type = 'button';
        rejectBtn.addEventListener('click', async () => {
          await apiJson(`/api/hr/expenses/${encodeURIComponent(c.id)}/review`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'rejected', reviewerNote: 'Declined' }),
          });
          await loadExpenses();
        });
        wrap.append(approveBtn, rejectBtn);
      } else if (c.status === 'approved') {
        const reimbBtn = el('button', 'btn-secondary btn-sm', 'Reimburse');
        reimbBtn.type = 'button';
        reimbBtn.addEventListener('click', async () => {
          await apiJson(`/api/hr/expenses/${encodeURIComponent(c.id)}/review`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'reimbursed', reviewerNote: 'Reimbursed' }),
          });
          await loadExpenses();
        });
        wrap.appendChild(reimbBtn);
      } else {
        wrap.textContent = '—';
      }
      actTd.appendChild(wrap);
      tr.append(
        el('td', '', `${c.employee?.name || ''} (${c.employee?.employeeId || ''})`),
        el('td', '', c.title),
        el('td', '', c.category),
        el('td', '', `$${Number(c.amount).toFixed(2)}`),
        stTd,
        actTd
      );
      tbody.appendChild(tr);
    }
  }

  async function loadPerformanceAndLms() {
    const [{ reviews }, { enrollments }] = await Promise.all([
      apiJson('/api/hr/performance'),
      apiJson('/api/hr/learning'),
    ]);

    const perfList = document.getElementById('admin-perf-list');
    perfList.replaceChildren();
    for (const r of reviews) {
      const card = el('article', 'feed-card');
      const hdr = el('div', 'feed-card-header');
      hdr.append(
        el('strong', '', `${r.employee?.name || ''} · ${r.cycle}: ${r.goalTitle}`),
        statusBadge(r.status)
      );
      card.append(hdr, el('p', 'muted', `Progress: ${r.progress}%${r.rating ? ` · Rating: ${r.rating}/5` : ''}`));
      const rateBtn = el('button', 'btn-secondary btn-sm', 'Rate 5/5 & Mark Reviewed');
      rateBtn.type = 'button';
      rateBtn.style.marginTop = '0.5rem';
      rateBtn.addEventListener('click', async () => {
        await apiJson(`/api/hr/performance/${encodeURIComponent(r.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rating: 5, feedback: 'Exceeds expectations', status: 'reviewed' }),
        });
        await loadPerformanceAndLms();
      });
      if (r.status !== 'reviewed') card.appendChild(rateBtn);
      perfList.appendChild(card);
    }
    if (reviews.length === 0) {
      perfList.appendChild(el('div', 'empty-state', 'No employee goals submitted yet.'));
    }

    const lmsTbody = document.getElementById('admin-lms-tbody');
    lmsTbody.replaceChildren();
    for (const e of enrollments) {
      const tr = document.createElement('tr');
      const stTd = document.createElement('td');
      stTd.appendChild(statusBadge(e.status));
      tr.append(
        el('td', '', `${e.employee?.name || ''} (${e.employee?.employeeId || ''})`),
        el('td', '', `${e.courseCode} · ${e.courseTitle}`),
        el('td', '', `${e.progress}%`),
        stTd
      );
      lmsTbody.appendChild(tr);
    }
  }

  const orgForm = document.getElementById('admin-org-form');
  const orgStatusEl = document.getElementById('admin-org-status');
  const orgEmpSelect = document.getElementById('org-emp');
  const orgManagerSelect = document.getElementById('org-manager');

  async function loadOrgAndEngagement() {
    const { directory } = await apiJson('/api/hr/directory');
    orgEmpSelect.replaceChildren(
      ...directory
        .filter((d) => d.role !== 'super_admin')
        .map((d) => {
          const opt = el('option', '', `${d.name} (${d.employeeId})`);
          opt.value = d.id;
          return opt;
        })
    );
    orgManagerSelect.replaceChildren(el('option', '', 'Top-Level / None'));
    orgManagerSelect.firstChild.value = '';
    for (const d of directory) {
      const opt = el('option', '', `${d.name} (${d.employeeId})`);
      opt.value = d.id;
      orgManagerSelect.appendChild(opt);
    }

    const byId = new Map(directory.map((d) => [d.id, d]));
    const orgList = document.getElementById('admin-org-list');
    orgList.replaceChildren(
      ...directory.map((d) => {
        const card = el('article', 'feed-card');
        const mgr = d.managerId ? byId.get(d.managerId)?.name || 'Unknown' : 'Top-Level';
        card.append(
          el('strong', '', `${d.name} (${d.employeeId})`),
          el('div', 'muted', `${d.jobTitle || 'Team Member'} · ${d.department || 'Unassigned'} · Reports to: ${mgr}`)
        );
        return card;
      })
    );
  }

  orgForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    orgStatusEl.textContent = '';
    try {
      await apiJson(`/api/hr/directory/${encodeURIComponent(orgEmpSelect.value)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          department: orgForm.elements.department.value.trim(),
          jobTitle: orgForm.elements.jobTitle.value.trim(),
          managerId: orgManagerSelect.value || null,
        }),
      });
      orgStatusEl.textContent = 'Organization assignment updated.';
      orgStatusEl.className = 'status success';
      await loadOrgAndEngagement();
    } catch (err) {
      orgStatusEl.textContent = err.message;
      orgStatusEl.className = 'status error';
    }
  });

  const annForm = document.getElementById('admin-announce-form');
  const annStatusEl = document.getElementById('admin-ann-status');
  annForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    annStatusEl.textContent = '';
    try {
      await apiJson('/api/hr/recognitions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'announcement',
          title: annForm.elements.title.value.trim(),
          message: annForm.elements.message.value.trim(),
        }),
      });
      annForm.reset();
      annStatusEl.textContent = 'Company announcement published.';
      annStatusEl.className = 'status success';
    } catch (err) {
      annStatusEl.textContent = err.message;
      annStatusEl.className = 'status error';
    }
  });

  async function loadTicketsAndLogins() {
    const [{ tickets }, { logs }] = await Promise.all([
      apiJson('/api/hr/tickets'),
      apiJson('/api/admin/login-history'),
    ]);

    const tTbody = document.getElementById('admin-ticket-tbody');
    tTbody.replaceChildren();
    for (const t of tickets) {
      const tr = document.createElement('tr');
      const numTd = document.createElement('td');
      numTd.appendChild(el('span', 'badge', t.ticketNumber));
      const stTd = document.createElement('td');
      stTd.appendChild(statusBadge(t.status));
      const actTd = document.createElement('td');
      if (t.status !== 'resolved' && t.status !== 'closed') {
        const resBtn = el('button', 'btn-primary btn-sm', 'Resolve');
        resBtn.type = 'button';
        resBtn.addEventListener('click', async () => {
          await apiJson(`/api/hr/tickets/${encodeURIComponent(t.id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'resolved', resolutionNote: 'Resolved by Admin' }),
          });
          await loadTicketsAndLogins();
        });
        actTd.appendChild(resBtn);
      } else {
        actTd.textContent = '—';
      }
      tr.append(
        numTd,
        el('td', '', t.employee?.name || ''),
        el('td', '', t.subject),
        stTd,
        actTd
      );
      tTbody.appendChild(tr);
    }

    const lTbody = document.getElementById('admin-login-tbody');
    lTbody.replaceChildren();
    for (const log of logs) {
      const tr = document.createElement('tr');
      const stTd = document.createElement('td');
      stTd.appendChild(statusBadge(log.status));
      tr.append(
        el('td', '', log.identifier),
        el('td', '', log.portal),
        stTd,
        el('td', '', formatTime(log.createdAt))
      );
      lTbody.appendChild(tr);
    }
  }

  for (const btn of document.querySelectorAll('.tab-btn')) {
    btn.addEventListener('click', async () => {
      const tab = btn.getAttribute('data-tab');
      for (const b of document.querySelectorAll('.tab-btn')) {
        b.classList.toggle('active', b === btn);
      }
      for (const panel of document.querySelectorAll('.tab-panel')) {
        panel.hidden = panel.getAttribute('data-panel') !== tab;
      }
      if (tab === 'leaves') await loadLeaves();
      else if (tab === 'attendance') await loadAttendance();
      else if (tab === 'payroll') await loadPayroll();
      else if (tab === 'expenses') await loadExpenses();
      else if (tab === 'performance') await loadPerformanceAndLms();
      else if (tab === 'org') await loadOrgAndEngagement();
      else if (tab === 'tickets') await loadTicketsAndLogins();
    });
  }
}
