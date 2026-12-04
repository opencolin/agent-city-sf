"""Where the data files live: BUILDWEEK_DATA_DIR when a pipeline run sets it, else the committed copies."""
import os
import pathlib

DATA = pathlib.Path(os.environ.get("BUILDWEEK_DATA_DIR") or pathlib.Path(__file__).resolve().parent.parent / "public" / "fallback")
