CREATE TABLE IF NOT EXISTS employee_saturday_assignments (
  id INT NOT NULL AUTO_INCREMENT,
  employee_id INT NOT NULL,
  `group` ENUM('GROUP_A', 'GROUP_B') NOT NULL,
  effective_from DATE NOT NULL,
  notes VARCHAR(255) NULL,
  assigned_by_id INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY employee_saturday_assignments_employee_id_key (employee_id),
  KEY employee_saturday_assignments_group_idx (`group`),
  CONSTRAINT employee_saturday_assignments_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT employee_saturday_assignments_assigned_by_id_fkey FOREIGN KEY (assigned_by_id) REFERENCES users (id) ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS saturday_day_overrides (
  id INT NOT NULL AUTO_INCREMENT,
  employee_id INT NOT NULL,
  date DATE NOT NULL,
  is_working TINYINT(1) NOT NULL,
  reason VARCHAR(255) NULL,
  created_by_id INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY saturday_day_overrides_employee_id_date_key (employee_id, date),
  KEY saturday_day_overrides_date_idx (date),
  CONSTRAINT saturday_day_overrides_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT saturday_day_overrides_created_by_id_fkey FOREIGN KEY (created_by_id) REFERENCES users (id) ON DELETE SET NULL ON UPDATE CASCADE
);
