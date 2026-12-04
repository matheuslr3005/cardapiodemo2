#!/usr/bin/env bash
# Abre o servidor do piloto e um túnel HTTPS temporário (Cloudflare) para testar no celular.
# Uso: ./scripts/abrir-tunel.sh        (mostra os dois endereços; Ctrl+C no terminal NÃO derruba, use ./scripts/abrir-tunel.sh parar)
# O programa cloudflared é baixado do GitHub oficial da Cloudflare para ferramentas/tunel/ (fora do sistema) e conferido pelo código de verificação (sha256).
set -euo pipefail
cd "$(dirname "$0")/.."
pasta="ferramentas/tunel"; mkdir -p "$pasta"
porta="${PORT:-5180}"

if [ "${1:-}" = "parar" ]; then
  pkill -f "cloudflared tunnel" 2>/dev/null || true
  pkill -f "server/server.js" 2>/dev/null || true
  echo "Túnel e servidor parados."; exit 0
fi

# 1) programa do túnel
if [ ! -x "$pasta/cloudflared" ]; then
  arq="cloudflared-darwin-amd64.tgz"; [ "$(uname -m)" = "arm64" ] && arq="cloudflared-darwin-arm64.tgz"
  echo "Baixando $arq (cerca de 20 MB) de github.com/cloudflare/cloudflared…"
  versao=$(curl -fsS https://api.github.com/repos/cloudflare/cloudflared/releases/latest | python3 -c "import json,sys;print(json.load(sys.stdin)['tag_name'])")
  curl -fsSL -o "$pasta/$arq" "https://github.com/cloudflare/cloudflared/releases/download/$versao/$arq"
  esperado=$(curl -fsS https://api.github.com/repos/cloudflare/cloudflared/releases/latest | python3 -c "
import json,sys
for a in json.load(sys.stdin)['assets']:
    if a['name']=='$arq': print(a.get('digest','').replace('sha256:',''))")
  obtido=$(shasum -a 256 "$pasta/$arq" | cut -d' ' -f1)
  if [ -z "$esperado" ] || [ "$esperado" != "$obtido" ]; then echo "Código de verificação não confere. Abortando."; rm -f "$pasta/$arq"; exit 1; fi
  tar -xzf "$pasta/$arq" -C "$pasta" && rm -f "$pasta/$arq"
fi

# 2) servidor
if ! curl -fsS -m 3 "http://localhost:$porta/api/saude" >/dev/null 2>&1; then
  nohup npm start > "$pasta/servidor.log" 2>&1 &
  for _ in $(seq 1 20); do curl -fsS -m 2 "http://localhost:$porta/api/saude" >/dev/null 2>&1 && break; sleep 0.5; done
fi

# 3) túnel
pkill -f "cloudflared tunnel" 2>/dev/null || true
: > "$pasta/tunel.log"
nohup "$pasta/cloudflared" tunnel --no-autoupdate --protocol http2 --url "http://localhost:$porta" > "$pasta/tunel.log" 2>&1 &
url=""
for _ in $(seq 1 30); do url=$(grep -o "https://[a-z0-9-]*\.trycloudflare\.com" "$pasta/tunel.log" | head -1 || true); [ -n "$url" ] && break; sleep 1; done
[ -n "$url" ] || { echo "O túnel não abriu. Veja $pasta/tunel.log"; exit 1; }
echo "$url" > "$pasta/tunel.url"
# mantém o Mac acordado enquanto o túnel estiver aberto
nohup caffeinate -i -w "$(pgrep -f 'cloudflared tunnel' | head -1)" >/dev/null 2>&1 &
sleep 4
echo
echo "Comprador (cardápio): $url/?mesa=5"
echo "Lojista (painel):     $url/lojista"
echo "Para fechar tudo:     ./scripts/abrir-tunel.sh parar"
