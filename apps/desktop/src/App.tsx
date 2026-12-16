import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { OrbitMark } from "./components/OrbitMark";

type SearchItem = {
  title: string;
  url: string;
  thumbnail: string;
  channel?: string;
  duration?: number;
};

type DownloadMode = "audio" | "video" | "playlist";
type FormatProfile = "audio_mp3" | "audio_m4a";
type EntryMode = "url" | "search";
type OptionFilter = "all" | "audio" | "video";
type Theme = "dark" | "light";

type InspectedFormat = {
  id: string;
  container: string;
  audioCodec?: string;
  videoCodec?: string;
  bitrate?: number;
  width?: number;
  height?: number;
  fps?: number;
  language?: string;
  filesize?: number;
  filesizeEstimate?: number;
  requiresMerge: boolean;
  conversion?: "mp3" | "wav";
};

type InspectedMedia = {
  url: string;
  title: string;
  thumbnail: string;
  channel: string;
  duration?: number;
  kind: string;
  audioOptions: InspectedFormat[];
  videoOptions: InspectedFormat[];
};

type ProgressPayload = {
  kind?: string;
  progress?: number | null;
  percent?: number | null;
  percentStr?: string | null;
  speedStr?: string | null;
  etaStr?: string | null;
  title?: string | null;
  playlistIndex?: number | null;
  playlistCount?: number | null;
  attempt?: number | null;
};

type DownloadCompletePayload = {
  outputPath?: string;
};
type DownloadProgressState = {
  percent: number;
  speed: string;
  eta: string;
  title: string;
  done: number;
  total: number;
  logs: string[];
};

const THEME_STORAGE_KEY = "orbit-save-theme";
const PLAYLIST_PROFILES: { value: FormatProfile; label: string }[] = [
  { value: "audio_mp3", label: "MP3 · 192 kbps" },
  { value: "audio_m4a", label: "M4A · AAC" }
];

function getInitialTheme(): Theme {
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY) as Theme | null;
  if (stored === "light" || stored === "dark") return stored;
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function prependUniqueLog(logs: string[], next: string): string[] {
  return !next || logs[0] === next ? logs : [next, ...logs].slice(0, 8);
}

function stripAnsi(value?: string | null): string {
  return (value || "").replace(/\u001b\[[0-9;]*m/g, "").trim();
}

function parsePercent(value?: string | null): number {
  const match = stripAnsi(value).match(/([\d.]+)/);
  const percent = match ? Number.parseFloat(match[1]) : 0;
  return Number.isFinite(percent) ? Math.max(0, Math.min(100, Math.round(percent))) : 0;
}

function formatDuration(seconds?: number): string {
  if (!seconds || seconds < 0) return "";
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const remaining = total % 60;
  return `${minutes}:${remaining.toString().padStart(2, "0")}`;
}

function formatBytes(bytes?: number): string {
  if (!bytes) return "";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function codecLabel(codec?: string): string {
  const normalized = (codec || "").toLowerCase();
  if (normalized.includes("av01") || normalized.includes("av1")) return "AV1";
  if (normalized.includes("avc") || normalized.includes("h264")) return "H.264";
  if (normalized.includes("vp09") || normalized.includes("vp9")) return "VP9";
  if (normalized.includes("opus")) return "Opus";
  if (normalized.includes("mp4a") || normalized.includes("aac")) return "AAC";
  return "";
}

type OptionGroup = {
  label: string;
  values: string[];
};

function optionSize(option: InspectedFormat): number {
  const size = option.filesize ?? option.filesizeEstimate;
  return typeof size === "number" && size >= 0 ? size : Number.POSITIVE_INFINITY;
}

function optionGuidance(option: InspectedFormat): string {
  if (option.conversion === "mp3") return "MP3 convertido a 192 kbps para maior compatibilidade.";
  if (option.conversion === "wav") return "PCM sem compressão: arquivo muito maior; não melhora uma fonte já com perdas.";
  if (option.container === "webm" && codecLabel(option.audioCodec) === "Opus") return "WebM/Opus costuma ser menor e eficiente.";
  if (option.container === "m4a" && codecLabel(option.audioCodec) === "AAC") return "M4A/AAC oferece ampla compatibilidade.";
  return "";
}

function optionGroups(option: InspectedFormat, type: "audio" | "video"): OptionGroup[] {
  const quality = type === "video"
    ? [option.height && `${option.height}p`, option.fps && `${option.fps} fps`]
    : [option.bitrate && `${option.bitrate} kbps`];
  const size = option.filesize != null
    ? { label: "Tamanho fornecido", values: [formatBytes(option.filesize)] }
    : option.filesizeEstimate != null
      ? { label: "Tamanho estimado", values: [formatBytes(option.filesizeEstimate)] }
      : { label: "Tamanho indisponível", values: ["-"] };
  const technical = option.conversion
    ? [`Conversão: ${option.container.toUpperCase()}`]
    : type === "video"
      ? [
          codecLabel(option.videoCodec) && `Vídeo: ${codecLabel(option.videoCodec)}`,
          option.requiresMerge ? "Áudio separado" : option.audioCodec ? "Áudio incluído" : "",
          !option.requiresMerge && codecLabel(option.audioCodec) && `Áudio: ${codecLabel(option.audioCodec)}`,
          option.language && `Idioma: ${option.language}`
        ]
      : [
          codecLabel(option.audioCodec) && `Áudio: ${codecLabel(option.audioCodec)}`,
          option.language && `Idioma: ${option.language}`
        ];

  return [
    { label: "Tipo de arquivo", values: [option.container.toUpperCase()] },
    { label: "Qualidade", values: quality.filter((value): value is string => Boolean(value)) },
    size,
    { label: "Detalhes técnicos", values: technical.filter((value): value is string => Boolean(value)) }
  ].filter((group) => group.values.length > 0);
}

function optionLabel(option: InspectedFormat, type: "audio" | "video"): string {
  return [
    type === "audio" ? "Áudio" : "Vídeo",
    ...optionGroups(option, type).flatMap((group) => [group.label, ...group.values])
  ].join(" ");
}

function isPlaylistUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.pathname.includes("playlist") || parsed.searchParams.has("list");
  } catch {
    return false;
  }
}

function IconSearch() {
  return <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;
}

function IconDownload() {
  return <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5" /><path d="M12 15V3" /></svg>;
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [entryMode, setEntryMode] = useState<EntryMode>("url");
  const [inputValue, setInputValue] = useState("");
  const [selectedMedia, setSelectedMedia] = useState<InspectedMedia | null>(null);
  const [playlistUrl, setPlaylistUrl] = useState<string | null>(null);
  const [playlistIntent, setPlaylistIntent] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchItem[]>([]);
  const [selectedSearchResult, setSelectedSearchResult] = useState<SearchItem | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const inspectionRequest = useRef(0);
  const [optionFilter, setOptionFilter] = useState<OptionFilter>("all");
  const [selectedOption, setSelectedOption] = useState<InspectedFormat | null>(null);
  const [selectedOptionType, setSelectedOptionType] = useState<"audio" | "video" | null>(null);
  const [outputPath, setOutputPath] = useState("");
  const [playlistProfile, setPlaylistProfile] = useState<FormatProfile>("audio_mp3");
  const [status, setStatus] = useState("Pronto para analisar um link.");
  const [loading, setLoading] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [completedItem, setCompletedItem] = useState<string | null>(null);
  const [completedOutputPath, setCompletedOutputPath] = useState<string | null>(null);
  const activeDownloadTitle = useRef("");
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgressState>({
    percent: 0, speed: "", eta: "", title: "", done: 0, total: 0, logs: []
  });

  const optionSections = useMemo(() => {
    if (!selectedMedia) return [] as { type: "audio" | "video"; title: string; options: InspectedFormat[] }[];
    const bySize = (options: InspectedFormat[]) => [...options].sort((left, right) => optionSize(left) - optionSize(right));
    const audio = bySize(selectedMedia.audioOptions);
    const video = bySize(selectedMedia.videoOptions);
    if (optionFilter === "audio") return [{ type: "audio" as const, title: "Áudio", options: audio }];
    if (optionFilter === "video") return [{ type: "video" as const, title: "Vídeo", options: video }];
    return [
      { type: "audio" as const, title: "Áudio", options: audio },
      { type: "video" as const, title: "Vídeo", options: video }
    ].filter((section) => section.options.length > 0);
  }, [optionFilter, selectedMedia]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = theme === "dark" ? "#16102b" : "#f8f7ff";
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    let unlistenProgress: (() => void) | undefined;
    let unlistenComplete: (() => void) | undefined;
    listen<ProgressPayload>("download-progress", (event) => {
      const progress = event.payload;
      if (progress.title?.trim()) activeDownloadTitle.current = progress.title.trim();
      if (progress.kind === "started" || progress.kind === "preparing") {
        setIsDownloading(true);
        setStatus(progress.kind === "started" ? "Download iniciado." : "Preparando download.");
        setDownloadProgress((current) => ({
          ...current,
          title: progress.title || current.title,
          logs: prependUniqueLog(current.logs, progress.kind === "started" ? "Download iniciado." : "Preparando download.")
        }));
      } else if (progress.kind === "downloading") {
        const percent = typeof progress.percent === "number"
          ? Math.max(0, Math.min(100, Math.round(progress.percent)))
          : typeof progress.progress === "number" ? Math.round(progress.progress * 100) : parsePercent(progress.percentStr);
        const speed = stripAnsi(progress.speedStr);
        const eta = stripAnsi(progress.etaStr);
        setDownloadProgress((current) => ({ ...current, percent, speed, eta, title: progress.title || current.title, total: progress.playlistCount || current.total }));
        setStatus([`${percent}%`, speed, eta].filter(Boolean).join(" · "));
      } else if (progress.kind === "playlist-meta") {
        setDownloadProgress((current) => ({ ...current, total: progress.playlistCount || current.total, title: progress.title || current.title, logs: prependUniqueLog(current.logs, `Playlist detectada: ${progress.playlistCount || 0} item(ns)`) }));
      } else if (progress.kind === "finished") {
        setDownloadProgress((current) => {
          const done = progress.playlistIndex || current.done + 1;
          const total = progress.playlistCount || current.total;
          return { ...current, percent: total ? Math.round(done / total * 100) : 100, done, total, title: progress.title || current.title, logs: prependUniqueLog(current.logs, `Concluído ${total ? `${done}/${total}` : done}.`) };
        });
        setStatus("Processando arquivo.");
      } else if (progress.kind === "retrying") {
        setStatus("Tentando outro servidor do YouTube.");
        setDownloadProgress((current) => ({ ...current, logs: prependUniqueLog(current.logs, `Tentando outro servidor${progress.attempt ? ` (tentativa ${progress.attempt})` : ""}.`) }));
      } else if (progress.kind === "batch-finished") {
        setDownloadProgress((current) => ({ ...current, percent: 100, done: current.total || Math.max(1, current.done), logs: prependUniqueLog(current.logs, "Download finalizado.") }));
      } else if (progress.kind === "error") {
        setStatus("Erro em um item da fila.");
      }
    }).then((unlisten) => { unlistenProgress = unlisten; });
    listen<DownloadCompletePayload>("download-complete", (event) => {
      setIsDownloading(false);
      setCompletedItem(activeDownloadTitle.current || "Seu download");
      setCompletedOutputPath(event.payload.outputPath || null);
      clearDownloadForm();
      setStatus("Download concluído.");
      setDownloadProgress((current) => ({ ...current, percent: 100, done: current.total || Math.max(1, current.done), logs: prependUniqueLog(current.logs, "Download concluído.") }));
    }).then((unlisten) => { unlistenComplete = unlisten; });
    return () => { unlistenProgress?.(); unlistenComplete?.(); };
  }, []);

  function clearInspection() {
    inspectionRequest.current += 1;
    setIsInspecting(false);
    setSelectedMedia(null);
    setSelectedSearchResult(null);
    setPlaylistUrl(null);
    setPlaylistIntent(false);
    setSelectedOption(null);
    setSelectedOptionType(null);
    setOptionFilter("all");
  }

  function clearDownloadForm() {
    setInputValue("");
    setSearchResults([]);
    setEntryMode("url");
    clearInspection();
  }

  function startNewDownload() {
    setCompletedItem(null);
    setCompletedOutputPath(null);
    setDownloadProgress({ percent: 0, speed: "", eta: "", title: "", done: 0, total: 0, logs: [] });
    setStatus("Pronto para analisar um link.");
  }

  async function inspectUrl(url: string, searchResult?: SearchItem) {
    const requestId = inspectionRequest.current + 1;
    inspectionRequest.current = requestId;
    setCompletedItem(null);
    setIsInspecting(true);
    setSelectedMedia(null);
    setSelectedSearchResult(searchResult || null);
    setPlaylistUrl(null);
    setPlaylistIntent(false);
    setSelectedOption(null);
    setSelectedOptionType(null);
    setOptionFilter("all");
    try {
      const media = await invoke<InspectedMedia>("inspect_media", { url });
      if (inspectionRequest.current !== requestId) return;
      setSelectedMedia(media);
      setPlaylistUrl(isPlaylistUrl(url) ? url : null);
      setStatus("Escolha uma opção de download.");
    } catch (error) {
      if (inspectionRequest.current !== requestId) return;
      clearInspection();
      setStatus(`Não foi possível analisar este link: ${String(error)}`);
    } finally {
      if (inspectionRequest.current === requestId) setIsInspecting(false);
    }
  }

  async function handleUrlSubmit(event: FormEvent) {
    event.preventDefault();
    const url = inputValue.trim();
    if (!url) {
      setStatus("Informe uma URL do YouTube.");
      return;
    }
    await inspectUrl(url);
  }

  async function handleSearch(event: FormEvent) {
    event.preventDefault();
    const query = inputValue.trim();
    if (!query) {
      setStatus("Informe um título ou artista para buscar.");
      return;
    }
    setLoading(true);
    setIsSearching(true);
    setCompletedItem(null);
    setStatus("Buscando no YouTube.");
    clearInspection();
    try {
      const results = await invoke<SearchItem[]>("search_youtube", { query, limit: 6 });
      setSearchResults(results);
      setStatus(results.length ? "Escolha um resultado para analisar." : "Nenhum resultado encontrado.");
    } catch (error) {
      setSearchResults([]);
      setStatus(`Não foi possível buscar: ${String(error)}`);
    } finally {
      setLoading(false);
      setIsSearching(false);
    }
  }

  async function selectSearchResult(item: SearchItem) {
    setInputValue(item.url);
    await inspectUrl(item.url, item);
  }

  function startDownload(request: { input: string; mode: DownloadMode; selectedFormatId?: string; profileId?: FormatProfile }) {
    const title = selectedMedia?.title || request.input;
    activeDownloadTitle.current = title;
    setCompletedItem(null);
    setCompletedOutputPath(null);
    setLoading(true);
    setIsDownloading(true);
    setStatus("Iniciando download.");
    setDownloadProgress({ percent: 0, speed: "", eta: "", title, done: 0, total: request.mode === "playlist" ? 0 : 1, logs: [] });
    return invoke("start_download", { request: { ...request, outputPath: outputPath || null } })
      .then(() => setStatus("Download concluído."))
      .catch((error) => {
        setIsDownloading(false);
        setStatus(`Erro no download: ${String(error)}`);
      })
      .finally(() => setLoading(false));
  }

  async function startPlaylistDownload() {
    if (!playlistUrl) return;
    await startDownload({ input: playlistUrl, mode: "playlist", profileId: playlistProfile });
  }

  async function handleSelectedDownload() {
    if (!selectedMedia || !selectedOption || !selectedOptionType) return;
    await startDownload({ input: selectedMedia.url, mode: selectedOptionType, selectedFormatId: selectedOption.id });
  }

  async function pickFolder() {
    try {
      const picked = await open({ directory: true, multiple: false, title: "Selecione pasta de saída" });
      if (typeof picked === "string" && picked.trim()) {
        setOutputPath(picked.trim());
        setStatus(`Pasta selecionada: ${picked.trim()}`);
      }
    } catch (error) {
      setStatus(`Não foi possível abrir a pasta: ${String(error)}`);
    }
  }

  const mediaSummary = selectedMedia || selectedSearchResult;
  const selectedAction = selectedOption && selectedOptionType
    ? `Salvar ${selectedOptionType === "audio" ? selectedOption.container.toUpperCase() : `vídeo ${selectedOption.container.toUpperCase()}`}`
    : "Escolha um formato";

  return (
    <main className="app-shell">
      <div className="container">
        <header className="topbar">
          <div className="brand"><OrbitMark /><div><h1>Orbit Save</h1><p>Baixe áudio e vídeo com uma escolha clara.</p></div></div>
          <button type="button" className="theme-toggle" onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")} aria-label={theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"}>{theme === "dark" ? "☀" : "☾"}</button>
        </header>

        <section className="entry-card" aria-labelledby="entry-title">
          <div className="entry-heading"><div><p className="eyebrow">Novo download</p><h2 id="entry-title">Comece pelo link</h2></div><div className="entry-switch" role="group" aria-label="Modo de entrada"><button type="button" className={entryMode === "url" ? "active" : ""} onClick={() => setEntryMode("url")}>Link do YouTube</button><button type="button" className={entryMode === "search" ? "active" : ""} onClick={() => { setEntryMode("search"); clearInspection(); }}>Pesquisar por título</button></div></div>

          {entryMode === "url" ? (
            <form className="entry-form" onSubmit={handleUrlSubmit}>
              <label htmlFor="input-url">Link do YouTube</label>
              <div className="input-action"><IconSearch /><input id="input-url" value={inputValue} onChange={(event) => { setInputValue(event.target.value); clearInspection(); }} placeholder="Cole a URL do vídeo ou da playlist" autoComplete="off" /><button className="btn btn-primary" disabled={loading || isInspecting}>Analisar link</button></div>
              <p className="helper">Cole uma URL para ver as opções reais antes de baixar. Se ela incluir uma playlist, você poderá escolhê-la depois da análise.</p>
            </form>
          ) : (
            <form className="entry-form" onSubmit={handleSearch}>
              <label htmlFor="input-search">Título ou artista</label>
              <div className="input-action"><IconSearch /><input id="input-search" value={inputValue} onChange={(event) => setInputValue(event.target.value)} placeholder="Ex.: artista e nome da música" autoComplete="off" /><button className="btn btn-primary" disabled={loading}>Buscar</button></div>
              <p className="helper">A busca mostra até seis resultados disponíveis. Escolha um deles para analisar formatos. Para baixar uma playlist, cole a URL no modo Link do YouTube.</p>
            </form>
          )}
        </section>

        {isSearching && <p className="loading" role="status">Buscando no YouTube.</p>}
        {searchResults.length > 0 && <section className={`panel search-results${selectedSearchResult ? " compact" : ""}`} aria-labelledby="search-results-title"><h2 id="search-results-title">Resultados encontrados</h2><ul className="result-list">{searchResults.map((item) => {
          const isSelected = selectedSearchResult?.url === item.url;
          return <li key={item.url}><button type="button" className={`result-card${isSelected ? " selected" : ""}`} onClick={() => selectSearchResult(item)} aria-label={`Selecionar ${item.title}`} aria-pressed={isSelected}>{item.thumbnail ? <img src={item.thumbnail} alt="" /> : <div className="thumbnail-placeholder" aria-hidden="true" />}<div className="result-card-info"><h3>{item.title}</h3>{item.channel && <p>{item.channel}</p>}{item.duration != null && <p>{formatDuration(item.duration)}</p>}</div></button></li>;
        })}</ul></section>}

        {mediaSummary && !completedItem && <section className="media-panel" aria-labelledby="selected-media-title">
          <div className="media-summary">
            {mediaSummary.thumbnail ? <img src={mediaSummary.thumbnail} alt="" /> : <div className="thumbnail-placeholder" aria-hidden="true" />}
            <div>
              <p className="eyebrow">Mídia selecionada</p>
              <h2 id="selected-media-title">{mediaSummary.title}</h2>
              {mediaSummary.channel && <p>{mediaSummary.channel}</p>}
              {mediaSummary.duration && <p>{formatDuration(mediaSummary.duration)}</p>}
              <button type="button" className="link-button" onClick={() => { clearInspection(); setInputValue(""); }}>Usar outro link</button>
            </div>
          </div>
          {isInspecting ? <p className="inspection-loading" role="status">Carregando opções disponíveis.</p> : <>
          {playlistUrl && <aside className="playlist-choice">
            <div><strong>Este link também contém uma playlist.</strong><p>Continue com este vídeo ou baixe a playlist inteira em áudio.</p></div>
            <button type="button" className="btn btn-secondary" onClick={() => { setPlaylistIntent((current) => !current); setSelectedOption(null); setSelectedOptionType(null); }}>{playlistIntent ? "Baixar como vídeo único" : "Usar como playlist"}</button>
          </aside>}
          {!playlistIntent && <>
            <div className="format-heading"><div><h2>Opções disponíveis</h2><p>As opções vêm diretamente desta mídia.</p></div><div className="format-filters" role="group" aria-label="Filtrar opções">{(["all", "audio", "video"] as OptionFilter[]).map((filter) => <button key={filter} type="button" className={optionFilter === filter ? "active" : ""} onClick={() => setOptionFilter(filter)}>{filter === "all" ? "Todos" : filter === "audio" ? "Áudio" : "Vídeo"}</button>)}</div></div>
            <p className="option-sort" aria-live="polite">Menor tamanho primeiro</p>
            <div className="option-sections">{optionSections.map((section) => <section key={section.type} className="option-section" aria-label={`Opções de ${section.title}`}>
              {optionFilter === "all" && <h3>{section.title}</h3>}
              <div className="option-grid">{section.options.map((option) => {
                const [fileType, ...metadata] = optionGroups(option, section.type);
                const guidance = optionGuidance(option);
                return <button key={option.id} type="button" className={`option-card${selectedOption?.id === option.id ? " selected" : ""}`} onClick={() => { setSelectedOption(option); setSelectedOptionType(section.type); }} aria-pressed={selectedOption?.id === option.id} aria-label={optionLabel(option, section.type)}>
                  <span className="option-card-header"><span className="option-type">{section.title}</span><span className="option-file"><span className="option-group-label">{fileType.label}</span><span className="option-chips">{fileType.values.map((value) => <span key={value} className="option-chip">{value}</span>)}</span></span></span>
                  {metadata.length > 0 && <span className="option-metadata">{metadata.map((group) => <span key={group.label} className="option-group"><span className="option-group-label">{group.label}</span><span className="option-chips">{group.values.map((value) => <span key={value} className="option-chip">{value}</span>)}</span></span>)}</span>}
                  {guidance && <span className="option-guidance">{guidance}</span>}
                </button>;
              })}</div>
            </section>)}</div>
          </>}</>}
        </section>}

        {completedItem && <section className="completion-panel" role="status" aria-live="polite">
          <p className="eyebrow">Concluído</p>
          <h2>Download concluído</h2>
          <p><strong>{completedItem}</strong> foi salvo{completedOutputPath ? <> em <strong>{completedOutputPath}</strong></> : ""}. A pasta de saída foi mantida para o próximo download.</p>
          <button type="button" className="btn btn-primary" onClick={startNewDownload}>Novo download</button>
        </section>}

        <section className="download-panel">
          <div className="destination-row"><div><label htmlFor="output-path">Pasta de saída</label><input id="output-path" value={outputPath} onChange={(event) => setOutputPath(event.target.value)} placeholder="Padrão: Downloads" /></div><button type="button" className="btn btn-secondary" onClick={pickFolder} disabled={loading} aria-label="Selecionar pasta">Selecionar pasta</button></div>
          {playlistIntent && playlistUrl ? <div className="playlist-download"><div className="playlist-settings"><label htmlFor="playlist-profile">Formato de áudio</label><select id="playlist-profile" value={playlistProfile} onChange={(event) => setPlaylistProfile(event.target.value as FormatProfile)}>{PLAYLIST_PROFILES.map((profile) => <option key={profile.value} value={profile.value}>{profile.label}</option>)}</select></div><button type="button" className="btn btn-primary download-button" onClick={startPlaylistDownload} disabled={loading}>Baixar playlist inteira</button></div> : selectedMedia && <button type="button" className="btn btn-primary download-button" onClick={handleSelectedDownload} disabled={loading || !selectedOption}><IconDownload />{selectedAction}</button>}
          <div className="status-line" role="status" aria-live="polite"><span className="status-dot" aria-hidden="true" />{status}{isDownloading && <span className="loading">Baixando.</span>}</div>
          {!completedItem && <div className="progress" aria-label="Progresso do download"><div><strong>{downloadProgress.title || "Sem download em andamento"}</strong><span>{downloadProgress.percent}%</span></div><div className="progress-track"><span style={{ width: `${downloadProgress.percent}%` }} /></div><div className="progress-meta"><span>{downloadProgress.speed || "—"}</span><span>{downloadProgress.eta ? `ETA ${downloadProgress.eta}` : "—"}</span><span>{downloadProgress.total ? `${downloadProgress.done}/${downloadProgress.total}` : `${downloadProgress.done}`}</span></div>{downloadProgress.logs.length > 0 && <ul>{downloadProgress.logs.map((log, index) => <li key={`${log}-${index}`}>{log}</li>)}</ul>}</div>}
        </section>
      </div>
    </main>
  );
}
