ALTER TABLE ideas ADD COLUMN prior_status TEXT;
CREATE TABLE owner_sessions (
  nonce TEXT PRIMARY KEY,
  token TEXT UNIQUE,
  expires INTEGER NOT NULL
);
