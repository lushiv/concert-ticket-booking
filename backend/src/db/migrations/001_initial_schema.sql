CREATE TABLE events (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  venue      text NOT NULL,
  starts_at  timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ticket_tiers (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id       uuid NOT NULL REFERENCES events (id),
  code           text NOT NULL CHECK (code IN ('VIP', 'FRONT_ROW', 'GA')),
  name           text NOT NULL,
  price_cents    integer NOT NULL CHECK (price_cents > 0),
  total_quantity integer NOT NULL CHECK (total_quantity >= 0),
  UNIQUE (event_id, code)
);

CREATE TABLE bookings (
  id           uuid PRIMARY KEY,
  event_id     uuid NOT NULL REFERENCES events (id),
  user_id      text NOT NULL,
  status       text NOT NULL CHECK (status IN ('PENDING_PAYMENT', 'CONFIRMED', 'EXPIRED', 'CANCELLED')),
  total_cents  integer NOT NULL CHECK (total_cents > 0),
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz
);

CREATE INDEX bookings_pending_expiry_idx ON bookings (expires_at) WHERE status = 'PENDING_PAYMENT';

-- One row per ticket. A single booking_id column means a ticket can never belong to two bookings.
CREATE TABLE tickets (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id        uuid NOT NULL REFERENCES events (id),
  tier_id         uuid NOT NULL REFERENCES ticket_tiers (id),
  seat_label      text,
  status          text NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'HELD', 'SOLD')),
  booking_id      uuid REFERENCES bookings (id),
  hold_expires_at timestamptz,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ticket_booking_matches_status CHECK ((status = 'AVAILABLE') = (booking_id IS NULL)),
  CONSTRAINT ticket_expiry_matches_status CHECK ((status = 'HELD') = (hold_expires_at IS NOT NULL))
);

CREATE INDEX tickets_tier_status_idx ON tickets (tier_id, status);
CREATE INDEX tickets_booking_idx ON tickets (booking_id);

CREATE TABLE booking_items (
  booking_id       uuid NOT NULL REFERENCES bookings (id),
  tier_id          uuid NOT NULL REFERENCES ticket_tiers (id),
  quantity         integer NOT NULL CHECK (quantity > 0),
  unit_price_cents integer NOT NULL CHECK (unit_price_cents > 0),
  PRIMARY KEY (booking_id, tier_id)
);

CREATE TABLE payments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id   uuid NOT NULL REFERENCES bookings (id),
  status       text NOT NULL CHECK (status IN ('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED')),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- Two parallel "pay" requests cannot both charge the same booking.
CREATE UNIQUE INDEX payments_one_active_per_booking_idx
  ON payments (booking_id) WHERE status IN ('PENDING', 'SUCCEEDED');

CREATE TABLE idempotency_keys (
  user_id      text NOT NULL,
  key          text NOT NULL,
  request_hash text NOT NULL,
  booking_id   uuid REFERENCES bookings (id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);
