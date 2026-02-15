# Deploy Omi Expense Tracker on Cloudflare Workers

Complete step-by-step guide. Takes ~15 minutes.

---

## Prerequisites

- Node.js 18+ installed (`node --version`)
- An OpenAI API key ([platform.openai.com/api-keys](https://platform.openai.com/api-keys))
- An Omi account with the Omi app installed

---

## Step 1: Cloudflare Account

1. Go to [dash.cloudflare.com](https://dash.cloudflare.com) and sign up (free)
2. No domain or payment needed — Workers free tier gives you 100k requests/day

---

## Step 2: Install Wrangler CLI

```bash
npm install -g wrangler
```

Login to Cloudflare:

```bash
wrangler login
```

This opens a browser window. Authorize the CLI.

---

## Step 3: Setup the Project

```bash
cd plugins/expense-tracker/cloudflare
npm install
```

---

## Step 4: Create the D1 Database

```bash
wrangler d1 create expense-tracker-db
```

This prints something like:

```
✅ Successfully created DB 'expense-tracker-db'

[[d1_databases]]
binding = "DB"
database_name = "expense-tracker-db"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
```

**Copy the `database_id`** and paste it into `wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "expense-tracker-db"
database_id = "paste-your-id-here"   # ← paste here
```

---

## Step 5: Run Database Migration

Create the tables:

```bash
# Remote (production)
wrangler d1 execute expense-tracker-db --file=src/schema.sql

# Local (for dev/testing)
wrangler d1 execute expense-tracker-db --local --file=src/schema.sql
```

---

## Step 6: Set Secrets

```bash
wrangler secret put OPENAI_API_KEY
# Paste your OpenAI API key when prompted

wrangler secret put OMI_APP_ID
# You'll get this from Step 8 (Omi app registration), leave empty for now

wrangler secret put OMI_APP_SECRET
# You'll get this from Step 8, leave empty for now
```

---

## Step 7: Deploy

```bash
wrangler deploy
```

Output:

```
✨ Successfully published your script to
https://omi-expense-tracker.YOUR-SUBDOMAIN.workers.dev
```

**Save this URL** — you'll need it for Step 8.

Test it:

```bash
curl https://omi-expense-tracker.YOUR-SUBDOMAIN.workers.dev/
# Should return: {"app":"Omi Expense Tracker","version":"1.0.0","status":"running"}

curl https://omi-expense-tracker.YOUR-SUBDOMAIN.workers.dev/tools/manifest
# Should return the tools list
```

---

## Step 8: Register as an Omi App

### Option A: Via Omi Mobile App

1. Open Omi app → **Apps** tab → scroll down → **Create App**
2. Fill in:
   - **Name**: Expense Tracker
   - **Description**: Automatically tracks expenses from your conversations. Supports manual entry, spending summaries, and monthly budgets through chat.
   - **Category**: Financial
   - **Capabilities**: Check `External Integration` and `Chat`
3. External Integration settings:
   - **Trigger**: Memory Creation
   - **Webhook URL**: `https://omi-expense-tracker.YOUR-SUBDOMAIN.workers.dev/webhook`
   - **Setup Status URL**: `https://omi-expense-tracker.YOUR-SUBDOMAIN.workers.dev/webhook/setup-status`
   - **Chat Tools Manifest URL**: `https://omi-expense-tracker.YOUR-SUBDOMAIN.workers.dev/tools/manifest`
4. Chat Prompt:
   ```
   You are a personal finance assistant. Help users track expenses, manage budgets,
   and understand their spending patterns. When users mention money or expenses,
   use the available tools to log and retrieve financial data.
   ```
5. Submit → Your app is created

### Option B: Via API

```bash
# Replace YOUR_AUTH_TOKEN with your Omi auth token (from app settings/developer mode)
curl -X POST https://api.omi.me/v1/apps \
  -H "Authorization: Bearer YOUR_AUTH_TOKEN" \
  -F 'app_data={
    "name": "Expense Tracker",
    "description": "Automatically tracks expenses from conversations. Manual entry, spending summaries, and budgets via chat.",
    "category": "financial",
    "capabilities": ["external_integration", "chat"],
    "chat_prompt": "You are a personal finance assistant. Help users track expenses, manage budgets, and understand spending patterns.",
    "external_integration": {
      "triggers_on": "memory_creation",
      "webhook_url": "https://omi-expense-tracker.YOUR-SUBDOMAIN.workers.dev/webhook",
      "setup_completed_url": "https://omi-expense-tracker.YOUR-SUBDOMAIN.workers.dev/webhook/setup-status",
      "chat_tools_manifest_url": "https://omi-expense-tracker.YOUR-SUBDOMAIN.workers.dev/tools/manifest"
    },
    "private": true,
    "author": "Your Name",
    "email": "your@email.com"
  }'
```

---

## Step 9: Generate API Key (for notifications)

1. In Omi app, go to your newly created Expense Tracker app
2. Go to **Settings** → **API Keys** → **Generate Key**
3. Copy the app ID and API key
4. Set them as secrets:

```bash
wrangler secret put OMI_APP_ID
# Paste the app ID

wrangler secret put OMI_APP_SECRET
# Paste the API key
```

---

## Step 10: Enable the App

1. In Omi app → Apps → find "Expense Tracker"
2. Tap **Enable** / **Install**
3. Done!

---

## Test It

### Test auto-detection:
Have a conversation mentioning expenses: *"I just spent $45 on groceries at Whole Foods"*

After the conversation ends, you should get a notification: **"Tracked USD 45.00 expense (groceries at Whole Foods)"**

### Test chat tools:
Open Omi chat and try:
- "Add $30 expense for lunch"
- "How much did I spend this month?"
- "Set a $500 budget for food and dining"
- "Check my budgets"
- "Show recent expenses"

---

## Local Development

```bash
# Start local dev server with D1
wrangler dev

# Test webhook locally
curl -X POST "http://localhost:8787/webhook?uid=test-user" \
  -H "Content-Type: application/json" \
  -d '{
    "id": "test-123",
    "created_at": "2026-02-08T10:00:00",
    "structured": {"title": "Shopping", "overview": "Went shopping"},
    "transcript_segments": [
      {"text": "I spent 50 dollars on groceries", "speaker": "SPEAKER_00", "is_user": true, "start": 0, "end": 5}
    ],
    "discarded": false
  }'

# Test add expense tool
curl -X POST http://localhost:8787/tools/add_expense \
  -H "Content-Type: application/json" \
  -d '{"uid": "test-user", "amount": 42.50, "category": "food_dining", "description": "Lunch"}'

# Test spending summary
curl -X POST http://localhost:8787/tools/get_spending_summary \
  -H "Content-Type: application/json" \
  -d '{"uid": "test-user", "days": 30}'
```

---

## Costs

| Service | Free Tier | Cost After |
|---------|-----------|------------|
| Cloudflare Workers | 100k requests/day | $5/mo for 10M requests |
| Cloudflare D1 | 5M reads/day, 100k writes/day | $0.75/M reads |
| OpenAI gpt-4o-mini | — | ~$0.001 per conversation |

For personal use, you'll stay well within free tier for Workers and D1. Only cost is OpenAI (~$0.001 per conversation processed).

---

## File Structure

```
cloudflare/
├── wrangler.toml          # Cloudflare config (DB binding, secrets)
├── package.json           # Dependencies (hono)
└── src/
    ├── index.js           # Main Worker — Hono routes
    ├── schema.sql         # D1 table definitions
    ├── db.js              # Database queries (expenses, budgets)
    ├── extractor.js       # OpenAI expense extraction from transcripts
    └── categories.js      # Expense category definitions
```

---

## Troubleshooting

**"D1 database not found"**: Make sure `database_id` in `wrangler.toml` matches the ID from `wrangler d1 create`.

**"Unauthorized" from OpenAI**: Check your API key is set correctly with `wrangler secret list`.

**Webhook not firing**: Make sure the app is enabled in Omi, and the webhook URL matches exactly (including https).

**No expenses detected**: The extractor only picks up explicit money mentions. Vague references like "it was expensive" won't trigger extraction.
