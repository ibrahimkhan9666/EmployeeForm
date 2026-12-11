import { EMAIL_REGEX, attachFormValidation, wirePasswordToggle } from '/validation.js';

const form = document.getElementById('admin-login-form');
const statusEl = document.getElementById('admin-login-status');
const submitBtn = document.getElementById('admin-login-btn');
const togglePasswordBtn = document.getElementById('toggle-password');
const passwordInput = document.getElementById('password');

wirePasswordToggle(togglePasswordBtn, passwordInput);

attachFormValidation({
  form,
  statusEl,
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
    submitBtn.disabled = true;
    try {
      const res = await fetch('/api/auth/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: form.elements.email.value.trim(),
          password: passwordInput.value,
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
      submitBtn.disabled = false;
    }
  },
});
