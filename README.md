# Omi Expense Tracker Plugin

Automatically tracks expenses from your conversations and provides budgeting tools through Omi chat.

## How It Works

### Auto-Detection (Conversation Webhook)
When you finish a conversation, Omi sends the transcript to this plugin. It uses GPT-4o-mini to detect expense mentions like:
- "I spent $50 on groceries"
- "Dinner cost us $120"
- "Paid $85 for the electric bill"
- "Got a new jacket for $200"

Detected expenses are saved with amount, category, and description. You get a notification confirming what was tracked.

### Chat Tools
Talk to Omi in chat to manage your finances:
- **"Add $30 expense for lunch"** → Logs a manual expense
- **"How much did I spend this month?"** → Shows spending breakdown
- **"Set a $500 budget for food"** → Creates a monthly budget
- **"Check my budgets"** → Shows budget progress with alerts
- **"Show recent expenses"** → Lists your latest transactions
- **"Delete expense abc123"** → Removes an entry

### Budget Alerts
When a conversation triggers an expense that pushes you near (80%) or over a budget limit, you get an alert in the notification.

## Setup

### 1. Install Dependencies
```bash
pip install -r requirements.txt
```

### 2. Configure Environment
```bash
cp .env.example .env
# Edit .env with your keys
```

### 3. Run Locally
```bash
python main.py
# Server starts at http://localhost:8000
# API docs at http://localhost:8000/docs
```

### 4. Expose with ngrok (for testing)
```bash
ngrok http 8000
# Use the https URL as your webhook_url
```

### 5. Register on Omi
1. Go to Omi app → Apps → Create App
2. Fill in details from `app_config.json`
3. Set webhook URL to your server's `/webhook` endpoint
4. Set chat tools manifest URL to `/tools/manifest`
5. Set trigger to "Memory Creation"
6. Generate an API key for notifications

## Expense Categories

| Category | Examples |
|----------|----------|
| food_dining | Restaurants, takeout, coffee |
| groceries | Supermarket, farmers market |
| transportation | Uber, gas, parking, transit |
| shopping | Clothes, electronics, general |
| entertainment | Movies, concerts, games |
| bills_utilities | Electric, water, internet, phone |
| health | Doctor, pharmacy, gym |
| education | Courses, books, tuition |
| travel | Hotels, flights, car rental |
| subscriptions | Netflix, Spotify, SaaS |
| housing | Rent, mortgage, repairs |
| personal_care | Haircut, skincare |
| gifts_donations | Gifts, charity |
| other | Anything else |

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/webhook?uid=ID` | POST | Conversation webhook (auto-extract) |
| `/tools/manifest` | GET | Chat tools manifest |
| `/tools/add_expense` | POST | Add expense manually |
| `/tools/get_spending_summary` | POST | Spending breakdown |
| `/tools/set_budget` | POST | Set monthly budget |
| `/tools/get_budget_status` | POST | Check budget progress |
| `/tools/get_recent_expenses` | POST | List recent expenses |
| `/tools/delete_expense` | POST | Remove an expense |

## Production Deployment

For production, replace the JSON file storage in `storage.py` with a proper database (Firestore, PostgreSQL, etc.). The current file-based storage works for development and single-user testing.
