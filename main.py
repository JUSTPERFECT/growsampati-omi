import logging
import os
from datetime import datetime

import requests
from fastapi import FastAPI, Query, HTTPException
from pydantic import BaseModel
from typing import Optional

from models import (
    Conversation,
    EndpointResponse,
    Expense,
    ExpenseCategory,
    Budget,
    CATEGORY_LABELS,
)
from extractor import extract_expenses_from_transcript
from storage import (
    save_expense,
    get_expenses,
    get_spending_summary,
    save_budget,
    get_budget_status,
    delete_expense,
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(title="Omi Expense Tracker", version="1.0.0")

OMI_APP_ID = os.environ.get("EXPENSE_TRACKER_APP_ID", "")
OMI_APP_SECRET = os.environ.get("EXPENSE_TRACKER_APP_SECRET", "")


def send_notification(uid: str, message: str):
    """Send a notification to the user via Omi."""
    if not OMI_APP_ID or not OMI_APP_SECRET:
        logger.warning("Omi app credentials not configured, skipping notification")
        return
    try:
        url = f"https://api.omi.me/v2/integrations/{OMI_APP_ID}/notification"
        headers = {"Authorization": f"Bearer {OMI_APP_SECRET}"}
        requests.post(url, headers=headers, params={"uid": uid, "message": message}, timeout=10)
    except Exception as e:
        logger.error(f"Failed to send notification: {e}")


# ── 1. Conversation Webhook (memory_creation trigger) ───────────────


@app.post("/webhook", response_model=EndpointResponse)
def conversation_webhook(conversation: Conversation, uid: str = Query(...)):
    """
    Called by Omi when a conversation finishes.
    Extracts expenses from the transcript and stores them.
    """
    if conversation.discarded:
        return EndpointResponse(message="")

    transcript = conversation.get_transcript()
    if not transcript:
        return EndpointResponse(message="")

    extracted = extract_expenses_from_transcript(transcript)
    if not extracted:
        return EndpointResponse(message="")

    saved_expenses = []
    for ext in extracted:
        expense = Expense(
            uid=uid,
            amount=ext.amount,
            currency=ext.currency,
            category=(
                ExpenseCategory(ext.category) if ext.category in ExpenseCategory.__members__ else ExpenseCategory.other
            ),
            description=ext.description,
            source="conversation",
            conversation_id=conversation.id,
        )
        save_expense(expense)
        saved_expenses.append(expense)

    # Check budget alerts
    budget_statuses = get_budget_status(uid)
    alerts = [b for b in budget_statuses if b["status"] in ("warning", "over_budget")]

    # Build notification message
    total = sum(e.amount for e in saved_expenses)
    currency = saved_expenses[0].currency
    descriptions = ", ".join(e.description for e in saved_expenses if e.description)

    msg = f"Tracked {currency} {total:.2f} expense"
    if len(saved_expenses) > 1:
        msg = f"Tracked {len(saved_expenses)} expenses totaling {currency} {total:.2f}"
    if descriptions:
        msg += f" ({descriptions})"

    if alerts:
        alert_msg = ". Budget alert: " + ", ".join(
            f"{a['category']} at {a['percentage_used']:.0f}%" for a in alerts[:2]
        )
        msg += alert_msg

    return EndpointResponse(message=msg)


# ── 2. Chat Tool Endpoints ─────────────────────────────────────────


class AddExpenseRequest(BaseModel):
    uid: str
    app_id: str = ""
    tool_name: str = "add_expense"
    amount: float
    category: str = "other"
    description: str = ""
    currency: str = "USD"


@app.post("/tools/add_expense")
def tool_add_expense(req: AddExpenseRequest):
    """Chat tool: Add an expense manually via Omi chat."""
    cat = ExpenseCategory(req.category) if req.category in ExpenseCategory.__members__ else ExpenseCategory.other
    expense = Expense(
        uid=req.uid,
        amount=req.amount,
        currency=req.currency,
        category=cat,
        description=req.description,
        source="manual",
    )
    save_expense(expense)
    label = CATEGORY_LABELS.get(cat, cat.value)
    return {"result": f"Added {req.currency} {req.amount:.2f} expense for {label}: {req.description}"}


class GetSummaryRequest(BaseModel):
    uid: str
    app_id: str = ""
    tool_name: str = "get_spending_summary"
    days: int = 30


@app.post("/tools/get_spending_summary")
def tool_get_spending_summary(req: GetSummaryRequest):
    """Chat tool: Get spending summary for a period."""
    summary = get_spending_summary(req.uid, days=req.days)

    if summary["expense_count"] == 0:
        return {"result": f"No expenses recorded in the last {req.days} days."}

    lines = [f"Spending summary (last {req.days} days):"]
    lines.append(
        f"Total: {summary['currency']} {summary['total_spent']:.2f} across {summary['expense_count']} expenses"
    )
    lines.append("")
    for cat, amount in summary["by_category"].items():
        pct = (amount / summary["total_spent"] * 100) if summary["total_spent"] > 0 else 0
        lines.append(f"  {cat}: {summary['currency']} {amount:.2f} ({pct:.0f}%)")

    return {"result": "\n".join(lines)}


class SetBudgetRequest(BaseModel):
    uid: str
    app_id: str = ""
    tool_name: str = "set_budget"
    category: str
    monthly_limit: float
    currency: str = "USD"


@app.post("/tools/set_budget")
def tool_set_budget(req: SetBudgetRequest):
    """Chat tool: Set a monthly budget for a category."""
    cat = ExpenseCategory(req.category) if req.category in ExpenseCategory.__members__ else ExpenseCategory.other
    budget = Budget(
        uid=req.uid,
        category=cat,
        monthly_limit=req.monthly_limit,
        currency=req.currency,
    )
    save_budget(budget)
    label = CATEGORY_LABELS.get(cat, cat.value)
    return {"result": f"Budget set: {req.currency} {req.monthly_limit:.2f}/month for {label}"}


class GetBudgetStatusRequest(BaseModel):
    uid: str
    app_id: str = ""
    tool_name: str = "get_budget_status"


@app.post("/tools/get_budget_status")
def tool_get_budget_status(req: GetBudgetStatusRequest):
    """Chat tool: Check budget status for current month."""
    statuses = get_budget_status(req.uid)

    if not statuses:
        return {"result": "No budgets set. Use set_budget to create one."}

    lines = ["Budget status this month:"]
    for b in statuses:
        icon = "🔴" if b["status"] == "over_budget" else ("🟡" if b["status"] == "warning" else "🟢")
        lines.append(
            f"  {icon} {b['category']}: {b['currency']} {b['spent']:.2f} / {b['monthly_limit']:.2f} "
            f"({b['percentage_used']:.0f}%) — {b['remaining']:.2f} remaining"
        )

    return {"result": "\n".join(lines)}


class GetRecentExpensesRequest(BaseModel):
    uid: str
    app_id: str = ""
    tool_name: str = "get_recent_expenses"
    days: int = 7


@app.post("/tools/get_recent_expenses")
def tool_get_recent_expenses(req: GetRecentExpensesRequest):
    """Chat tool: List recent expenses."""
    expenses = get_expenses(req.uid, days=req.days)

    if not expenses:
        return {"result": f"No expenses in the last {req.days} days."}

    lines = [f"Recent expenses (last {req.days} days):"]
    for exp in expenses[:15]:  # Limit to 15 most recent
        label = CATEGORY_LABELS.get(exp.category, exp.category.value)
        date_str = exp.created_at.strftime("%b %d")
        lines.append(f"  {date_str} — {exp.currency} {exp.amount:.2f} — {label}: {exp.description}")

    total = sum(e.amount for e in expenses)
    lines.append(f"\nTotal: {expenses[0].currency} {total:.2f}")
    return {"result": "\n".join(lines)}


class DeleteExpenseRequest(BaseModel):
    uid: str
    app_id: str = ""
    tool_name: str = "delete_expense"
    expense_id: str


@app.post("/tools/delete_expense")
def tool_delete_expense(req: DeleteExpenseRequest):
    """Chat tool: Delete an expense by ID."""
    if delete_expense(req.uid, req.expense_id):
        return {"result": f"Expense {req.expense_id} deleted."}
    return {"error": f"Expense {req.expense_id} not found."}


# ── 3. Chat Tools Manifest ─────────────────────────────────────────


@app.get("/tools/manifest")
def tools_manifest():
    """Serve the chat tools manifest for Omi app registration."""
    categories_desc = ", ".join(f"{e.value}" for e in ExpenseCategory if e != ExpenseCategory.income)
    return {
        "tools": [
            {
                "name": "add_expense",
                "description": "Add a new expense. Use when the user says things like 'add expense', 'I spent', 'log purchase', 'track expense'.",
                "endpoint": "/tools/add_expense",
                "method": "POST",
                "parameters": {
                    "properties": {
                        "amount": {"type": "number", "description": "The expense amount"},
                        "category": {"type": "string", "description": f"Category: {categories_desc}"},
                        "description": {"type": "string", "description": "What was purchased"},
                        "currency": {"type": "string", "description": "Currency code (default USD)"},
                    },
                    "required": ["amount"],
                },
            },
            {
                "name": "get_spending_summary",
                "description": "Get spending breakdown by category. Use when user asks about spending, how much they spent, spending summary.",
                "endpoint": "/tools/get_spending_summary",
                "method": "POST",
                "parameters": {
                    "properties": {
                        "days": {"type": "integer", "description": "Number of days to look back (default 30)"},
                    },
                    "required": [],
                },
            },
            {
                "name": "set_budget",
                "description": "Set a monthly budget limit for a spending category. Use when user wants to set, create, or update a budget.",
                "endpoint": "/tools/set_budget",
                "method": "POST",
                "parameters": {
                    "properties": {
                        "category": {"type": "string", "description": f"Category: {categories_desc}"},
                        "monthly_limit": {"type": "number", "description": "Monthly spending limit"},
                        "currency": {"type": "string", "description": "Currency code (default USD)"},
                    },
                    "required": ["category", "monthly_limit"],
                },
            },
            {
                "name": "get_budget_status",
                "description": "Check budget status for all categories. Use when user asks about budget, remaining budget, or budget progress.",
                "endpoint": "/tools/get_budget_status",
                "method": "POST",
                "parameters": {
                    "properties": {},
                    "required": [],
                },
            },
            {
                "name": "get_recent_expenses",
                "description": "List recent individual expenses. Use when user asks to see expenses, recent purchases, or transaction history.",
                "endpoint": "/tools/get_recent_expenses",
                "method": "POST",
                "parameters": {
                    "properties": {
                        "days": {"type": "integer", "description": "Number of days to look back (default 7)"},
                    },
                    "required": [],
                },
            },
            {
                "name": "delete_expense",
                "description": "Delete an expense by its ID. Use when user wants to remove or undo an expense entry.",
                "endpoint": "/tools/delete_expense",
                "method": "POST",
                "parameters": {
                    "properties": {
                        "expense_id": {"type": "string", "description": "The ID of the expense to delete"},
                    },
                    "required": ["expense_id"],
                },
            },
        ]
    }


# ── 4. Setup Status ────────────────────────────────────────────────


@app.get("/webhook/setup-status")
def setup_status():
    return {"is_setup_completed": True}


# ── 5. Health Check ────────────────────────────────────────────────


@app.get("/")
def root():
    return {
        "app": "Omi Expense Tracker",
        "version": "1.0.0",
        "endpoints": {
            "webhook": "POST /webhook?uid=USER_ID",
            "tools_manifest": "GET /tools/manifest",
            "add_expense": "POST /tools/add_expense",
            "spending_summary": "POST /tools/get_spending_summary",
            "set_budget": "POST /tools/set_budget",
            "budget_status": "POST /tools/get_budget_status",
            "recent_expenses": "POST /tools/get_recent_expenses",
            "delete_expense": "POST /tools/delete_expense",
        },
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8000)
