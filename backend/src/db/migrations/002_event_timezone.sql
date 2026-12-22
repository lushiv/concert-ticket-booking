-- IANA time zone of the venue, so the start time can be shown in local venue time to users anywhere.
ALTER TABLE events ADD COLUMN timezone text NOT NULL DEFAULT 'UTC';
