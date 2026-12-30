-- Оцінки публічних дашбордів: один користувач — одна оцінка, 0–5 зірочок = 0–1 бал (крок 0,2).
CREATE TABLE dashboard_ratings (
  dashboard_id text NOT NULL REFERENCES dashboards(id) ON DELETE CASCADE,
  owner_hash   text NOT NULL,
  stars        smallint NOT NULL CHECK (stars BETWEEN 0 AND 5),
  -- дашборд скопійовано: завжди 5 зірочок, змінити вже не можна
  copied       boolean NOT NULL DEFAULT false CHECK (NOT copied OR stars = 5),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dashboard_id, owner_hash)
);

-- Копії, зроблені до появи рейтингу, теж рахуються.
INSERT INTO dashboard_ratings (dashboard_id, owner_hash, stars, copied)
SELECT DISTINCT d.id, c.owner_hash, 5, true
FROM dashboards c JOIN dashboards d ON d.id = c.forked_from
WHERE c.owner_hash <> d.owner_hash;
