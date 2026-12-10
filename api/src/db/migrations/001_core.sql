-- Core tables for release 1 (see docs/requirements.txt, "Data model").
-- All timestamps are UTC (timestamptz); shown in the location's time zone.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE locations (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                  text NOT NULL UNIQUE,
  name                  text NOT NULL,
  type                  text NOT NULL CHECK (type IN ('office','factory','warehouse','project_site','other')),
  parent_location_id    uuid REFERENCES locations(id),
  country               text NOT NULL,
  city                  text,
  address               text,
  timezone              text NOT NULL,
  fence_type            text NOT NULL CHECK (fence_type IN ('circle','polygon')),
  centre_lat            double precision,
  centre_lng            double precision,
  radius_m              integer CHECK (radius_m BETWEEN 30 AND 3000),
  polygon               jsonb,           -- GeoJSON Polygon, [lng, lat] order
  max_gps_accuracy_m    integer NOT NULL DEFAULT 50,
  offsite_checkout_rule text NOT NULL DEFAULT 'block' CHECK (offsite_checkout_rule IN ('block','flag')),
  shift_start_time      time,
  grace_minutes         integer NOT NULL DEFAULT 10,
  is_active             boolean NOT NULL DEFAULT true,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (fence_type = 'circle'  AND centre_lat IS NOT NULL AND centre_lng IS NOT NULL AND radius_m IS NOT NULL) OR
    (fence_type = 'polygon' AND polygon IS NOT NULL)
  )
);

-- Every geofence change, so past punches can be judged against the fence in force at the time.
CREATE TABLE location_history (
  id          bigserial PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES locations(id),
  changed_by  text,
  changed_at  timestamptz NOT NULL DEFAULT now(),
  old_values  jsonb,
  new_values  jsonb
);

CREATE TABLE employees (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_code         text NOT NULL UNIQUE,   -- same ID as Adrenalin
  name                  text NOT NULL,
  email                 text,
  mobile                text,
  department            text,
  designation           text,
  manager_id            uuid REFERENCES employees(id),
  legal_entity          text,
  country               text,
  timezone              text NOT NULL,
  primary_location_id   uuid REFERENCES locations(id),
  attendance_mode       text NOT NULL DEFAULT 'onsite' CHECK (attendance_mode IN ('onsite','multisite','exempt')),
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active','on_leave','exited')),
  registered_device_id  text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

-- Extra allowed locations (the primary location is always allowed).
CREATE TABLE employee_locations (
  employee_id uuid NOT NULL REFERENCES employees(id),
  location_id uuid NOT NULL REFERENCES locations(id),
  PRIMARY KEY (employee_id, location_id)
);

CREATE TABLE exemptions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id  uuid NOT NULL REFERENCES employees(id),
  reason       text NOT NULL CHECK (reason IN ('remote_work','business_travel','field_role','medical','other')),
  start_date   date NOT NULL,
  end_date     date,
  requested_by text,
  approved_by  text,
  status       text NOT NULL DEFAULT 'approved' CHECK (status IN ('pending','approved','rejected','ended')),
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Every attempt, accepted or refused. Never updated or deleted.
CREATE TABLE punches (
  id                  bigserial PRIMARY KEY,
  employee_id         uuid NOT NULL REFERENCES employees(id),
  action              text NOT NULL CHECK (action IN ('in','out')),
  server_time_utc     timestamptz NOT NULL,
  device_time         timestamptz,
  lat                 double precision,
  lng                 double precision,
  gps_accuracy_m      double precision,
  matched_location_id uuid REFERENCES locations(id),
  distance_m          double precision,
  result              text NOT NULL CHECK (result IN ('accepted','refused')),
  refusal_reason      text,
  is_exempt           boolean NOT NULL DEFAULT false,
  is_offline          boolean NOT NULL DEFAULT false,
  is_manual           boolean NOT NULL DEFAULT false,
  is_offsite          boolean NOT NULL DEFAULT false,
  device_id           text,
  app_version         text,
  wifi_ssid           text
);
CREATE INDEX punches_employee_time ON punches (employee_id, server_time_utc DESC);
CREATE INDEX punches_time ON punches (server_time_utc);

CREATE RULE punches_no_update AS ON UPDATE TO punches DO INSTEAD NOTHING;
CREATE RULE punches_no_delete AS ON DELETE TO punches DO INSTEAD NOTHING;
