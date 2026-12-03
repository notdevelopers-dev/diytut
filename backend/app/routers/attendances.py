from typing import Annotated

from fastapi import APIRouter, Path, status

from app.auth import CurrentUserId
from app.db import DbSessionDep
from app.schemas.feedbacks import FeedbackCreate, FeedbackRead
from app.schemas.users import MAX_BIGINT
from app.services import feedbacks as service

router = APIRouter()


@router.post("/{attendance_id}/feedback", status_code=status.HTTP_201_CREATED)
async def create_feedback(
    attendance_id: Annotated[int, Path(gt=0, le=MAX_BIGINT)],
    data: FeedbackCreate,
    db_session: DbSessionDep,
    user_id: CurrentUserId,
) -> FeedbackRead:
    feedback = await service.create_feedback(db_session, user_id, attendance_id, data)
    return FeedbackRead.model_validate(feedback)
