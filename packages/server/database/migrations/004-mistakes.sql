CREATE TABLE mistakes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source_key TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_reviewed_at INTEGER,
    review_count INTEGER NOT NULL DEFAULT 0,
    UNIQUE(user_id, source_key)
);
CREATE INDEX mistakes_owner ON mistakes(user_id, created_at DESC);
