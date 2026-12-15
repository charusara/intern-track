from datetime import datetime

from pydantic import BaseModel, Field


class AssistantAskRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=2000)


class AssistantAnswerResponse(BaseModel):
    mode: str
    question: str
    answer: str
    tools_used: list[str]
    generated_at: datetime


class AssistantLogResponse(BaseModel):
    id: int
    user_id: int
    mode: str
    question: str
    answer: str
    tools_used: list[str]
    created_at: datetime
