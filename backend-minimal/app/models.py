from sqlalchemy import Column, String, Integer, Boolean, JSON, DateTime
from sqlalchemy.sql import func
from .database import Base
from sqlalchemy.dialects.postgresql import UUID
import uuid

class User(Base):
    __tablename__='users'
    id=Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    google_sub=Column(String, unique=True)
    email=Column(String)
    name=Column(String)
    created_at=Column(DateTime(timezone=True), server_default=func.now())

class SessionRecord(Base):
    __tablename__='session_records'
    id=Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id=Column(UUID(as_uuid=True))
    start_ts=Column(String)
    end_ts=Column(String)
    duration_sec=Column(Integer)
    camera_used=Column(Boolean)
    final_score=Column(Integer)
    components=Column(JSON)
    events=Column(JSON)
    created_at=Column(DateTime(timezone=True), server_default=func.now())
