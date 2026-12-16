"""
CLI bridge called by Tauri desktop app.

Stdin: JSON body per invocation.
Stdout:
  - preview | search: single JSON object line (only JSON on stdout)
  - download: lines prefixed with TAURI_PROGRESS:{json}; stderr has errors
"""

from __future__ import annotations

import json
import os
import sys
from urllib.parse import urlparse

# O Python embutido usa python._pth e não coloca a pasta do script no sys.path.
_SRC_DIR = os.path.dirname(os.path.abspath(__file__))
if _SRC_DIR not in sys.path:
    sys.path.insert(0, _SRC_DIR)

from bridge_hooks import emit_progress
from format_profiles import (
    MP3_BITRATE_KBPS,
    WAV_BITS_PER_SAMPLE,
    WAV_CHANNELS,
    WAV_SAMPLE_RATE_HZ,
)
from js_runtime_utils import youtube_compat_opts


def _repo_src_dir() -> str:
    return _SRC_DIR


def _ensure_import_path() -> None:
    if _SRC_DIR not in sys.path:
        sys.path.insert(0, _SRC_DIR)


def _looks_like_youtube_url(text: str) -> bool:
    t = text.lower()
    return "youtube.com" in t or "youtu.be" in t


def _is_direct_url(text: str) -> bool:
    parsed = urlparse(text.strip())
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def _is_direct_youtube_url(text: str) -> bool:
    parsed = urlparse(text.strip())
    host = (parsed.hostname or "").lower()
    return (
        parsed.scheme in ("http", "https")
        and (host == "youtu.be" or host == "youtube.com" or host.endswith(".youtube.com"))
    )


def _watch_url(info: dict | None) -> str | None:
    if not info:
        return None
    for key in ("webpage_url", "url", "original_url"):
        value = info.get(key) or ""
        if isinstance(value, str) and value.startswith("http"):
            return value
    video_id = info.get("id")
    if video_id and not str(video_id).startswith("http"):
        return f"https://www.youtube.com/watch?v={video_id}"
    return None


def _resolve_to_video_url(raw: str, cookies: str | None) -> str:
    """Nome de música vira a URL do primeiro resultado, como no preview."""
    if _is_direct_url(raw):
        return raw

    import yt_dlp  # noqa: PLC0415

    opts: dict = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "ignoreerrors": True,
    }
    opts.update(youtube_compat_opts(cookies))
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(f"ytsearch1:{raw}", download=False)
    entries = (info or {}).get("entries") or []
    if entries:
        info = entries[0]
    url = _watch_url(info)
    if not url:
        raise RuntimeError(f"Nenhum vídeo encontrado para: {raw}")
    return url


def _cookies_path(data: dict) -> str | None:
    p = data.get("cookiesPath") or data.get("cookies_path")
    if not p:
        return None
    return str(p) if os.path.isfile(str(p)) else None


def _default_output_path() -> str:
    return os.path.join(os.path.expanduser("~"), "Downloads")


def _emit_progress(payload: dict) -> None:
    emit_progress(payload)


_MAX_FORMAT_OPTIONS = 12


def _inspect_info(url: str, cookies: str | None) -> dict:
    if not _is_direct_youtube_url(url):
        raise ValueError("Informe uma URL direta do YouTube")

    _ensure_import_path()
    import yt_dlp  # noqa: PLC0415

    opts: dict = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "ignoreerrors": True,
        "noplaylist": True,
    }
    opts.update(youtube_compat_opts(cookies))
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=False)
    if not info:
        raise RuntimeError("Não foi possível obter informações do vídeo")
    return info


def _thumbnail(info: dict) -> str:
    thumb = info.get("thumbnail") or ""
    thumbnails = info.get("thumbnails") or []
    if not thumb and thumbnails:
        thumb = thumbnails[-1].get("url") or thumbnails[0].get("url") or ""
    return thumb


def _number(value: object) -> int | float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return value


def _format_option(fmt: dict, kind: str, selector: str, requires_merge: bool) -> dict:
    option = {
        "id": f"{kind}:{fmt['format_id']}",
        "container": str(fmt.get("ext") or ""),
        "requiresMerge": requires_merge,
    }
    for source, target in (
        ("acodec", "audioCodec"),
        ("vcodec", "videoCodec"),
        ("abr", "bitrate"),
        ("width", "width"),
        ("height", "height"),
        ("fps", "fps"),
        ("language", "language"),
    ):
        value = fmt.get(source)
        if value not in (None, "", "none"):
            option[target] = value
    exact_size = _number(fmt.get("filesize"))
    estimated_size = _number(fmt.get("filesize_approx"))
    if exact_size is not None:
        option["filesize"] = exact_size
    elif estimated_size is not None:
        option["filesizeEstimate"] = estimated_size
    option["_selector"] = selector
    return option


def _format_size(fmt: dict) -> tuple[int | float | None, bool]:
    exact_size = _number(fmt.get("filesize"))
    if exact_size is not None:
        return exact_size, True
    estimated_size = _number(fmt.get("filesize_approx"))
    return estimated_size, False


def _conversion_option(
    profile_id: str,
    container: str,
    duration: int | float | None,
    bitrate: int | None = None,
) -> dict:
    option = {
        "id": f"audio:{container}",
        "container": container,
        "conversion": container,
        "requiresMerge": False,
    }
    if bitrate is not None:
        option["bitrate"] = bitrate
    if duration is not None and duration > 0:
        if container == "mp3":
            option["filesizeEstimate"] = round(duration * MP3_BITRATE_KBPS * 1000 / 8)
        elif container == "wav":
            option["filesizeEstimate"] = round(
                duration * WAV_SAMPLE_RATE_HZ * WAV_CHANNELS * WAV_BITS_PER_SAMPLE / 8
            )
    option["_profile"] = profile_id
    return option


def _combined_format_size(video_format: dict, audio_format: dict) -> tuple[int | float | None, bool]:
    video_size, video_is_exact = _format_size(video_format)
    audio_size, audio_is_exact = _format_size(audio_format)
    if video_size is None or audio_size is None:
        return None, False
    return video_size + audio_size, video_is_exact and audio_is_exact


def _compatible_merge_audio(video_format: dict, audio_formats: list[dict]) -> dict | None:
    container = str(video_format.get("ext") or "").lower()
    if container == "mp4":
        return next(
            (
                audio for audio in audio_formats
                if str(audio.get("ext") or "").lower() in ("m4a", "mp4")
                and str(audio.get("acodec") or "").lower().startswith("mp4a")
            ),
            None,
        )
    if container == "webm":
        return next(
            (
                audio for audio in audio_formats
                if str(audio.get("ext") or "").lower() == "webm"
                and any(codec in str(audio.get("acodec") or "").lower() for codec in ("opus", "vorbis"))
            ),
            None,
        )
    return None


def _sort_formats(formats: list[dict], kind: str) -> list[dict]:
    if kind == "audio":
        return sorted(
            formats,
            key=lambda fmt: (
                -(float(fmt.get("abr") or 0)),
                -(float(fmt.get("tbr") or 0)),
                -(float(fmt.get("filesize") or fmt.get("filesize_approx") or 0)),
            ),
        )
    return sorted(
        formats,
        key=lambda fmt: (
            -(float(fmt.get("height") or 0)),
            -(float(fmt.get("fps") or 0)),
            -(float(fmt.get("tbr") or 0)),
            -(float(fmt.get("filesize") or fmt.get("filesize_approx") or 0)),
        ),
    )


def _normalized_inspection(info: dict) -> tuple[dict, dict[str, dict[str, object]]]:
    formats = [
        fmt for fmt in (info.get("formats") or [])
        if isinstance(fmt, dict) and isinstance(fmt.get("format_id"), str) and fmt["format_id"]
    ]
    duration = _number(info.get("duration"))
    audio_formats = _sort_formats(
        [fmt for fmt in formats if fmt.get("acodec") not in (None, "none") and fmt.get("vcodec") in (None, "none")],
        "audio",
    )[:_MAX_FORMAT_OPTIONS]
    video_formats = _sort_formats(
        [fmt for fmt in formats if fmt.get("vcodec") not in (None, "none")],
        "video",
    )[:_MAX_FORMAT_OPTIONS]

    selectors: dict[str, dict[str, object]] = {}
    audio_options = []
    for fmt in audio_formats:
        option = _format_option(fmt, "audio", fmt["format_id"], False)
        selectors[option["id"]] = {
            "selector": option.pop("_selector"),
            "kind": "audio",
            "requires_merge": False,
            "merge_output_format": None,
        }
        audio_options.append(option)

    for profile_id, container, bitrate in (
        ("audio_mp3", "mp3", MP3_BITRATE_KBPS),
        ("audio_wav", "wav", None),
    ):
        option = _conversion_option(profile_id, container, duration, bitrate)
        selectors[option["id"]] = {
            "selector": f"profile:{option.pop('_profile')}",
            "kind": "audio",
            "requires_merge": False,
            "merge_output_format": None,
        }
        audio_options.append(option)

    video_options = []
    for fmt in video_formats:
        requires_merge = fmt.get("acodec") in (None, "none")
        merge_audio = _compatible_merge_audio(fmt, audio_formats) if requires_merge else None
        if requires_merge and not merge_audio:
            continue
        selector = fmt["format_id"]
        if requires_merge:
            selector = f"{selector}+{merge_audio['format_id']}"
        option = _format_option(fmt, "video", selector, requires_merge)
        if requires_merge:
            combined_size, combined_is_exact = _combined_format_size(fmt, merge_audio)
            if combined_size is not None:
                option.pop("filesize", None)
                option.pop("filesizeEstimate", None)
                option["filesize" if combined_is_exact else "filesizeEstimate"] = combined_size
        selectors[option["id"]] = {
            "selector": option.pop("_selector"),
            "kind": "video",
            "requires_merge": requires_merge,
            "merge_output_format": str(fmt.get("ext") or "").lower() if requires_merge else None,
        }
        video_options.append(option)

    has_video = bool(video_options)
    media = {
        "url": _watch_url(info) or "",
        "title": info.get("title") or "Sem título",
        "thumbnail": _thumbnail(info),
        "channel": info.get("channel") or info.get("uploader") or "",
        "duration": _number(info.get("duration")),
        "kind": "video" if has_video else "audio",
        "audioOptions": audio_options,
        "videoOptions": video_options,
    }
    return media, selectors


def cmd_inspect(data: dict) -> dict:
    raw_url = (data.get("url") or data.get("input") or "").strip()
    if not raw_url:
        raise ValueError("URL vazia")
    info = _inspect_info(raw_url, _cookies_path(data))
    media, _ = _normalized_inspection(info)
    if not media["url"]:
        media["url"] = raw_url
    return media


def cmd_preview(data: dict) -> dict:
    _ensure_import_path()
    import yt_dlp  # noqa: PLC0415

    raw_input = (data.get("input") or "").strip()
    if not raw_input:
        raise ValueError("input vazio")

    cookies = _cookies_path(data)
    opts: dict = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "ignoreerrors": True,
    }
    opts.update(youtube_compat_opts(cookies))

    with yt_dlp.YoutubeDL(opts) as ydl:
        if _looks_like_youtube_url(raw_input):
            info = ydl.extract_info(raw_input, download=False)
        else:
            info = ydl.extract_info(f"ytsearch1:{raw_input}", download=False)
            entries = (info or {}).get("entries") or []
            if entries:
                info = entries[0]

    if not info:
        raise RuntimeError("Não foi possível obter informações do vídeo")

    thumb = info.get("thumbnail") or ""
    thumbs = info.get("thumbnails") or []
    if not thumb and thumbs:
        thumb = thumbs[-1].get("url") or thumbs[0].get("url") or ""

    return {
        "title": info.get("title") or "Sem título",
        "thumbnail": thumb or "",
    }


def cmd_search(data: dict) -> list:
    _ensure_import_path()
    import yt_dlp  # noqa: PLC0415

    query = (data.get("query") or "").strip()
    if len(query) < 2:
        raise ValueError("query muito curta")

    limit = int(data.get("limit") or 6)
    limit = max(1, min(limit, 6))

    cookies = _cookies_path(data)
    opts: dict = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "extract_flat": True,
        "ignoreerrors": True,
    }
    opts.update(youtube_compat_opts(cookies))

    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(f"ytsearch{limit}:{query}", download=False)

    entries = (info or {}).get("entries") or []
    out = []
    for entry in entries[:limit]:
        if not entry:
            continue
        url = entry.get("url") or entry.get("webpage_url") or ""
        vid = entry.get("id")
        if not url and vid:
            url = f"https://www.youtube.com/watch?v={vid}"
        title = entry.get("title") or "Sem título"
        thumbs = entry.get("thumbnails") or []
        thumb = (
            entry.get("thumbnail")
            or (thumbs[0].get("url") if thumbs else "")
            or ""
        )
        if url:
            out.append({
                "title": title,
                "url": url,
                "thumbnail": thumb,
                "channel": entry.get("channel") or entry.get("uploader") or "",
                "duration": _number(entry.get("duration")),
            })

    return out


def cmd_download(data: dict) -> None:
    _ensure_import_path()
    import yt_dlp  # noqa: PLC0415
    from bridge_hooks import bridge_progress_hook  # noqa: PLC0415
    from ffmpeg_utils import ensure_ffmpeg_for_profile  # noqa: PLC0415
    from functions_download import (  # noqa: PLC0415
        downloadAudio,
        downloadPlaylist,
        downloadSelectedFormat,
        downloadVideo,
    )

    mode = (data.get("mode") or "").strip().lower()
    profile_id = (data.get("profileId") or data.get("profile_id") or "").strip()
    format_id = (data.get("formatId") or data.get("format_id") or "").strip()
    url_or_term = (data.get("input") or "").strip()
    output_path = (data.get("outputPath") or data.get("output_path") or "").strip()
    cookies_arg = data.get("cookiesPath") or data.get("cookies_path")
    cookies = str(cookies_arg) if cookies_arg and os.path.isfile(str(cookies_arg)) else None

    if not url_or_term:
        raise ValueError("input vazio")
    if mode not in ("audio", "video", "playlist"):
        raise ValueError(f"mode inválido: {mode}")
    if format_id and mode == "playlist":
        raise ValueError("Playlist não aceita formatId selecionado")
    if not format_id and not profile_id:
        raise ValueError("profileId vazio")
    if mode == "playlist" and not _is_direct_url(url_or_term):
        raise ValueError("Para playlist, informe a URL. Para um nome de música, use Áudio ou Vídeo.")
    if mode != "playlist" and not _is_direct_url(url_or_term):
        raise ValueError("Para áudio ou vídeo, informe uma URL.")
    if format_id and not _is_direct_youtube_url(url_or_term):
        raise ValueError("Formatos selecionados exigem uma URL direta do YouTube")

    target_dir = output_path if output_path else _default_output_path()
    os.makedirs(target_dir, exist_ok=True)

    selected_selector = None
    selected_profile_id = None
    selected_requires_merge = False
    selected_merge_output_format = None
    started_title = url_or_term
    if format_id:
        info = _inspect_info(url_or_term, cookies)
        media, selectors = _normalized_inspection(info)
        selected = selectors.get(format_id)
        if not selected:
            raise ValueError("formatId inválido para a mídia atual")
        if selected["kind"] != mode:
            raise ValueError("formatId não corresponde ao modo de download")
        selector = str(selected["selector"])
        if selector.startswith("profile:"):
            selected_profile_id = selector.removeprefix("profile:")
        else:
            selected_selector = selector
            selected_requires_merge = bool(selected["requires_merge"])
            selected_merge_output_format = selected["merge_output_format"]
        started_title = media["title"]
    elif mode != "playlist":
        info_opts = {
            "quiet": True,
            "no_warnings": True,
            "ignoreerrors": True,
            "skip_download": True,
        }
        info_opts.update(youtube_compat_opts(cookies))
        with yt_dlp.YoutubeDL(info_opts) as ydl:
            info = ydl.extract_info(url_or_term, download=False)
        if info:
            started_title = info.get("title") or url_or_term

    if selected_selector and selected_requires_merge:
        ensure_ffmpeg_for_profile("selected format", True)
    _emit_progress({"kind": "started", "mode": mode, "title": started_title})
    _emit_progress({"kind": "preparing", "title": started_title})

    if mode == "playlist":
        info_opts = {
            "quiet": True,
            "no_warnings": True,
            "ignoreerrors": True,
            "extract_flat": "in_playlist",
        }
        info_opts.update(youtube_compat_opts(cookies))
        with yt_dlp.YoutubeDL(info_opts) as ydl:
            info = ydl.extract_info(url_or_term, download=False)
        total = len((info or {}).get("entries") or [])
        _emit_progress(
            {
                "kind": "playlist-meta",
                "playlistCount": total,
                "title": (info or {}).get("title") or "Playlist",
            }
        )

    hook = [bridge_progress_hook]

    completed_target = None
    if selected_profile_id:
        completed_target = downloadAudio(
            url_or_term,
            target_dir,
            cookies,
            selected_profile_id,
            progress_hooks=hook,
        )
    elif selected_selector:
        completed_target = downloadSelectedFormat(
            url_or_term,
            target_dir,
            cookies,
            selected_selector,
            mode,
            progress_hooks=hook,
            requires_merge=selected_requires_merge,
            merge_output_format=selected_merge_output_format,
        )
    elif mode == "audio":
        completed_target = downloadAudio(url_or_term, target_dir, cookies, profile_id, progress_hooks=hook)
    elif mode == "video":
        completed_target = downloadVideo(url_or_term, target_dir, cookies, profile_id, progress_hooks=hook)
    else:
        completed_target = downloadPlaylist(url_or_term, target_dir, cookies, profile_id, progress_hooks=hook)

    _emit_progress({"kind": "batch-finished", "outputPath": completed_target})
    return completed_target


def main() -> int:
    try:
        sys.stdout.reconfigure(line_buffering=True)
        sys.stderr.reconfigure(line_buffering=True)
    except (AttributeError, OSError):
        pass

    if len(sys.argv) < 2:
        print("uso: tauri_bridge.py <preview|search|download>", file=sys.stderr)
        return 2

    op = sys.argv[1].strip().lower()
    raw = sys.stdin.read()
    try:
        data = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError as exc:
        print(json.dumps({"error": f"JSON inválido: {exc}"}), file=sys.stderr)
        return 2

    try:
        if op == "preview":
            result = cmd_preview(data)
            print(json.dumps(result, ensure_ascii=False))
            return 0
        if op == "search":
            result = cmd_search(data)
            print(json.dumps(result, ensure_ascii=False))
            return 0
        if op == "inspect":
            result = cmd_inspect(data)
            print(json.dumps(result, ensure_ascii=False))
            return 0
        if op == "download":
            cmd_download(data)
            return 0
        print(json.dumps({"error": f"op desconhecida: {op}"}), file=sys.stderr)
        return 2
    except Exception as exc:  # noqa: BLE001
        print(str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
