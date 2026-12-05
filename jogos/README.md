# Noite de Jogos

Jogos de festa para jogar com os amigos, cada um no seu celular: **Cidade Dorme**, **Impostor** e **Nota**.

## Estrutura

| Arquivo | Para que serve |
|---|---|
| `index.html` | O jogo completo (tela inicial, Cidade Dorme, Impostor e Nota). Roda no claude.ai e em qualquer site. |
| `build-site.sh` | Gera `site/index.html`, a versão para hospedar (Netlify). Rode depois de mudar o `index.html`. |
| `site/` | Pasta que vai para "Noite de jogos" e para o Netlify: `index.html`, `manifest.webmanifest`, `sw.js` e `icons/`. |
| `pwa/` | Arquivos do app instalável (manifesto, abertura rápida e ícones). O `build-site.sh` copia para `site/`. |
| `firestore.rules` | Regras de segurança do banco no Firebase (colar em Firestore → Regras). |
| `testes/` | Teste ponta a ponta com 6 jogadores (`node jogos/testes/test.js`). Veja `testes/README.md`. |
| `prototipos/` | Modelos e testes de visual e transições usados para aprovar o design. Não fazem parte do jogo. |

## Identidade de cada tela

- **Tela inicial:** estilo "Divertido" (amarelo, bordas grossas, cartas que viram ao arrastar).
- **Cidade Dorme:** "Quadro do caso" (mural de cortiça, polaroids, fichas). Entra com a transição da pasta confidencial.
- **Impostor:** "Silhuetas" (preto, silhuetas, "?" coral). Entra com a transição do holofote.
- **Nota:** "Boletim" (caderno quadriculado, caneta vermelha, post-its). Entra com a transição Carta da nota. Perguntas da casa em `prototipos/nota-perguntas.md`. No código o jogo ainda se chama `duvido` (nome interno, invisível para o jogador).

## Publicar uma atualização

1. `./build-site.sh`
2. Copiar o conteúdo de `site/` para a pasta "Noite de jogos" (incluindo a pasta `icons`).
3. No Netlify: site → Deploys → arrastar a pasta.
