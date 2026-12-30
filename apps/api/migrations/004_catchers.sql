-- Персональні ловці дашбордів: бачить і змінює їх лише той, хто створив.
CREATE TABLE catchers (
  id           text PRIMARY KEY,
  -- без зовнішнього ключа: готові дашборди (preset-…) у базі не зберігаються
  dashboard_id text NOT NULL,
  owner_hash   text NOT NULL,
  name         text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('pattern', 'phrase', 'context')),
  query        text NOT NULL,
  min_count    integer NOT NULL DEFAULT 0,
  color        text NOT NULL,
  background   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX catchers_owner_idx ON catchers (dashboard_id, owner_hash, created_at);
