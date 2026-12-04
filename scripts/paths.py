"""Where the data files live: public/ in the repo, or BUILDWEEK_DATA_DIR when a pipeline run sets it."""
import os
import pathlib

DATA = pathlib.Path(os.environ.get("BUILDWEEK_DATA_DIR") or pathlib.Path(__file__).resolve().parent.parent / "public")
