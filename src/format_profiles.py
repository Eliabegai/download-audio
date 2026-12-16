from __future__ import annotations

from dataclasses import dataclass


MP3_BITRATE_KBPS = 192
WAV_SAMPLE_RATE_HZ = 44_100
WAV_CHANNELS = 2
WAV_BITS_PER_SAMPLE = 16


@dataclass(frozen=True)
class FormatProfile:
    profile_id: str
    output_group: str
    yt_dlp_format: str
    requires_ffmpeg: bool
    merge_output_format: str | None = None
    postprocessor: dict | None = None
    postprocessor_args: dict | None = None


FORMAT_PROFILES: dict[str, FormatProfile] = {
    "audio_mp3": FormatProfile(
        profile_id="audio_mp3",
        output_group="audios",
        yt_dlp_format="bestaudio/best",
        requires_ffmpeg=True,
        postprocessor={
            "key": "FFmpegExtractAudio",
            "preferredcodec": "mp3",
            "preferredquality": str(MP3_BITRATE_KBPS),
        },
    ),
    "audio_wav": FormatProfile(
        profile_id="audio_wav",
        output_group="audios",
        yt_dlp_format="bestaudio/best",
        requires_ffmpeg=True,
        postprocessor={
            "key": "FFmpegExtractAudio",
            "preferredcodec": "wav",
        },
        postprocessor_args={
            "ExtractAudio": ["-ar", str(WAV_SAMPLE_RATE_HZ), "-ac", str(WAV_CHANNELS)],
        },
    ),
    "audio_m4a": FormatProfile(
        profile_id="audio_m4a",
        output_group="audios",
        yt_dlp_format="bestaudio[ext=m4a]/bestaudio/best",
        requires_ffmpeg=False,
    ),
    "video_mp4": FormatProfile(
        profile_id="video_mp4",
        output_group="video",
        yt_dlp_format="bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b",
        requires_ffmpeg=True,
        merge_output_format="mp4",
    ),
    "video_webm": FormatProfile(
        profile_id="video_webm",
        output_group="video",
        yt_dlp_format="bestvideo[ext=webm]+bestaudio[ext=webm]/bv*+ba/b",
        requires_ffmpeg=False,
        merge_output_format="webm",
    ),
}


def get_profile(profile_id: str) -> FormatProfile:
    if profile_id not in FORMAT_PROFILES:
        available = ", ".join(sorted(FORMAT_PROFILES.keys()))
        raise ValueError(
            f"Formato '{profile_id}' não suportado. Formatos disponíveis: {available}"
        )

    return FORMAT_PROFILES[profile_id]
