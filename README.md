# HR Management System (HRMS)

Full-stack HRMS built with **Next.js 14**, **Prisma**, and **MySQL**. Includes employee management, attendance, leaves, recruitment, documents, reports, notifications, and role-based dashboards for Super Admin, HR Manager, and Employee.

## Requirements

- Node.js 18+
- MySQL 8+ (XAMPP MySQL is fine for local development)
- npm

## Database setup

```sql
CREATE DATABASE IF NOT EXISTS hr_management
CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;
```

Or run:

```bash
mysql -u root < scripts/create-database.sql
```

With XAMPP on Windows:

```powershell
& "D:\xampp\mysql\bin\mysql.exe" -u root -e "CREATE DATABASE IF NOT EXISTS hr_management CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
```

## Environment

Copy `.env.example` to `.env` (already configured for local XAMPP):

```
DATABASE_URL="mysql://root@localhost:3306/hr_management"
SESSION_SECRET="change-this-to-a-long-random-secret-in-production"
```

## Install and run

```bash
npm install
npm run setup
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Useful scripts

| Script | Description |
|--------|-------------|
| `npm run setup` | Generate Prisma client, push schema, seed data |
| `npm run db:seed` | Re-seed sample data |
| `npm run db:studio` | Open Prisma Studio |
| `npm run dev` | Start development server |

## Seed accounts

Temporary passwords for first login (you will be prompted to change them):

| Role | Email | Password |
|------|-------|----------|
| Super Admin | `admin@hrms.local` | `ChangeMe@123` |
| HR Manager | `sanjeevkambojekrocx@gmail.com` | `ChangeMe@123` |
| Employee | `employee@hrms.local` | `ChangeMe@123` |

Re-run `npm run db:seed` anytime to restore sample data. Seeded users keep their existing password hash unless you recreate the users table.

Do not use these passwords in production. Create dedicated DB users and strong secrets before deploying.

## Modules

- Authentication & RBAC (session cookies)
- Employee management with auto IDs (`EMP-0001`, …)
- Employee & company documents
- Attendance check-in/out and monthly summaries
- Leave apply / approve workflow with balances
- Recruitment pipeline & technology-wise resumes
- Monthly Excel/PDF reports
- In-app notifications
- Company settings, holidays, departments, designations
- Employee salary configuration and automated monthly payroll
- Attendance/leave-based deductions, bonuses, advances, loans
- PDF payslips and payroll Excel/PDF reports

## Project structure

```
prisma/           Schema + seed
src/app/          Pages + API routes
src/components/   UI + layout
src/lib/          Prisma, auth, attendance, files, etc.
uploads/          Local secure file storage
```

## Production notes

- Set a strong `SESSION_SECRET` (32+ characters)
- Use a dedicated MySQL user with a password
- Configure private cloud storage instead of local `uploads/` if needed
- Serve over HTTPS so session cookies use `secure: true`
"# hrms" 
"# hrms" 
