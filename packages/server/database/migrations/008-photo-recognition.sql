ALTER TABLE model_usage ADD COLUMN operation TEXT NOT NULL DEFAULT 'answer';
CREATE TABLE photo_recognitions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL,
    image_id TEXT NOT NULL REFERENCES question_images(id) ON DELETE CASCADE,
    subject TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending','completed','failed')),
    result TEXT,
    model TEXT NOT NULL,
    mock INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    UNIQUE(user_id, request_id)
);
CREATE INDEX photo_recognitions_image ON photo_recognitions(image_id);
CREATE TABLE photo_turn_sources (
    turn_seq INTEGER PRIMARY KEY REFERENCES chat_turns(seq) ON DELETE CASCADE,
    image_id TEXT NOT NULL REFERENCES question_images(id),
    recognition_id TEXT NOT NULL REFERENCES photo_recognitions(id)
);
CREATE TABLE mistake_photo_sources (
    mistake_id TEXT PRIMARY KEY REFERENCES mistakes(id) ON DELETE CASCADE,
    image_id TEXT NOT NULL REFERENCES question_images(id),
    recognition_id TEXT NOT NULL REFERENCES photo_recognitions(id)
);
