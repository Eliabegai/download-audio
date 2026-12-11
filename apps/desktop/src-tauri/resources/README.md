Este arquivo mantém o diretório de recursos do Tauri disponível para builds macOS.

No Windows, o pipeline gera neste diretório o runtime portátil (Python, yt-dlp,
FFmpeg, Node.js e scripts) antes de anexá-lo ao executável. Esses arquivos são
artefatos locais de build e permanecem ignorados pelo Git.
