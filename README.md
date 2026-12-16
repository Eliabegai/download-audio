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

O workflow cria um commit de candidato em uma branch temporária `release-candidates/`, valida o runtime Windows e os três builds nativos nesse commit versionado e só então promove `main` e cria a tag com um push atômico. Falhas deixam somente a branch candidata para inspeção e limpeza; depois de uma publicação bem-sucedida, o workflow remove essa branch temporária. `main` e tags permanecem inalterados. Pushes diretos de tags `v*` não publicam releases.

A publicação mantém um gate estrito: os artefatos verificados do preflight são promovidos para uma GitHub Release em rascunho, sem recompilação. O workflow baixa e verifica novamente os arquivos desse rascunho antes de publicá-lo, portanto a primeira versão visível contém o conjunto completo de arquivos. Falhas antes da promoção deixam apenas a branch candidata; após a promoção, a tag existe e uma falha transitória de publicação deve ser reexecutada para a mesma tag. Se exigir mudança de fonte, não mova nem recrie a tag: corrija `main`, valide e publique uma nova versão de patch. Uma alteração em `main` durante o preflight faz a promoção abortar; congele merges durante a execução e reinicie a release com a nova base.

A release contém estes downloads, cada um acompanhado por seu arquivo `.sha256`:

- `Downloader-Pro-macos-arm64.dmg` para macOS Apple Silicon. O `.app` inclui Python, `yt-dlp`, FFmpeg, Node.js e todos os scripts da bridge, incluindo `tauri_bridge.py`.
- `Downloader-Pro-macos-x64.dmg` para macOS Intel, com o mesmo conjunto de runtime compilado para Intel.
- `Downloader-Pro-windows-x64.exe` para Windows x64. Este executável portátil inclui Python, yt-dlp, FFmpeg e Node.js; o computador de destino não precisa dessas instalações.

Os bundles macOS recebem assinatura ad-hoc para preservar a integridade do conteúdo depois do staging, mas permanecem sem assinatura Developer ID nem notarização. Portanto, o runtime é funcional sem dependências instaladas pelo usuário, porém o macOS pode exibir um aviso do Gatekeeper até que uma identidade Developer ID e a notarização da Apple sejam configuradas. O Windows também pode exibir um aviso do SmartScreen. Baixe somente pela GitHub Release oficial e confira o arquivo `.sha256` correspondente antes de abrir o download.

Para verificar um checksum no macOS, execute `shasum -a 256 -c arquivo.sha256`. No Windows, execute `Get-FileHash .\arquivo.exe -Algorithm SHA256` e compare o valor com o conteúdo de `arquivo.exe.sha256`.

### Manutenção do runtime portátil

O runtime Windows usa entradas imutáveis e verifica SHA-256 antes de cada extração: Python `3.12.10` (`4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3`), FFmpeg BtbN Auto-Build `2026-12-14 12:45`, release `autobuild-2026-12-14-12-45`, asset `879642336`, arquivo `ffmpeg-N-129980-g60a52807d7-win64-gpl.zip` (206212218 bytes) (`c161229e3f27315f0749fb5e88ecf9f7773c713cf3c62a8228e56e57c75707c0`), Node.js `22.14.0` (`55b639295920b219bb2acbcfa00f90393a2789095b7323f79475c9f34795f217`) e wheel `pip 24.3.1` (`3790624780082365f47549d032f3770eeb2b1e8bd1f7b2e02dace1afa361b4ed`). As dependências Python embarcadas vêm de `requirements.windows.lock`, com hashes obrigatórios.

Para atualizar deliberadamente qualquer entrada, escolha uma versão upstream exata, obtenha e confira seu SHA-256, atualize URL/identificador e hash em `scripts/prepare-windows-bundle.ps1`, regenere a lockfile no Windows com `uv pip compile --python 3.12 --python-platform windows --generate-hashes --output-file requirements.windows.lock requirements.txt`, atualize estes registros e execute a validação completa do runtime Windows em revisão. Não substitua por URLs `latest` ou hashes não revisados. O `yt-dlp` pré-lançamento é necessário para a compatibilidade atual; se seu artefato desaparecer, regenere e revise a lockfile antes da próxima release.

BtbN pode remover autobuilds antigos. O workflow **Release Guardrails** executa a preparação real do runtime Windows diariamente e em pull requests, com cache de downloads indexado pelos pins, para detectar uma URL removida ou um hash inválido antes de uma release. Essa validação agendada do runtime Windows é a detecção preventiva da disponibilidade do pin. Quando essa validação falhar por indisponibilidade do FFmpeg, escolha um novo asset BtbN disponível, revise sua licença e SHA-256, atualize a URL, o identificador e o hash acima, e valide novamente o runtime antes de aprovar a mudança. A ferramenta de lint também é fixa em `rhysd/actionlint:1.7.7@sha256:887a259a5a534f3c4f36cb02dca341673c6089431057242cdc931e9f133147e9`; o PSScriptAnalyzer é fixo em `1.25.0`.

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

1. Abrir o app localmente na raiz do projeto:

   ```bash
   npm run tauri:dev
   ```

2. No modo padrão, cole uma URL do YouTube e clique em **Analisar link**.
3. Escolha uma das opções reais de áudio ou vídeo retornadas para aquela mídia e depois clique em **Salvar**.
4. Para encontrar uma música pelo nome, use **Pesquisar por título**. A busca apenas mostra resultados: escolha um resultado antes de analisar formatos ou baixar.
5. Quando uma URL analisada contiver uma playlist, o app oferece **Usar como playlist** como escolha secundária. Escolha essa opção para baixar a playlist inteira em áudio; uma URL normal mantém o caminho de mídia única.
6. Escolha uma pasta de saída, se necessário. Sem uma pasta escolhida, o app usa Downloads.

Durante o download, o app mostra status acessível, barra de progresso, velocidade, ETA, contador de itens de playlist e logs. Após concluir ou ocorrer erro, a mídia, o formato escolhido, a pasta e o contexto para tentar novamente continuam visíveis.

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
