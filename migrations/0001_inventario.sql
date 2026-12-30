CREATE TABLE inventory (id INTEGER PRIMARY KEY CHECK(id=1), activation TEXT, salt TEXT, verifier TEXT, rev INTEGER DEFAULT 0, draft TEXT DEFAULT '[]', published TEXT, updated INTEGER);
CREATE TABLE sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE attempts (ip TEXT PRIMARY KEY, until_ms INTEGER, count INTEGER);
