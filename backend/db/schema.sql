
CREATE TABLE IF NOT EXISTS users (
  username       VARCHAR(30) PRIMARY KEY,
  role           TEXT NOT NULL CHECK (role IN ('admin', 'cashier', 'analyst')),
  password_hash  TEXT NOT NULL,
  password_salt  TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by     VARCHAR(30)
);

CREATE TABLE IF NOT EXISTS sessions (
  token       CHAR(64) PRIMARY KEY,
  username    VARCHAR(30) NOT NULL REFERENCES users(username) ON DELETE CASCADE,
  role        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS campaigns (
  campaign_id  UUID PRIMARY KEY,
  name         VARCHAR(80) NOT NULL,
  description  VARCHAR(300) NOT NULL DEFAULT '',
  start_date   CHAR(10) NOT NULL CHECK (start_date ~ '^\d{4}-\d{2}-\d{2}$'),
  end_date     CHAR(10) NOT NULL CHECK (end_date ~ '^\d{4}-\d{2}-\d{2}$'),
  budget       NUMERIC(12, 2) NOT NULL CHECK (budget > 0),
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived')),
  created_by   VARCHAR(30) REFERENCES users(username),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

CREATE TABLE IF NOT EXISTS promo_codes (
  code            VARCHAR(20) PRIMARY KEY,
  campaign_id     UUID NOT NULL REFERENCES campaigns(campaign_id),
  discount_type   TEXT NOT NULL CHECK (discount_type IN ('percentage', 'fixed')),
  discount_value  NUMERIC(12, 2) NOT NULL CHECK (discount_value > 0),
  max_discount    NUMERIC(12, 2),
  min_order       NUMERIC(12, 2) NOT NULL DEFAULT 0,
  max_uses        INTEGER NOT NULL CHECK (max_uses > 0),
  used_count      INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0 AND used_count <= max_uses),
  valid_from      CHAR(10) NOT NULL,
  valid_to        CHAR(10) NOT NULL,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_by      VARCHAR(30) REFERENCES users(username),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS promo_codes_campaign ON promo_codes (campaign_id);

CREATE TABLE IF NOT EXISTS redemptions (
  order_id         VARCHAR(40) PRIMARY KEY,
  code             VARCHAR(20) NOT NULL REFERENCES promo_codes(code),
  campaign_id      UUID NOT NULL REFERENCES campaigns(campaign_id),
  order_total      NUMERIC(12, 2) NOT NULL,
  discount_amount  NUMERIC(12, 2) NOT NULL,
  final_total      NUMERIC(12, 2) NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('redeemed', 'cancelled')),
  redeemed_by      VARCHAR(30) NOT NULL REFERENCES users(username),
  redeemed_at      TIMESTAMPTZ NOT NULL,
  cancelled_by     VARCHAR(30) REFERENCES users(username),
  cancelled_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS redemptions_campaign ON redemptions (campaign_id, redeemed_at);

CREATE TABLE IF NOT EXISTS validation_attempts (
  attempt_id   UUID PRIMARY KEY,
  code         VARCHAR(20) NOT NULL,
  campaign_id  UUID,
  stage        TEXT NOT NULL CHECK (stage IN ('validate', 'redeem')),
  result       TEXT NOT NULL CHECK (result IN ('accepted', 'rejected')),
  reason       TEXT,
  order_total  NUMERIC(12, 2),
  username     VARCHAR(30) NOT NULL,
  at           TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS attempts_at ON validation_attempts (at);

CREATE TABLE IF NOT EXISTS budget_alerts (
  alert_id         VARCHAR(50) PRIMARY KEY,
  campaign_id      UUID NOT NULL REFERENCES campaigns(campaign_id),
  campaign_name    VARCHAR(80) NOT NULL,
  threshold        INTEGER NOT NULL CHECK (threshold IN (80, 100)),
  used_percent     NUMERIC(6, 1) NOT NULL,
  spent            NUMERIC(12, 2) NOT NULL,
  budget           NUMERIC(12, 2) NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('open', 'acknowledged')),
  notified         BOOLEAN NOT NULL DEFAULT false,
  created_at       TIMESTAMPTZ NOT NULL,
  acknowledged_by  VARCHAR(30) REFERENCES users(username),
  acknowledged_at  TIMESTAMPTZ,
  note             VARCHAR(200)
);

CREATE TABLE IF NOT EXISTS report_exports (
  export_id    UUID PRIMARY KEY,
  report_type  TEXT NOT NULL CHECK (report_type IN ('budget-summary', 'rejections', 'redemptions')),
  from_date    CHAR(10) NOT NULL,
  to_date      CHAR(10) NOT NULL,
  row_count    INTEGER NOT NULL,
  size_bytes   INTEGER NOT NULL,
  storage      TEXT NOT NULL CHECK (storage IN ('s3', 'database')),
  s3_key       TEXT,
  content      TEXT,
  created_by   VARCHAR(30) NOT NULL REFERENCES users(username),
  created_at   TIMESTAMPTZ NOT NULL
);
