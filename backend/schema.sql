PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS outlines (
    id TEXT PRIMARY KEY,
    project_id TEXT DEFAULT 'default',
    title TEXT NOT NULL,
    idea TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS outline_nodes (
    id TEXT PRIMARY KEY,
    outline_id TEXT NOT NULL,
    project_id TEXT DEFAULT 'default',
    order_index INTEGER NOT NULL,
    title TEXT NOT NULL,
    summary TEXT DEFAULT '',
    status TEXT DEFAULT 'pending',
    chapter_id TEXT,
    FOREIGN KEY (outline_id) REFERENCES outlines(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS chapters (
    id TEXT PRIMARY KEY,
    node_id TEXT NOT NULL,
    project_id TEXT DEFAULT 'default',
    content TEXT DEFAULT '',
    word_count INTEGER DEFAULT 0,
    version INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (node_id) REFERENCES outline_nodes(id)
);

CREATE TABLE IF NOT EXISTS style_profiles (
    id TEXT PRIMARY KEY,
    project_id TEXT DEFAULT 'default',
    name TEXT NOT NULL,
    source_text TEXT DEFAULT '',
    stats_json TEXT DEFAULT '{}',
    llm_analysis_json TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS review_sessions (
    id TEXT PRIMARY KEY,
    chapter_id TEXT NOT NULL,
    project_id TEXT DEFAULT 'default',
    dimensions TEXT NOT NULL,
    status TEXT DEFAULT 'pending',
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS review_suggestions (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    dimension TEXT NOT NULL,
    original_span TEXT NOT NULL,
    suggested_span TEXT NOT NULL,
    reasoning TEXT DEFAULT '',
    diff_spans TEXT DEFAULT '[]',
    status TEXT DEFAULT 'pending',
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (session_id) REFERENCES review_sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS app_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_outline_nodes_outline ON outline_nodes(outline_id);
CREATE INDEX IF NOT EXISTS idx_outline_nodes_status ON outline_nodes(status);
CREATE INDEX IF NOT EXISTS idx_chapters_node ON chapters(node_id);
CREATE INDEX IF NOT EXISTS idx_review_sessions_chapter ON review_sessions(chapter_id);
CREATE INDEX IF NOT EXISTS idx_review_suggestions_session ON review_suggestions(session_id);
