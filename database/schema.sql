CREATE TABLE IF NOT EXISTS training_plans (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  item_id CHAR(36) NOT NULL,
  training_date DATE NULL,
  title VARCHAR(255) NOT NULL,
  duration_minutes SMALLINT UNSIGNED NULL,
  pre_workout_content_ids JSON NULL,
  post_workout_stretch_content_ids JSON NULL,
  raw_content LONGTEXT NOT NULL,
  imported_at DATETIME(3) NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_training_plans_item_id (item_id),
  KEY idx_training_plans_imported_at (imported_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS source_documents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  item_id CHAR(36) NOT NULL,
  document_url VARCHAR(2048) NOT NULL,
  document_type VARCHAR(16) NULL,
  document_token VARCHAR(255) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_source_documents_item_id (item_id),
  CONSTRAINT fk_source_documents_plan
    FOREIGN KEY (item_id) REFERENCES training_plans (item_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS training_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  item_id CHAR(36) NOT NULL,
  sequence_no SMALLINT UNSIGNED NOT NULL,
  category VARCHAR(64) NOT NULL,
  duration_text VARCHAR(64) NULL,
  duration_minutes DECIMAL(8,2) NULL,
  name VARCHAR(255) NOT NULL,
  set_count SMALLINT UNSIGNED NULL,
  repetitions_per_set VARCHAR(64) NULL,
  rest_seconds INT UNSIGNED NULL,
  rest_text TEXT NULL,
  training_weight VARCHAR(128) NULL,
  preparation TEXT NULL,
  movement_trajectory TEXT NULL,
  notes TEXT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_training_items_item_id_sequence (item_id, sequence_no),
  CONSTRAINT fk_training_items_plan
    FOREIGN KEY (item_id) REFERENCES training_plans (item_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pre_workout_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  item_id CHAR(36) NOT NULL,
  sequence_no SMALLINT UNSIGNED NOT NULL,
  name VARCHAR(255) NOT NULL,
  duration_text VARCHAR(64) NULL,
  duration_minutes DECIMAL(8,2) NULL,
  instructions TEXT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_pre_workout_items_plan_sequence (item_id, sequence_no),
  CONSTRAINT fk_pre_workout_items_plan
    FOREIGN KEY (item_id) REFERENCES training_plans (item_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS post_workout_stretch_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  item_id CHAR(36) NOT NULL,
  sequence_no SMALLINT UNSIGNED NOT NULL,
  name VARCHAR(255) NOT NULL,
  duration_text VARCHAR(64) NULL,
  duration_minutes DECIMAL(8,2) NULL,
  instructions TEXT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_post_workout_stretch_plan_sequence (item_id, sequence_no),
  CONSTRAINT fk_post_workout_stretch_plan
    FOREIGN KEY (item_id) REFERENCES training_plans (item_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS protective_gear_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  item_id CHAR(36) NOT NULL,
  sequence_no SMALLINT UNSIGNED NOT NULL,
  name VARCHAR(128) NOT NULL,
  usage_instructions TEXT NULL,
  precautions TEXT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_protective_gear_plan_sequence (item_id, sequence_no),
  CONSTRAINT fk_protective_gear_plan
    FOREIGN KEY (item_id) REFERENCES training_plans (item_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
