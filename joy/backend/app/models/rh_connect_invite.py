from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import DateTime, String, func
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class RHConnectInvite(Base):
    """Joy's own hello to a patient a clinic just added (RH convex/joyAutoInvite.ts).

    RH sends ``patient.connect_invite`` with the patient's number and a one-time connect code that
    only works from that number. When that number replies YES, Joy connects them with the code, so
    nobody has to type it; NO tells the clinic the number may be wrong (app/conversation/invites.py).
    """

    __tablename__ = "rh_connect_invites"

    id: Mapped[UUID] = mapped_column(PG_UUID(as_uuid=True), primary_key=True, default=uuid4)
    phone_e164: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    rh_patient_id: Mapped[str] = mapped_column(String(128), nullable=False)
    code: Mapped[str] = mapped_column(String(16), nullable=False)
    first_name: Mapped[str | None] = mapped_column(String(60), nullable=True)
    sender_name: Mapped[str] = mapped_column(String(120), nullable=False)
    # "sent" | "asked" (Joy asked "Is that you?") | "connected" | "declined" | "closed"
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="sent")
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    answered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
