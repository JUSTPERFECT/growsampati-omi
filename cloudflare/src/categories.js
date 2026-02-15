export const CATEGORIES = {
  food_dining: { label: 'Food & Dining', emoji: '🍽️', color: '#FF6384' },
  groceries: { label: 'Groceries', emoji: '🛒', color: '#36A2EB' },
  transportation: { label: 'Transportation', emoji: '🚗', color: '#FFCE56' },
  shopping: { label: 'Shopping', emoji: '🛍️', color: '#4BC0C0' },
  entertainment: { label: 'Entertainment', emoji: '🎬', color: '#9966FF' },
  bills_utilities: { label: 'Bills & Utilities', emoji: '💡', color: '#FF9F40' },
  health: { label: 'Health', emoji: '🏥', color: '#FF6384' },
  education: { label: 'Education', emoji: '📚', color: '#C9CBCF' },
  travel: { label: 'Travel', emoji: '✈️', color: '#7BC8A4' },
  subscriptions: { label: 'Subscriptions', emoji: '🔄', color: '#E7E9ED' },
  housing: { label: 'Housing', emoji: '🏠', color: '#FF8A80' },
  personal_care: { label: 'Personal Care', emoji: '💅', color: '#B388FF' },
  gifts_donations: { label: 'Gifts & Donations', emoji: '🎁', color: '#82B1FF' },
  coffee: { label: 'Coffee & Drinks', emoji: '☕', color: '#795548' },
  income: { label: 'Income', emoji: '💰', color: '#4CAF50' },
  other: { label: 'Other', emoji: '📦', color: '#9E9E9E' },
};

export const VALID_CATEGORIES = Object.keys(CATEGORIES);

export function categoryLabel(cat) {
  return CATEGORIES[cat]?.label || 'Other';
}

export function categoryEmoji(cat) {
  return CATEGORIES[cat]?.emoji || '📦';
}

export function categoryColor(cat) {
  return CATEGORIES[cat]?.color || '#9E9E9E';
}

export function validCategory(cat) {
  return VALID_CATEGORIES.includes(cat) ? cat : 'other';
}
