"""add feedback author index

Revision ID: a90233069ba0
Revises: b84f35a842d1
Create Date: 2026-11-29 18:54:58.076970

"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a90233069ba0"
down_revision: str | Sequence[str] | None = "b84f35a842d1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    # Без індексу видалення користувача сканує всю таблицю для ON DELETE SET NULL
    op.create_index(op.f("ix_feedbacks_author_id"), "feedbacks", ["author_id"], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(op.f("ix_feedbacks_author_id"), table_name="feedbacks")
