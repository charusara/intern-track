from pydantic import BaseModel, Field


class GoogleLoginRequest(BaseModel):
    token: str = Field(..., min_length=1, description="Google ID token from Google Sign-In")


class DevLoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    name: str | None = None


class UserOut(BaseModel):
    id: int
    email: str
    name: str
    role: str
    department_id: int | None = None
    team_id: int | None = None
    is_active: bool

    model_config = {"from_attributes": True}


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut
