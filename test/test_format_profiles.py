from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from format_profiles import get_profile


class FormatProfileTests(unittest.TestCase):
    def test_wav_profile_uses_uncompressed_pcm_conversion(self):
        profile = get_profile("audio_wav")

        self.assertEqual(profile.output_group, "audios")
        self.assertTrue(profile.requires_ffmpeg)
        self.assertEqual(profile.postprocessor["key"], "FFmpegExtractAudio")
        self.assertEqual(profile.postprocessor["preferredcodec"], "wav")
        self.assertNotIn("preferredquality", profile.postprocessor)
        self.assertEqual(
            profile.postprocessor_args,
            {"ExtractAudio": ["-ar", "44100", "-ac", "2"]},
        )


if __name__ == "__main__":
    unittest.main()
