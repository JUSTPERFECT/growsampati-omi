import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { extractExpenses, generateInsight } from './extractor.js';
import {
  saveExpense, getExpenses, getSpendingSummary, deleteExpense,
  saveBudget, getBudgets, getBudgetStatus,
  saveIncome, getIncome,
  saveGoal, getGoals, updateGoalProgress, deleteGoal,
  getFinancialScore, getDashboardData,
} from './db.js';
import { categoryLabel, categoryEmoji, validCategory, VALID_CATEGORIES } from './categories.js';
import { renderDashboard } from './dashboard.js';

const app = new Hono();
app.use('*', cors());

// ── Helpers ───────────────────────────────────────────────────────

function getTranscript(segments) {
  return (segments || [])
    .map((s) => {
      const speaker = s.is_user ? 'User' : `Speaker ${s.speaker_id || 0}`;
      return `${speaker}: ${(s.text || '').trim()}`;
    })
    .join('\n\n');
}

async function sendNotification(env, uid, message) {
  if (!env.OMI_APP_ID || !env.OMI_APP_SECRET) return;
  try {
    const url = `https://api.omi.me/v2/integrations/${env.OMI_APP_ID}/notification`;
    await fetch(`${url}?uid=${uid}&message=${encodeURIComponent(message)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.OMI_APP_SECRET}` },
    });
  } catch (err) {
    console.error('Notification error:', err);
  }
}

// ── 1. Health Check ───────────────────────────────────────────────

app.get('/', (c) =>
  c.json({
    app: 'Omi Finance — Voice-First Expense Tracker',
    version: '2.0.0',
    features: [
      'Auto expense detection from conversations',
      'Multi-currency support',
      'Shared expense splitting',
      'Budget tracking with projections',
      'Savings goals',
      'Financial health score',
      'AI-powered insights',
      'Visual dashboard',
      'Proactive spending nudges',
    ],
  })
);

// ── 2. Conversation Webhook ───────────────────────────────────────

app.post('/webhook', async (c) => {
  const uid = c.req.query('uid');
  if (!uid) return c.json({ message: '' });

  const conversation = await c.req.json();
  if (conversation.discarded) return c.json({ message: '' });

  const transcript = getTranscript(conversation.transcript_segments);
  if (!transcript) return c.json({ message: '' });

  const extracted = await extractExpenses(transcript, c.env.OPENAI_API_KEY);
  if (!extracted.length) return c.json({ message: '' });

  const savedExpenses = [];
  const savedIncome = [];

  for (const ext of extracted) {
    if (ext.type === 'income') {
      const inc = await saveIncome(c.env.DB, {
        uid,
        amount: ext.amount,
        currency: ext.currency || 'USD',
        source_name: ext.merchant || '',
        description: ext.description || '',
        is_recurring: ext.is_recurring || false,
      });
      savedIncome.push(inc);
    } else {
      const expense = await saveExpense(c.env.DB, {
        uid,
        amount: ext.amount,
        currency: ext.currency || 'USD',
        category: validCategory(ext.category),
        description: ext.description || '',
        merchant: ext.merchant || '',
        source: 'conversation',
        conversation_id: conversation.id || null,
        is_recurring: ext.is_recurring || false,
        is_shared: ext.is_shared || false,
        split_count: ext.split_count || 1,
        people_present: ext.people_present || '',
      });
      savedExpenses.push(expense);
    }
  }

  // Build notification message
  const parts = [];

  if (savedExpenses.length) {
    const total = savedExpenses.reduce((s, e) => s + e.amount, 0);
    const cur = savedExpenses[0].currency;
    const descriptions = savedExpenses.map((e) => e.description).filter(Boolean).join(', ');
    const shared = savedExpenses.filter((e) => e.is_shared);

    let expMsg = savedExpenses.length > 1
      ? `${categoryEmoji(savedExpenses[0].category)} Tracked ${savedExpenses.length} expenses (${cur} ${total.toFixed(2)})`
      : `${categoryEmoji(savedExpenses[0].category)} Tracked ${cur} ${total.toFixed(2)}`;
    if (descriptions) expMsg += `: ${descriptions}`;
    if (shared.length) expMsg += ` [${shared.length} shared]`;
    parts.push(expMsg);
  }

  if (savedIncome.length) {
    const incTotal = savedIncome.reduce((s, i) => s + i.amount, 0);
    parts.push(`💰 Income: ${savedIncome[0].currency} ${incTotal.toFixed(2)}`);
  }

  // Budget alerts
  const budgetStatuses = await getBudgetStatus(c.env.DB, uid);
  const alerts = budgetStatuses.filter((b) => b.status !== 'on_track');
  if (alerts.length) {
    const alertMsgs = alerts.slice(0, 2).map((a) => {
      if (a.status === 'over_budget') return `🔴 ${a.category} OVER budget (${a.percentage_used.toFixed(0)}%)`;
      if (a.status === 'warning') return `🟡 ${a.category} at ${a.percentage_used.toFixed(0)}%`;
      if (a.status === 'projected_over') return `⚠️ ${a.category} projected to exceed`;
      return '';
    }).filter(Boolean);
    parts.push(alertMsgs.join('. '));
  }

  return c.json({ message: parts.join(' | ') });
});

// ── 3. Setup Status ───────────────────────────────────────────────

app.get('/webhook/setup-status', (c) => c.json({ is_setup_completed: true }));

// ── 4. Dashboard ──────────────────────────────────────────────────

app.get('/dashboard', async (c) => {
  const uid = c.req.query('uid');
  if (!uid) return c.text('Missing uid parameter', 400);

  const data = await getDashboardData(c.env.DB, uid);
  const html = renderDashboard(data);
  return c.html(html);
});

app.get('/api/dashboard', async (c) => {
  const uid = c.req.query('uid');
  if (!uid) return c.json({ error: 'Missing uid' }, 400);
  const data = await getDashboardData(c.env.DB, uid);
  return c.json(data);
});

// ── 5. Chat Tools ─────────────────────────────────────────────────

// Add expense
app.post('/tools/add_expense', async (c) => {
  const { uid, amount, category, description, currency, merchant } = await c.req.json();
  if (!uid || !amount) return c.json({ error: 'uid and amount are required' }, 400);

  const cat = validCategory(category);
  await saveExpense(c.env.DB, {
    uid, amount, currency: currency || 'USD', category: cat,
    description: description || '', merchant: merchant || '', source: 'manual',
  });

  const emoji = categoryEmoji(cat);
  return c.json({ result: `${emoji} Added ${currency || 'USD'} ${amount.toFixed(2)} for ${categoryLabel(cat)}: ${description || ''}` });
});

// Spending summary
app.post('/tools/get_spending_summary', async (c) => {
  const { uid, days } = await c.req.json();
  if (!uid) return c.json({ error: 'uid is required' }, 400);

  const d = days || 30;
  const summary = await getSpendingSummary(c.env.DB, uid, d);

  if (summary.expense_count === 0) {
    return c.json({ result: `No expenses recorded in the last ${d} days.` });
  }

  const lines = [
    `📊 Spending summary (last ${d} days):`,
    `Total: ${summary.currency} ${summary.total_spent.toFixed(2)} (${summary.expense_count} transactions)`,
    `Daily avg: ${summary.currency} ${summary.daily_average.toFixed(2)}`,
    `Weekday: ${summary.currency} ${summary.weekday_total.toFixed(2)} | Weekend: ${summary.currency} ${summary.weekend_total.toFixed(2)}`,
    '',
  ];

  for (const [cat, amount] of Object.entries(summary.by_category)) {
    const pct = summary.total_spent > 0 ? ((amount / summary.total_spent) * 100).toFixed(0) : 0;
    const key = Object.entries(VALID_CATEGORIES).find(([, v]) => categoryLabel(v) === cat);
    lines.push(`  ${cat}: ${summary.currency} ${amount.toFixed(2)} (${pct}%)`);
  }

  if (summary.recurring_total > 0) {
    lines.push(`\n🔄 Recurring: ${summary.currency} ${summary.recurring_total.toFixed(2)}`);
  }

  if (Object.keys(summary.top_merchants).length) {
    lines.push('\nTop merchants:');
    for (const [name, amt] of Object.entries(summary.top_merchants)) {
      lines.push(`  ${name}: ${summary.currency} ${amt.toFixed(2)}`);
    }
  }

  return c.json({ result: lines.join('\n') });
});

// Set budget
app.post('/tools/set_budget', async (c) => {
  const { uid, category, monthly_limit, currency } = await c.req.json();
  if (!uid || !category || !monthly_limit) return c.json({ error: 'uid, category, and monthly_limit required' }, 400);

  const cat = validCategory(category);
  await saveBudget(c.env.DB, { uid, category: cat, monthly_limit, currency: currency || 'USD' });
  return c.json({ result: `${categoryEmoji(cat)} Budget set: ${currency || 'USD'} ${monthly_limit.toFixed(2)}/month for ${categoryLabel(cat)}` });
});

// Budget status
app.post('/tools/get_budget_status', async (c) => {
  const { uid } = await c.req.json();
  if (!uid) return c.json({ error: 'uid is required' }, 400);

  const statuses = await getBudgetStatus(c.env.DB, uid);
  if (!statuses.length) return c.json({ result: 'No budgets set yet. Say "set a $500 budget for food" to get started!' });

  const lines = ['📋 Budget status this month:'];
  for (const b of statuses) {
    const icon = b.status === 'over_budget' ? '🔴' : b.status === 'warning' ? '🟡' : b.status === 'projected_over' ? '⚠️' : '🟢';
    lines.push(`${icon} ${b.emoji} ${b.category}: ${b.currency} ${b.spent.toFixed(2)} / ${b.monthly_limit.toFixed(2)} (${b.percentage_used}%)`);
    lines.push(`   ${b.remaining.toFixed(2)} left · ${b.days_remaining}d remaining · Projected: ${b.currency} ${b.projected_total.toFixed(2)}`);
  }
  return c.json({ result: lines.join('\n') });
});

// Recent expenses
app.post('/tools/get_recent_expenses', async (c) => {
  const { uid, days } = await c.req.json();
  if (!uid) return c.json({ error: 'uid is required' }, 400);

  const d = days || 7;
  const expenses = await getExpenses(c.env.DB, uid, d);
  if (!expenses.length) return c.json({ result: `No expenses in the last ${d} days.` });

  const lines = [`📝 Recent expenses (last ${d} days):`];
  for (const exp of expenses.slice(0, 15)) {
    const date = exp.created_at?.slice(5, 10) || '';
    const emoji = categoryEmoji(exp.category);
    const shared = exp.is_shared ? ' [SPLIT]' : '';
    const merchant = exp.merchant ? ` @ ${exp.merchant}` : '';
    lines.push(`  ${date} ${emoji} ${exp.currency} ${exp.amount.toFixed(2)} — ${exp.description}${merchant}${shared} [${exp.id}]`);
  }

  const total = expenses.reduce((s, e) => s + e.amount, 0);
  lines.push(`\nTotal: ${expenses[0].currency} ${total.toFixed(2)}`);
  return c.json({ result: lines.join('\n') });
});

// Delete expense
app.post('/tools/delete_expense', async (c) => {
  const { uid, expense_id } = await c.req.json();
  if (!uid || !expense_id) return c.json({ error: 'uid and expense_id required' }, 400);

  if (await deleteExpense(c.env.DB, uid, expense_id)) return c.json({ result: `✅ Expense ${expense_id} deleted.` });
  return c.json({ error: `Expense ${expense_id} not found.` });
});

// Add income
app.post('/tools/add_income', async (c) => {
  const { uid, amount, source_name, description, currency, is_recurring } = await c.req.json();
  if (!uid || !amount) return c.json({ error: 'uid and amount required' }, 400);

  await saveIncome(c.env.DB, {
    uid, amount, currency: currency || 'USD',
    source_name: source_name || '', description: description || '',
    is_recurring: is_recurring || false,
  });

  return c.json({ result: `💰 Recorded income: ${currency || 'USD'} ${amount.toFixed(2)} from ${source_name || 'unspecified'}` });
});

// Set savings goal
app.post('/tools/set_goal', async (c) => {
  const { uid, name, target_amount, currency, deadline } = await c.req.json();
  if (!uid || !name || !target_amount) return c.json({ error: 'uid, name, and target_amount required' }, 400);

  const goal = await saveGoal(c.env.DB, {
    uid, name, target_amount, currency: currency || 'USD', deadline: deadline || null,
  });

  let msg = `🎯 Goal set: Save ${currency || 'USD'} ${target_amount.toFixed(2)} for "${name}"`;
  if (deadline) msg += ` by ${deadline}`;
  return c.json({ result: msg });
});

// Add to savings goal
app.post('/tools/add_to_goal', async (c) => {
  const { uid, goal_id, amount } = await c.req.json();
  if (!uid || !goal_id || !amount) return c.json({ error: 'uid, goal_id, and amount required' }, 400);

  await updateGoalProgress(c.env.DB, goal_id, amount);
  const goals = await getGoals(c.env.DB, uid);
  const goal = goals.find((g) => g.id === goal_id);
  if (!goal) return c.json({ error: 'Goal not found' });

  const pct = goal.target_amount > 0 ? ((goal.current_amount / goal.target_amount) * 100).toFixed(1) : 0;
  return c.json({ result: `✅ Added ${amount.toFixed(2)} to "${goal.name}" — now at ${pct}%` });
});

// Check goals
app.post('/tools/get_goals', async (c) => {
  const { uid } = await c.req.json();
  if (!uid) return c.json({ error: 'uid required' }, 400);

  const goals = await getGoals(c.env.DB, uid);
  if (!goals.length) return c.json({ result: 'No savings goals yet. Say "save $5000 for vacation" to create one!' });

  const lines = ['🎯 Savings Goals:'];
  for (const g of goals) {
    const pct = g.target_amount > 0 ? ((g.current_amount / g.target_amount) * 100).toFixed(1) : 0;
    const bar = '█'.repeat(Math.round(pct / 10)) + '░'.repeat(10 - Math.round(pct / 10));
    const deadline = g.deadline ? ` · Due ${g.deadline.slice(0, 10)}` : '';
    lines.push(`  ${g.name}: ${g.currency} ${g.current_amount.toFixed(2)} / ${g.target_amount.toFixed(2)} [${bar}] ${pct}%${deadline} [${g.id}]`);
  }
  return c.json({ result: lines.join('\n') });
});

// Financial health score
app.post('/tools/get_financial_score', async (c) => {
  const { uid } = await c.req.json();
  if (!uid) return c.json({ error: 'uid required' }, 400);

  const score = await getFinancialScore(c.env.DB, uid);
  const bar = '█'.repeat(Math.round(score.score / 10)) + '░'.repeat(10 - Math.round(score.score / 10));

  const lines = [
    `💯 Financial Health: ${score.score}/100 (${score.grade} — ${score.label})`,
    `[${bar}]`,
    '',
    `Income: ${score.total_income.toFixed(2)} | Expenses: ${score.total_expenses.toFixed(2)}`,
    `Savings rate: ${score.savings_rate}%`,
    `Budgets: ${score.budgets_on_track}/${score.budget_count} on track`,
    `Goals: ${score.goals_count} active`,
    `Tracking: ${score.tracking_days} days this month`,
  ];

  return c.json({ result: lines.join('\n') });
});

// AI insight
app.post('/tools/get_insight', async (c) => {
  const { uid } = await c.req.json();
  if (!uid) return c.json({ error: 'uid required' }, 400);

  const expenses = await getExpenses(c.env.DB, uid, 30);
  const budgets = await getBudgets(c.env.DB, uid);
  const insight = await generateInsight(expenses, budgets, c.env.OPENAI_API_KEY);

  if (!insight) return c.json({ result: 'Not enough data for insights yet. Keep tracking!' });
  return c.json({ result: `💡 ${insight}` });
});

// View dashboard link
app.post('/tools/get_dashboard', async (c) => {
  const { uid } = await c.req.json();
  if (!uid) return c.json({ error: 'uid required' }, 400);

  const baseUrl = new URL(c.req.url).origin;
  return c.json({ result: `📊 Your finance dashboard: ${baseUrl}/dashboard?uid=${uid}` });
});

// ── 6. Proactive Notification ─────────────────────────────────────

app.post('/proactive', async (c) => {
  const { uid } = await c.req.json();

  return c.json({
    notification: {
      prompt: `You are a personal finance assistant. Based on the user's spending data and context, generate a brief, useful financial nudge or weekly summary.
User: {{user_name}}
User facts: {{user_facts}}
Keep it under 2 sentences. Be specific and actionable. Do not be generic.`,
      params: ['user_name', 'user_facts'],
    },
  });
});

// ── 7. Chat Tools Manifest ────────────────────────────────────────

app.get('/tools/manifest', (c) => {
  const cats = VALID_CATEGORIES.filter((c) => c !== 'income').join(', ');
  return c.json({
    tools: [
      {
        name: 'add_expense',
        description: "Add a new expense. Use when user says 'add expense', 'I spent', 'log purchase', 'track expense', or mentions paying for something.",
        endpoint: '/tools/add_expense',
        method: 'POST',
        parameters: {
          properties: {
            amount: { type: 'number', description: 'The expense amount' },
            category: { type: 'string', description: `Category: ${cats}` },
            description: { type: 'string', description: 'What was purchased' },
            currency: { type: 'string', description: 'Currency code (default USD)' },
            merchant: { type: 'string', description: 'Store/company name' },
          },
          required: ['amount'],
        },
      },
      {
        name: 'get_spending_summary',
        description: 'Get spending breakdown with categories, daily average, weekday/weekend split, top merchants. Use for "how much did I spend", "spending summary", "where does my money go".',
        endpoint: '/tools/get_spending_summary',
        method: 'POST',
        parameters: {
          properties: { days: { type: 'integer', description: 'Days to look back (default 30)' } },
          required: [],
        },
      },
      {
        name: 'set_budget',
        description: 'Set a monthly budget for a category. Use for "set budget", "limit spending on".',
        endpoint: '/tools/set_budget',
        method: 'POST',
        parameters: {
          properties: {
            category: { type: 'string', description: `Category: ${cats}` },
            monthly_limit: { type: 'number', description: 'Monthly spending limit' },
            currency: { type: 'string', description: 'Currency code (default USD)' },
          },
          required: ['category', 'monthly_limit'],
        },
      },
      {
        name: 'get_budget_status',
        description: 'Check all budget progress with projections. Use for "check budgets", "am I on track", "budget status".',
        endpoint: '/tools/get_budget_status',
        method: 'POST',
        parameters: { properties: {}, required: [] },
      },
      {
        name: 'get_recent_expenses',
        description: 'List recent transactions with details. Use for "show expenses", "recent purchases", "what did I buy".',
        endpoint: '/tools/get_recent_expenses',
        method: 'POST',
        parameters: {
          properties: { days: { type: 'integer', description: 'Days to look back (default 7)' } },
          required: [],
        },
      },
      {
        name: 'delete_expense',
        description: 'Delete an expense by ID. Use for "remove expense", "undo expense", "delete transaction".',
        endpoint: '/tools/delete_expense',
        method: 'POST',
        parameters: {
          properties: { expense_id: { type: 'string', description: 'Expense ID to delete' } },
          required: ['expense_id'],
        },
      },
      {
        name: 'add_income',
        description: 'Record income/earnings. Use for "add income", "I earned", "got paid", "received salary".',
        endpoint: '/tools/add_income',
        method: 'POST',
        parameters: {
          properties: {
            amount: { type: 'number', description: 'Income amount' },
            source_name: { type: 'string', description: 'Source (employer, freelance, etc.)' },
            description: { type: 'string', description: 'Description' },
            currency: { type: 'string', description: 'Currency code' },
            is_recurring: { type: 'boolean', description: 'Is this recurring (salary, etc.)' },
          },
          required: ['amount'],
        },
      },
      {
        name: 'set_goal',
        description: 'Create a savings goal. Use for "save for vacation", "savings goal", "I want to save".',
        endpoint: '/tools/set_goal',
        method: 'POST',
        parameters: {
          properties: {
            name: { type: 'string', description: 'Goal name (e.g., "Vacation", "Emergency Fund")' },
            target_amount: { type: 'number', description: 'Target amount to save' },
            currency: { type: 'string', description: 'Currency code' },
            deadline: { type: 'string', description: 'Target date (YYYY-MM-DD)' },
          },
          required: ['name', 'target_amount'],
        },
      },
      {
        name: 'add_to_goal',
        description: 'Add money to a savings goal. Use for "add to goal", "saved $X towards".',
        endpoint: '/tools/add_to_goal',
        method: 'POST',
        parameters: {
          properties: {
            goal_id: { type: 'string', description: 'Goal ID' },
            amount: { type: 'number', description: 'Amount to add' },
          },
          required: ['goal_id', 'amount'],
        },
      },
      {
        name: 'get_goals',
        description: 'View all savings goals and progress. Use for "check goals", "savings progress", "how are my goals".',
        endpoint: '/tools/get_goals',
        method: 'POST',
        parameters: { properties: {}, required: [] },
      },
      {
        name: 'get_financial_score',
        description: 'Get your financial health score (0-100). Use for "financial health", "money score", "how am I doing financially".',
        endpoint: '/tools/get_financial_score',
        method: 'POST',
        parameters: { properties: {}, required: [] },
      },
      {
        name: 'get_insight',
        description: 'Get an AI-powered spending insight. Use for "give me a tip", "spending insight", "financial advice", "analyze my spending".',
        endpoint: '/tools/get_insight',
        method: 'POST',
        parameters: { properties: {}, required: [] },
      },
      {
        name: 'get_dashboard',
        description: 'Get a link to your visual finance dashboard with charts and graphs. Use for "show dashboard", "visual summary", "charts".',
        endpoint: '/tools/get_dashboard',
        method: 'POST',
        parameters: { properties: {}, required: [] },
      },
    ],
  });
});

export default app;
