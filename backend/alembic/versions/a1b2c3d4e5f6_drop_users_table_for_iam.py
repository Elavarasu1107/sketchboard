"""Drop local users table and FKs for centralized IAM migration.

Revision ID: a1b2c3d4e5f6
Revises: d3e91b12ed59
Create Date: 2026-12-20 14:35:00.000000
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "a1b2c3d4e5f6"
down_revision: str | None = "d3e91b12ed59"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _drop_user_fks(table_name: str, column_name: str) -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    for fk in inspector.get_foreign_keys(table_name):
        if fk.get("referred_table") == "users" and column_name in fk.get("constrained_columns", []):
            fk_name = fk.get("name")
            if fk_name:
                op.drop_constraint(fk_name, table_name, type_="foreignkey")


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        _drop_user_fks("boards", "owner_id")
        _drop_user_fks("board_collaborators", "user_id")
        _drop_user_fks("board_elements", "updated_by")
        op.create_index("ix_boards_owner_id", "boards", ["owner_id"], unique=False)
        op.create_index("ix_board_collaborators_user_id", "board_collaborators", ["user_id"], unique=False)
        op.drop_table("users")
    else:
        with op.batch_alter_table("boards") as batch_op:
            batch_op.create_index("ix_boards_owner_id", ["owner_id"], unique=False)
        with op.batch_alter_table("board_collaborators") as batch_op:
            batch_op.create_index("ix_board_collaborators_user_id", ["user_id"], unique=False)
        op.drop_table("users")


def downgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
        sa.Column("username", sa.String(length=50), nullable=False, unique=True),
        sa.Column("email", sa.String(length=255), nullable=False, unique=True),
        sa.Column("hashed_password", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.drop_index("ix_board_collaborators_user_id", table_name="board_collaborators")
    op.drop_index("ix_boards_owner_id", table_name="boards")
