from __future__ import annotations

import sys
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import tauri_bridge


DIRECT_URL = "https://www.youtube.com/watch?v=example123"


class FakeYoutubeDL:
    info = {}
    calls = []
    extract_urls = []

    def __init__(self, opts):
        self.opts = opts
        self.__class__.calls.append(opts)

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def extract_info(self, url, download=False):
        self.__class__.extract_urls.append(url)
        return self.__class__.info


def fake_yt_dlp(info):
    FakeYoutubeDL.info = info
    FakeYoutubeDL.calls = []
    FakeYoutubeDL.extract_urls = []
    return types.SimpleNamespace(YoutubeDL=FakeYoutubeDL)


def fake_downloader():
    return types.SimpleNamespace(
        downloadAudio=Mock(),
        downloadVideo=Mock(),
        downloadPlaylist=Mock(),
        downloadSelectedFormat=Mock(),
    )


MEDIA_INFO = {
    "id": "example123",
    "webpage_url": DIRECT_URL,
    "title": "Example track",
    "thumbnail": "https://img.example/cover.jpg",
    "channel": "Example channel",
    "duration": 241,
    "formats": [
        {
            "format_id": "251",
            "ext": "webm",
            "acodec": "opus",
            "vcodec": "none",
            "abr": 160,
            "filesize": 5_000_000,
        },
        {
            "format_id": "140",
            "ext": "m4a",
            "acodec": "mp4a.40.2",
            "vcodec": "none",
            "abr": 128,
            "filesize_approx": 4_000_000,
        },
        {
            "format_id": "18",
            "ext": "mp4",
            "acodec": "mp4a.40.2",
            "vcodec": "avc1.42001E",
            "height": 360,
            "width": 640,
            "fps": 30,
            "filesize": 10_000_000,
        },
        {
            "format_id": "137",
            "ext": "mp4",
            "acodec": "none",
            "vcodec": "avc1.640028",
            "height": 1080,
            "width": 1920,
            "fps": 30,
            "filesize_approx": 30_000_000,
        },
    ],
}


class TauriBridgeTests(unittest.TestCase):
    def test_inspect_normalizes_metadata_and_trusted_options(self):
        with patch.dict(sys.modules, {"yt_dlp": fake_yt_dlp(MEDIA_INFO)}):
            media = tauri_bridge.cmd_inspect({"url": DIRECT_URL})

        self.assertEqual(media["url"], DIRECT_URL)
        self.assertEqual(media["title"], "Example track")
        self.assertEqual(media["channel"], "Example channel")
        self.assertEqual(media["duration"], 241)
        self.assertEqual(media["kind"], "video")
        self.assertEqual(
            [option["id"] for option in media["audioOptions"]],
            ["audio:251", "audio:140", "audio:mp3", "audio:wav"],
        )
        self.assertEqual([option["id"] for option in media["videoOptions"]], ["video:137", "video:18"])
        self.assertTrue(media["videoOptions"][0]["requiresMerge"])
        self.assertEqual(media["videoOptions"][0]["filesizeEstimate"], 34_000_000)
        self.assertNotIn("selector", media["videoOptions"][0])

    def test_search_includes_channel_and_duration(self):
        search_info = {
            "entries": [{
                "id": "result123",
                "title": "Search result",
                "thumbnail": "https://img.example/result.jpg",
                "channel": "Search channel",
                "duration": 183,
            }]
        }
        with patch.dict(sys.modules, {"yt_dlp": fake_yt_dlp(search_info)}):
            results = tauri_bridge.cmd_search({"query": "Orbit", "limit": 5})

        self.assertEqual(results, [{
            "title": "Search result",
            "url": "https://www.youtube.com/watch?v=result123",
            "thumbnail": "https://img.example/result.jpg",
            "channel": "Search channel",
            "duration": 183,
        }])

    def test_search_requests_and_returns_up_to_six_results(self):
        search_info = {
            "entries": [{
                "id": f"result{index}",
                "title": f"Search result {index}",
            } for index in range(1, 7)]
        }
        with patch.dict(sys.modules, {"yt_dlp": fake_yt_dlp(search_info)}):
            results = tauri_bridge.cmd_search({"query": "Orbit", "limit": 6})

        self.assertEqual(FakeYoutubeDL.extract_urls, ["ytsearch6:Orbit"])
        self.assertEqual([result["title"] for result in results], [
            "Search result 1",
            "Search result 2",
            "Search result 3",
            "Search result 4",
            "Search result 5",
            "Search result 6",
        ])

    def test_selected_video_uses_a_compatible_merge_selector_and_container(self):
        downloads = fake_downloader()
        with patch.dict(
            sys.modules,
            {"yt_dlp": fake_yt_dlp(MEDIA_INFO), "functions_download": downloads},
        ), patch.object(tauri_bridge, "_emit_progress"):
            tauri_bridge.cmd_download(
                {"input": DIRECT_URL, "mode": "video", "formatId": "video:137"}
            )

        self.assertEqual(downloads.downloadSelectedFormat.call_args.args[3], "137+140")
        self.assertTrue(downloads.downloadSelectedFormat.call_args.kwargs["requires_merge"])
        self.assertEqual(downloads.downloadSelectedFormat.call_args.kwargs["merge_output_format"], "mp4")

    def test_selected_format_kind_must_match_download_mode(self):
        downloads = fake_downloader()
        with patch.dict(
            sys.modules,
            {"yt_dlp": fake_yt_dlp(MEDIA_INFO), "functions_download": downloads},
        ), patch.object(tauri_bridge, "_emit_progress") as emit_progress:
            with self.assertRaisesRegex(ValueError, "não corresponde"):
                tauri_bridge.cmd_download(
                    {"input": DIRECT_URL, "mode": "audio", "formatId": "video:137"}
                )
        emit_progress.assert_not_called()
        downloads.downloadSelectedFormat.assert_not_called()

    def test_selected_format_must_exist_in_fresh_inspection(self):
        downloads = fake_downloader()
        with patch.dict(
            sys.modules,
            {"yt_dlp": fake_yt_dlp(MEDIA_INFO), "functions_download": downloads},
        ), patch.object(tauri_bridge, "_emit_progress"):
            with self.assertRaisesRegex(ValueError, "formatId inválido"):
                tauri_bridge.cmd_download(
                    {
                        "input": DIRECT_URL,
                        "mode": "video",
                        "formatId": "video:999",
                    }
                )
        downloads.downloadSelectedFormat.assert_not_called()

    def test_missing_selected_format_is_rejected_before_download(self):
        with self.assertRaisesRegex(ValueError, "profileId vazio"):
            tauri_bridge.cmd_download({"input": DIRECT_URL, "mode": "audio"})

    def test_legacy_profile_download_stays_available(self):
        downloads = fake_downloader()
        with patch.dict(
            sys.modules,
            {"yt_dlp": fake_yt_dlp(MEDIA_INFO), "functions_download": downloads},
        ), patch.object(tauri_bridge, "_emit_progress"):
            tauri_bridge.cmd_download(
                {"input": DIRECT_URL, "mode": "audio", "profileId": "audio_mp3"}
            )

        downloads.downloadAudio.assert_called_once()
        self.assertEqual(downloads.downloadAudio.call_args.args[3], "audio_mp3")

    def test_inspection_includes_validated_mp3_and_wav_conversions(self):
        with patch.dict(sys.modules, {"yt_dlp": fake_yt_dlp(MEDIA_INFO)}):
            media = tauri_bridge.cmd_inspect({"url": DIRECT_URL})

        options = {option["id"]: option for option in media["audioOptions"]}
        self.assertEqual(options["audio:mp3"]["container"], "mp3")
        self.assertEqual(options["audio:mp3"]["conversion"], "mp3")
        self.assertEqual(options["audio:mp3"]["bitrate"], 192)
        self.assertEqual(options["audio:mp3"]["filesizeEstimate"], 5_784_000)
        self.assertEqual(options["audio:wav"]["container"], "wav")
        self.assertEqual(options["audio:wav"]["conversion"], "wav")
        self.assertEqual(options["audio:wav"]["filesizeEstimate"], 42_512_400)

    def test_selected_mp3_conversion_uses_the_validated_profile(self):
        downloads = fake_downloader()
        with patch.dict(
            sys.modules,
            {"yt_dlp": fake_yt_dlp(MEDIA_INFO), "functions_download": downloads},
        ), patch.object(tauri_bridge, "_emit_progress"):
            tauri_bridge.cmd_download(
                {"input": DIRECT_URL, "mode": "audio", "formatId": "audio:mp3"}
            )

        downloads.downloadAudio.assert_called_once()
        self.assertEqual(downloads.downloadAudio.call_args.args[3], "audio_mp3")

    def test_title_input_is_rejected_for_downloads(self):
        with self.assertRaisesRegex(ValueError, "URL"):
            tauri_bridge.cmd_download(
                {"input": "a song title", "mode": "audio", "profileId": "audio_mp3"}
            )

    def test_playlist_requires_a_url(self):
        with self.assertRaisesRegex(ValueError, "playlist, informe a URL"):
            tauri_bridge.cmd_download(
                {"input": "a playlist title", "mode": "playlist", "profileId": "audio_mp3"}
            )


if __name__ == "__main__":
    unittest.main()
