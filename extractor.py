import json
import logging
import os

from openai import OpenAI

from models import ExtractionResult, ExtractedExpense

logger = logging.getLogger(__name__)

client = OpenAI(api_key=os.environ.get("OPENAI_API_KEY", ""))

EXTRACTION_PROMPT = """You are a financial data extraction assistant. Analyze the following conversation transcript and extract any expenses or purchases mentioned.

For each expense found, extract:
- amount: The dollar amount (number only)
- currency: The currency code (default "USD")
- category: One of: food_dining, groceries, transportation, shopping, entertainment, bills_utilities, health, education, travel, subscriptions, housing, personal_care, gifts_donations, income, other
- description: A short description of what was purchased/paid for

Only extract CLEAR, EXPLICIT mentions of spending money. Do NOT guess or infer expenses that aren't mentioned.
Examples of what to extract:
- "I spent $50 on groceries" → amount=50, category=groceries
- "Dinner cost us $120" → amount=120, category=food_dining
- "Paid the electric bill, $85" → amount=85, category=bills_utilities
- "Got a new jacket for $200" → amount=200, category=shopping
- "Uber was $15" → amount=15, category=transportation

If NO expenses are mentioned, return an empty list.

Respond with valid JSON only:
{"expenses": [{"amount": 0, "currency": "USD", "category": "other", "description": ""}]}

Transcript:
"""


def extract_expenses_from_transcript(transcript: str) -> list[ExtractedExpense]:
    """Use OpenAI to extract expense mentions from a conversation transcript."""
    if not transcript or len(transcript.strip()) < 10:
        return []

    try:
        response = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=[
                {
                    "role": "system",
                    "content": "You extract financial transactions from conversations. Respond with JSON only.",
                },
                {"role": "user", "content": EXTRACTION_PROMPT + transcript},
            ],
            temperature=0,
            max_tokens=1000,
            response_format={"type": "json_object"},
        )

        content = response.choices[0].message.content.strip()
        parsed = json.loads(content)
        result = ExtractionResult(**parsed)
        logger.info(f"Extracted {len(result.expenses)} expenses from transcript")
        return result.expenses

    except Exception as e:
        logger.error(f"Error extracting expenses: {e}")
        return []
