-- Розклад опитування джерела: коли наступна спроба і скільки помилок поспіль (для паузи після збоїв).
ALTER TABLE providers
  ADD COLUMN status_next_run timestamptz,
  ADD COLUMN status_failures integer NOT NULL DEFAULT 0;
