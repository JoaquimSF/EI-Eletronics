# Passagem de bastão: Noite de Jogos (estado em 05/12/2026)

## O que é
App web de jogos de festa (pt-BR), cada jogador no seu celular, salas por código/QR/WhatsApp.
- **Site:** https://noitadadejogos.netlify.app (Netlify publica sozinho a cada push na branch abaixo, pasta `jogos/site`, via `netlify.toml`).
- **Branch:** `claude/app-2-games-friends-opcddh` (repo de JoaquimSF; antes se chamava EI-Eletronics e foi renomeado no GitHub em 05/12/2026; o link antigo redireciona). A `main` ainda tem o projeto antigo DevLinks; nenhum PR aberto.
- **Firebase:** projeto `noitedejogos26-12437` (Firestore em europe-west2 + login anônimo). Regras em `jogos/firestore.rules` (já publicadas e testadas ao vivo).

## Arquivos
- `jogos/index.html`: o app inteiro (um arquivo só, ~3 mil linhas): tela inicial, os 4 jogos, motor de som, Firebase/claude.ai db.
- `jogos/build-site.sh`: gera `jogos/site/` (index.html + PWA: manifest, sw.js, icons). Rodar sempre depois de mudar o index.
- `jogos/pwa/`: manifesto, service worker e ícones (ícone escolhido: "Blocos NJ").
- `jogos/testes/`: teste ponta a ponta `test.js` (ver abaixo).
- `jogos/prototipos/`: modelos de design, transições, sons, perguntas do Nota, lógica do Stop (+ testes `stop-logica.test.js`).
- `jogos/README.md`: guia da estrutura.

## Jogos e identidades (aprovados pelo usuário)
| Jogo | id interno | Visual | Transição |
|---|---|---|---|
| Tela inicial | — | "Divertido" amarelo, cartas arrastáveis | — |
| Cidade Dorme | `detetive` | Quadro do caso (cortiça, polaroids) + narrador | Pasta confidencial (1,5 s) |
| Impostor | `impostor` | Silhuetas (preto + "?" coral) | Holofote |
| Nota | `duvido` | Boletim (caderno, caneta vermelha) | Carta da nota |
| Stop | `stop` | Gelatina (balas, botões que amassam) | Placa STOP |

Cada jogo tem trilha própria (`SOM.music`), efeitos, vibração e mixer.

## Arquitetura (resumo)
- Sala pública `rooms/{code}`: só o host grava (`setRoom`). Jogador grava a própria ficha `players/{uid}` (`writeMe`) e ações secretas `acts/{uid}` (`writePriv`). Segredos (papel, palavra, nota) em `secrets/{uid}` gravados pelo host (`writeSecrets`, com `deal`).
- O host avança as fases em `hostTick()` (detTick, impTick, duvTick, stopTick). Marcadores públicos `<campo>k = step` + `isDone()`.
- Teste ponta a ponta (6 jogadores, banco simulado com as regras do Firebase): `jogos/testes/test.js`. Rodar `node jogos/testes/test.js` (ou `... site`) depois de qualquer mudança nos jogos; joga os 4 jogos pelos botões e confere fases, pontos e privacidade. Guia em `jogos/testes/README.md`.

## Regras combinadas com o usuário
- Fluxo de trabalho: mostrar modelos/opções para aprovar antes de integrar.
- Subir para o GitHub (regra nova, 05/12/2026): correções, testes e ajustes pedidos podem subir automaticamente (por exemplo, quando aparece o aviso de commits não enviados). Pedir aprovação só na finalização de um jogo ou projeto novo: mostrar tudo, ele aprova, e aí sobe.
- Depois de mudar os jogos: `./build-site.sh` e `node jogos/testes/test.js` (de preferência também com `CAOS=1`).
- Sem "Among Us" (nada de "tripulantes"); trocar de jogo só pela tela inicial.
- Animações sempre ligadas (mesmo com "reduzir movimento").

## Ideias pendentes
- Timers automáticos nas dicas/noite/votação (o usuário NÃO quis por enquanto).
- Limpeza automática de salas antigas; troca automática de host.
- Temas personalizados no Impostor; mais perguntas no Nota.
- Juntar a branch na `main` (pull request) quando quiser.
- Privacidade nível 2 (Cloud Functions, exige plano Blaze) se um dia for preciso.
