export const EMPLOYEE_ID_REGEX = /^[A-Za-z0-9_-]{2,20}$/;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_CHARS_REGEX = /^[+\d\s().-]+$/;
export const ALLOWED_GENDERS = ['Male', 'Female', 'Non-binary', 'Prefer not to say'];

export const employeeFieldValidators = {
  name(value) {
    const trimmed = String(value ?? '').trim();
    if (!trimmed) return 'Name is required.';
    if (trimmed.length < 2 || trimmed.length > 80) {
      return 'Name must be between 2 and 80 characters.';
    }
    return '';
  },

  email(value) {
    const trimmed = String(value ?? '').trim();
    if (!trimmed) return 'Email is required.';
    if (!EMAIL_REGEX.test(trimmed)) {
      return 'Please enter a valid email address.';
    }
    return '';
  },

  phone(value) {
    const trimmed = String(value ?? '').trim();
    if (!trimmed) return 'Phone number is required.';
    const digits = trimmed.replace(/\D/g, '');
    if (!PHONE_CHARS_REGEX.test(trimmed) || digits.length < 10 || digits.length > 15) {
      return 'Phone number must contain 10 to 15 digits.';
    }
    return '';
  },

  gender(value) {
    if (!ALLOWED_GENDERS.includes(value)) {
      return 'Please select a gender.';
    }
    return '';
  },

  address(value) {
    const trimmed = String(value ?? '').trim();
    if (!trimmed) return 'Address is required.';
    if (trimmed.length < 5 || trimmed.length > 250) {
      return 'Address must be between 5 and 250 characters.';
    }
    return '';
  },
};

/**
 * Attach live blur/input/submit validation to a form given field validators.
 */
export function attachFormValidation({ form, statusEl, validators, onValidSubmit }) {
  const fieldNames = Object.keys(validators);
  const touched = new Set();

  function setStatus(message, kind = '') {
    statusEl.textContent = message;
    statusEl.className = kind ? `status ${kind}` : 'status';
  }

  function setFieldError(fieldName, message) {
    const errorEl = form.querySelector(`[data-error-for="${fieldName}"]`);
    const controlEl = form.elements[fieldName];

    if (errorEl) errorEl.textContent = message;
    if (!controlEl || typeof controlEl.classList === 'undefined') return;

    if (message) {
      controlEl.classList.add('is-invalid');
      controlEl.classList.remove('is-valid');
      controlEl.setAttribute('aria-invalid', 'true');
    } else {
      controlEl.classList.remove('is-invalid');
      controlEl.classList.add('is-valid');
      controlEl.removeAttribute('aria-invalid');
    }
  }

  function validateField(fieldName) {
    const value = form.elements[fieldName]?.value ?? '';
    const message = validators[fieldName](value, form);
    setFieldError(fieldName, message);
    return message;
  }

  function showServerErrors(details) {
    if (!details || typeof details !== 'object') return;
    for (const [fieldName, message] of Object.entries(details)) {
      if (fieldNames.includes(fieldName)) {
        touched.add(fieldName);
        setFieldError(fieldName, message);
      }
    }
  }

  function clearValidation() {
    touched.clear();
    for (const fieldName of fieldNames) {
      const errorEl = form.querySelector(`[data-error-for="${fieldName}"]`);
      const controlEl = form.elements[fieldName];
      if (errorEl) errorEl.textContent = '';
      if (controlEl && typeof controlEl.classList !== 'undefined') {
        controlEl.classList.remove('is-invalid', 'is-valid');
        controlEl.removeAttribute('aria-invalid');
      }
    }
    setStatus('');
  }

  for (const fieldName of fieldNames) {
    const el = form.elements[fieldName];
    if (!el || typeof el.addEventListener !== 'function') continue;

    el.addEventListener('blur', () => {
      touched.add(fieldName);
      validateField(fieldName);
    });
    el.addEventListener('input', () => {
      if (touched.has(fieldName)) {
        validateField(fieldName);
      }
    });
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    setStatus('');

    let firstInvalid = null;
    for (const fieldName of fieldNames) {
      touched.add(fieldName);
      const err = validateField(fieldName);
      if (err && !firstInvalid) {
        firstInvalid = fieldName;
      }
    }

    if (firstInvalid) {
      setStatus('Please fix the highlighted validation errors.', 'error');
      form.elements[firstInvalid]?.focus?.();
      return;
    }

    await onValidSubmit({ setStatus, showServerErrors, clearValidation });
  });

  return { setStatus, showServerErrors, clearValidation };
}

/**
 * Wire a Show/Hide password toggle button to a password input.
 */
export function wirePasswordToggle(button, input) {
  if (!button || !input) return;
  button.addEventListener('click', () => {
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    button.textContent = showing ? 'Show' : 'Hide';
    button.setAttribute('aria-pressed', String(!showing));
    button.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
  });
}
