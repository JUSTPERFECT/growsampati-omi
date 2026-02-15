from datetime import datetime
from enum import Enum
from typing import List, Optional, Dict, Any

from pydantic import BaseModel, Field

# ── Expense Categories ──────────────────────────────────────────────


class ExpenseCategory(str, Enum):
    food_dining = "food_dining"
    groceries = "groceries"
    transportation = "transportation"
    shopping = "shopping"
    entertainment = "entertainment"
    bills_utilities = "bills_utilities"
    health = "health"
    education = "education"
    travel = "travel"
    subscriptions = "subscriptions"
    housing = "housing"
    personal_care = "personal_care"
    gifts_donations = "gifts_donations"
    income = "income"
    other = "other"


CATEGORY_LABELS = {
    ExpenseCategory.food_dining: "Food & Dining",
    ExpenseCategory.groceries: "Groceries",
    ExpenseCategory.transportation: "Transportation",
    ExpenseCategory.shopping: "Shopping",
    ExpenseCategory.entertainment: "Entertainment",
    ExpenseCategory.bills_utilities: "Bills & Utilities",
    ExpenseCategory.health: "Health",
    ExpenseCategory.education: "Education",
    ExpenseCategory.travel: "Travel",
    ExpenseCategory.subscriptions: "Subscriptions",
    ExpenseCategory.housing: "Housing",
    ExpenseCategory.personal_care: "Personal Care",
    ExpenseCategory.gifts_donations: "Gifts & Donations",
    ExpenseCategory.income: "Income",
    ExpenseCategory.other: "Other",
}


# ── Expense ─────────────────────────────────────────────────────────


class Expense(BaseModel):
    id: Optional[str] = None
    uid: str
    amount: float
    currency: str = "USD"
    category: ExpenseCategory = ExpenseCategory.other
    description: str = ""
    source: str = "conversation"  # "conversation" or "manual"
    conversation_id: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "uid": self.uid,
            "amount": self.amount,
            "currency": self.currency,
            "category": self.category.value,
            "description": self.description,
            "source": self.source,
            "conversation_id": self.conversation_id,
            "created_at": self.created_at.isoformat(),
        }

    @classmethod
    def from_dict(cls, data: dict) -> "Expense":
        if "category" in data and isinstance(data["category"], str):
            data["category"] = ExpenseCategory(data["category"])
        if "created_at" in data and isinstance(data["created_at"], str):
            data["created_at"] = datetime.fromisoformat(data["created_at"])
        return cls(**data)


# ── Budget ──────────────────────────────────────────────────────────


class Budget(BaseModel):
    id: Optional[str] = None
    uid: str
    category: ExpenseCategory
    monthly_limit: float
    currency: str = "USD"
    created_at: datetime = Field(default_factory=datetime.utcnow)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "uid": self.uid,
            "category": self.category.value,
            "monthly_limit": self.monthly_limit,
            "currency": self.currency,
            "created_at": self.created_at.isoformat(),
        }

    @classmethod
    def from_dict(cls, data: dict) -> "Budget":
        if "category" in data and isinstance(data["category"], str):
            data["category"] = ExpenseCategory(data["category"])
        if "created_at" in data and isinstance(data["created_at"], str):
            data["created_at"] = datetime.fromisoformat(data["created_at"])
        return cls(**data)


# ── Omi Webhook Models ─────────────────────────────────────────────


class TranscriptSegment(BaseModel):
    text: str
    speaker: Optional[str] = "SPEAKER_00"
    speaker_id: Optional[int] = None
    is_user: bool
    start: float
    end: float


class Structured(BaseModel):
    title: str
    overview: str
    emoji: str = ""
    category: str = "other"


class ActionItem(BaseModel):
    description: str


class Conversation(BaseModel):
    id: Optional[str] = None
    created_at: datetime
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None
    transcript_segments: List[TranscriptSegment] = []
    structured: Structured
    discarded: bool = False

    def get_transcript(self) -> str:
        transcript = ""
        for seg in self.transcript_segments:
            speaker = "User" if seg.is_user else f"Speaker {seg.speaker_id or 0}"
            transcript += f"{speaker}: {seg.text.strip()}\n\n"
        return transcript.strip()


class EndpointResponse(BaseModel):
    message: str = Field(default="", description="Notification message to send to the user.")


# ── LLM Extraction Models ──────────────────────────────────────────


class ExtractedExpense(BaseModel):
    amount: float
    currency: str = "USD"
    category: str = "other"
    description: str


class ExtractionResult(BaseModel):
    expenses: List[ExtractedExpense] = []
