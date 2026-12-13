"""composite pk on board_elements

Revision ID: d3e91b12ed59
Revises: ef2138d3ce41
Create Date: 2026-12-13 08:15:21.548433

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd3e91b12ed59'
down_revision: Union[str, Sequence[str], None] = 'ef2138d3ce41'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.drop_constraint("board_elements_pkey", "board_elements", type_="primary")
    op.create_primary_key("board_elements_pkey", "board_elements", ["board_id", "id"])


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint("board_elements_pkey", "board_elements", type_="primary")
    op.create_primary_key("board_elements_pkey", "board_elements", ["id"])
