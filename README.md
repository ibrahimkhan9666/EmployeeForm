# EmployeesForm (Node.js + Express + Prisma + MongoDB)

An enterprise-grade Employee Intake & Admin Operations web application built on **Node.js**, **Express**, and **Prisma ORM** with **MongoDB** (`provider = "mongodb"`), featuring a Dark/Light theme toggle, system-generated serial Employee IDs, strict `super_admin` RBAC, and **Resend** password recovery.

## Features

- **Employee Login Landing Page (`/`, `/login.html`)**: Clean Employee Sign In screen with Email/Employee ID + Password (Show/Hide toggle), link to Sign Up (`/signup.html`), and a discreet corner button opening the hidden Admin Console login modal. Does not expose employee directories or employee IDs publicly.
- **Employee Sign Up Page (`/signup.html`)**: Multi-section onboarding form with system-generated serial `Employee ID` (`EMP-0001`, `EMP-0002`, ...) saved in MongoDB and validated inputs (`Full Name`, `Work Email`, `Phone Number`, `Gender`, `Residential Address`, `Password`, `Confirm Password`).
- **Employee Profile & 9-Module HR Portal (`/employee.html`)**: Read-only profile, in-app Change Password, and self-service modules:
  1. **Leave Management** (Leave balances, apply, cancel pending)
  2. **Attendance Management** (Daily clock-in/clock-out & shift logs)
  3. **Payroll Management** (Read-only payslips)
  4. **Travel & Expense Management** (Submit & track claims)
  5. **Performance Management** (Goals/OKRs & appraisals)
  6. **Learning & Development (LMS)** (Course catalog & progress)
  7. **Employee Engagement & Recognition** (Kudos & announcements feed)
  8. **Employee Directory & Organization Chart** (Non-PII directory & hierarchy tree)
  9. **Service Desk & Ticket Management** (Raise & track `TKT-XXXX` support tickets)
- **Admin Console (`/admin-login.html` & hidden corner modal)**: Dedicated Super Admin sign-in with Work Email, Password (Show/Hide toggle), and Sign In validation.
- **Super Admin Dashboard (`/admin.html`)**: Strictly guarded by `super_admin` RBAC on both page routes and API endpoints, featuring Employee Submissions CRUD & CSV export plus admin oversight/approvals for all 9 HR modules and MongoDB Login Audit.
- **Forgot & Reset Password (`/forgot-password.html`, `/reset-password.html`)**: Email-based password reset powered by **Resend** (`RESEND_API_KEY` & `RESEND_FROM_EMAIL`).

## Setup

1. Set `DATABASE_URL` in `.env` to your MongoDB connection string (for example a MongoDB Atlas `mongodb+srv://...` URI with a database name, or local `mongodb://127.0.0.1:27017/employeesform`).
2. Generate Prisma Client and push indexes to MongoDB:

```powershell
npm.cmd install
npx.cmd prisma generate
npx.cmd prisma db push
```

Configure `.env` (see `.env.example` for required variables):
- `DATABASE_URL` — MongoDB connection URI
- `RESEND_API_KEY`
- `RESEND_FROM_EMAIL`
- `SESSION_SECRET`
- `APP_URL`
- `ADMIN_EMPLOYEE_ID`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (seeded automatically as `super_admin` on server startup)

## Scripts

- `npm start` — Start the server on `http://localhost:3000` (or `PORT`)
- `npm run dev` — Start the server with `--watch`
- `npm test` — Run all unit and API tests using `node --test`
- `npm run db:generate` — Generate the Prisma Client
- `npm run db:push` — Push the Prisma schema indexes to MongoDB
