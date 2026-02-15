const EXTRACTION_PROMPT = `You are an expert financial data extraction assistant for a voice-first AI wearable called Omi.

Analyze the conversation transcript below and extract ALL financial transactions mentioned — expenses, purchases, payments, tips, subscriptions, bills, and also any income/earnings.

For EACH transaction, extract:
- type: "expense" or "income"
- amount: The numeric amount (number only, no currency symbols)
- currency: Currency code. Detect from context (e.g. "rupees" = "INR", "euros" = "EUR", "pounds" = "GBP", "dollars" = "USD", "yen" = "JPY"). Default "USD".
- category: One of: food_dining, groceries, transportation, shopping, entertainment, bills_utilities, health, education, travel, subscriptions, housing, personal_care, gifts_donations, coffee, income, other
- description: Concise description of the transaction (what was bought/paid/earned)
- merchant: Store/restaurant/company name if mentioned, otherwise ""
- is_recurring: true if this seems like a regular/recurring payment (rent, subscription, salary, etc.)
- is_shared: true if the expense was split or shared with others ("we split", "shared the bill", "my half was")
- split_count: If shared, how many people total (default 1)
- people_present: Names of other people mentioned in the conversation, comma-separated
- confidence: "high" if amount is explicitly stated, "medium" if inferred from context

Rules:
- Only extract CLEAR mentions of money. Never guess amounts.
- If someone says "it was expensive" without a number, skip it.
- Detect currency from language context, not just symbols.
- For shared expenses, extract the TOTAL amount, not the user's share.
- If someone mentions both total and their share ("dinner was $200, I paid $50"), extract both as separate entries.
- Look for recurring patterns: "monthly", "every month", "subscription", "rent", "salary", "paycheck".

Respond with valid JSON only:
{"transactions": [{"type": "expense", "amount": 0, "currency": "USD", "category": "other", "description": "", "merchant": "", "is_recurring": false, "is_shared": false, "split_count": 1, "people_present": "", "confidence": "high"}]}

Transcript:
`;

export async function extractExpenses(transcript, apiKey) {
  if (!transcript || transcript.trim().length < 10) {
    return [];
  }

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content:
              'You are a precise financial transaction extractor. You analyze conversation transcripts and identify every mention of spending, paying, purchasing, earning, or receiving money. Respond with JSON only. Be thorough but never fabricate amounts.',
          },
          { role: 'user', content: EXTRACTION_PROMPT + transcript },
        ],
        temperature: 0,
        max_tokens: 2000,
        response_format: { type: 'json_object' },
      }),
    });

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    if (!content) return [];

    const parsed = JSON.parse(content);
    return parsed.transactions || parsed.expenses || [];
  } catch (err) {
    console.error('Extraction error:', err);
    return [];
  }
}

export async function generateInsight(expenses, budgets, apiKey) {
  if (!expenses.length) return null;

  const total = expenses.reduce((s, e) => s + e.amount, 0);
  const byCategory = {};
  for (const e of expenses) {
    const cat = e.category || 'other';
    byCategory[cat] = (byCategory[cat] || 0) + e.amount;
  }

  const topCategories = Object.entries(byCategory)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([cat, amt]) => `${cat}: ${amt.toFixed(2)}`)
    .join(', ');

  const budgetInfo = budgets.length
    ? budgets.map((b) => `${b.category}: ${b.monthly_limit}/mo`).join(', ')
    : 'No budgets set';

  const weekdaySpend = expenses.filter((e) => e.day_of_week >= 1 && e.day_of_week <= 5).reduce((s, e) => s + e.amount, 0);
  const weekendSpend = expenses.filter((e) => e.day_of_week === 0 || e.day_of_week === 6).reduce((s, e) => s + e.amount, 0);

  const prompt = `You are a sharp, friendly personal finance advisor. Analyze this spending data and give ONE powerful insight — the kind that makes someone go "wow, I didn't realize that."

Data (last 30 days):
- Total spent: ${total.toFixed(2)}
- ${expenses.length} transactions
- Top categories: ${topCategories}
- Weekday spending: ${weekdaySpend.toFixed(2)}, Weekend: ${weekendSpend.toFixed(2)}
- Budgets: ${budgetInfo}

Rules:
- ONE insight only, 1-2 sentences max
- Be specific with numbers
- Be conversational, not robotic
- Focus on actionable patterns, not obvious facts
- Examples of good insights:
  "You spend 3x more on food on weekends — meal prepping Sundays could save you $200/month."
  "Your coffee habit is $147/month. That's $1,764/year — enough for a vacation."
  "You've been spending more each week this month. At this rate, you'll be $300 over budget by month end."`;

  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: 'You are a concise personal finance advisor. One insight, 1-2 sentences.' },
          { role: 'user', content: prompt },
        ],
        temperature: 0.7,
        max_tokens: 150,
      }),
    });

    const data = await response.json();
    return data.choices?.[0]?.message?.content?.trim() || null;
  } catch (err) {
    console.error('Insight generation error:', err);
    return null;
  }
}
