#!/bin/sh
# Gera site/index.html (versão para hospedar em qualquer lugar) a partir de index.html (versão do Claude).
cd "$(dirname "$0")"
mkdir -p site
{
  printf '<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n<meta name="theme-color" content="#10121f">\n</head>\n<body>\n'
  cat index.html
  printf '\n</body>\n</html>\n'
} > site/index.html
echo "site/index.html gerado"
