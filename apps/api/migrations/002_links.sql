-- Зв’язки рахує воркер один раз, коли пост надходить; API лише читає їх.
CREATE TABLE post_links (
  source        text NOT NULL REFERENCES posts(id) ON DELETE CASCADE, -- раніший пост
  target        text NOT NULL REFERENCES posts(id) ON DELETE CASCADE, -- пізніший пост
  score         real NOT NULL,
  same_provider boolean NOT NULL,
  PRIMARY KEY (source, target)
);
CREATE INDEX post_links_target_idx ON post_links (target);

-- Коли для поста пораховано зв’язки; NULL — ще ні (новий пост, збій збереження або пости до цієї міграції).
-- Воркер дораховує такі пости під час старту.
ALTER TABLE posts ADD COLUMN linked_at timestamptz;
CREATE INDEX posts_unlinked_idx ON posts (published_at) WHERE linked_at IS NULL;

-- Стан збору від воркера: API показує його на сторінці джерел.
ALTER TABLE providers
  ADD COLUMN status_ok       boolean,
  ADD COLUMN status_last_run timestamptz,
  ADD COLUMN status_error    text,
  ADD COLUMN status_ingested integer NOT NULL DEFAULT 0;
