ALTER TABLE events
  ADD COLUMN city        text NOT NULL DEFAULT '',
  ADD COLUMN description text NOT NULL DEFAULT '',
  -- Relative path served by the web app here; a CDN URL in production.
  ADD COLUMN image_url   text;
