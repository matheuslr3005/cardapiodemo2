#!/usr/bin/env bash
# Deixa os .usdz da realidade aumentada do iPhone ~4x menores e confere se o ARKit aceita.
# Fluxo: 1) abrir ferramentas/ar-lab (gera os .usdz com o conversor do model-viewer, salvos em restaurantes/<r>/ar/)
#        2) rodar este script: converte o texto do USD para binário (usdcat) e reempacota (usdzip).
# Usa as ferramentas de USD que já vêm no macOS (usdcat, usdzip, usdchecker).
# Uso: scripts/otimizar-usdz.sh lax-burguer
set -euo pipefail
slug="${1:?Informe o restaurante, ex.: scripts/otimizar-usdz.sh lax-burguer}"
pasta="$(cd "$(dirname "$0")/.." && pwd)/restaurantes/$slug/ar"
trabalho="$(mktemp -d)"
trap 'rm -rf "$trabalho"' EXIT
for f in "$pasta"/*.usdz; do
  id="$(basename "$f" .usdz)"
  mkdir -p "$trabalho/$id/src"
  unzip -q -o "$f" -d "$trabalho/$id/src"
  if [ ! -f "$trabalho/$id/src/model.usda" ]; then echo "$id: já está otimizado ou não tem model.usda, pulei"; continue; fi
  (cd "$trabalho/$id/src" && usdcat model.usda --flatten -o ../model.usdc 2>/dev/null)
  (cd "$trabalho/$id" && usdzip out.usdz model.usdc 2>/dev/null)
  if usdchecker --arkit "$trabalho/$id/out.usdz" 2>&1 | grep -q "Success!"; then
    antes=$(stat -f%z "$f"); cp "$trabalho/$id/out.usdz" "$f"
    echo "$id: $((antes / 1024)) KB -> $(($(stat -f%z "$f") / 1024)) KB (ARKit ok)"
  else
    echo "$id: o ARKit recusou o arquivo otimizado, mantive o original"
  fi
done
