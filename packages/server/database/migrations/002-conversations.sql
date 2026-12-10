CREATE TABLE conversations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX conversations_owner ON conversations(user_id, updated_at DESC, id);
CREATE TABLE chat_turns (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id TEXT NOT NULL,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    prompt TEXT NOT NULL,
    answer TEXT,
    status TEXT NOT NULL CHECK(status IN ('pending', 'completed', 'failed')),
    started_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    UNIQUE(conversation_id, request_id)
);
CREATE INDEX chat_turns_conversation ON chat_turns(conversation_id, seq);
CREATE UNIQUE INDEX one_pending_turn ON chat_turns(conversation_id) WHERE status = 'pending';
