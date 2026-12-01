INSERT INTO employee_saturday_assignments (employee_id, `group`, effective_from, notes, assigned_by_id, created_at, updated_at)
SELECT
  id,
  IF(id % 2 = 1, 'GROUP_A', 'GROUP_B'),
  '2026-12-05',
  'Initial split for Saturday rotation',
  1,
  NOW(3),
  NOW(3)
FROM employees
WHERE employment_status = 'ACTIVE'
  AND deleted_at IS NULL
ON DUPLICATE KEY UPDATE
  `group` = VALUES(`group`),
  updated_at = NOW(3);

SELECT e.employee_code, a.`group`
FROM employee_saturday_assignments a
JOIN employees e ON e.id = a.employee_id
ORDER BY e.employee_code;
