import { attachFormValidation, wirePasswordToggle } from '/validation.js';

const form = document.getElementById('reset-form');
const statusEl = document.getElementById('reset-status');
const subtitleEl = document.getElementById('reset-subtitle');
const otpFieldsEl = document.getElementById('otp-fields');
const submitBtn = document.getElementById('reset-btn');
const loginLink = document.getElementById('login-link');
const togglePasswordBtn = document.getElementById('toggle-password');
const passwordInput = document.getElementById('password');

wirePasswordToggle(togglePasswordBtn, passwordInput);

const params = new URLSearchParams(window.location.search);
const token = params.get('token') || '';
const portal = params.get('portal') === 'admin' ? 'admin' : 'employee';

loginLink.href = portal === 'admin' ? '/admin-login.html' : '/';

if (!token) {
  otpFieldsEl.hidden = false;
  subtitleEl.textContent =
    'Enter your Work Email or Employee ID, the 6-digit code from your email, and your new password.';
}

const validators = {
  ...(token
    ? {}
    : {
        email(value) {
          return value.trim().length >= 2
            ? ''
            : 'Work Email or Employee ID is required.';
        },
        otpCode(value) {
          const trimmed = value.trim();
          if (!trimmed) return '6-digit verification code is required.';
          if (!/^\d{6}$/.test(trimmed)) return 'Enter the exact 6-digit code.';
          return '';
        },
      }),
  password(value) {
    if (!value) return 'New password is required.';
    if (value.length < 8) return 'Password must be at least 8 characters.';
    return '';
  },
  confirmPassword(value, targetForm) {
    if (!value) return 'Please confirm your password.';
    if (value !== targetForm.elements.password.value) {
      return 'Passwords do not match.';
    }
    return '';
  },
};

attachFormValidation({
  form,
  statusEl,
  validators,
  async onValidSubmit({ setStatus, showServerErrors }) {
    submitBtn.disabled = true;
    try {
      const payload = token
        ? {
            token,
            password: passwordInput.value,
            confirmPassword: form.elements.confirmPassword.value,
          }
        : {
            portal,
            identifier: form.elements.email.value.trim(),
            otpCode: form.elements.otpCode.value.trim(),
            password: passwordInput.value,
            confirmPassword: form.elements.confirmPassword.value,
          };

      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showServerErrors(data.details);
        setStatus(data.error || 'Could not reset password.', 'error');
        return;
      }
      form.reset();
      const targetHref = data.portal === 'admin' ? '/admin-login.html' : '/';
      loginLink.href = targetHref;
      setStatus(`${data.message} Redirecting to login...`, 'success');
      setTimeout(() => {
        window.location.href = targetHref;
      }, 1500);
    } catch {
      setStatus('Network error while resetting password.', 'error');
    } finally {
      submitBtn.disabled = false;
    }
  },
});
