-- Початкова схема MVP.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE providers (
  id         text PRIMARY KEY,
  name       text NOT NULL,
  kind       text NOT NULL DEFAULT 'rss',
  url        text NOT NULL,
  site       text NOT NULL,
  lang       text NOT NULL,
  country    text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE posts (
  id           text PRIMARY KEY,
  provider_id  text NOT NULL REFERENCES providers(id),
  title        text NOT NULL,
  summary      text NOT NULL DEFAULT '',
  url          text NOT NULL DEFAULT '',
  published_at timestamptz NOT NULL,
  ingested_at  timestamptz NOT NULL DEFAULT now(),
  lang         text NOT NULL,
  categories   text[] NOT NULL DEFAULT '{}',
  locations    text[] NOT NULL DEFAULT '{}',
  -- Етап 2: багатомовні ембединги з Python NLP-сервісу (розмірність BGE-M3).
  embedding    vector(1024)
);
CREATE INDEX posts_published_idx ON posts (published_at DESC);
CREATE INDEX posts_provider_published_idx ON posts (provider_id, published_at DESC);
CREATE INDEX posts_locations_idx ON posts USING gin (locations);

CREATE TABLE dashboards (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  providers   text[] NOT NULL,
  is_public   boolean NOT NULL DEFAULT false,
  owner_hash  text NOT NULL,
  forked_from text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dashboards_owner_idx ON dashboards (owner_hash);
CREATE INDEX dashboards_public_idx ON dashboards (is_public, created_at DESC);
