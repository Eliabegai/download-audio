# Downloader Pro (Tauri + Python bridge)

Aplicativo desktop para download de YouTube com:

- áudio
- vídeo
- playlist (áudio)
- busca direta no app (limitada a 5 resultados)
- preview com título e thumbnail

Motor de download usa `yt-dlp` via bridge Python.
Interface usa `React + TypeScript + Tauri v2`.

---

## Requisitos

- Node.js `^20.19.0 || >=22.12.0`
- npm
- Rust 1.88+ (toolchain estável) + Cargo
- Python 3.9+
- FFmpeg no `PATH`

### Instalação do FFmpeg (exemplos)

- **Windows**

  ```bash
  winget install "FFmpeg (Essentials Build)"
  ```

- **macOS**

  ```bash
  brew install ffmpeg
  ```

- **Linux (Debian/Ubuntu)**

  ```bash
  sudo apt update
  sudo apt install ffmpeg
  ```

---

## Setup rápido (novo ambiente)

No diretório raiz do projeto:

```bash
pip install -r requirements.txt
npm run desktop:install
```

Isso instala dependências Python e frontend desktop.

---

## Comandos principais (raiz do projeto)

Sem `--prefix` manual:

```bash
npm run dev
npm run build
npm run preview
npm run tauri:dev
npm run tauri:build
```

### O que cada comando faz

- `npm run dev`: sobe somente Vite (frontend web local)
- `npm run tauri:dev`: abre app desktop Tauri com hot reload
- `npm run build`: build frontend (`apps/desktop/dist`)
- `npm run tauri:build`: gera build desktop empacotado

---

## Releases pelo GitHub Actions

A publicação é iniciada exclusivamente pelo botão **Run workflow** do workflow **Create Release** na aba **Actions** do GitHub. Execute-o na branch `main` e informe uma versão sem o prefixo `v`, usando versão semântica simples, por exemplo `2.6.0`.

O workflow valida a versão, confirma que a tag `vX.Y.Z` ainda não existe e que o checkout corresponde à ponta atual de `main`. Se a tag já existir, a execução é rejeitada antes de publicar qualquer release. Em seguida, sincroniza a versão em `apps/desktop/package.json`, `apps/desktop/src-tauri/tauri.conf.json` e `apps/desktop/src-tauri/Cargo.toml`, faz o commit em `main` e cria a tag anotada `vX.Y.Z` no mesmo commit. O trabalho reutilizável de build nativo e publicação depende dessa etapa e ocorre na mesma execução, produzindo uma única GitHub Release. Pushes comuns para `main` não publicam releases.

A release contém estes downloads, cada um acompanhado por seu arquivo `.sha256`:

- `Downloader-Pro-macos-arm64.dmg` para macOS Apple Silicon.
- `Downloader-Pro-macos-x64.dmg` para macOS Intel.
- `Downloader-Pro-windows-x64.exe` para Windows x64. Este executável portátil inclui Python, yt-dlp, FFmpeg e Node.js; o computador de destino não precisa dessas instalações.

Os builds são deliberadamente sem assinatura e sem notarização enquanto não há certificados. O macOS pode exibir um aviso do Gatekeeper e o Windows pode exibir um aviso do SmartScreen. Baixe somente pela GitHub Release oficial e confira o arquivo `.sha256` correspondente antes de abrir o download.

Para verificar um checksum no macOS, execute `shasum -a 256 -c arquivo.sha256`. No Windows, execute `Get-FileHash .\arquivo.exe -Algorithm SHA256` e compare o valor com o conteúdo de `arquivo.exe.sha256`.

### Manutenção de segurança

A dependência `glib 0.18.5` permanece fixada na revisão Git `3f8427a8b698b6a599e710fed6e36895b2bbcbef`, que retroporta o reparo de `gtk-rs/gtk-rs-core#1343` em `g_variant_get_child(&mut p, …)` para as vulnerabilidades `GHSA-wrw7-89jp-8q8g` e `RUSTSEC-2024-0429`. Mantenha esse patch até que a cadeia GTK Linux do Tauri suporte `glib 0.20+`; nesse ponto, revise e remova o patch.

---

## Build no Windows

### Pré-requisitos

- [Build Tools for Visual Studio](https://visualstudio.microsoft.com/visual-cpp-build-tools/) com o workload **"Desenvolvimento para desktop com C++"** (fornece o linker `link.exe` exigido pelo Rust MSVC). Instalação via PowerShell como administrador:

  ```powershell
  winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
  ```

  Depois da instalação, feche e reabra o terminal.

- Node.js `^20.19.0 || >=22.12.0` ou Deno (o `yt-dlp` precisa de um runtime JS para baixar do YouTube).
- FFmpeg (`winget install "FFmpeg (Essentials Build)"`).

### Criar o ambiente Python

```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
npm run desktop:install
```

### Atualizar dependências e gerar o build

O YouTube muda com frequência; atualize o `yt-dlp` no `requirements.txt` (ou reinstale no `.venv`) antes de cada build:

```powershell
.venv\Scripts\activate
python -m pip install -U --pre "yt-dlp[default]" yt-dlp-ejs
npm run tauri:build
```

`npm run tauri:build` monta um runtime portátil (Python, `yt-dlp`, FFmpeg, Node.js e os scripts de `src/`) e o grava dentro do executável. O outro computador não precisa ter Python, FFmpeg nem Node instalados.

Para usar sem instalador, copie este arquivo:

`apps/desktop/src-tauri/target/release/bundle/portable/Downloader Pro.exe`

Na primeira abertura ele extrai o runtime para `%LOCALAPPDATA%\Downloader Pro\runtime`. O `.exe` solto em `target/release/downloader_pro_desktop.exe`, copiado sem esse empacotamento, procura uma pasta `resources` ao lado dele e falha em outro PC.

O instalador continua em `apps/desktop/src-tauri/target/release/bundle/` (`msi/` e `nsis/`).

### Observações

- O modo de desenvolvimento (`npm run tauri:dev`) continua usando o `.venv` desta pasta.
- Atualizar o `yt-dlp` do `.venv` não atualiza o app já instalado. É preciso gerar o instalador de novo e reinstalá-lo.
- Se downloads falharem com `Requested format is not available` ou uma playlist terminar sem baixar nada, atualize o `yt-dlp` e gere um novo build.

---

## Fluxo de uso

1. Abrir app em dev:

   ```bash
   npm run tauri:dev
   ```

2. Informar URL YouTube ou termo.
3. Fazer preview ou busca.
4. Selecionar modo (`Audio`, `Video`, `Playlist Audio`).
5. Escolher pasta de saída (opcional).
6. Clicar em `Baixar`.

Durante download:

- spinner de loading
- barra de progresso
- velocidade/ETA
- contador de itens (playlist)
- logs de andamento

Após concluir:

- campo de entrada e resultados são limpos
- pasta de saída é mantida

---

## Cookies (opcional)

Se quiser melhorar compatibilidade com conteúdos restritos, adicione `cookies.txt` na raiz do projeto.
O bridge tenta usar esse arquivo automaticamente quando presente.

---

## Estrutura relevante

- `apps/desktop/` -> frontend e shell Tauri
- `apps/desktop/src-tauri/` -> comandos Rust
- `src/tauri_bridge.py` -> bridge Python para preview/search/download
- `src/functions_download.py` -> motor yt-dlp
- `src/format_profiles.py` -> perfis de formato

---

## Changelog da refatoração atual

Veja `CHANGELOG.md` para lista completa das mudanças feitas nesta migração/refino.
