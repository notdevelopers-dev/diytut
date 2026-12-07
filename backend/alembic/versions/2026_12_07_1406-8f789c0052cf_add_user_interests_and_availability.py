"""add user interests and availability

Revision ID: 8f789c0052cf
Revises: bb122929cdae
Create Date: 2026-12-07 14:06:34.114394

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "8f789c0052cf"
down_revision: str | Sequence[str] | None = "bb122929cdae"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Значення на момент міграції: інтереси — ті самі сфери, що й у проєктів
# (ck_projects_categories_known); нова сфера оновлює обидва обмеження
INTERESTS = (
    "ecology",
    "education",
    "children",
    "idp",
    "military",
    "veterans",
    "medicine",
    "mental_health",
    "disability",
    "animals",
    "elderly",
    "social",
    "humanitarian",
    "fundraising",
    "legal",
    "culture",
    "sports",
    "tech",
    "media",
    "rebuild",
    "other",
)
AVAILABILITY = ("weekday_daytime", "weekday_evenings", "weekends")
MAX_INTERESTS = 5
KNOWN_INTERESTS_SQL = ", ".join(f"'{value}'" for value in INTERESTS)
KNOWN_AVAILABILITY_SQL = ", ".join(f"'{value}'" for value in AVAILABILITY)


def upgrade() -> None:
    """Upgrade schema."""
    # Необов'язкові поля анкети (R-03): наявні користувачі отримують порожні масиви
    op.add_column(
        "users",
        sa.Column(
            "interests", postgresql.ARRAY(sa.Text()), server_default=sa.text("'{}'"), nullable=False
        ),
    )
    op.add_column(
        "users",
        sa.Column(
            "availability",
            postgresql.ARRAY(sa.Text()),
            server_default=sa.text("'{}'"),
            nullable=False,
        ),
    )
    op.create_check_constraint(
        op.f("ck_users_interests_count"), "users", f"cardinality(interests) <= {MAX_INTERESTS}"
    )
    op.create_check_constraint(
        op.f("ck_users_interests_known"),
        "users",
        f"interests <@ ARRAY[{KNOWN_INTERESTS_SQL}]::text[]",
    )
    op.create_check_constraint(
        op.f("ck_users_availability_known"),
        "users",
        f"availability <@ ARRAY[{KNOWN_AVAILABILITY_SQL}]::text[]",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(op.f("ck_users_availability_known"), "users", type_="check")
    op.drop_constraint(op.f("ck_users_interests_known"), "users", type_="check")
    op.drop_constraint(op.f("ck_users_interests_count"), "users", type_="check")
    op.drop_column("users", "availability")
    op.drop_column("users", "interests")
