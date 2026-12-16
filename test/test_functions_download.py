from __future__ import annotations
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import functions_download


class SelectedFormatDownloadTests(unittest.TestCase):
    def test_selected_merge_checks_ffmpeg_and_forces_advertised_container(self):
        with tempfile.TemporaryDirectory() as output_path, patch.object(
            functions_download, "ensure_ffmpeg_for_profile"
        ) as ensure_ffmpeg, patch.object(
            functions_download, "_download_selected_format"
        ) as download:
            functions_download.downloadSelectedFormat(
                "https://www.youtube.com/watch?v=example123",
                output_path,
                None,
                "137+140",
                "video",
                requires_merge=True,
                merge_output_format="mp4",
            )

        ensure_ffmpeg.assert_called_once_with("selected format", True)
        self.assertEqual(download.call_args.args[1]["merge_output_format"], "mp4")


if __name__ == "__main__":
    unittest.main()
