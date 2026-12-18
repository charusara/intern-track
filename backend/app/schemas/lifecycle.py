from datetime import datetime

from pydantic import BaseModel


class NotificationResponse(BaseModel):
    id: int
    user_id: int | None
    category: str
    title: str
    message: str
    is_read: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class AuditLogResponse(BaseModel):
    id: int
    actor_id: int | None
    actor_email: str
    entity_type: str
    entity_id: str
    action: str
    details: str
    created_at: datetime

    model_config = {"from_attributes": True}


class DataQualityIssueResponse(BaseModel):
    severity: str
    category: str
    intern_id: int
    intern_name: str
    message: str
