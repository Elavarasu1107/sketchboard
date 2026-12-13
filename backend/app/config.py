from pathlib import Path

from dynaconf import Dynaconf

BASE_DIR = Path(__file__).resolve().parent.parent

settings = Dynaconf(
    root_path=str(BASE_DIR),
    envvar_prefix="SKETCHBOARD",
    settings_files=["settings.toml", ".secrets.toml"],
    environments=True,
    load_dotenv=False,
)
