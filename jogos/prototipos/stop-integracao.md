# Stop (Adedonha): como ligar no index.html

Este documento é para quem vai ligar o jogo no `jogos/index.html`. A lógica fica em `prototipos/stop-logica.js`. Cole o arquivo inteiro no `<script>` principal. O bloco `module.exports` do fim é inofensivo no navegador. Os testes rodam com `node jogos/prototipos/stop-logica.test.js`.

Todos os nomes usam o prefixo `stop`/`STOP_`. Não há conflito com o que já existe: `STOP_PROGS`, `STOP_STABS`, `STOP_BASS`, `stopAt` e `stopHit` são do áudio e têm nomes diferentes. Não reutilize o `norm()` do app para corrigir respostas. Use `stopNorm()`, que também remove artigos e pontuação.

---

## 1. Dados

### 1.1 Lobby: `room.settings.stop` (só o host escreve)

| campo | tipo | padrão | observação |
|---|---|---|---|
| `mode` | `"app"` \| `"papel"` | `"app"` | |
| `cats` | `string[]` | as 8 com `on:true` em `STOP_CATEGORIAS_PADRAO` | categorias ligadas, na ordem de exibição; no máximo 16, cada uma com até 24 caracteres |
| `custom` | `string[]` | `[]` | categorias criadas pelo host (ligadas ou não) |
| `dur` | `60\|90\|120\|180` | `90` | segundos |
| `letters` | `string[]` | A–Z | letras ligadas |
| `limit` | `0\|10\|15\|20` | `0` | 0 = sem limite |

- Em `createRoom`, acrescente `stop: stopDefaultConfig()` em `settings`. Para salas antigas, use `stopSanitizeConfig(R().settings.stop)` ao ler.
- Ações do lobby:
  - liga/desliga uma categoria: `stopToggleCategory(cfg, nome)`;
  - adiciona categoria: `stopAddCustomCategory(cfg, texto)`, que devolve `{cfg, err}`; mostre `err` com `toast`;
  - remove categoria: `stopRemoveCustomCategory`;
  - letras: troque a letra em `cfg.letters` e passe por `stopCleanLetters`.
- Grave sempre assim: `setRoom({ settings: { ...R().settings, stop: novoCfg } })`.
- Para o botão Começar, use `stopConfigError(cfg, lobbyIds().length)`. Ela devolve `""` quando pode começar. Os erros são: menos de 2 jogadores, nenhuma letra ligada, ou nenhuma categoria no modo app. No modo papel, zero categorias é permitido.

### 1.2 Partida: campos na raiz da sala (só o host escreve)

| campo | conteúdo |
|---|---|
| `order` | uids que jogam. É recalculado a cada sorteio com `stopNextOrder(order, lobbyIds())` |
| `names` | `{uid: nome}`. Acumula: a cada sorteio, mescle os nomes de quem entrou |
| `scores` | `{uid: total}` |
| `stop.mode, cats, dur, letters, limit` | cópia de `settings.stop` congelada no início (`stopSanitizeConfig`) |
| `stop.round` | rodadas sorteadas |
| `stop.letter` | letra atual |
| `stop.used` | letras já sorteadas. Nunca voltam |
| `stop.startedAt` / `stop.endsAt` | ms no relógio do host |
| `stop.endedAt` | `null` enquanto a rodada corre; ms quando acaba |
| `stop.endBy` / `stop.stopper` | `"stop"`+uid, `"time"` ou `"host"` |
| `stop.answers` | `{uid: {cat: texto}}`, publicado em `sReview` (só no modo app) |
| `stop.result` | `{letter, perAnswer, perPlayer, annulledKeys}` em `sScore` (no papel: `{letter, perPlayer, missing}`) |
| `stop.history` | `[{round, letter, pts:{uid:n}}]` |
| `stop.endReason` | `"limit"`, `"letters"` ou `"host"` |

`stopNewRoundPatch(stop, Date.now())` devolve o novo `room.stop` da rodada. Ele já zera `endedAt`, `answers` e `result`. Se as letras acabaram, devolve `null`.

### 1.3 Doc público `players/{uid}` (só o próprio jogador, com `writeMe`)

| campo | quando | valor |
|---|---|---|
| `stopk` | apertou STOP em `sPlay` | `R().step`. Leia com `isDone(id, "stop")` |
| `sfk` | terminou o salvamento final em `sPlay`, depois do fim | `R().step`. Leia com `isDone(id, "sf")` |
| `svotes` | `sReview`; regravado inteiro a cada toque | `{ k: R().step, keys: [stopAnswerKey(autor, cat), …] }` |
| `pp` | `sPaper` | `{ k: R().step, v: inteiro 0–999 }` (`stopParsePaperPoints`) |

Na leitura, ignore `svotes` e `pp` quando `k !== R().step`. Esse é o mesmo padrão de `actOfP`.

### 1.4 Doc privado `acts/{uid}` (só o próprio jogador, com `writePriv`; só ele e o host leem)

| campo | valor |
|---|---|
| `answers` | `{ k: step de sPlay, a: { [cat]: texto } }`. Leia com `myAct("answers")` ou `actOfP(id, "answers")` |

Os textos passam por `stopCleanAnswer` (máximo de 40 caracteres). As chaves de `a` são os nomes de categoria de `R().stop.cats`. Isso é seguro como chave de mapa no Firestore, porque `stopCleanCategory` rejeita `__x__` e o objeto vai inteiro no `set()`, sem caminho com ponto.

---

## 2. Fases

`setRoom({phase})` incrementa `room.step`. Os marcadores `k` usam esse step.

```
lobby ──host "Começar"──▶ sDraw ──host "Sortear letra"──▶ sPlay
sPlay ──(STOP de alguém | tempo)── host grava stop.endedAt (mesma fase, mesmo step)
      ├─ app:   carência → host publica stop.answers ──▶ sReview ──host "Confirmar"──▶ sScore
      └─ papel: host muda direto ──▶ sPaper ──todos mandaram pp | force──▶ sScore
sScore ──host "Próxima rodada"──▶ sDraw   (ou sEnd se stopGameOverReason ≠ null)
qualquer fase de jogo ──host "Encerrar partida"──▶ sEnd (endReason "host")
sEnd ──host "Voltar ao lobby"──▶ lobby (ACT.lobby já existe)
```

| fase | quem dispara a saída | como |
|---|---|---|
| `lobby → sDraw` | host | `stopStart()`: `order = lobbyIds()`, `names`, `scores = {}` (todos com 0), `stop = {...stopSanitizeConfig(settings.stop), round:0, used:[], letter:null, history:[]}` |
| `sDraw → sPlay` | host (botão) | `order = stopNextOrder(...)`, `stop = stopNewRoundPatch(stop, Date.now())` e `phase:"sPlay"` no mesmo `setRoom` |
| fim de `sPlay` | host, no `hostTick` | se `stopShouldEnd(stop, Date.now(), ativos.some(id => isDone(id,"stop")))`: `setRoom({ stop:{...stop, endedAt: Date.now(), endBy, stopper} })`, **sem** `phase` |
| `sPlay(encerrada) → sReview` | host, no `hostTick` | quando `stopReadyToPublish(ativos, final, stop.endedAt, Date.now())`, com `final[id] = isDone(id,"sf") && !!actOfP(id,"answers")`. Monta `answers[id] = actOfP(id,"answers")?.a \|\| {}` e chama `setRoom({ phase:"sReview", stop:{...stop, answers} })` |
| `sPlay(encerrada) → sPaper` | host, no `hostTick` | logo depois do `endedAt` (no papel não há o que salvar) |
| `sReview → sScore` | host (botão "Confirmar correção") | `res = stopScoreRound({ letter, categories: stop.cats, answers: stop.answers, votes, players })` com `votes[id] = S.players[id].svotes.keys` quando `svotes.k === step`. Depois `scores = stopAddScores(scores, res.perPlayer)`, grava `history` e `phase:"sScore"` |
| `sPaper → sScore` | host, no `hostTick` (todos com `pp.k === step`) ou pelo botão force | `stopPaperTotals(ativos, {id: pp.v})`, depois `stopAddScores` |
| `sScore → sDraw / sEnd` | host (botão) | `reason = stopGameOverReason(stop)`. Se houver motivo: `phase:"sEnd", stop:{...stop, endReason: reason}`; senão, `phase:"sDraw"` |

`players` (ou "ativos") é sempre `stopActivePlayers(R().order, lobbyIds())`.

### Ligações no código existente

- `hostTick`: acrescente `else if (R().game === "stop") stopTick(false);` antes do ramo do impostor. Hoje esse ramo é o `else` genérico.
- `ACT.start`, `ACT.force`, `inviteMsg`, o chip do jogo em `view()`, o tema e a lista de jogos da home: acrescente o ramo `"stop"`.
- **Timer do host.** O `hostTick` só roda quando chega um snapshot. Se ninguém escrever nada, o fim do tempo e o fim da carência não disparam. Acrescente:
  `setInterval(() => { if (isHost() && R()?.game === "stop" && R().phase === "sPlay") hostTick(); }, 500);`
- A contagem na tela pode reaproveitar o `setInterval` de 1 s que atualiza `#timer`. Hoje ele lê `R().dayEnds`. Faça-o usar `stopClientDeadline(...)` quando `game === "stop"` (ou use um elemento `#stoptimer` próprio).
- `inGame()` já funciona, porque usa `order`.

---

## 3. Timer e relógio

- O host grava `startedAt = Date.now()` e `endsAt = startedAt + dur*1000` com o próprio relógio. **Só o host decide o fim**, comparando `Date.now() >= endsAt` no relógio dele. Não há como haver divergência.
- O cliente guarda `seenAt = Date.now()` local na primeira vez que vê `sPlay` com aquele `step`. O prazo exibido é `stopClientDeadline(stop, seenAt)`:
  - se o relógio do cliente estiver até 5 s (`STOP_SKEW_MS`) do relógio do host, usa `endsAt`;
  - senão, usa `seenAt + dur`, o que corrige celulares com hora errada.
  - O número exibido vem de `stopSecondsLeft(deadline, Date.now())`.
- Quando a contagem local chega a 0 e `endedAt` ainda não chegou, mostre "Tempo! Aguardando…". **Não trave os campos localmente.** Os campos travam quando `stop.endedAt` chega. Assim, quem tem o relógio adiantado não perde segundos.
- O STOP dá um toque só: `writeMe({ stopk: R().step })`. Ele tem efeito na próxima passada do `hostTick` do host.

## 4. Respostas (modo app), carência e salvamento final

1. **Enquanto digita:** guarde o rascunho local em `S.stopDraft[cat]` (para o re-render não apagar o que está no input). Faça o autosave com debounce de `STOP_AUTOSAVE_MS` (600 ms): `writePriv({ answers: { k: R().step, a: limpo } })`.
2. **Quando o cliente vê `stop.endedAt` pela primeira vez** (fase `sPlay`, sem ter marcado `sf`): trave os inputs, cancele o debounce e faça
   `writePriv({ answers:{k, a} }).then(() => writeMe({ sfk: k }))`.
   A ordem garante que o doc privado foi gravado antes de o marcador público existir. Faça o mesmo para quem apertou STOP: grave e marque `sf` logo depois do `stopk`.
3. **Host:** os snapshots de `acts` e de `players` chegam em momentos diferentes. Por isso, para o host um jogador só conta como "final" quando há `isDone(id,"sf")` **e** `actOfP(id,"answers")`. Esse é o mesmo cuidado que já existe em `duvTick`.
4. A publicação acontece assim que todos estão "final" ou quando passam `STOP_GRACE_MS` (1,5 s) desde `endedAt`. Quem não chegou a tempo entra com o último autosave (perde no máximo cerca de 600 ms de digitação). Quem não tem nenhum autosave entra com tudo vazio. Se a rede do grupo for ruim, `stopReadyToPublish` aceita um quinto parâmetro `graceMs`; dá para subir para 3000.

## 5. Votação "não vale" (sReview)

- Cada resposta não vazia de outro jogador tem um botão "não vale". O toque alterna a chave `stopAnswerKey(autor, cat)` em `svotes.keys` e regrava `writeMe({ svotes:{k: R().step, keys} })`.
- As regras ficam em `stopTallyVotes`/`stopScoreRound`, então todo cliente pode calcular uma prévia ao vivo com o mesmo `stopScoreRound`:
  - votos de quem não está em `players` são ignorados;
  - votos na própria resposta são ignorados;
  - votos repetidos contam uma vez;
  - votos em categoria fora de `stop.cats` são ignorados.
- **Regra de anulação:** a resposta é anulada quando `votos * 2 > (players.length - 1)`. Metade exata não anula. Com 2 jogadores, 1 voto anula.
- A resposta anulada vale 0 e sai da contagem de repetidas. Se duas iguais forem anuladas, as duas valem 0. Se só uma das duas for anulada, a outra passa a valer 10.
- O resultado só é gravado quando o host confirma. Até lá, os votos podem mudar.

## 6. Pontuação

- Normalização (`stopNorm`):
  - trim, minúsculas, sem acentos;
  - hífen e sublinhado viram espaço; espaços colapsados;
  - remove artigos iniciais: o/a/os/as/um/uma/uns/umas (só quando sobra alguma palavra);
  - remove pontuação e aspas nas pontas.
- Resposta válida: normalizada, não vazia, e o primeiro caractere é a letra da rodada sem acento. "Ébano" vale para E. "O Abacaxi" vale para A, não para O.
- Pontos: única e válida vale 10 (`STOP_PTS_UNIQUE`); repetida vale 5 (`STOP_PTS_REPEATED`), comparando o texto normalizado dentro da mesma categoria; vazia, letra errada ou anulada vale 0.
- `perAnswer[uid][cat] = {text, norm, valid, annulled, repeated, votes, points}` alimenta a tela de resultado.

## 7. O que cada tela mostra

| fase | jogador | host (além disso) |
|---|---|---|
| `lobby` | config em modo leitura: modo, categorias, tempo, letras, limite | edita tudo; botão Começar com `stopConfigError` |
| `sDraw` | "Rodada N", placar curto, letras restantes, "Esperando o host sortear…" | **Sortear letra**, Encerrar partida |
| `sPlay` (correndo) | letra grande, contagem; **app:** um input por categoria e **STOP** (sugira confirmar se houver campo vazio); **papel:** lista de categorias para copiar no papel e **STOP** | Encerrar rodada (`endBy:"host"`) |
| `sPlay` (encerrada) | "STOP! (Fulano)" ou "Tempo!", inputs travados, "Recolhendo respostas…" | — |
| `sReview` | grade categoria × jogador com as respostas e o selo de 10/5/0 da prévia, botão "não vale" nas respostas dos outros, contagem de votos | **Confirmar correção**, contador de quem votou (opcional) |
| `sPaper` | campo numérico "Seus pontos nesta rodada" + Enviar, depois "Esperando…" com `waitingFor` (campo `pp`) | `forceBtn` (quem não mandou fica com 0) |
| `sScore` | pontos da rodada por jogador (app: as respostas com destaque para anuladas e repetidas), placar total com `stopRanking` | **Próxima rodada** / Encerrar partida |
| `sEnd` | pódio e ranking final (`stopRanking(scores, names)`; empates dividem a posição) e motivo do fim | Voltar ao lobby |

`waitingFor(ids, "pp")` não funciona direto, porque `pp` é um objeto. Use uma variante que leia `S.players[id].pp?.k === R().step`.

## 8. Regras do Firestore

**Não precisam mudar.** Conferido contra `jogos/firestore.rules`:

- `rooms/{code}`: só o host atualiza. Todo `room.stop`, `order`, `scores` e `settings.stop` é escrito pelo host via `setRoom`. ✔
- `players/{pid}`: só o próprio jogador escreve; todos leem. `stopk`, `sfk`, `svotes` e `pp` são públicos por desenho: votos públicos e pontos do papel visíveis. ✔
- `acts/{pid}`: só o próprio jogador escreve; só ele e o host leem. As respostas ficam privadas até a publicação. ✔
- `secrets` não é usado pelo Stop.

O STOP de um jogador **não** escreve na sala, o que seria barrado pela regra. Ele só cria um marcador no próprio doc, e o host converte isso em `endedAt`.

## 9. Casos de borda

- **Entrou no meio da rodada:** não está em `order`, então `inGame()` é falso e ele vê "Partida em andamento". O próximo `sDraw → sPlay` o inclui com `stopNextOrder`, e ele começa com 0. Ao incluir, mescle o nome em `names` e acrescente `scores[id] ??= 0`. A mensagem genérica do `view()` diz "Espere o host voltar ao lobby"; para o Stop, troque por "Você entra na próxima rodada".
- **Saiu da sala:** `leaveRoom` apaga o doc de players. `stopActivePlayers` o tira das esperas (`sf`, `pp`), dos eleitores e da pontuação daquela rodada. Ele não ganha pontos, e os eleitores possíveis dos outros diminuem. O total antigo continua em `scores`/`names` e aparece no ranking final. No próximo sorteio, `stopNextOrder` o remove de `order`.
- **O host saiu:** `takeHost` já existe. O novo host assina `acts` (via `subPriv`) e o `hostTick`/interval continua de onde parou, porque todo o estado está na sala. Se ele assumir no meio de `sPlay`, o tempo segue pelo `endsAt` gravado. O relógio do novo host pode diferir alguns segundos, o que é aceitável.
- **Todas as letras desligadas:** `stopConfigError` impede o início. As letras acabarem durante o jogo leva a `stopGameOverReason = "letters"`, e sScore vai para `sEnd`. Por segurança, se `stopNewRoundPatch` devolver `null`, vá para `sEnd` com `"letters"`.
- **Zero categorias:** impede o início no modo app. No papel é permitido; a tela de `sPlay` só mostra a letra e o timer.
- **Respostas vazias para todos:** `stopScoreRound` dá 0 a todos sem erro. `sReview` mostra "—" e não oferece o botão "não vale" em resposta vazia.
- **Rede lenta no salvamento final:** a carência e o último autosave cobrem esse caso (seção 4). O host nunca fica preso esperando, porque o tempo da carência sempre fecha.
- **Dois apertam STOP ao mesmo tempo:** o host registra quem viu primeiro, e o efeito é o mesmo.
- **STOP depois do fim:** é ignorado, porque `stopShouldEnd` devolve `false` quando `endedAt` existe.
- **Host aperta Encerrar partida no meio da rodada:** vai para `sEnd` sem somar a rodada em andamento.
- **Categoria com caracteres especiais** ("Minha sogra é…", "|", ponto): funciona como chave, porque `stopParseKey` corta no primeiro `|` e o uid do Firebase não contém `|`.
- **Re-render apagando o input:** o `render()` reconstrói o HTML. Mantenha o rascunho em `S.stopDraft` e restaure o foco e o cursor, ou evite re-render dos inputs durante `sPlay`.
