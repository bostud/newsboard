-- Зв’язки персон: хто з ким згаданий, що їх об’єднує і в якому дописі. Історія живе довше за самі пости
-- (PERSON_LINKS_RETENTION_DAYS проти RETENTION_HOURS), тож оригінал допису збережено тут і зовнішнього ключа на posts немає.
CREATE TABLE person_posts (
  id           text PRIMARY KEY, -- id допису
  provider_id  text NOT NULL,
  title        text NOT NULL,
  summary      text NOT NULL,
  url          text NOT NULL,
  lang         text NOT NULL,
  published_at timestamptz NOT NULL,
  topic        text NOT NULL,    -- головна тема
  topics       jsonb NOT NULL,   -- усе, що об’єднує персон: [{id, name, kind}], головне — перше
  search       text NOT NULL,    -- основи слів тем, заголовка й опису для пошуку за ключовими словами
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX person_posts_published_idx ON person_posts (published_at DESC);
CREATE INDEX person_posts_provider_idx ON person_posts (provider_id, published_at DESC);

CREATE TABLE person_links (
  post_id text NOT NULL REFERENCES person_posts(id) ON DELETE CASCADE,
  a_id    text NOT NULL,
  a_name  text NOT NULL,
  a_kind  text NOT NULL CHECK (a_kind IN ('person', 'team')),
  b_id    text NOT NULL,
  b_name  text NOT NULL,
  b_kind  text NOT NULL CHECK (b_kind IN ('person', 'team')),
  PRIMARY KEY (post_id, a_id, b_id),
  CHECK (a_id COLLATE "C" < b_id COLLATE "C") -- кожна пара — один раз
);
CREATE INDEX person_links_a_idx ON person_links (a_id);
CREATE INDEX person_links_b_idx ON person_links (b_id);

-- Те саме одним переліком: персона А, персона Б, тема, оригінал допису.
CREATE VIEW person_link_history AS
SELECT p.published_at, l.a_name AS person_a, l.b_name AS person_b, p.topic,
       ARRAY(SELECT t->>'name' FROM jsonb_array_elements(p.topics) t) AS topics,
       p.provider_id, p.title, p.url, l.a_id, l.b_id, p.id AS post_id
FROM person_links l JOIN person_posts p ON p.id = l.post_id;

-- Коли в дописі шукали персон; NULL — ще ні (новий пост, збій збереження або пости до цієї міграції).
ALTER TABLE posts ADD COLUMN persons_at timestamptz;
CREATE INDEX posts_no_persons_idx ON posts (published_at) WHERE persons_at IS NULL;
