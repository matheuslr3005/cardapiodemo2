#!/usr/bin/env bash
# Transforma o vídeo de um prato girando numa base giratória em fotos 360° para o cardápio.
#
# Uso:
#   scripts/video-para-360.sh <restaurante> <id-do-prato> <video> [opções]
#
# Exemplo:
#   scripts/video-para-360.sh wish-burger wish-duplo ~/Movies/duplo.mp4 --inicio 1.5 --fim 17
#
# Opções:
#   --quadros N    quantidade de fotos (padrão 36)
#   --largura PX   largura final de cada foto (padrão 1000)
#   --inicio S     segundo em que a volta começa (corta o começo parado)
#   --fim S        segundo em que a volta termina (corta o final parado)
#   --qualidade Q  qualidade JPG de 2 (melhor) a 10 (menor); padrão 4
#
# O vídeo deve ter UMA volta completa, em velocidade constante. As fotos são tiradas a
# intervalos iguais e a última não repete a primeira, então o giro fecha sem "travada".

set -euo pipefail

uso() { sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'; exit "${1:-1}"; }
erro() { echo "Erro: $*" >&2; exit 1; }

[[ "${1:-}" == "-h" || "${1:-}" == "--help" ]] && uso 0
[[ $# -lt 3 ]] && uso 1

restaurante="$1"; prato="$2"; video="$3"; shift 3

quadros=36; largura=1000; inicio=""; fim=""; qualidade=4
while [[ $# -gt 0 ]]; do
  case "$1" in
    --quadros)   quadros="${2:-}";   shift 2 ;;
    --largura)   largura="${2:-}";   shift 2 ;;
    --inicio)    inicio="${2:-}";    shift 2 ;;
    --fim)       fim="${2:-}";       shift 2 ;;
    --qualidade) qualidade="${2:-}"; shift 2 ;;
    *) erro "opção desconhecida: $1" ;;
  esac
done

command -v ffmpeg  >/dev/null || erro "ffmpeg não encontrado."
command -v ffprobe >/dev/null || erro "ffprobe não encontrado."

[[ "$restaurante" =~ ^[a-z0-9-]+$ ]] || erro "o restaurante deve ter só letras minúsculas, números e hífen."
[[ "$prato"       =~ ^[a-z0-9-]+$ ]] || erro "o id do prato deve ter só letras minúsculas, números e hífen."
[[ "$quadros"   =~ ^[0-9]+$ ]] && (( quadros >= 8 && quadros <= 99 )) || erro "--quadros deve ficar entre 8 e 99."
[[ "$largura"   =~ ^[0-9]+$ ]] && (( largura >= 200 )) || erro "--largura deve ser um número maior que 200."
[[ "$qualidade" =~ ^[0-9]+$ ]] && (( qualidade >= 2 && qualidade <= 10 )) || erro "--qualidade deve ficar entre 2 e 10."
[[ -f "$video" ]] || erro "vídeo não encontrado: $video"

raiz="$(cd "$(dirname "$0")/.." && pwd)"
pasta_restaurante="$raiz/restaurantes/$restaurante"
[[ -d "$pasta_restaurante" ]] || erro "o restaurante '$restaurante' não existe em restaurantes/."

destino="$pasta_restaurante/spin/$prato"
if [[ -d "$destino" ]] && compgen -G "$destino/*.jpg" >/dev/null; then
  erro "já existem fotos em restaurantes/$restaurante/spin/$prato. Apague a pasta ou use outro id."
fi

duracao_total="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$video")"
[[ -n "$duracao_total" && "$duracao_total" != "N/A" ]] || erro "não consegui ler a duração do vídeo."

ini="${inicio:-0}"
fim_s="${fim:-$duracao_total}"
duracao="$(awk -v a="$ini" -v b="$fim_s" 'BEGIN { printf "%.4f", b - a }')"
awk -v d="$duracao" 'BEGIN { exit !(d > 2) }' || erro "o trecho escolhido tem menos de 2 segundos (início $ini, fim $fim_s)."

mkdir -p "$destino"
trap 'rmdir "$destino" 2>/dev/null || true' ERR

echo "Vídeo: $video"
echo "Trecho: ${ini}s a ${fim_s}s (${duracao}s) -> $quadros fotos de ${largura}px"

# fps = quadros / duração: as fotos saem a intervalos iguais, sem repetir a primeira no fim.
ffmpeg -v error -y -ss "$ini" -t "$duracao" -i "$video" \
  -vf "fps=${quadros}/${duracao},scale=${largura}:-2:flags=lanczos" \
  -frames:v "$quadros" -q:v "$qualidade" -pix_fmt yuvj420p \
  "$destino/%02d.jpg"

gerados="$(find "$destino" -name '*.jpg' | wc -l | tr -d ' ')"
(( gerados == quadros )) || erro "esperava $quadros fotos e gerei $gerados. Confira o vídeo e o trecho."

tamanho="$(du -sh "$destino" | cut -f1)"
echo "Pronto: $gerados fotos em restaurantes/$restaurante/spin/$prato ($tamanho)"
echo
echo "Cole no menu.json, dentro do item do prato:"
echo
cat <<EOF
      "photo": "spin/$prato/01.jpg",
      "view": { "type": "spin", "folder": "spin/$prato", "frames": $quadros, "ext": "jpg" }
EOF
