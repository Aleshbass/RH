"""Joy Wellbeing: a patient's own opt-out from the health tips (app/conversation/wellbeing.py).

Audit rows reuse the existing kinds (triage for the chat, identity for the erasure), so the
audit_logs kind check constraint is unchanged.

Revision ID: 0032_wellbeing
Revises: 0031_rh_connect_invites
"""

import sqlalchemy as sa
from alembic import op


revision = "0032_wellbeing"
down_revision = "0031_rh_connect_invites"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("patients", sa.Column("wellbeing_opted_out_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("patients", "wellbeing_opted_out_at")
