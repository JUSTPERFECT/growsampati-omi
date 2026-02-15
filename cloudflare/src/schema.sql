-- Expenses table (enhanced with context)
CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    amount REAL NOT NULL,
    currency TEXT DEFAULT 'USD',
    category TEXT DEFAULT 'other',
    description TEXT DEFAULT '',
    merchant TEXT DEFAULT '',
    source TEXT DEFAULT 'conversation',
    conversation_id TEXT,
    is_recurring INTEGER DEFAULT 0,
    is_shared INTEGER DEFAULT 0,
    split_count INTEGER DEFAULT 1,
    people_present TEXT DEFAULT '',
    location TEXT DEFAULT '',
    day_of_week INTEGER DEFAULT 0,
    hour_of_day INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_expenses_uid ON expenses(uid);
CREATE INDEX IF NOT EXISTS idx_expenses_uid_created ON expenses(uid, created_at);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(uid, category);

-- Budgets table
CREATE TABLE IF NOT EXISTS budgets (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    category TEXT NOT NULL,
    monthly_limit REAL NOT NULL,
    currency TEXT DEFAULT 'USD',
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(uid, category)
);

CREATE INDEX IF NOT EXISTS idx_budgets_uid ON budgets(uid);

-- Savings goals
CREATE TABLE IF NOT EXISTS goals (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    name TEXT NOT NULL,
    target_amount REAL NOT NULL,
    current_amount REAL DEFAULT 0,
    currency TEXT DEFAULT 'USD',
    deadline TEXT,
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_goals_uid ON goals(uid);

-- Income tracking
CREATE TABLE IF NOT EXISTS income (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    amount REAL NOT NULL,
    currency TEXT DEFAULT 'USD',
    source_name TEXT DEFAULT '',
    description TEXT DEFAULT '',
    is_recurring INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_income_uid ON income(uid);
