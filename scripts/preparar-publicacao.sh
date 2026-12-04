#!/usr/bin/env bash
# Monta a pasta _publicar/<restaurante>/ só com o que um cliente precisa para ir ao ar.
# Assim você nunca sobe sem querer os outros clientes, o backup ou o material de vendas.
#
# Uso:
#   scripts/preparar-publicacao.sh <restaurante> [--indexar]
#
# Depois, envie o arquivo _publicar/<restaurante>.zip no Cloudflare Pages (Upload assets) ou no Netlify Drop.
# Por padrão a cópia leva um aviso para o Google não listar o site (bom para protótipos).
# Use --indexar na versão final do cliente, se quiser que o site apareça em buscas.
#
# Rode de novo sempre que mudar o código ou o cardápio: a pasta é refeita do zero.

set -euo pipefail

erro() { echo "Erro: $*" >&2; exit 1; }

[[ $# -ge 1 ]] || { sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }
restaurante="$1"; indexar="${2:-}"
[[ "$restaurante" =~ ^[a-z0-9-]+$ ]] || erro "o restaurante deve ter só letras minúsculas, números e hífen."
[[ -z "$indexar" || "$indexar" == "--indexar" ]] || erro "opção desconhecida: $indexar"

raiz="$(cd "$(dirname "$0")/.." && pwd)"
origem="$raiz/restaurantes/$restaurante"
[[ -d "$origem" ]] || erro "o restaurante '$restaurante' não existe em restaurantes/."

destino="$raiz/_publicar/$restaurante"
rm -rf "$destino"
mkdir -p "$destino/restaurantes"

cp -R "$raiz/css" "$raiz/js" "$destino/"
cp "$raiz/index.html" "$destino/index.html"
rsync -a --exclude qrcodes --exclude .DS_Store "$origem" "$destino/restaurantes/"

# o site abre direto neste restaurante, sem precisar do ?r= no endereço
sed -i '' "s#<meta name=\"restaurante-padrao\" content=\"[a-z0-9-]*\">#<meta name=\"restaurante-padrao\" content=\"$restaurante\">#" "$destino/index.html"
grep -q "content=\"$restaurante\"" "$destino/index.html" || erro "não consegui definir o restaurante padrão no index.html."

if [[ "$indexar" != "--indexar" ]]; then
  sed -i '' 's#<meta name="theme-color" content="\#ffffff">#&\n  <meta name="robots" content="noindex, nofollow">#' "$destino/index.html"
fi

arquivos="$(find "$destino" -type f | wc -l | tr -d ' ')"
tamanho="$(du -sh "$destino" | cut -d$'\t' -f1)"

# O Cloudflare mantém o nome da pasta ao receber uma pasta arrastada, e o site fica numa subpasta
# (o endereço principal dá 404). O .zip tem os arquivos direto na raiz e evita isso.
zip_arquivo="$raiz/_publicar/$restaurante.zip"
rm -f "$zip_arquivo"
(cd "$destino" && zip -qr -X "$zip_arquivo" . -x "*.DS_Store")
conteudo_zip="$(unzip -l "$zip_arquivo")"
grep -qE ' index\.html$' <<<"$conteudo_zip" || erro "o .zip ficou sem index.html na raiz."

echo "Pronto: $arquivos arquivos ($tamanho) em _publicar/$restaurante"
echo "Arquivo para enviar: _publicar/$restaurante.zip"
[[ "$indexar" == "--indexar" ]] && echo "Os buscadores PODEM listar este site." || echo "Os buscadores foram avisados para NÃO listar este site."
echo "Envie o .zip no Cloudflare Pages (Upload assets) ou arraste-o no Netlify Drop."
