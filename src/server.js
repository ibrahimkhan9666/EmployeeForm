import { createApp } from './app.js';

try {
  process.loadEnvFile();
} catch (error) {
  if (error?.code !== 'ENOENT') {
    throw error;
  }
}

function ensureMongoDatabaseName(rawUrl, fallbackDb = 'employeesform') {
  if (!rawUrl || !rawUrl.startsWith('mongodb')) {
    return rawUrl;
  }
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.pathname || parsed.pathname === '/') {
      parsed.pathname = `/${fallbackDb}`;
      console.warn(
        `DATABASE_URL had no database name; defaulting to "/${fallbackDb}".`
      );
      return parsed.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

process.env.DATABASE_URL = ensureMongoDatabaseName(process.env.DATABASE_URL);

const port = Number(process.env.PORT) || 3000;
const app = createApp();

const server = app.listen(port, () => {
  console.log(`EmployeesForm server listening at http://localhost:${port}`);
});

(async () => {
  try {
    await app.store.checkConnection();
    console.log('Database connection verified (Prisma MongoDB).');
    await app.store.ensureDefaultAdmin({
      employeeId: process.env.ADMIN_EMPLOYEE_ID || 'ADMIN-001',
      name: 'System Administrator',
      email: process.env.ADMIN_EMAIL || 'admin@simpleinvoicing.in',
      password: process.env.ADMIN_PASSWORD || 'Admin@12345',
    });
  } catch (error) {
    console.error(
      'Database startup check failed (server stayed running):',
      error?.message || error
    );
  }
})();

async function shutdown() {
  server.close(async () => {
    await app.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
