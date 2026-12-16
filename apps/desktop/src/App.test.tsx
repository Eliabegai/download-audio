import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";

const { invokeMock, listenMock, openMock, listeners } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  listenMock: vi.fn(),
  openMock: vi.fn(),
  listeners: new Map<string, (event: { payload: unknown }) => void>()
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: listenMock.mockImplementation((name, handler) => {
    listeners.set(name, handler);
    return Promise.resolve(vi.fn());
  })
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: openMock }));

const inspectedMedia = {
  url: "https://www.youtube.com/watch?v=orbit",
  title: "Vídeo Orbit",
  thumbnail: "https://example.com/orbit.jpg",
  channel: "Canal Orbit",
  duration: 245,
  kind: "video",
  audioOptions: [
    {
      id: "audio:140",
      container: "m4a",
      audioCodec: "mp4a.40.2",
      bitrate: 128,
      filesizeEstimate: 4_000_000,
      requiresMerge: false
    },
    {
      id: "audio:251",
      container: "webm",
      audioCodec: "opus",
      bitrate: 160,
      filesizeEstimate: 1_234_567,
      requiresMerge: false
    },
    {
      id: "audio:mp3",
      container: "mp3",
      bitrate: 192,
      filesizeEstimate: 5_784_000,
      requiresMerge: false,
      conversion: "mp3"
    },
    {
      id: "audio:wav",
      container: "wav",
      filesizeEstimate: 42_512_400,
      requiresMerge: false,
      conversion: "wav"
    },
    {
      id: "audio:unknown",
      container: "ogg",
      audioCodec: "opus",
      requiresMerge: false
    }
  ],
  videoOptions: [
    {
      id: "video:137",
      container: "mp4",
      videoCodec: "avc1",
      width: 1920,
      height: 1080,
      fps: 30,
      filesize: 4567890,
      requiresMerge: true
    }
  ]
};

function inspectResponse() {
  invokeMock.mockImplementation((command: string) => {
    if (command === "inspect_media") return Promise.resolve(inspectedMedia);
    return Promise.resolve();
  });
}

describe("Orbit Save URL-first download flow", () => {
  beforeEach(() => {
    window.localStorage.clear();
    listeners.clear();
    invokeMock.mockReset();
    listenMock.mockClear();
    openMock.mockReset();
    inspectResponse();
  });

  it("analisa uma URL e mostra opções reais apenas após a inspeção", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.type(screen.getByLabelText("Link do YouTube"), "https://youtu.be/orbit");
    await user.click(screen.getByRole("button", { name: "Analisar link" }));

    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("inspect_media", {
        url: "https://youtu.be/orbit"
      });
    });
    expect(await screen.findByText("Vídeo Orbit")).toBeInTheDocument();
    const videoOption = screen.getByRole("button", { name: /Vídeo.*MP4.*1080p.*30 fps.*4\.4 MB.*H\.264.*Áudio separado/i });
    expect(within(videoOption).getByText("Tipo de arquivo")).toBeInTheDocument();
    expect(within(videoOption).getByText("MP4", { selector: ".option-file .option-chip" })).toBeInTheDocument();
    expect(within(videoOption).getByText("Qualidade")).toBeInTheDocument();
    expect(within(videoOption).getByText("Tamanho fornecido")).toBeInTheDocument();
    expect(within(videoOption).getByText("Detalhes técnicos")).toBeInTheDocument();
    expect(within(videoOption).getByText("Vídeo: H.264")).toBeInTheDocument();
    expect(within(videoOption).getByText("Áudio separado")).toBeInTheDocument();
    expect(screen.getByText("Menor tamanho primeiro")).toBeInTheDocument();
    const audioCards = screen.getAllByRole("button", { name: /^Áudio/ }).filter((card) => card.classList.contains("option-card"));
    expect(audioCards[0]).toHaveTextContent("1.2 MB");
    expect(audioCards[1]).toHaveTextContent("3.8 MB");
    expect(audioCards[audioCards.length - 1]).toHaveTextContent("Tamanho indisponível");
    expect(within(audioCards[audioCards.length - 1]).getByText("-", { selector: ".option-chip" })).toBeInTheDocument();
    expect(audioCards[audioCards.length - 1]).not.toHaveTextContent("Sem dados do extrator");
    expect(screen.getAllByText("Tamanho estimado")).not.toHaveLength(0);
    expect(screen.getByText(/MP3 convertido.*192 kbps/i)).toBeInTheDocument();
    expect(screen.getByText(/PCM sem compressão.*não melhora/i)).toBeInTheDocument();
    expect(videoOption).not.toHaveTextContent("avc1");
  });

  it("seleciona um resultado de título pelo card acessível", async () => {
    const user = userEvent.setup();
    invokeMock.mockImplementation((command: string) => {
      if (command === "search_youtube") {
        return Promise.resolve([
          {
            title: "Resultado Orbit",
            url: "https://www.youtube.com/watch?v=orbit",
            thumbnail: "https://example.com/result.jpg",
            channel: "Canal da busca",
            duration: 183
          }
        ]);
      }
      if (command === "inspect_media") return Promise.resolve(inspectedMedia);
      return Promise.resolve();
    });
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Pesquisar por título" }));
    expect(screen.getByText(/Para baixar uma playlist, cole a URL no modo Link do YouTube/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Título ou artista"), "Orbit save");
    await user.click(screen.getByRole("button", { name: "Buscar" }));

    const resultCard = await screen.findByRole("button", { name: "Selecionar Resultado Orbit" });
    expect(resultCard).toHaveClass("result-card");
    expect(resultCard.querySelector("img")).toHaveAttribute("src", "https://example.com/result.jpg");
    expect(within(resultCard).getByRole("heading", { name: "Resultado Orbit" })).toBeInTheDocument();
    expect(within(resultCard).getByText("Canal da busca")).toBeInTheDocument();
    expect(within(resultCard).getByText("3:03")).toBeInTheDocument();
    expect(invokeMock).not.toHaveBeenCalledWith("inspect_media", expect.anything());
    expect(screen.queryByRole("button", { name: /Escolher Resultado Orbit/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Baixar|Salvar/i })).not.toBeInTheDocument();

    resultCard.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("inspect_media", {
        url: "https://www.youtube.com/watch?v=orbit"
      });
    });
  });

  it("informa que a busca pode retornar menos de seis resultados", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Pesquisar por título" }));

    expect(screen.getByText(/A busca mostra até seis resultados disponíveis/i)).toBeInTheDocument();
  });

  it("solicita e exibe os seis primeiros resultados da busca por título", async () => {
    const user = userEvent.setup();
    const results = Array.from({ length: 6 }, (_, index) => ({
      title: `Resultado ${index + 1}`,
      url: `https://www.youtube.com/watch?v=result-${index + 1}`,
      thumbnail: "",
      channel: "Canal Orbit",
      duration: 180
    }));
    invokeMock.mockImplementation((command: string) => {
      if (command === "search_youtube") return Promise.resolve(results);
      return Promise.resolve();
    });
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Pesquisar por título" }));
    await user.type(screen.getByLabelText("Título ou artista"), "Orbit");
    await user.click(screen.getByRole("button", { name: "Buscar" }));

    await screen.findByRole("button", { name: "Selecionar Resultado 6" });
    expect(invokeMock).toHaveBeenCalledWith("search_youtube", { query: "Orbit", limit: 6 });
    expect(screen.getAllByRole("button", { name: /Selecionar Resultado \d/ })).toHaveLength(6);
  });

  it("mantém os resultados em cards compactos após selecionar uma versão", async () => {
    const user = userEvent.setup();
    invokeMock.mockImplementation((command: string) => {
      if (command === "search_youtube") {
        return Promise.resolve([
          {
            title: "Versão de Estúdio",
            url: "https://www.youtube.com/watch?v=studio",
            thumbnail: "https://example.com/studio.jpg",
            channel: "Artista Orbit",
            duration: 183
          },
          {
            title: "Versão Ao Vivo",
            url: "https://www.youtube.com/watch?v=live",
            thumbnail: "https://example.com/live.jpg",
            channel: "Artista Orbit",
            duration: 201
          }
        ]);
      }
      if (command === "inspect_media") return Promise.resolve(inspectedMedia);
      return Promise.resolve();
    });
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Pesquisar por título" }));
    await user.type(screen.getByLabelText("Título ou artista"), "Orbit");
    await user.click(screen.getByRole("button", { name: "Buscar" }));
    await user.click(await screen.findByRole("button", { name: "Selecionar Versão de Estúdio" }));

    const resultsPanel = screen.getByRole("heading", { name: "Resultados encontrados" }).closest("section");
    expect(resultsPanel).toHaveClass("search-results", "compact");
    const selectedCard = screen.getByRole("button", { name: "Selecionar Versão de Estúdio" });
    expect(selectedCard).toHaveClass("selected");
    expect(selectedCard).toHaveAttribute("aria-pressed", "true");
    expect(within(selectedCard).getByText("Artista Orbit")).toBeInTheDocument();
    expect(within(selectedCard).getByText("3:03")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Selecionar Versão Ao Vivo" })).toBeEnabled();
  });

  it("permite trocar a seleção enquanto a inspeção está pendente", async () => {
    const user = userEvent.setup();
    let resolveFirstInspection: (value: typeof inspectedMedia) => void;
    const firstInspection = new Promise<typeof inspectedMedia>((resolve) => { resolveFirstInspection = resolve; });
    let resolveSecondInspection: (value: typeof inspectedMedia) => void;
    const secondInspection = new Promise<typeof inspectedMedia>((resolve) => { resolveSecondInspection = resolve; });
    invokeMock.mockImplementation((command: string, args?: { url?: string }) => {
      if (command === "search_youtube") {
        return Promise.resolve([
          { title: "Primeira versão", url: "https://www.youtube.com/watch?v=first", thumbnail: "", channel: "Canal", duration: 120 },
          { title: "Segunda versão", url: "https://www.youtube.com/watch?v=second", thumbnail: "", channel: "Canal", duration: 180 }
        ]);
      }
      if (command === "inspect_media") return args?.url?.includes("first") ? firstInspection : secondInspection;
      return Promise.resolve();
    });
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Pesquisar por título" }));
    await user.type(screen.getByLabelText("Título ou artista"), "Orbit");
    await user.click(screen.getByRole("button", { name: "Buscar" }));
    await user.click(await screen.findByRole("button", { name: "Selecionar Primeira versão" }));
    expect(screen.getByText("Carregando opções disponíveis.")).toBeInTheDocument();

    const secondCard = screen.getByRole("button", { name: "Selecionar Segunda versão" });
    await user.click(secondCard);

    expect(secondCard).toBeEnabled();
    expect(secondCard).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Selecionar Primeira versão" })).toHaveAttribute("aria-pressed", "false");
    expect(invokeMock).toHaveBeenCalledWith("inspect_media", { url: "https://www.youtube.com/watch?v=first" });
    expect(invokeMock).toHaveBeenCalledWith("inspect_media", { url: "https://www.youtube.com/watch?v=second" });

    resolveFirstInspection!(inspectedMedia);
    resolveSecondInspection!(inspectedMedia);
  });

  it("ignora os dados de inspeção antigos após trocar de resultado", async () => {
    const user = userEvent.setup();
    const firstMedia = { ...inspectedMedia, url: "https://www.youtube.com/watch?v=first", title: "Primeira versão" };
    const secondMedia = { ...inspectedMedia, url: "https://www.youtube.com/watch?v=second", title: "Segunda versão" };
    let resolveFirstInspection: (value: typeof inspectedMedia) => void;
    const firstInspection = new Promise<typeof inspectedMedia>((resolve) => { resolveFirstInspection = resolve; });
    let resolveSecondInspection: (value: typeof inspectedMedia) => void;
    const secondInspection = new Promise<typeof inspectedMedia>((resolve) => { resolveSecondInspection = resolve; });
    invokeMock.mockImplementation((command: string, args?: { url?: string }) => {
      if (command === "search_youtube") {
        return Promise.resolve([
          { title: "Primeira versão", url: firstMedia.url, thumbnail: "", channel: "Canal", duration: 120 },
          { title: "Segunda versão", url: secondMedia.url, thumbnail: "", channel: "Canal", duration: 180 }
        ]);
      }
      if (command === "inspect_media") return args?.url === firstMedia.url ? firstInspection : secondInspection;
      return Promise.resolve();
    });
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Pesquisar por título" }));
    await user.type(screen.getByLabelText("Título ou artista"), "Orbit");
    await user.click(screen.getByRole("button", { name: "Buscar" }));
    await user.click(await screen.findByRole("button", { name: "Selecionar Primeira versão" }));
    await user.click(screen.getByRole("button", { name: "Selecionar Segunda versão" }));

    resolveSecondInspection!(secondMedia);
    expect(await screen.findByRole("heading", { level: 2, name: "Segunda versão" })).toBeInTheDocument();
    resolveFirstInspection!(firstMedia);
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 2, name: "Segunda versão" })).toBeInTheDocument();
      expect(screen.queryByRole("heading", { level: 2, name: "Primeira versão" })).not.toBeInTheDocument();
    });
  });

  it("oferece a playlist como escolha contextual após analisar uma URL com lista", async () => {
    const user = userEvent.setup();
    const playlistUrl = "https://www.youtube.com/watch?v=orbit&list=PL-orbit";
    render(<App />);

    expect(screen.queryByRole("tab", { name: "Playlist" })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Link do YouTube"), playlistUrl);
    await user.click(screen.getByRole("button", { name: "Analisar link" }));
    await screen.findByText("Vídeo Orbit");
    expect(screen.getByRole("button", { name: "Usar como playlist" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Usar como playlist" }));
    expect(screen.getByLabelText("Formato de áudio")).toHaveValue("audio_mp3");
    await user.click(screen.getByRole("button", { name: "Baixar playlist inteira" }));

    expect(invokeMock).toHaveBeenCalledWith("start_download", {
      request: {
        input: playlistUrl,
        mode: "playlist",
        profileId: "audio_mp3",
        outputPath: null
      }
    });
  });

  it("envia a URL inspecionada e o formato escolhido ao iniciar o download", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.type(screen.getByLabelText("Link do YouTube"), "https://youtu.be/orbit");
    await user.click(screen.getByRole("button", { name: "Analisar link" }));
    await screen.findByText("Vídeo Orbit");
    await user.click(screen.getByRole("button", { name: /MP4.*1080p/i }));
    await user.click(screen.getByRole("button", { name: /Salvar vídeo MP4/i }));

    expect(invokeMock).toHaveBeenCalledWith("start_download", {
      request: {
        input: "https://www.youtube.com/watch?v=orbit",
        mode: "video",
        selectedFormatId: "video:137",
        outputPath: null
      }
    });
  });

  it("envia a conversão MP3 selecionada como um formato validado", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.type(screen.getByLabelText("Link do YouTube"), "https://youtu.be/orbit");
    await user.click(screen.getByRole("button", { name: "Analisar link" }));
    await screen.findByText("Vídeo Orbit");
    await user.click(screen.getByRole("button", { name: /Áudio.*MP3.*192 kbps/i }));
    await user.click(screen.getByRole("button", { name: "Salvar MP3" }));

    expect(invokeMock).toHaveBeenCalledWith("start_download", {
      request: {
        input: "https://www.youtube.com/watch?v=orbit",
        mode: "audio",
        selectedFormatId: "audio:mp3",
        outputPath: null
      }
    });
  });

  it("limpa somente o formulário concluído e mantém a pasta de saída", async () => {
    const user = userEvent.setup();
    openMock.mockResolvedValue("/Users/orbit/Downloads");
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Selecionar pasta" }));
    await user.type(screen.getByLabelText("Link do YouTube"), "https://youtu.be/orbit");
    await user.click(screen.getByRole("button", { name: "Analisar link" }));
    await screen.findByText("Vídeo Orbit");
    await user.click(screen.getByRole("button", { name: /MP4.*1080p/i }));
    await user.click(screen.getByRole("button", { name: /Salvar vídeo MP4/i }));
    listeners.get("download-complete")?.({ payload: { outputPath: "/Users/orbit/Downloads/video" } });

    expect(await screen.findByRole("heading", { name: "Download concluído" })).toBeInTheDocument();
    expect(screen.getByText("/Users/orbit/Downloads/video")).toBeInTheDocument();
    expect(screen.getByText("Vídeo Orbit", { selector: "strong" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Vídeo Orbit" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Link do YouTube")).toHaveValue("");
    expect(screen.getByDisplayValue("/Users/orbit/Downloads")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Novo download" }));
    expect(screen.queryByRole("heading", { name: "Download concluído" })).not.toBeInTheDocument();
  });

  it("mantém a mídia e o destino após erro no download", async () => {
    const user = userEvent.setup();
    openMock.mockResolvedValue("/Users/orbit/Downloads");
    invokeMock.mockImplementation((command: string) => {
      if (command === "inspect_media") return Promise.resolve(inspectedMedia);
      if (command === "start_download") return Promise.reject(new Error("falha de rede"));
      return Promise.resolve();
    });
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Selecionar pasta" }));
    await user.type(screen.getByLabelText("Link do YouTube"), "https://youtu.be/orbit");
    await user.click(screen.getByRole("button", { name: "Analisar link" }));
    await screen.findByText("Vídeo Orbit");
    await user.click(screen.getByRole("button", { name: /MP4.*1080p/i }));
    await user.click(screen.getByRole("button", { name: /Salvar vídeo MP4/i }));

    expect(await screen.findByText(/Erro no download/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Vídeo Orbit" })).toBeInTheDocument();
    expect(screen.getByLabelText("Link do YouTube")).toHaveValue("https://youtu.be/orbit");
    expect(screen.getByDisplayValue("/Users/orbit/Downloads")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Download concluído" })).not.toBeInTheDocument();
  });

  it("preserva destino e mostra progresso após uma análise", async () => {
    const user = userEvent.setup();
    openMock.mockResolvedValue("/Users/orbit/Downloads");
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Selecionar pasta" }));
    expect(await screen.findByDisplayValue("/Users/orbit/Downloads")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Link do YouTube"), "https://youtu.be/orbit");
    await user.click(screen.getByRole("button", { name: "Analisar link" }));
    await screen.findByText("Vídeo Orbit");

    fireEvent.click(screen.getByRole("button", { name: "Ativar tema claro" }));
    expect(window.localStorage.getItem("orbit-save-theme")).toBe("light");
    listeners.get("download-progress")?.({
      payload: { kind: "downloading", percent: 58, speedStr: "2 MiB/s", etaStr: "00:10", title: "Vídeo Orbit" }
    });

    expect(await screen.findByText("58%")).toBeInTheDocument();
    expect(screen.getByText("2 MiB/s")).toBeInTheDocument();
    expect(screen.getByDisplayValue("/Users/orbit/Downloads")).toBeInTheDocument();
  });
});
