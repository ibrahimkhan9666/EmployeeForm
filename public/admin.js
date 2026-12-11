import { attachFormValidation, employeeFieldValidators } from '/validation.js';
import { initAdminHrTabs } from '/adminHr.js';

const adminWelcomeEl = document.getElementById('admin-welcome');
const kpiTotalEl = document.getElementById('kpi-total');
const kpiFilteredEl = document.getElementById('kpi-filtered');
const kpiTodayEl = document.getElementById('kpi-today');
const kpiDomainsEl = document.getElementById('kpi-domains');

const searchInput = document.getElementById('search');
const genderFilter = document.getElementById('gender-filter');
const sortSelect = document.getElementById('sort-by');
const tbody = document.getElementById('employee-tbody');
const emptyStateEl = document.getElementById('empty-state');

const addBtn = document.getElementById('add-btn');
const logoutBtn = document.getElementById('logout-btn');

const viewModal = document.getElementById('view-modal');
const viewModalBody = document.getElementById('view-modal-body');

const editModal = document.getElementById('edit-modal');
const editModalTitle = document.getElementById('edit-modal-title');
const editForm = document.getElementById('edit-form');
const editStatusEl = document.getElementById('edit-status');
const editSaveBtn = document.getElementById('edit-save-btn');

const deleteModal = document.getElementById('delete-modal');
const deleteModalMessage = document.getElementById('delete-modal-message');
const confirmDeleteBtn = document.getElementById('confirm-delete-btn');

const adminChangePwBtn = document.getElementById('admin-change-pw-btn');
const changePwModal = document.getElementById('change-pw-modal');
const adminChangePwForm = document.getElementById('admin-change-pw-form');
const adminPwStatus = document.getElementById('admin-pw-status');
const adminPwSaveBtn = document.getElementById('admin-pw-save-btn');

let allEmployees = [];
let editingId = null;
let deletingEmployee = null;

function openModal(modal) {
  modal.hidden = false;
}

function closeModal(modal) {
  modal.hidden = true;
}

for (const btn of document.querySelectorAll('[data-close-modal]')) {
  btn.addEventListener('click', () => {
    const id = btn.getAttribute('data-close-modal');
    const modal = document.getElementById(id);
    if (modal) closeModal(modal);
  });
}

for (const backdrop of [viewModal, editModal, deleteModal, changePwModal]) {
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) {
      closeModal(backdrop);
    }
  });
}

function formatDate(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function createTextEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = text;
  return el;
}

function getFilteredAndSortedEmployees() {
  const query = searchInput.value.trim().toLowerCase();
  const gender = genderFilter.value;
  const sortBy = sortSelect.value;

  const filtered = allEmployees.filter((emp) => {
    if (gender && emp.gender !== gender) return false;
    if (!query) return true;
    return [emp.employeeId, emp.name, emp.email, emp.phone, emp.gender, emp.address]
      .join(' ')
      .toLowerCase()
      .includes(query);
  });

  filtered.sort((a, b) => {
    if (sortBy === 'serialAsc') {
      return (a.serialNumber ?? 0) - (b.serialNumber ?? 0);
    }
    if (sortBy === 'oldest') {
      return String(a.createdAt).localeCompare(String(b.createdAt));
    }
    if (sortBy === 'name') {
      return a.name.localeCompare(b.name);
    }
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });

  return filtered;
}

function updateKpis(filteredCount) {
  const todayKey = new Date().toISOString().slice(0, 10);
  const submittedToday = allEmployees.filter(
    (emp) => String(emp.createdAt || '').slice(0, 10) === todayKey
  ).length;
  const domains = new Set(
    allEmployees
      .map((emp) => String(emp.email || '').split('@')[1])
      .filter(Boolean)
  );

  kpiTotalEl.textContent = String(allEmployees.length);
  kpiFilteredEl.textContent = String(filteredCount);
  kpiTodayEl.textContent = String(submittedToday);
  kpiDomainsEl.textContent = String(domains.size);
}

function openViewModal(emp) {
  const fields = [
    ['Employee ID', emp.employeeId],
    ['Full Name', emp.name],
    ['Work Email', emp.email],
    ['Phone Number', emp.phone],
    ['Gender', emp.gender],
    ['Submitted On', formatDate(emp.createdAt)],
    ['Residential Address', emp.address],
  ];

  viewModalBody.replaceChildren(
    ...fields.map(([label, value]) => {
      const card = document.createElement('div');
      card.className = 'profile-item';
      card.append(
        createTextEl('p', 'profile-label', label),
        createTextEl('p', 'profile-value', value)
      );
      return card;
    })
  );
  openModal(viewModal);
}

const editValidation = attachFormValidation({
  form: editForm,
  statusEl: editStatusEl,
  validators: employeeFieldValidators,
  async onValidSubmit({ setStatus, showServerErrors }) {
    editSaveBtn.disabled = true;
    const payload = {
      name: editForm.elements.name.value.trim(),
      email: editForm.elements.email.value.trim(),
      phone: editForm.elements.phone.value.trim(),
      gender: editForm.elements.gender.value,
      address: editForm.elements.address.value.trim(),
    };

    try {
      const url = editingId
        ? `/api/employees/${encodeURIComponent(editingId)}`
        : '/api/employees';
      const method = editingId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showServerErrors(data.details);
        setStatus(data.error || 'Could not save employee record.', 'error');
        return;
      }

      if (editingId) {
        allEmployees = allEmployees.map((item) =>
          item.id === editingId ? data.employee : item
        );
      } else {
        allEmployees.unshift(data.employee);
      }

      renderTable();
      closeModal(editModal);
    } catch {
      setStatus('Network error while saving record.', 'error');
    } finally {
      editSaveBtn.disabled = false;
    }
  },
});

async function openCreateModal() {
  editingId = null;
  editModalTitle.textContent = 'Add Employee Submission';
  editSaveBtn.textContent = 'Create Employee';
  editForm.reset();
  editValidation.clearValidation();
  editForm.elements.employeeId.value = 'Auto-generated';
  openModal(editModal);
  try {
    const res = await fetch('/api/employees/next-id');
    if (res.ok) {
      const data = await res.json();
      if (!editingId && data.nextEmployeeId) {
        editForm.elements.employeeId.value = data.nextEmployeeId;
      }
    }
  } catch {
    // Keep fallback placeholder text
  }
}

function openEditModal(emp) {
  editingId = emp.id;
  editModalTitle.textContent = `Edit ${emp.employeeId}`;
  editSaveBtn.textContent = 'Save Changes';
  editValidation.clearValidation();

  editForm.elements.employeeId.value = emp.employeeId;
  editForm.elements.name.value = emp.name;
  editForm.elements.email.value = emp.email;
  editForm.elements.phone.value = emp.phone;
  editForm.elements.gender.value = emp.gender;
  editForm.elements.address.value = emp.address;

  openModal(editModal);
}

function openDeleteModal(emp) {
  deletingEmployee = emp;
  deleteModalMessage.textContent = `Delete submission for ${emp.name} (${emp.employeeId})? This action cannot be undone.`;
  openModal(deleteModal);
}

function renderTable() {
  const rows = getFilteredAndSortedEmployees();
  updateKpis(rows.length);
  tbody.replaceChildren();

  if (rows.length === 0) {
    emptyStateEl.hidden = false;
    emptyStateEl.textContent =
      allEmployees.length === 0
        ? 'No employee submissions yet.'
        : 'No submissions match your search or filter criteria.';
    return;
  }

  emptyStateEl.hidden = true;

  for (const emp of rows) {
    const tr = document.createElement('tr');

    const idTd = document.createElement('td');
    idTd.appendChild(createTextEl('span', 'badge', emp.employeeId));

    const nameTd = createTextEl('td', '', emp.name);
    const emailTd = createTextEl('td', '', emp.email);
    const phoneTd = createTextEl('td', '', emp.phone);
    const genderTd = createTextEl('td', '', emp.gender);
    const dateTd = createTextEl('td', '', formatDate(emp.createdAt));

    const actionsTd = document.createElement('td');
    const actionWrap = document.createElement('div');
    actionWrap.className = 'table-actions';

    const viewBtn = createTextEl('button', 'btn-secondary btn-sm', 'View');
    viewBtn.type = 'button';
    viewBtn.addEventListener('click', () => openViewModal(emp));

    const editBtn = createTextEl('button', 'btn-secondary btn-sm', 'Edit');
    editBtn.type = 'button';
    editBtn.addEventListener('click', () => openEditModal(emp));

    const delBtn = createTextEl('button', 'btn-danger btn-sm', 'Delete');
    delBtn.type = 'button';
    delBtn.addEventListener('click', () => openDeleteModal(emp));

    actionWrap.append(viewBtn, editBtn, delBtn);
    actionsTd.appendChild(actionWrap);

    tr.append(idTd, nameTd, emailTd, phoneTd, genderTd, dateTd, actionsTd);
    tbody.appendChild(tr);
  }
}

confirmDeleteBtn.addEventListener('click', async () => {
  if (!deletingEmployee) return;
  confirmDeleteBtn.disabled = true;
  try {
    const res = await fetch(
      `/api/employees/${encodeURIComponent(deletingEmployee.id)}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      allEmployees = allEmployees.filter((item) => item.id !== deletingEmployee.id);
      renderTable();
      closeModal(deleteModal);
    }
  } finally {
    confirmDeleteBtn.disabled = false;
    deletingEmployee = null;
  }
});

addBtn.addEventListener('click', openCreateModal);
searchInput.addEventListener('input', renderTable);
genderFilter.addEventListener('change', renderTable);
sortSelect.addEventListener('change', renderTable);

const adminPwValidation = attachFormValidation({
  form: adminChangePwForm,
  statusEl: adminPwStatus,
  validators: {
    currentPassword(value) {
      return value.length >= 1 ? '' : 'Current password is required.';
    },
    password(value) {
      if (!value) return 'New password is required.';
      if (value.length < 8) return 'New password must be at least 8 characters.';
      return '';
    },
    confirmPassword(value, targetForm) {
      if (!value) return 'Please confirm your new password.';
      if (value !== targetForm.elements.password.value) {
        return 'Passwords do not match.';
      }
      return '';
    },
  },
  async onValidSubmit({ setStatus, showServerErrors, clearValidation }) {
    adminPwSaveBtn.disabled = true;
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: adminChangePwForm.elements.currentPassword.value,
          password: adminChangePwForm.elements.password.value,
          confirmPassword: adminChangePwForm.elements.confirmPassword.value,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showServerErrors(data.details);
        setStatus(data.error || 'Could not update password.', 'error');
        return;
      }
      adminChangePwForm.reset();
      clearValidation();
      setStatus(data.message, 'success');
    } catch {
      setStatus('Network error while updating password.', 'error');
    } finally {
      adminPwSaveBtn.disabled = false;
    }
  },
});

adminChangePwBtn.addEventListener('click', () => {
  adminChangePwForm.reset();
  adminPwValidation.clearValidation();
  openModal(changePwModal);
});

logoutBtn.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = '/admin-login.html';
});

async function init() {
  const meRes = await fetch('/api/auth/me');
  if (!meRes.ok) {
    window.location.href = '/admin-login.html';
    return;
  }
  const { user } = await meRes.json();
  if (user.role !== 'super_admin') {
    window.location.href = '/employee.html';
    return;
  }

  adminWelcomeEl.textContent = `Signed in as ${user.name} (${user.email})`;

  const empRes = await fetch('/api/employees');
  if (!empRes.ok) {
    adminWelcomeEl.textContent = 'Failed to load employee submissions.';
    return;
  }

  const data = await empRes.json();
  allEmployees = data.employees || [];
  renderTable();
  initAdminHrTabs({ getEmployees: () => allEmployees });
}

init().catch(() => {
  window.location.href = '/admin-login.html';
});
