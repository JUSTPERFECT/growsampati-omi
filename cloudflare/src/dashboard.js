import { CATEGORIES, categoryLabel, categoryEmoji } from './categories.js';

export function renderDashboard(data) {
  const { summary, daily_totals, budgets, goals, recent_expenses, financial_score } = data;
  const currency = summary.currency || 'USD';

  // Helper to safely format numbers
  const fmt = (n) => (typeof n === 'number' ? n.toFixed(2) : '0.00');

  const categoryChartData = Object.entries(summary.by_category || {});
  const categoryLabels = JSON.stringify(categoryChartData.map(([k]) => k));
  const categoryValues = JSON.stringify(categoryChartData.map(([, v]) => v));
  const categoryColors = JSON.stringify(
    categoryChartData.map(([k]) => {
      const key = Object.entries(CATEGORIES).find(([, v]) => v.label === k)?.[0];
      return CATEGORIES[key]?.color || '#9E9E9E';
    })
  );

  const dailyLabels = JSON.stringify(daily_totals.map((d) => d.date?.slice(5) || ''));
  const dailyValues = JSON.stringify(daily_totals.map((d) => d.total));

  const scoreColor =
    financial_score.score >= 70 ? '#4CAF50' : financial_score.score >= 50 ? '#FFC107' : '#F44336';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Omi Finance Dashboard</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js"></script>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    background: #0a0a0f;
    color: #e0e0e0;
    min-height: 100vh;
    padding: 20px;
  }
  .header {
    text-align: center;
    margin-bottom: 30px;
    padding: 20px;
  }
  .header h1 {
    font-size: 28px;
    background: linear-gradient(135deg, #667eea, #764ba2);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    margin-bottom: 5px;
  }
  .header .subtitle { color: #888; font-size: 14px; }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 20px;
    max-width: 1200px;
    margin: 0 auto;
  }
  .card {
    background: #16161e;
    border-radius: 16px;
    padding: 24px;
    border: 1px solid #2a2a3a;
  }
  .card h2 {
    font-size: 14px;
    text-transform: uppercase;
    letter-spacing: 1px;
    color: #888;
    margin-bottom: 16px;
  }
  .big-number {
    font-size: 36px;
    font-weight: 700;
    color: #fff;
  }
  .big-number .currency { font-size: 20px; color: #888; }
  .stat-row {
    display: flex;
    justify-content: space-between;
    padding: 8px 0;
    border-bottom: 1px solid #1e1e2e;
  }
  .stat-row:last-child { border-bottom: none; }
  .stat-label { color: #888; }
  .stat-value { font-weight: 600; }

  /* Score circle */
  .score-container { text-align: center; padding: 10px 0; }
  .score-circle {
    width: 120px; height: 120px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-direction: column;
    border: 4px solid ${scoreColor};
    margin-bottom: 10px;
  }
  .score-number { font-size: 36px; font-weight: 700; color: ${scoreColor}; }
  .score-grade { font-size: 14px; color: #888; }
  .score-label { font-size: 16px; margin-top: 5px; color: ${scoreColor}; }

  /* Budget bars */
  .budget-item { margin-bottom: 12px; }
  .budget-header { display: flex; justify-content: space-between; margin-bottom: 4px; font-size: 13px; }
  .budget-bar {
    height: 8px;
    background: #2a2a3a;
    border-radius: 4px;
    overflow: hidden;
  }
  .budget-fill {
    height: 100%;
    border-radius: 4px;
    transition: width 0.5s ease;
  }
  .status-on_track .budget-fill { background: #4CAF50; }
  .status-warning .budget-fill { background: #FFC107; }
  .status-over_budget .budget-fill { background: #F44336; }
  .status-projected_over .budget-fill { background: #FF9800; }

  /* Transactions */
  .tx-item {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 10px 0;
    border-bottom: 1px solid #1e1e2e;
  }
  .tx-item:last-child { border-bottom: none; }
  .tx-left { display: flex; align-items: center; gap: 10px; }
  .tx-emoji { font-size: 20px; }
  .tx-desc { font-size: 13px; }
  .tx-merchant { font-size: 11px; color: #666; }
  .tx-amount { font-weight: 600; color: #FF6384; }
  .tx-shared { font-size: 10px; color: #FFC107; margin-left: 5px; }

  /* Goals */
  .goal-item { margin-bottom: 16px; }
  .goal-header { display: flex; justify-content: space-between; margin-bottom: 4px; }
  .goal-name { font-weight: 600; }
  .goal-pct { color: #667eea; font-size: 13px; }
  .goal-bar { height: 6px; background: #2a2a3a; border-radius: 3px; overflow: hidden; }
  .goal-fill { height: 100%; background: linear-gradient(90deg, #667eea, #764ba2); border-radius: 3px; }
  .goal-detail { font-size: 12px; color: #666; margin-top: 4px; }

  /* Insight */
  .insight {
    background: linear-gradient(135deg, #1a1a2e, #16213e);
    border: 1px solid #334;
    border-radius: 12px;
    padding: 16px;
    font-size: 14px;
    line-height: 1.6;
    color: #ccc;
    grid-column: 1 / -1;
  }
  .insight::before { content: '💡 '; }

  .chart-container { position: relative; height: 200px; }
  .full-width { grid-column: 1 / -1; }

  @media (max-width: 640px) {
    .grid { grid-template-columns: 1fr; }
    body { padding: 12px; }
    .big-number { font-size: 28px; }
  }
</style>
</head>
<body>

<div class="header">
  <h1>Omi Finance</h1>
  <div class="subtitle">Your voice-powered financial dashboard</div>
</div>

<div class="grid">

  <!-- Financial Score -->
  <div class="card">
    <h2>Financial Health</h2>
    <div class="score-container">
      <div class="score-circle">
        <div class="score-number">${financial_score.score}</div>
        <div class="score-grade">${financial_score.grade}</div>
      </div>
      <div class="score-label">${financial_score.label}</div>
    </div>
    <div class="stat-row">
      <span class="stat-label">Savings Rate</span>
      <span class="stat-value">${financial_score.savings_rate}%</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">Budgets On Track</span>
      <span class="stat-value">${financial_score.budgets_on_track}/${financial_score.budget_count}</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">Days Tracked</span>
      <span class="stat-value">${financial_score.tracking_days}</span>
    </div>
  </div>

  <!-- Total Spending -->
  <div class="card">
    <h2>Last 30 Days</h2>
    <div class="big-number"><span class="currency">${currency}</span> ${fmt(summary.total_spent)}</div>
    <div style="color: #888; margin: 8px 0;">${summary.expense_count || 0} transactions</div>
    <div class="stat-row">
      <span class="stat-label">Daily Average</span>
      <span class="stat-value">${currency} ${fmt(summary.daily_average)}</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">Weekday Spend</span>
      <span class="stat-value">${currency} ${fmt(summary.weekday_total)}</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">Weekend Spend</span>
      <span class="stat-value">${currency} ${fmt(summary.weekend_total)}</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">Recurring</span>
      <span class="stat-value">${currency} ${fmt(summary.recurring_total)}</span>
    </div>
  </div>

  <!-- Spending by Category (Pie) -->
  <div class="card">
    <h2>By Category</h2>
    <div class="chart-container">
      <canvas id="categoryChart"></canvas>
    </div>
  </div>

  <!-- Daily Trend (Line) -->
  <div class="card">
    <h2>Daily Spending</h2>
    <div class="chart-container">
      <canvas id="dailyChart"></canvas>
    </div>
  </div>

  <!-- Budget Progress -->
  <div class="card">
    <h2>Budgets</h2>
    ${
      budgets.length
        ? budgets
            .map(
              (b) => `
      <div class="budget-item status-${b.status}">
        <div class="budget-header">
          <span>${b.emoji} ${b.category}</span>
          <span>${currency} ${fmt(b.spent)} / ${fmt(b.monthly_limit)}</span>
        </div>
        <div class="budget-bar">
          <div class="budget-fill" style="width: ${Math.min(b.percentage_used, 100)}%"></div>
        </div>
        <div style="font-size: 11px; color: #666; margin-top: 2px;">
          ${b.days_remaining}d left · Projected: ${currency} ${fmt(b.projected_total)}
        </div>
      </div>`
            )
            .join('')
        : '<div style="color: #666;">No budgets set. Tell Omi to set a budget!</div>'
    }
  </div>

  <!-- Savings Goals -->
  <div class="card">
    <h2>Savings Goals</h2>
    ${
      goals.length
        ? goals
            .map(
              (g) => `
      <div class="goal-item">
        <div class="goal-header">
          <span class="goal-name">${g.name}</span>
          <span class="goal-pct">${g.percentage}%</span>
        </div>
        <div class="goal-bar">
          <div class="goal-fill" style="width: ${Math.min(g.percentage, 100)}%"></div>
        </div>
        <div class="goal-detail">
          ${currency} ${fmt(g.current_amount || 0)} / ${fmt(g.target_amount || 0)}
          ${g.deadline ? ' · Due ' + g.deadline.slice(0, 10) : ''}
        </div>
      </div>`
            )
            .join('')
        : '<div style="color: #666;">No goals yet. Tell Omi to set a savings goal!</div>'
    }
  </div>

  <!-- Recent Transactions -->
  <div class="card full-width">
    <h2>Recent Transactions</h2>
    ${
      recent_expenses.length
        ? recent_expenses
            .map((e) => {
              const emoji = categoryEmoji(e.category);
              return `
      <div class="tx-item">
        <div class="tx-left">
          <span class="tx-emoji">${emoji}</span>
          <div>
            <div class="tx-desc">${e.description || categoryLabel(e.category)}</div>
            <div class="tx-merchant">${e.merchant || ''} ${e.created_at?.slice(0, 10) || ''}</div>
          </div>
        </div>
        <div>
          <span class="tx-amount">${e.currency || currency} ${fmt(e.amount)}</span>
          ${e.is_shared ? '<span class="tx-shared">SPLIT</span>' : ''}
        </div>
      </div>`;
            })
            .join('')
        : '<div style="color: #666;">No transactions yet. Start talking about your expenses!</div>'
    }
  </div>

  <!-- Top Merchants -->
  ${
    Object.keys(summary.top_merchants || {}).length
      ? `<div class="card">
    <h2>Top Merchants</h2>
    ${Object.entries(summary.top_merchants)
      .map(
        ([name, amt]) => `
      <div class="stat-row">
        <span class="stat-label">${name}</span>
        <span class="stat-value">${currency} ${fmt(amt)}</span>
      </div>`
      )
      .join('')}
  </div>`
      : ''
  }

</div>

<script>
  const categoryCtx = document.getElementById('categoryChart');
  if (categoryCtx) {
    new Chart(categoryCtx, {
      type: 'doughnut',
      data: {
        labels: ${categoryLabels},
        datasets: [{
          data: ${categoryValues},
          backgroundColor: ${categoryColors},
          borderWidth: 0,
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'right', labels: { color: '#888', font: { size: 11 }, padding: 8, boxWidth: 12 } }
        }
      }
    });
  }

  const dailyCtx = document.getElementById('dailyChart');
  if (dailyCtx) {
    new Chart(dailyCtx, {
      type: 'line',
      data: {
        labels: ${dailyLabels},
        datasets: [{
          data: ${dailyValues},
          borderColor: '#667eea',
          backgroundColor: 'rgba(102, 126, 234, 0.1)',
          fill: true,
          tension: 0.4,
          pointRadius: 3,
          pointBackgroundColor: '#667eea',
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: '#666', font: { size: 10 } }, grid: { color: '#1e1e2e' } },
          y: { ticks: { color: '#666' }, grid: { color: '#1e1e2e' } }
        }
      }
    });
  }
</script>

</body>
</html>`;
}
