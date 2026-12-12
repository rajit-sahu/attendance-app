-- HR website users, employee sign-in PINs, audit log, offline review flag.

ALTER TABLE employees ADD COLUMN login_pin_hash text;
ALTER TABLE punches   ADD COLUMN needs_review boolean NOT NULL DEFAULT false;

CREATE TABLE admin_users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  name          text NOT NULL,
  role          text NOT NULL DEFAULT 'hr_admin' CHECK (role IN ('hr_admin')),
  password_hash text NOT NULL,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  user_email  text,
  action      text NOT NULL,
  entity      text NOT NULL,
  entity_id   text,
  old_values  jsonb,
  new_values  jsonb,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_at ON audit_log (at DESC);
