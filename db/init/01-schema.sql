-- Runs once, on the first start of an empty database volume.
CREATE TABLE countries (
  code        CHAR(2) PRIMARY KEY,      -- ISO 3166-1 alpha-2, lowercase; also the flag file name
  name        TEXT    NOT NULL,
  capital     TEXT    NOT NULL,
  population  BIGINT  NOT NULL,
  region      TEXT    NOT NULL,
  subregion   TEXT,
  currency    TEXT,
  alt_names   TEXT    NOT NULL DEFAULT '', -- '|' separated spellings accepted in typing mode
  flag_group  TEXT    NOT NULL             -- countries with identical/lookalike flags share a group
);

CREATE TABLE players (
  id          SERIAL PRIMARY KEY,
  name        TEXT UNIQUE NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE games (
  id          SERIAL PRIMARY KEY,
  player_id   INT  NOT NULL REFERENCES players(id),
  mode        TEXT NOT NULL,
  input       TEXT NOT NULL,
  score       INT  NOT NULL DEFAULT 0,
  answered    INT  NOT NULL DEFAULT 0,
  correct     INT  NOT NULL DEFAULT 0,
  streak      INT  NOT NULL DEFAULT 0,
  current     JSONB,                    -- the open question, answer included; never sent to the browser
  finished_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX games_leaderboard ON games (score DESC) WHERE finished_at IS NOT NULL;
