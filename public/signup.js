import { employeeFieldValidators, wirePasswordToggle } from '/validation.js';

const form = document.getElementById('employee-form');
const submitBtn = document.getElementById('submit-btn');
const statusEl = document.getElementById('form-status');
const genderGroupEl = document.getElementById('gender-group');
const employeeIdPreviewInput = document.getElementById('employeeId');
const togglePasswordBtn = document.getElementById('toggle-password');
const passwordInput = document.getElementById('password');

wirePasswordToggle(togglePasswordBtn, passwordInput);

const validators = {
  ...employeeFieldValidators,
  password(value) {
    if (!value) return 'Password is required.';
    if (value.length < 8) return 'Password must be at least 8 characters.';
    return '';
  },
  confirmPassword(value) {
    if (!value) return 'Please confirm your password.';
    if (value !== passwordInput.value) return 'Passwords do not match.';
    return '';
  },
};

const FIELD_NAMES = ['name', 'email', 'phone', 'gender', 'address', 'password', 'confirmPassword'];
const touchedFields = new Set();

function getFieldValue(fieldName) {
  if (fieldName === 'gender') {
    const checked = form.querySelector('input[name="gender"]:checked');
    return checked ? checked.value : '';
  }
  return form.elements[fieldName]?.value ?? '';
}

function getControlElement(fieldName) {
  if (fieldName === 'gender') return genderGroupEl;
  return form.elements[fieldName];
}

function setFieldValidationUI(fieldName, errorMessage) {
  const errorEl = document.querySelector(`[data-error-for="${fieldName}"]`);
  const controlEl = getControlElement(fieldName);

  if (errorEl) {
    errorEl.textContent = errorMessage;
  }
  if (!controlEl) return;

  if (errorMessage) {
    controlEl.classList.add('is-invalid');
    controlEl.classList.remove('is-valid');
    if (fieldName !== 'gender') {
      controlEl.setAttribute('aria-invalid', 'true');
    }
  } else {
    controlEl.classList.remove('is-invalid');
    controlEl.classList.add('is-valid');
    if (fieldName !== 'gender') {
      controlEl.removeAttribute('aria-invalid');
    }
  }
}

function validateField(fieldName) {
  const value = getFieldValue(fieldName);
  const errorMessage = validators[fieldName](value);
  setFieldValidationUI(fieldName, errorMessage);
  return errorMessage;
}

function validateAllFields() {
  let firstInvalidField = null;
  let hasErrors = false;

  for (const fieldName of FIELD_NAMES) {
    touchedFields.add(fieldName);
    const errorMessage = validateField(fieldName);
    if (errorMessage) {
      hasErrors = true;
      if (!firstInvalidField) {
        firstInvalidField = fieldName;
      }
    }
  }

  return { valid: !hasErrors, firstInvalidField };
}

function clearAllValidationUI() {
  touchedFields.clear();
  for (const fieldName of FIELD_NAMES) {
    const errorEl = document.querySelector(`[data-error-for="${fieldName}"]`);
    const controlEl = getControlElement(fieldName);
    if (errorEl) errorEl.textContent = '';
    if (controlEl) {
      controlEl.classList.remove('is-invalid', 'is-valid');
      controlEl.removeAttribute('aria-invalid');
    }
  }
  statusEl.textContent = '';
  statusEl.className = 'status';
}

function showServerFieldErrors(details) {
  if (!details || typeof details !== 'object') return;
  for (const [fieldName, message] of Object.entries(details)) {
    if (FIELD_NAMES.includes(fieldName)) {
      touchedFields.add(fieldName);
      setFieldValidationUI(fieldName, message);
    }
  }
}

function setStatus(message, kind) {
  statusEl.textContent = message;
  statusEl.className = `status ${kind}`;
}

for (const fieldName of ['name', 'email', 'phone', 'address', 'password', 'confirmPassword']) {
  const el = form.elements[fieldName];
  el.addEventListener('blur', () => {
    touchedFields.add(fieldName);
    validateField(fieldName);
  });
  el.addEventListener('input', () => {
    if (touchedFields.has(fieldName)) {
      validateField(fieldName);
    }
    if (fieldName === 'password' && touchedFields.has('confirmPassword')) {
      validateField('confirmPassword');
    }
  });
}

for (const radio of form.querySelectorAll('input[name="gender"]')) {
  radio.addEventListener('change', () => {
    touchedFields.add('gender');
    validateField('gender');
  });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  statusEl.textContent = '';
  statusEl.className = 'status';

  const { valid, firstInvalidField } = validateAllFields();
  if (!valid) {
    setStatus('Please fix all highlighted validation errors before submitting.', 'error');
    if (firstInvalidField === 'gender') {
      form.querySelector('input[name="gender"]')?.focus();
    } else if (firstInvalidField) {
      form.elements[firstInvalidField]?.focus();
    }
    return;
  }

  submitBtn.disabled = true;

  const payload = {
    name: getFieldValue('name'),
    email: getFieldValue('email'),
    phone: getFieldValue('phone'),
    gender: getFieldValue('gender'),
    address: getFieldValue('address'),
    password: getFieldValue('password'),
  };

  try {
    const res = await fetch('/api/employees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const data = await res.json();
    if (!res.ok) {
      showServerFieldErrors(data.details);
      setStatus(data.error || 'Could not create employee account.', 'error');
      return;
    }

    form.reset();
    clearAllValidationUI();
    employeeIdPreviewInput.value = data.employee.employeeId;
    setStatus(
      `Account created! Your Employee ID is ${data.employee.employeeId}. Please save it and sign in on the Login page.`,
      'success'
    );
  } catch {
    setStatus('Network error while submitting form.', 'error');
  } finally {
    submitBtn.disabled = false;
  }
});

form.addEventListener('reset', () => {
  clearAllValidationUI();
  employeeIdPreviewInput.value = 'Assigned automatically';
});
