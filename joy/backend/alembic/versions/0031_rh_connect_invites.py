"""Joy's own invites to a clinic's new patients (app/models/rh_connect_invite.py).

Revision ID: 0031_rh_connect_invites
Revises: 0030_patient_memory
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql


revision = "0031_rh_connect_invites"
down_revision = "0030_patient_memory"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "rh_connect_invites",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("phone_e164", sa.String(length=32), nullable=False),
        sa.Column("rh_patient_id", sa.String(length=128), nullable=False),
        sa.Column("code", sa.String(length=16), nullable=False),
        sa.Column("first_name", sa.String(length=60), nullable=True),
        sa.Column("sender_name", sa.String(length=120), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="sent"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_rh_connect_invites_phone_e164", "rh_connect_invites", ["phone_e164"])


def downgrade() -> None:
    op.drop_index("ix_rh_connect_invites_phone_e164", table_name="rh_connect_invites")
    op.drop_table("rh_connect_invites")
