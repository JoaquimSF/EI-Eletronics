# Testes

## `test.js`: teste ponta a ponta (6 jogadores)

Abre 6 navegadores sem janela, um para cada jogador (Ana, Bruno, Carla, Diego, Elisa e Fábio), e liga todos a um banco simulado em memória. Esse banco imita o Firestore e aplica as mesmas regras de `../firestore.rules`. O teste joga os 4 jogos tocando nos botões de verdade da tela:

- **Cidade Dorme:** narrador mais 5 jogadores. Na noite 1 o anjo salva a vítima. Na votação 1 todos pulam. Na noite 2 alguém é eliminado. Na votação 2 o assassino sai e a cidade vence.
- **Impostor:** 5 rodadas, uma para cada resultado: pego, escapou, falou a palavra, acertou a palavra e pego de novo. Confere o placar a cada rodada.
- **Nota:** uma volta com 6 vezes, com 0 a 3 acertos por vez, e confere os pontos.
- **Stop:** 2 rodadas no modo app, com resposta repetida (com acento e artigo diferentes), letra errada, resposta em branco e resposta anulada por voto "não vale". Depois uma rodada no modo papel em que um jogador não manda os pontos.

Em todos os jogos o teste também confere três coisas:

- cada jogador só vê o próprio segredo (papel, palavra ou nota);
- nenhuma leitura ou gravação desobedece as regras do Firebase;
- nenhuma página dá erro de JavaScript.

### Rodar (na pasta raiz do projeto)

```bash
node jogos/testes/test.js
```

Para testar a versão do site (`jogos/site/index.html`):

```bash
node jogos/testes/test.js site
```

O teste precisa do Playwright com o Chromium:

```bash
npm i playwright && npx playwright install chromium
```

Opções:
- `VER=1` mostra as janelas.
- `LENTO=200` espera 200 ms entre os toques.
- `CAOS=1` entrega fora de ordem as mudanças de documentos diferentes, como numa rede ruim.

Leva cerca de 1 minuto. No fim mostra quantas conferências deram "ok" e quantas falharam. Se alguma falhar, o comando termina com código 1.

## Outros testes

- `../prototipos/stop-logica.test.js`: testes da lógica pura do Stop (`node jogos/prototipos/stop-logica.test.js`).
