import { EMAIL_REGEX, attachFormValidation, wirePasswordToggle } from '/validation.js';

const forgotForm = document.getElementById('forgot-form');
const statusEl = document.getElementById('forgot-status');
const submitBtn = document.getElementById('forgot-btn');
const portalSelect = document.getElementById('portal');
const identifierLabel = document.getElementById('identifier-label');
const identifierInput = document.getElementById('email');
const backLink = document.getElementById('back-to-login');
const showOtpBtn = document.getElementById('show-otp-btn');

const otpForm = document.getElementById('otp-reset-form');
const otpStatusEl = document.getElementById('otp-reset-status');
const otpSubmitBtn = document.getElementById('otp-reset-btn');
const toggleNewPasswordBtn = document.getElementById('toggle-new-password');
const newPasswordInput = document.getElementById('new-password');

wirePasswordToggle(toggleNewPasswordBtn, newPasswordInput);

const params = new URLSearchParams(window.location.search);
if (params.get('portal') === 'admin') {
  portalSelect.value = 'admin';
}

function updatePortalUI() {
  const isAdmin = portalSelect.value === 'admin';
  backLink.href = isAdmin ? '/admin-login.html' : '/';
  identifierLabel.innerHTML = isAdmin
    ? 'Admin Work Email <span aria-hidden="true">*</span>'
    : 'Work Email or Employee ID <span aria-hidden="true">*</span>';
  identifierInput.placeholder = isAdmin
    ? 'admin@simpleinvoicing.in'
    : 'you@company.com or EMP-0001';
}

updatePortalUI();
portalSelect.addEventListener('change', updatePortalUI);

showOtpBtn.addEventListener('click', () => {
  otpForm.hidden = false;
  otpForm.elements.otpCode.focus();
});

attachFormValidation({
  form: forgotForm,
  statusEl,
  validators: {
    portal(value) {
      return value === 'employee' || value === 'admin'
        ? ''
        : 'Please select an account type.';
    },
    email(value) {
      const trimmed = value.trim();
      if (!trimmed) {
        return portalSelect.value === 'admin'
          ? 'Admin email is required.'
          : 'Work Email or Employee ID is required.';
      }
      if (portalSelect.value === 'admin' && !EMAIL_REGEX.test(trimmed)) {
        return 'Please enter a valid admin email address.';
      }
      return '';
    },
  },
  async onValidSubmit({ setStatus, showServerErrors }) {
    submitBtn.disabled = true;
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          portal: portalSelect.value,
          identifier: identifierInput.value.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showServerErrors(data.details);
        setStatus(data.error || 'Could not send reset email.', 'error');
        return;
      }
      setStatus(data.message, 'success');
      otpForm.hidden = false;
      otpForm.elements.otpCode.focus();
    } catch {
      setStatus('Network error while sending reset request.', 'error');
    } finally {
      submitBtn.disabled = false;
    }
  },
});

attachFormValidation({
  form: otpForm,
  statusEl: otpStatusEl,
  validators: {
    otpCode(value) {
      const trimmed = value.trim();
      if (!trimmed) return '6-digit verification code is required.';
      if (!/^\d{6}$/.test(trimmed)) return 'Enter the exact 6-digit numeric code.';
      return '';
    },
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
  },
  async onValidSubmit({ setStatus, showServerErrors }) {
    const identifier = identifierInput.value.trim();
    if (!identifier) {
      setStatus('Enter your Work Email or Employee ID above first.', 'error');
      identifierInput.focus();
      return;
    }

    otpSubmitBtn.disabled = true;
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          portal: portalSelect.value,
          identifier,
          otpCode: otpForm.elements.otpCode.value.trim(),
          password: newPasswordInput.value,
          confirmPassword: otpForm.elements.confirmPassword.value,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showServerErrors(data.details);
        setStatus(data.error || 'Could not reset password.', 'error');
        return;
      }
      otpForm.reset();
      const loginHref = data.portal === 'admin' ? '/admin-login.html' : '/';
      backLink.href = loginHref;
      setStatus(`${data.message} Redirecting to login...`, 'success');
      setTimeout(() => {
        window.location.href = loginHref;
      }, 1500);
    } catch {
      setStatus('Network error while resetting password.', 'error');
    } finally {
      otpSubmitBtn.disabled = false;
    }
  },
});
