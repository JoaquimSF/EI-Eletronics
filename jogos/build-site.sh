#!/bin/sh
# Gera a pasta site/ (versão para hospedar no Netlify) a partir de index.html e da pasta pwa/.
cd "$(dirname "$0")"
mkdir -p site/icons
{
  printf '<!doctype html>\n<html lang="pt-BR">\n<head>\n<meta charset="utf-8">\n'
  printf '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n'
  printf '<meta name="theme-color" content="#ffd23f">\n'
  printf '<meta name="description" content="Cidade Dorme e Impostor para jogar com os amigos, cada um no seu celular.">\n'
  printf '<link rel="manifest" href="manifest.webmanifest">\n'
  printf '<link rel="icon" type="image/png" sizes="32x32" href="icons/favicon-32.png">\n'
  printf '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">\n'
  printf '<meta name="mobile-web-app-capable" content="yes">\n'
  printf '<meta name="apple-mobile-web-app-capable" content="yes">\n'
  printf '<meta name="apple-mobile-web-app-title" content="Noite de Jogos">\n'
  printf '<meta name="apple-mobile-web-app-status-bar-style" content="default">\n'
  printf '</head>\n<body>\n'
  cat index.html
  printf '\n</body>\n</html>\n'
} > site/index.html
cp pwa/manifest.webmanifest pwa/sw.js site/
cp pwa/icons/*.png site/icons/
echo "site/ gerado (index.html, manifest.webmanifest, sw.js, icons/)"
