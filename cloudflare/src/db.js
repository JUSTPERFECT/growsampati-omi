import { categoryLabel, categoryEmoji, validCategory } from './categories.js';

function genId() {
  return crypto.randomUUID().slice(0, 8);
}

// ── Expenses ──────────────────────────────────────────────────────

export async function saveExpense(db, expense) {
  const id = expense.id || genId();
  const now = new Date();
  await db
    .prepare(
      `INSERT INTO expenses (id, uid, amount, currency, category, description, merchant, source,
       conversation_id, is_recurring, is_shared, split_count, people_present, location,
       day_of_week, hour_of_day, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
    )
    .bind(
      id, expense.uid, expense.amount, expense.currency || 'USD',
      expense.category || 'other', expense.description || '', expense.merchant || '',
      expense.source || 'conversation', expense.conversation_id || null,
      expense.is_recurring ? 1 : 0, expense.is_shared ? 1 : 0,
      expense.split_count || 1, expense.people_present || '', expense.location || '',
      now.getDay(), now.getHours()
    )
    .run();
  return { ...expense, id };
}

export async function getExpenses(db, uid, days = 30) {
  const result = await db
    .prepare(
      `SELECT * FROM expenses WHERE uid = ? AND created_at >= datetime('now', ?)
       ORDER BY created_at DESC`
    )
    .bind(uid, `-${days} days`)
    .all();
  return result.results || [];
}

export async function getExpensesByMonth(db, uid, year, month) {
  const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
  const endMonth = month === 12 ? 1 : month + 1;
  const endYear = month === 12 ? year + 1 : year;
  const endDate = `${endYear}-${String(endMonth).padStart(2, '0')}-01`;

  const result = await db
    .prepare('SELECT * FROM expenses WHERE uid = ? AND created_at >= ? AND created_at < ? ORDER BY created_at DESC')
    .bind(uid, startDate, endDate)
    .all();
  return result.results || [];
}

export async function getDailyTotals(db, uid, days = 30) {
  const result = await db
    .prepare(
      `SELECT date(created_at) as date, SUM(amount) as total, COUNT(*) as count
       FROM expenses WHERE uid = ? AND created_at >= datetime('now', ?)
       GROUP BY date(created_at) ORDER BY date`
    )
    .bind(uid, `-${days} days`)
    .all();
  return result.results || [];
}

export async function getSpendingSummary(db, uid, days = 30) {
  const expenses = await getExpenses(db, uid, days);
  let total = 0;
  const byCategory = {};
  let weekdayTotal = 0;
  let weekendTotal = 0;
  let sharedTotal = 0;
  let recurringTotal = 0;
  const merchants = {};

  for (const exp of expenses) {
    if (exp.category === 'income') continue;
    total += exp.amount;
    const label = categoryLabel(exp.category);
    byCategory[label] = (byCategory[label] || 0) + exp.amount;

    if (exp.day_of_week >= 1 && exp.day_of_week <= 5) weekdayTotal += exp.amount;
    else weekendTotal += exp.amount;

    if (exp.is_shared) sharedTotal += exp.amount;
    if (exp.is_recurring) recurringTotal += exp.amount;
    if (exp.merchant) merchants[exp.merchant] = (merchants[exp.merchant] || 0) + exp.amount;
  }

  const sorted = Object.entries(byCategory)
    .sort((a, b) => b[1] - a[1])
    .reduce((obj, [k, v]) => ({ ...obj, [k]: Math.round(v * 100) / 100 }), {});

  const topMerchants = Object.entries(merchants)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .reduce((obj, [k, v]) => ({ ...obj, [k]: Math.round(v * 100) / 100 }), {});

  return {
    total_spent: Math.round(total * 100) / 100,
    period_days: days,
    expense_count: expenses.length,
    daily_average: Math.round((total / Math.max(days, 1)) * 100) / 100,
    by_category: sorted,
    weekday_total: Math.round(weekdayTotal * 100) / 100,
    weekend_total: Math.round(weekendTotal * 100) / 100,
    shared_total: Math.round(sharedTotal * 100) / 100,
    recurring_total: Math.round(recurringTotal * 100) / 100,
    top_merchants: topMerchants,
    currency: expenses[0]?.currency || 'USD',
  };
}

export async function deleteExpense(db, uid, expenseId) {
  const result = await db.prepare('DELETE FROM expenses WHERE uid = ? AND id = ?').bind(uid, expenseId).run();
  return result.meta.changes > 0;
}

// ── Budgets ───────────────────────────────────────────────────────

export async function saveBudget(db, budget) {
  const id = budget.id || genId();
  await db
    .prepare(
      `INSERT OR REPLACE INTO budgets (id, uid, category, monthly_limit, currency, created_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'))`
    )
    .bind(id, budget.uid, budget.category, budget.monthly_limit, budget.currency || 'USD')
    .run();
  return { ...budget, id };
}

export async function getBudgets(db, uid) {
  const result = await db.prepare('SELECT * FROM budgets WHERE uid = ?').bind(uid).all();
  return result.results || [];
}

export async function getBudgetStatus(db, uid) {
  const budgets = await getBudgets(db, uid);
  if (!budgets.length) return [];

  const now = new Date();
  const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysElapsed = Math.ceil((now - firstOfMonth) / (1000 * 60 * 60 * 24)) + 1;
  const daysRemaining = daysInMonth - daysElapsed;

  const expenses = await getExpenses(db, uid, daysElapsed);

  const spentByCat = {};
  for (const exp of expenses) {
    if (new Date(exp.created_at) >= firstOfMonth) {
      spentByCat[exp.category] = (spentByCat[exp.category] || 0) + exp.amount;
    }
  }

  return budgets.map((budget) => {
    const spent = spentByCat[budget.category] || 0;
    const pct = budget.monthly_limit > 0 ? (spent / budget.monthly_limit) * 100 : 0;
    const dailyRate = spent / Math.max(daysElapsed, 1);
    const projected = dailyRate * daysInMonth;

    let status = 'on_track';
    if (pct >= 100) status = 'over_budget';
    else if (pct >= 80) status = 'warning';
    else if (projected > budget.monthly_limit) status = 'projected_over';

    return {
      category: categoryLabel(budget.category),
      category_key: budget.category,
      emoji: categoryEmoji(budget.category),
      monthly_limit: Math.round(budget.monthly_limit * 100) / 100,
      spent: Math.round(spent * 100) / 100,
      remaining: Math.round(Math.max(budget.monthly_limit - spent, 0) * 100) / 100,
      percentage_used: Math.round(pct * 10) / 10,
      daily_rate: Math.round(dailyRate * 100) / 100,
      projected_total: Math.round(projected * 100) / 100,
      days_remaining: daysRemaining,
      status,
      currency: budget.currency,
    };
  }).sort((a, b) => b.percentage_used - a.percentage_used);
}

// ── Income ────────────────────────────────────────────────────────

export async function saveIncome(db, income) {
  const id = income.id || genId();
  await db
    .prepare(
      `INSERT INTO income (id, uid, amount, currency, source_name, description, is_recurring, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
    )
    .bind(id, income.uid, income.amount, income.currency || 'USD', income.source_name || '', income.description || '', income.is_recurring ? 1 : 0)
    .run();
  return { ...income, id };
}

export async function getIncome(db, uid, days = 30) {
  const result = await db
    .prepare('SELECT * FROM income WHERE uid = ? AND created_at >= datetime("now", ?) ORDER BY created_at DESC')
    .bind(uid, `-${days} days`)
    .all();
  return result.results || [];
}

// ── Savings Goals ─────────────────────────────────────────────────

export async function saveGoal(db, goal) {
  const id = goal.id || genId();
  await db
    .prepare(
      `INSERT INTO goals (id, uid, name, target_amount, current_amount, currency, deadline, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
    )
    .bind(id, goal.uid, goal.name, goal.target_amount, goal.current_amount || 0, goal.currency || 'USD', goal.deadline || null)
    .run();
  return { ...goal, id };
}

export async function getGoals(db, uid) {
  const result = await db.prepare('SELECT * FROM goals WHERE uid = ?').bind(uid).all();
  return result.results || [];
}

export async function updateGoalProgress(db, goalId, amount) {
  await db.prepare('UPDATE goals SET current_amount = current_amount + ? WHERE id = ?').bind(amount, goalId).run();
}

export async function deleteGoal(db, uid, goalId) {
  const result = await db.prepare('DELETE FROM goals WHERE uid = ? AND id = ?').bind(uid, goalId).run();
  return result.meta.changes > 0;
}

// ── Financial Health Score ────────────────────────────────────────

export async function getFinancialScore(db, uid) {
  const expenses = await getExpenses(db, uid, 30);
  const incomeList = await getIncome(db, uid, 30);
  const budgets = await getBudgetStatus(db, uid);
  const goals = await getGoals(db, uid);

  const totalExpenses = expenses.reduce((s, e) => s + (e.category !== 'income' ? e.amount : 0), 0);
  const totalIncome = incomeList.reduce((s, i) => s + i.amount, 0);

  let score = 50; // Start at 50

  // Budget adherence (+20 max)
  if (budgets.length) {
    const onTrack = budgets.filter((b) => b.status === 'on_track').length;
    score += Math.round((onTrack / budgets.length) * 20);
  }

  // Savings rate (+20 max)
  if (totalIncome > 0) {
    const savingsRate = ((totalIncome - totalExpenses) / totalIncome) * 100;
    if (savingsRate >= 20) score += 20;
    else if (savingsRate >= 10) score += 15;
    else if (savingsRate >= 0) score += 10;
    else score -= 10; // spending more than earning
  }

  // Goal progress (+10 max)
  if (goals.length) {
    const progressAvg = goals.reduce((s, g) => s + (g.target_amount > 0 ? (g.current_amount / g.target_amount) * 100 : 0), 0) / goals.length;
    score += Math.min(Math.round(progressAvg / 10), 10);
  }

  // Consistency bonus (+10 max) — regular tracking
  const uniqueDays = new Set(expenses.map((e) => e.created_at?.slice(0, 10))).size;
  score += Math.min(Math.round(uniqueDays / 3), 10);

  score = Math.max(0, Math.min(100, score));

  let grade, label;
  if (score >= 85) { grade = 'A'; label = 'Excellent'; }
  else if (score >= 70) { grade = 'B'; label = 'Good'; }
  else if (score >= 55) { grade = 'C'; label = 'Fair'; }
  else if (score >= 40) { grade = 'D'; label = 'Needs Work'; }
  else { grade = 'F'; label = 'Critical'; }

  return {
    score,
    grade,
    label,
    total_expenses: Math.round(totalExpenses * 100) / 100,
    total_income: Math.round(totalIncome * 100) / 100,
    savings_rate: totalIncome > 0 ? Math.round(((totalIncome - totalExpenses) / totalIncome) * 1000) / 10 : 0,
    budget_count: budgets.length,
    budgets_on_track: budgets.filter((b) => b.status === 'on_track').length,
    goals_count: goals.length,
    tracking_days: uniqueDays,
  };
}

// ── Dashboard Data ────────────────────────────────────────────────

export async function getDashboardData(db, uid) {
  const [expenses, dailyTotals, budgets, goals, incomeList, score] = await Promise.all([
    getExpenses(db, uid, 30),
    getDailyTotals(db, uid, 30),
    getBudgetStatus(db, uid),
    getGoals(db, uid),
    getIncome(db, uid, 30),
    getFinancialScore(db, uid),
  ]);

  const summary = await getSpendingSummary(db, uid, 30);

  return {
    summary,
    daily_totals: dailyTotals,
    budgets,
    goals: goals.map((g) => ({
      ...g,
      percentage: g.target_amount > 0 ? Math.round((g.current_amount / g.target_amount) * 1000) / 10 : 0,
    })),
    recent_expenses: expenses.slice(0, 10),
    income: incomeList,
    financial_score: score,
  };
}
