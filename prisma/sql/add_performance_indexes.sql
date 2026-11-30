-- Performance indexes for HRMS common filters.
-- Project primarily uses `prisma db push` (no migrate history yet).
-- Run this in MySQL if you prefer SQL over `npx prisma db push`,
-- or after updating schema.prisma via db push these are applied automatically.
-- Safe to re-run: uses IF NOT EXISTS where supported (MySQL 8.0+).

-- departments
CREATE INDEX IF NOT EXISTS `departments_is_active_idx` ON `departments`(`is_active`);
CREATE INDEX IF NOT EXISTS `departments_deleted_at_idx` ON `departments`(`deleted_at`);

-- designations
CREATE INDEX IF NOT EXISTS `designations_is_active_idx` ON `designations`(`is_active`);

-- employees (employee_code already UNIQUE; department_id / employment_status already indexed)
CREATE INDEX IF NOT EXISTS `employees_employment_status_department_id_idx`
  ON `employees`(`employment_status`, `department_id`);
CREATE INDEX IF NOT EXISTS `employees_deleted_at_idx` ON `employees`(`deleted_at`);

-- leave_types
CREATE INDEX IF NOT EXISTS `leave_types_is_active_idx` ON `leave_types`(`is_active`);

-- leave_requests (employee_id, status, start/end already indexed)
CREATE INDEX IF NOT EXISTS `leave_requests_employee_id_status_idx`
  ON `leave_requests`(`employee_id`, `status`);
-- leave_type_id already indexed via FK — do not redefine

-- technologies
CREATE INDEX IF NOT EXISTS `technologies_is_active_idx` ON `technologies`(`is_active`);
CREATE INDEX IF NOT EXISTS `technologies_deleted_at_idx` ON `technologies`(`deleted_at`);

-- notifications (user_id+is_read already indexed)
CREATE INDEX IF NOT EXISTS `notifications_user_id_created_at_idx`
  ON `notifications`(`user_id`, `created_at`);

-- document_templates
CREATE INDEX IF NOT EXISTS `document_templates_is_active_idx` ON `document_templates`(`is_active`);
CREATE INDEX IF NOT EXISTS `document_templates_category_idx` ON `document_templates`(`category`);

-- Note: Attendance (employee_id+date UNIQUE, date), Payroll (employee_id+year+month UNIQUE),
-- AssetAssignment (employee_id+status) already have the needed indexes — no changes.
