CREATE TABLE ideas (
  id INTEGER PRIMARY KEY,
  addon TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  normalized TEXT NOT NULL,
  created INTEGER NOT NULL DEFAULT (unixepoch()),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK(status IN ('open','planned','building','shipped','hidden'))
);
CREATE UNIQUE INDEX idea_titles ON ideas(addon, normalized) WHERE status != 'hidden';
CREATE INDEX idea_board ON ideas(addon, created DESC);
CREATE TABLE votes (
  idea INTEGER NOT NULL REFERENCES ideas(id) ON DELETE CASCADE,
  voter TEXT NOT NULL,
  PRIMARY KEY (idea, voter)
) WITHOUT ROWID;
CREATE TABLE limits_by_hour (
  bucket TEXT PRIMARY KEY,
  expires INTEGER NOT NULL,
  uses INTEGER NOT NULL
);
CREATE INDEX expired_limits ON limits_by_hour(expires);
CREATE TABLE settings (salt TEXT NOT NULL);
INSERT INTO settings VALUES (hex(randomblob(32)));
