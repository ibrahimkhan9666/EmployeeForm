import { EMAIL_REGEX, attachFormValidation, wirePasswordToggle } from '/validation.js';

const form = document.getElementById('employee-login-form');
const statusEl = document.getElementById('login-status');
const submitBtn = document.getElementById('login-btn');
const togglePasswordBtn = document.getElementById('toggle-password');
const passwordInput = document.getElementById('password');
const identifierInput = document.getElementById('identifier');

const cornerAdminBtn = document.getElementById('corner-admin-btn');
const adminModal = document.getElementById('admin-console-modal');
const closeAdminModalBtn = document.getElementById('close-admin-modal');
const adminForm = document.getElementById('admin-modal-form');
const adminStatusEl = document.getElementById('admin-modal-status');
const adminSubmitBtn = document.getElementById('admin-modal-submit');
const toggleAdminPwBtn = document.getElementById('toggle-admin-password');
const adminPasswordInput = document.getElementById('admin-password');

wirePasswordToggle(togglePasswordBtn, passwordInput);
wirePasswordToggle(toggleAdminPwBtn, adminPasswordInput);

attachFormValidation({
  form,
  statusEl,
  validators: {
    identifier(value) {
      return value.trim().length >= 2 ? '' : 'Please enter your Work Email or Employee ID.';
    },
    password(value) {
      return value.length >= 1 ? '' : 'Password is required.';
    },
  },
  async onValidSubmit({ setStatus, showServerErrors }) {
    submitBtn.disabled = true;
    try {
      const res = await fetch('/api/auth/employee/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: identifierInput.value.trim(),
          password: passwordInput.value,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showServerErrors(data.details);
        setStatus(data.error || 'Login failed.', 'error');
        return;
      }
      window.location.href = '/employee.html';
    } catch {
      setStatus('Network error while signing in.', 'error');
    } finally {
      submitBtn.disabled = false;
    }
  },
});

const adminValidation = attachFormValidation({
  form: adminForm,
  statusEl: adminStatusEl,
  validators: {
    email(value) {
      const trimmed = value.trim();
      if (!trimmed) return 'Work email is required.';
      if (!EMAIL_REGEX.test(trimmed)) return 'Please enter a valid work email.';
      return '';
    },
    password(value) {
      return value.length >= 1 ? '' : 'Password is required.';
    },
  },
  async onValidSubmit({ setStatus, showServerErrors }) {
    adminSubmitBtn.disabled = true;
    try {
      const res = await fetch('/api/auth/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: adminForm.elements.email.value.trim(),
          password: adminPasswordInput.value,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showServerErrors(data.details);
        setStatus(data.error || 'Admin sign in failed.', 'error');
        return;
      }
      window.location.href = '/admin.html';
    } catch {
      setStatus('Network error while signing in.', 'error');
    } finally {
      adminSubmitBtn.disabled = false;
    }
  },
});

function openAdminModal() {
  adminForm.reset();
  adminValidation.clearValidation();
  adminModal.hidden = false;
  adminForm.elements.email.focus();
}

function closeAdminModal() {
  adminModal.hidden = true;
}

cornerAdminBtn.addEventListener('click', openAdminModal);
closeAdminModalBtn.addEventListener('click', closeAdminModal);
adminModal.addEventListener('click', (event) => {
  if (event.target === adminModal) {
    closeAdminModal();
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !adminModal.hidden) {
    closeAdminModal();
  }
});
