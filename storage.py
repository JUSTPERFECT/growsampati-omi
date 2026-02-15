import json
import os
import uuid
from datetime import datetime, timedelta
from typing import List, Optional

from models import Budget, Expense, ExpenseCategory, CATEGORY_LABELS

# Simple JSON file storage per user. Swap this for a real DB (Firestore, Postgres, etc.) in production.
DATA_DIR = os.environ.get("EXPENSE_DATA_DIR", "/tmp/expense-tracker-data")


def _ensure_dir():
    os.makedirs(DATA_DIR, exist_ok=True)


def _user_file(uid: str, kind: str) -> str:
    _ensure_dir()
    return os.path.join(DATA_DIR, f"{uid}_{kind}.json")


def _read_json(path: str) -> list:
    if not os.path.exists(path):
        return []
    with open(path, "r") as f:
        return json.load(f)


def _write_json(path: str, data: list):
    with open(path, "w") as f:
        json.dump(data, f, indent=2, default=str)


# ── Expenses ────────────────────────────────────────────────────────


def save_expense(expense: Expense) -> Expense:
    if not expense.id:
        expense.id = str(uuid.uuid4())[:8]
    path = _user_file(expense.uid, "expenses")
    expenses = _read_json(path)
    expenses.append(expense.to_dict())
    _write_json(path, expenses)
    return expense


def get_expenses(uid: str, days: int = 30) -> List[Expense]:
    path = _user_file(uid, "expenses")
    raw = _read_json(path)
    cutoff = datetime.utcnow() - timedelta(days=days)
    expenses = []
    for item in raw:
        exp = Expense.from_dict(item)
        if exp.created_at >= cutoff:
            expenses.append(exp)
    return sorted(expenses, key=lambda e: e.created_at, reverse=True)


def get_spending_summary(uid: str, days: int = 30) -> dict:
    expenses = get_expenses(uid, days=days)
    total = 0.0
    by_category = {}
    for exp in expenses:
        if exp.category == ExpenseCategory.income:
            continue
        total += exp.amount
        label = CATEGORY_LABELS.get(exp.category, exp.category.value)
        by_category[label] = by_category.get(label, 0.0) + exp.amount

    # Sort by amount descending
    by_category = dict(sorted(by_category.items(), key=lambda x: x[1], reverse=True))

    return {
        "total_spent": round(total, 2),
        "period_days": days,
        "expense_count": len(expenses),
        "by_category": {k: round(v, 2) for k, v in by_category.items()},
        "currency": expenses[0].currency if expenses else "USD",
    }


# ── Budgets ─────────────────────────────────────────────────────────


def save_budget(budget: Budget) -> Budget:
    if not budget.id:
        budget.id = str(uuid.uuid4())[:8]
    path = _user_file(budget.uid, "budgets")
    budgets = _read_json(path)
    # Replace existing budget for same category
    budgets = [b for b in budgets if b.get("category") != budget.category.value]
    budgets.append(budget.to_dict())
    _write_json(path, budgets)
    return budget


def get_budgets(uid: str) -> List[Budget]:
    path = _user_file(uid, "budgets")
    raw = _read_json(path)
    return [Budget.from_dict(item) for item in raw]


def get_budget_status(uid: str) -> List[dict]:
    budgets = get_budgets(uid)
    if not budgets:
        return []

    # Get current month's expenses
    now = datetime.utcnow()
    first_of_month = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    days_in_month = (first_of_month.replace(month=first_of_month.month % 12 + 1, day=1) - first_of_month).days
    days_elapsed = (now - first_of_month).days + 1
    expenses = get_expenses(uid, days=days_elapsed)

    # Sum spending per category
    spent_by_cat = {}
    for exp in expenses:
        if exp.created_at >= first_of_month:
            spent_by_cat[exp.category] = spent_by_cat.get(exp.category, 0.0) + exp.amount

    result = []
    for budget in budgets:
        spent = spent_by_cat.get(budget.category, 0.0)
        pct = (spent / budget.monthly_limit * 100) if budget.monthly_limit > 0 else 0
        label = CATEGORY_LABELS.get(budget.category, budget.category.value)
        status = "on_track"
        if pct >= 100:
            status = "over_budget"
        elif pct >= 80:
            status = "warning"

        result.append(
            {
                "category": label,
                "monthly_limit": round(budget.monthly_limit, 2),
                "spent": round(spent, 2),
                "remaining": round(max(budget.monthly_limit - spent, 0), 2),
                "percentage_used": round(pct, 1),
                "status": status,
                "currency": budget.currency,
            }
        )

    return sorted(result, key=lambda x: x["percentage_used"], reverse=True)


def delete_expense(uid: str, expense_id: str) -> bool:
    path = _user_file(uid, "expenses")
    expenses = _read_json(path)
    filtered = [e for e in expenses if e.get("id") != expense_id]
    if len(filtered) == len(expenses):
        return False
    _write_json(path, filtered)
    return True
