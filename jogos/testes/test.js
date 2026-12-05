/* =====================================================================
   Noite de Jogos: teste ponta a ponta com 6 jogadores.

   O que faz:
   - abre 6 navegadores (Chromium sem janela), cada um com um jogador;
   - liga todos a um banco simulado em memória que imita o Firestore e
     aplica as mesmas regras de jogos/firestore.rules (quem pode ler e
     gravar o quê). Qualquer leitura ou gravação proibida reprova o teste;
   - joga os 4 jogos tocando nos botões de verdade da tela:
     Cidade Dorme, Impostor, Nota e Stop (modo app e modo papel);
   - confere fases, vencedores e pontuações com contas feitas aqui no
     teste, sem usar as funções do jogo;
   - confere que cada jogador só vê o próprio segredo (papel, palavra, nota).

   Rodar (da pasta raiz do projeto):
     node jogos/testes/test.js            testa jogos/index.html
     node jogos/testes/test.js site       testa jogos/site/index.html
   Precisa do Playwright com Chromium (npm i playwright && npx playwright install chromium).
   Opções: VER=1 mostra as janelas; LENTO=200 espera 200 ms entre toques;
   CAOS=1 entrega as mudanças de documentos diferentes fora de ordem (rede ruim).
   ===================================================================== */
const path = require("path");
const assert = require("assert");
const { chromium } = require("playwright");

const ALVO = process.argv[2] === "site" ? "site/index.html" : "index.html";
const ARQ = "file://" + path.resolve(__dirname, "..", ALVO);
const LENTO = +process.env.LENTO || 0;
const ESPERA = 15000;
const NOMES = ["Ana", "Bruno", "Carla", "Diego", "Elisa", "Fábio"];

/* ---------------- relatório ---------------- */
let ok = 0, falhas = 0;
const t0 = Date.now();
function confere(cond, msg) {
  if (cond) { ok++; console.log("  ok   " + msg); }
  else { falhas++; console.log("  FALHA " + msg); }
}
function igual(a, b, msg) {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  confere(A === B, msg + (A === B ? "" : `\n         esperado ${B}\n         veio     ${A}`));
}
const titulo = s => console.log("\n== " + s + " ==");

/* =====================================================================
   Banco simulado (Firestore em memória) + regras do firestore.rules
   ===================================================================== */
const DB = new Map();                 /* caminho -> dados */
const subs = new Map();               /* "cliente:id" -> { tipo, caminho, cliente, fila } */
const violacoes = [];
const copia = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
const pai = p => p.slice(0, p.lastIndexOf("/"));
const ultimo = p => p.slice(p.lastIndexOf("/") + 1);
const partes = p => p.split("/");     /* rooms/CODE[/sub/pid] */
const negar = (cli, o, msg) => { violacoes.push(`${cli.nome}: ${o.op} ${o.path}: ${msg}`); throw Object.assign(new Error("permission-denied"), { code: "permission-denied" }); };
const hostDa = code => DB.get("rooms/" + code)?.host;

/* mesmas regras de jogos/firestore.rules */
function regraLer(cli, o, caminho, colecao) {
  const p = partes(caminho);
  if (p[0] !== "rooms") return negar(cli, o, "fora de rooms");
  if (p.length <= 2 || p[2] === "players") return;
  if (p[2] === "secrets" || p[2] === "acts") {
    if (cli.uid === hostDa(p[1])) return;
    if (colecao) return negar(cli, o, "só o host pode ler a coleção " + p[2]);
    if (p[3] !== cli.uid) return negar(cli, o, "lendo " + p[2] + " de outro jogador");
    return;
  }
  negar(cli, o, "coleção desconhecida");
}
function regraGravar(cli, o) {
  const p = partes(o.path), atual = DB.get(o.path);
  if (p[0] !== "rooms") return negar(cli, o, "fora de rooms");
  if (p.length === 2) {
    if (o.op === "delete") return negar(cli, o, "apagar sala");
    if (!atual) return;                                    /* criar: qualquer um */
    if (atual.host === cli.uid) return;
    const novo = o.op === "update" ? { ...atual, ...o.data } : o.data;
    const chaves = new Set([...Object.keys(atual), ...Object.keys(novo)]);
    const mudou = [...chaves].filter(k => JSON.stringify(atual[k]) !== JSON.stringify(novo[k]));
    if (mudou.every(k => k === "host" || k === "rev")) return;
    return negar(cli, o, "não-host mudando a sala (" + mudou.join(", ") + ")");
  }
  if (p[2] === "players" || p[2] === "acts") { if (p[3] !== cli.uid) negar(cli, o, "gravando " + p[2] + " de outro jogador"); return; }
  if (p[2] === "secrets") { if (cli.uid !== hostDa(p[1])) negar(cli, o, "não-host gravando segredo"); return; }
  negar(cli, o, "coleção desconhecida");
}

function fotoDoc(caminho) { const d = DB.get(caminho); return { id: ultimo(caminho), exists: d !== undefined, data: copia(d) }; }
function fotoCol(caminho) {
  const docs = [];
  for (const [k, v] of DB) if (pai(k) === caminho) docs.push({ id: ultimo(k), exists: true, data: copia(v) });
  return { docs };
}
/* entrega com atraso aleatório (rede). Como no Firestore, cada aparelho recebe as
   mudanças na ordem em que aconteceram, em todas as inscrições juntas.
   CAOS=1: cada inscrição recebe no seu ritmo (ordem entre documentos embaralhada). */
const CAOS = !!process.env.CAOS;
function entregar(chave) {
  const s = subs.get(chave); if (!s) return;
  const foto = s.tipo === "doc" ? fotoDoc(s.caminho) : fotoCol(s.caminho);
  const dono = CAOS ? s : s.cliente;
  dono.fila = (dono.fila || Promise.resolve()).then(() => new Promise(r => setTimeout(r, 5 + Math.random() * 25)))
    .then(() => subs.has(chave) && s.cliente.page.evaluate(([id, f]) => window.__dbPush(id, f), [s.id, foto]))
    .catch(() => {});
}
function avisar(caminho) {
  for (const [chave, s] of subs) if ((s.tipo === "doc" && s.caminho === caminho) || (s.tipo === "col" && s.caminho === pai(caminho))) entregar(chave);
}
async function operar(cli, o) {
  const chave = cli.nome + ":" + o.id;
  switch (o.op) {
    case "get": regraLer(cli, o, o.path, false); return fotoDoc(o.path);
    case "subDoc": case "subCol": {
      const col = o.op === "subCol";
      regraLer(cli, o, o.path, col);
      subs.set(chave, { tipo: col ? "col" : "doc", caminho: o.path, cliente: cli, id: o.id, fila: Promise.resolve() });
      entregar(chave); return null;
    }
    case "unsub": subs.delete(chave); return null;
    case "set": regraGravar(cli, o); DB.set(o.path, copia(o.data)); avisar(o.path); return null;
    case "update": {
      if (!DB.has(o.path)) throw Object.assign(new Error("not-found"), { code: "not-found" });
      regraGravar(cli, o); DB.set(o.path, { ...DB.get(o.path), ...copia(o.data) }); avisar(o.path); return null;
    }
    case "delete": regraGravar(cli, o); DB.delete(o.path); avisar(o.path); return null;
  }
  throw new Error("operação desconhecida " + o.op);
}

/* código injetado em cada página: imita window.claude.use("db") / ("user") */
function falsoClaude(UID) {
  const subs = {}; let n = 0;
  window.__dbPush = (id, f) => { const cb = subs[id]; if (cb) cb(f); };
  const doc1 = s => ({ id: s.id, exists: s.exists, data: () => s.data });
  const db = {
    doc: path => ({
      get: async () => doc1(await window.__dbOp({ op: "get", path })),
      set: d => window.__dbOp({ op: "set", path, data: d }).then(() => {}),
      update: d => window.__dbOp({ op: "update", path, data: d }).then(() => {}),
      delete: () => window.__dbOp({ op: "delete", path }).then(() => {}),
      onSnapshot: (next, err) => {
        const id = ++n; subs[id] = f => next(doc1(f));
        window.__dbOp({ op: "subDoc", path, id }).catch(e => { delete subs[id]; err && err(e); });
        return () => { delete subs[id]; window.__dbOp({ op: "unsub", id }); };
      }
    }),
    collection: path => ({
      onSnapshot: (next, err) => {
        const id = ++n; subs[id] = f => { const docs = f.docs.map(doc1); next({ docs, size: docs.length, empty: !docs.length }); };
        window.__dbOp({ op: "subCol", path, id }).catch(e => { delete subs[id]; err && err(e); });
        return () => { delete subs[id]; window.__dbOp({ op: "unsub", id }); };
      }
    })
  };
  const user = { id: async () => UID, can: async () => true };
  window.claude = { use: async k => k === "db" ? db : k === "user" ? user : null };
}

/* =====================================================================
   Jogadores (um navegador isolado para cada)
   ===================================================================== */
let browser;
const J = [];   /* { nome, uid, page, erros } */

async function abrirJogadores() {
  browser = await chromium.launch({ headless: !process.env.VER });
  for (let i = 0; i < NOMES.length; i++) {
    const cli = { nome: NOMES[i], uid: "uid" + (i + 1) + Math.random().toString(36).slice(2, 8), erros: [] };
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.route(/^https?:/, r => r.abort());              /* sem internet: fontes etc. */
    const page = await ctx.newPage();
    cli.page = page;
    await page.exposeFunction("__dbOp", o => operar(cli, o));
    await page.addInitScript(falsoClaude, cli.uid);
    page.on("pageerror", e => cli.erros.push(String(e && e.message || e)));
    J.push(cli);
  }
}
async function recarregar() {
  for (const j of J) {
    await j.page.goto(ARQ);
    await j.page.evaluate(() => localStorage.clear());
    await j.page.goto(ARQ);
    await j.page.waitForFunction(() => typeof uid !== "undefined" && uid, null, { timeout: ESPERA });
  }
}

/* ---------------- ajudantes ---------------- */
const ev = (j, fn, arg) => j.page.evaluate(fn, arg);
const esperar = (j, fn, arg, oque) => j.page.waitForFunction(fn, arg, { timeout: ESPERA }).catch(async e => {
  const st = await ev(j, () => ({ fase: R()?.phase, step: R()?.step, err: S.err }));
  throw new Error(`${j.nome} esperou demais: ${oque || fn}\n  estado: ${JSON.stringify(st)}\n  ${e.message.split("\n")[0]}`);
});
const esperarTodos = (lista, fn, arg, oque) => Promise.all(lista.map(j => esperar(j, fn, arg, oque)));
const fase = (lista, f) => esperarTodos(lista, f => R()?.phase === f, f, "fase " + f);
const pausa = ms => new Promise(r => setTimeout(r, ms));

/* toca no botão de verdade (data-act / data-v). Falha se o botão não estiver na tela. */
async function tocar(j, act, v) {
  if (LENTO) await pausa(LENTO);
  await esperar(j, ([a, v]) => [...document.querySelectorAll(`[data-act="${a}"]`)].some(b => (v == null || b.dataset.v === String(v)) && !b.disabled), [act, v], `botão ${act}${v != null ? "=" + v : ""}`);
  await ev(j, ([a, v]) => [...document.querySelectorAll(`[data-act="${a}"]`)].find(b => (v == null || b.dataset.v === String(v)) && !b.disabled).click(), [act, v]);
}
async function digitar(j, seletor, texto) {
  await esperar(j, s => { const el = document.querySelector(s); return el && !el.disabled; }, seletor, "campo " + seletor);
  await j.page.fill(seletor, texto);
}
const estado = j => ev(j, () => JSON.parse(JSON.stringify({ room: S.room, secrets: S.secrets, uid })));
const porUid = u => J.find(j => j.uid === u);
const nomeDe = u => porUid(u)?.nome || u;

/* sala nova: o primeiro cria, os outros entram pelo código */
async function novaSala(jogo, jogadores = J) {
  await recarregar();
  const [host, ...outros] = jogadores;
  await tocar(host, "pick", jogo);
  await digitar(host, "#nome", host.nome);
  await tocar(host, "create");
  await esperar(host, () => S.code && R(), null, "sala criada");
  const code = await ev(host, () => S.code);
  for (const j of outros) {
    await tocar(j, "pick", jogo);
    await digitar(j, "#nome", j.nome);
    await digitar(j, "#codigo", code);
    await tocar(j, "join");
    await esperar(j, () => S.code && R(), null, "entrou na sala");
  }
  await esperarTodos(jogadores, n => Object.keys(S.players).length === n && R()?.game, jogadores.length, "todos no lobby");
  confere(true, `sala ${code} (${jogo}) com ${jogadores.length} jogadores`);
  return { host, outros, code };
}

/* espera os segredos da rodada chegarem em todos (o host vê todos, cada um vê o seu) */
async function segredosProntos(host, lista, quais) {
  await esperar(host, q => (q || R().order).every(id => S.secrets[id]?.deal === R().deal), quais, "segredos no host");
  for (const j of lista) if (j !== host && (!quais || quais.includes(j.uid))) await esperar(j, () => !R().order.includes(uid) || S.secrets[uid]?.deal === R().deal, null, "segredo próprio");
}

/* cada jogador só pode ter o próprio segredo; o host vê todos */
async function conferePrivacidade(host, lista, oque) {
  let bom = true;
  for (const j of lista) {
    if (j === host) continue;
    const ids = await ev(j, () => Object.keys(S.secrets));
    if (ids.some(id => id !== j.uid)) { bom = false; console.log(`         ${j.nome} vê segredos de: ${ids.filter(id => id !== j.uid).map(nomeDe).join(", ")}`); }
  }
  confere(bom, "ninguém vê o segredo dos outros (" + oque + ")");
}

/* =====================================================================
   CIDADE DORME (narrador + 5 jogadores)
   ===================================================================== */
async function testeCidadeDorme() {
  titulo("Cidade Dorme");
  const { host } = await novaSala("detetive");
  await tocar(host, "start");
  const jog = J.filter(j => j !== host);
  await fase(J, "reveal");
  await segredosProntos(host, J);
  let st = await estado(host);
  const papel = id => st.secrets[id]?.role;
  const roles = jog.map(j => papel(j.uid)).sort();
  igual(roles, ["anjo", "assassino", "civil", "civil", "detetive"], "papéis sorteados (1 assassino, 1 detetive, 1 anjo, 2 civis)");
  igual(st.room.narrator, host.uid, "o host é o narrador e não joga");
  await conferePrivacidade(host, J, "papéis");
  for (const j of jog) {
    const meu = await ev(j, () => mySecret()?.role);
    confere(meu === papel(j.uid), `${j.nome} vê o próprio papel (${meu})`);
  }

  const quem = r => jog.filter(j => papel(j.uid) === r);
  const [ass] = quem("assassino"), [det] = quem("detetive"), [anjo] = quem("anjo"), [civ1, civ2] = quem("civil");

  for (const j of jog) await tocar(j, "seen");
  await esperar(host, () => R().order.every(id => isDone(id, "seen")), null, "todos viram o papel");
  await tocar(host, "force");
  await fase(J, "night");

  /* Noite 1: assassino mira civ1, anjo protege civ1, detetive investiga o assassino */
  await tocar(ass, "act", civ1.uid);
  await tocar(anjo, "act", civ1.uid);
  await tocar(det, "act", ass.uid);
  await tocar(civ1, "act", civ2.uid);
  await tocar(civ2, "act", civ1.uid);
  await esperar(host, () => R().order.every(id => isDone(id, "act")), null, "todos agiram na noite");
  await esperar(host, () => R().order.every(id => S.acts[id]?.act?.k === R().step), null, "ações secretas chegaram");
  await tocar(host, "force");
  await fase(J, "dawn");
  st = await estado(host);
  igual(st.room.lastNight, { killed: null }, "noite 1: anjo salvou a vítima, ninguém morreu");
  const inv = await ev(det, () => mySecret()?.inv);
  igual(inv, [{ r: 1, t: ass.uid, a: true }], "detetive descobriu que investigou o assassino");

  await tocar(host, "day");
  await fase(J, "day");
  await tocar(host, "toVote");
  await fase(J, "vote");
  /* votação 1: todos pulam */
  for (const j of jog) await tocar(j, "vote", "skip");
  await esperar(host, () => R().order.every(id => isDone(id, "vote") && S.acts[id]?.vote?.k === R().step), null, "votos chegaram");
  await tocar(host, "force");
  await fase(J, "verdict");
  st = await estado(host);
  igual(st.room.lastVote.out, null, "votação 1: todos pularam, ninguém sai");

  /* Noite 2: assassino mira civ2, anjo protege o detetive (não pode repetir civ1) */
  await tocar(host, "nextNight");
  await fase(J, "night");
  const bloqueado = await ev(anjo, u => !!document.querySelector(`[data-act="act"][data-v="${u}"]`)?.disabled, civ1.uid);
  confere(bloqueado, "anjo não pode proteger a mesma pessoa duas noites seguidas");
  await tocar(ass, "act", civ2.uid);
  await tocar(anjo, "act", det.uid);
  await tocar(det, "act", civ1.uid);
  await tocar(civ1, "act", ass.uid);
  await tocar(civ2, "act", det.uid);
  await esperar(host, () => R().order.every(id => isDone(id, "act") && S.acts[id]?.act?.k === R().step), null, "ações da noite 2");
  await tocar(host, "force");
  await fase(J, "dawn");
  st = await estado(host);
  igual(st.room.lastNight, { killed: civ2.uid }, `noite 2: ${civ2.nome} foi eliminado`);
  igual(st.room.alive[civ2.uid], false, "eliminado marcado como fora");

  await tocar(host, "day");
  await tocar(host, "toVote");
  await fase(J, "vote");
  const vivos = jog.filter(j => j !== civ2);
  for (const j of vivos) await tocar(j, "vote", j === ass ? det.uid : ass.uid);
  await esperar(host, () => R().order.filter(id => R().alive[id]).every(id => isDone(id, "vote") && S.acts[id]?.vote?.k === R().step), null, "votos 2");
  await tocar(host, "force");
  await fase(J, "ended");
  st = await estado(host);
  igual(st.room.winner, "cidade", "assassino votado: a cidade vence");
  igual(st.room.lastVote.out, ass.uid, `${ass.nome} (assassino) foi votado para fora`);
  igual(st.room.lastVote.role, "assassino", "papel revelado ao sair (revelar ligado)");
  const todos = {}; jog.forEach(j => todos[j.uid] = papel(j.uid));
  igual(st.room.allRoles, todos, "no fim todos os papéis aparecem");
  await tocar(host, "lobby");
  await fase(J, "lobby");
  confere(true, "voltou ao lobby");
}

/* =====================================================================
   IMPOSTOR (6 jogadores, 1 impostor, 2 voltas de dicas)
   ===================================================================== */
async function testeImpostor() {
  titulo("Impostor");
  const { host } = await novaSala("impostor");
  const placar = {}; J.forEach(j => placar[j.uid] = 0);
  const soma = d => Object.entries(d).forEach(([id, n]) => placar[id] = (placar[id] || 0) + n);
  let nDica = 0;

  /* cenário de cada rodada:
     caught  = todos votam no impostor, ele erra a palavra
     escaped = todos votam num inocente
     early   = impostor fala a palavra secreta como dica (sem saber, aqui o teste sabe)
     guessed = votam no impostor, ele acerta a palavra */
  const cenarios = ["caught", "escaped", "early", "guessed", "caught"];   /* 5 rodadas (padrão da sala) */
  for (let rodada = 1; rodada <= cenarios.length; rodada++) {
    let cen = cenarios[rodada - 1];
    if (rodada === 1) await tocar(host, "start"); else await tocar(host, "nextRound");
    await esperarTodos(J, r => R()?.phase === "deal" && R().impRound === r, rodada, "deal " + rodada);
    await segredosProntos(host, J, [...J.map(j => j.uid), "_host"]);
    let st = await estado(host);
    const h = st.secrets._host, imp = h.imps[0], palavra = h.word;
    if (cen === "early" && /\s/.test(palavra)) cen = "escaped";   /* dica é uma palavra só: não dá para falar palavra composta */
    console.log(`  -- rodada ${rodada}: ${cen}`);
    igual(h.imps.length, 1, "um impostor");
    await conferePrivacidade(host, J, "palavra");
    for (const j of J) {
      if (j === host) continue;
      const s = await ev(j, () => mySecret());
      if (j.uid === imp) confere(s.role === "imp" && !s.word, `${j.nome} é o impostor e não recebe a palavra`);
      else if (!s || s.word !== palavra) confere(false, `${j.nome} recebeu a palavra certa`);
    }
    for (const j of J) await tocar(j, "seen");
    await fase(J, "clues");
    st = await estado(host);
    const ordem = st.room.imp.turnOrder, total = ordem.length * st.room.imp.clueRounds;
    igual(total, 12, "12 dicas (6 jogadores × 2 voltas)");
    confere(ordem[0] !== imp, "quem começa as dicas nunca é o impostor");
    for (let t = 0; t < total; t++) {
      const vez = porUid(ordem[t % ordem.length]);
      await esperarTodos([vez], t => R()?.imp?.turn === t, t, "vez " + t);
      const dica = cen === "early" && vez.uid === imp ? palavra : "pista" + (++nDica);
      await digitar(vez, "#dica", dica);
      await tocar(vez, "clue");
      if (cen === "early" && vez.uid === imp) break;
    }
    if (cen === "early") {
      await fase(J, "roundEnd");
      st = await estado(host);
      igual(st.room.imp.result, "early", "impostor falou a palavra: rodada acaba na hora");
      soma({ [imp]: 3 });
    } else {
      await fase(J, "vote");
      st = await estado(host);
      const dicas = st.room.imp.clues.map(c => c.t);
      igual(dicas.length, 12, "todas as dicas registradas");
      const inocente = J.find(j => j.uid !== imp && j !== host)?.uid || J.find(j => j.uid !== imp).uid;
      const alvo = cen === "escaped" ? inocente : imp;
      for (const j of J) await tocar(j, "vote", j.uid === alvo ? J.find(x => x.uid !== alvo && x.uid !== imp)?.uid || inocente : alvo);
      const votos = {}; J.forEach(j => votos[j.uid] = j.uid === alvo ? (J.find(x => x.uid !== alvo && x.uid !== imp)?.uid || inocente) : alvo);
      const eleitores = Object.keys(votos).filter(v => votos[v] === imp);
      if (cen === "escaped") {
        await fase(J, "roundEnd");
        soma({ [imp]: 3 });
      } else {
        await fase(J, "guess");
        st = await estado(host);
        confere(st.room.imp.choices.includes(palavra) && st.room.imp.choices.length === 8, "impostor pego: 8 opções com a palavra certa");
        const errada = st.room.imp.choices.find(w => w !== palavra);
        await tocar(porUid(imp), "guess", cen === "guessed" ? palavra : errada);
        await fase(J, "roundEnd");
        const d = {};
        if (cen === "guessed") { d[imp] = 2; eleitores.forEach(v => d[v] = (d[v] || 0) + 1); }
        else { J.filter(j => j.uid !== imp).forEach(j => d[j.uid] = 1); eleitores.forEach(v => d[v] = (d[v] || 0) + 1); }
        soma(d);
      }
      st = await estado(host);
      igual(st.room.imp.result, cen, "resultado da rodada: " + cen);
    }
    st = await estado(host);
    const pl = {}; J.forEach(j => pl[j.uid] = st.room.scores[j.uid] || 0);
    igual(pl, placar, `placar depois da rodada ${rodada}`);
    igual(st.room.imp.word, palavra, "palavra revelada no fim da rodada");
  }
  await tocar(host, "podium");
  await fase(J, "gameEnd");
  confere(true, "pódio final");
  await tocar(host, "lobby");
  await fase(J, "lobby");
}

/* =====================================================================
   NOTA (6 jogadores, 1 volta: cada um tira uma nota secreta de 1 a 10)
   ===================================================================== */
async function testeNota() {
  titulo("Nota");
  const { host } = await novaSala("duvido");
  await tocar(host, "start");
  await fase(J, "dTurn");
  const placar = {}; J.forEach(j => placar[j.uid] = 0);
  let st = await estado(host);
  const ordem = st.room.order;
  igual(st.room.duv.total, 6, "6 vezes (uma por jogador)");
  const perguntas = new Set();
  for (let t = 0; t < 6; t++) {
    await esperarTodos(J, t => R()?.phase === "dTurn" && R().duv.turn === t, t, "vez " + t);
    await segredosProntos(host, J, [ordem[t]]);
    st = await estado(host);
    const vez = porUid(ordem[t]), nota = st.secrets[vez.uid].note;
    perguntas.add(st.room.duv.qi);
    confere(nota >= 1 && nota <= 10, `vez de ${vez.nome}: nota secreta ${nota}`);
    await conferePrivacidade(host, J, "nota");
    if (vez !== host) igual(await ev(vez, () => mySecret()?.note), nota, `${vez.nome} vê a própria nota`);
    for (const f of ["dQ1", "dQ2", "dGuess"]) { await tocar(vez, "dnext"); await fase(J, f); }
    const outros = J.filter(j => j !== vez);
    const acertam = outros.filter((_, i) => i < t % 4);      /* 0, 1, 2, 3, 0, 1 acertos */
    for (const j of outros) await tocar(j, "dguess", acertam.includes(j) ? nota : (nota % 10) + 1);
    await fase(J, "dReveal");
    const d = {}; acertam.forEach(j => d[j.uid] = 1); if (acertam.length) d[vez.uid] = acertam.length;
    Object.entries(d).forEach(([id, n]) => placar[id] += n);
    st = await estado(host);
    igual(st.room.duv.last.delta, d, `vez ${t + 1}: ${acertam.length} acerto(s), pontos certos`);
    const pl = {}; J.forEach(j => pl[j.uid] = st.room.scores[j.uid] || 0);
    igual(pl, placar, `placar depois da vez ${t + 1}`);
    await tocar(host, "dturn");
  }
  await fase(J, "dEnd");
  confere(perguntas.size === 6, "6 perguntas diferentes, sem repetir");
  await tocar(host, "lobby");
  await fase(J, "lobby");
}

/* =====================================================================
   STOP (modo app: 2 rodadas com votação; depois modo papel: 1 rodada)
   ===================================================================== */
/* contas do Stop feitas aqui, sem usar as funções do jogo */
const tiraAcento = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const normal = s => { let p = tiraAcento(s).toLowerCase().trim().split(/\s+/).filter(Boolean); while (p.length > 1 && ["o", "a", "os", "as", "um", "uma", "uns", "umas"].includes(p[0])) p.shift(); return p.join(" "); };
function pontosStop(letra, cats, respostas, anuladas) {
  const pts = {}; Object.keys(respostas).forEach(id => pts[id] = 0);
  for (const c of cats) {
    const cont = {}, vale = {};
    for (const id in respostas) {
      const t = respostas[id][c] || "", n = normal(t);
      vale[id] = n && n[0] === normal(letra) && !anuladas.has(id + "|" + c);
      if (vale[id]) cont[n] = (cont[n] || 0) + 1;
    }
    for (const id in respostas) if (vale[id]) pts[id] += cont[normal(respostas[id][c])] > 1 ? 5 : 10;
  }
  return pts;
}

async function testeStop() {
  titulo("Stop");
  const { host } = await novaSala("stop");
  await tocar(host, "scfg", "dur:60");
  await tocar(host, "scfg", "lim:10");
  await tocar(host, "start");
  await fase(J, "sDraw");
  const placar = {}; J.forEach(j => placar[j.uid] = 0);
  let st = await estado(host);
  const cats = st.room.stop.cats;
  igual(cats, ["Nome", "Fruta", "País", "Animal", "Cor", "Objeto", "Filme ou série", "Comida"], "categorias padrão ligadas");
  const letrasUsadas = [];

  for (let rodada = 1; rodada <= 2; rodada++) {
    console.log(`  -- rodada ${rodada} (app)`);
    await tocar(host, "sdraw");
    await fase(J, "sPlay");
    st = await estado(host);
    const L = st.room.stop.letter, outra = L === "Z" ? "Y" : "Z";
    confere(!letrasUsadas.includes(L), `letra ${L} sorteada (sem repetir)`);
    letrasUsadas.push(L);
    await pausa(1900);                                     /* animação do sorteio */
    /* respostas montadas para testar as regras:
       Nome: todos diferentes (10)
       Fruta: Ana e Bruno iguais, com acento/maiúscula/artigo diferentes (5 cada)
       País: Carla responde com a letra errada (0)
       Animal: a de Diego é anulada por 3 votos "não vale" (0)
       Cor: Elisa deixa em branco (0)
       o resto: todos diferentes */
    const respostas = {};
    J.forEach((j, i) => {
      const r = {};
      cats.forEach(c => r[c] = `${L}${tiraAcento(c).toLowerCase().replace(/\W/g, "")}${i}r${rodada}`);
      respostas[j.uid] = r;
    });
    respostas[J[0].uid]["Fruta"] = `${L}éfruta`;
    respostas[J[1].uid]["Fruta"] = `a ${L.toLowerCase()}efruta`;
    respostas[J[2].uid]["País"] = `${outra}pais`;
    respostas[J[4].uid]["Cor"] = "";
    for (const j of J) {
      for (let i = 0; i < cats.length; i++) {
        const t = respostas[j.uid][cats[i]];
        if (t) await digitar(j, `#sa-${i}`, t);
      }
    }
    const apertou = J[rodada];                           /* Bruno, depois Carla */
    await tocar(apertou, "sstop");
    await fase(J, "sReview");
    st = await estado(host);
    igual(st.room.stop.endBy, "stop", `${apertou.nome} apertou STOP e a rodada parou para todos`);
    const publicadas = {}; J.forEach(j => { publicadas[j.uid] = {}; cats.forEach(c => { if (respostas[j.uid][c]) publicadas[j.uid][c] = respostas[j.uid][c]; }); });
    igual(st.room.stop.answers, publicadas, "respostas de todos foram salvas e publicadas");

    /* votação: 3 pessoas anulam o Animal do Diego; 2 votam contra o Nome da Ana (não anula) */
    const vai = async (j, cat, alvo) => {
      await ev(j, i => { SP.cat = i; render(); }, cats.indexOf(cat));
      await tocar(j, "svote", alvo.uid + "|" + cat);
    };
    for (const j of [J[0], J[1], J[5]]) await vai(j, "Animal", J[3]);
    for (const j of [J[2], J[4]]) await vai(j, "Nome", J[0]);
    await esperar(host, n => R().order.reduce((s, id) => s + ((S.players[id]?.svotes?.k === R().step) ? S.players[id].svotes.keys.length : 0), 0) === n, 5, "votos chegaram");
    const sem = await ev(J[3], () => !document.querySelector(`[data-act="svote"][data-v^="${uid}|"]`));
    confere(sem, "ninguém pode votar na própria resposta");
    await tocar(host, "sconfirm");
    await fase(J, "sScore");
    const esperado = pontosStop(L, cats, respostas, new Set([J[3].uid + "|Animal"]));
    st = await estado(host);
    igual(st.room.stop.result.perPlayer, esperado, "pontos da rodada (10 única, 5 repetida, 0 errada/anulada/branco)");
    igual(st.room.stop.result.annulledKeys, [J[3].uid + "|Animal"], "só a resposta com maioria de votos foi anulada");
    Object.entries(esperado).forEach(([id, n]) => placar[id] += n);
    igual(st.room.scores, placar, `placar depois da rodada ${rodada}`);
    await tocar(host, "snext");
    await fase(J, "sDraw");
  }

  /* encerrar, voltar ao lobby e jogar no modo papel */
  await tocar(host, "send");
  await fase(J, "sEnd");
  st = await estado(host);
  igual(st.room.stop.endReason, "host", "host encerrou a partida: ranking final");
  await tocar(host, "lobby");
  await fase(J, "lobby");
  await tocar(host, "scfg", "mode:papel");
  await tocar(host, "start");
  await fase(J, "sDraw");
  console.log("  -- rodada 1 (papel)");
  await tocar(host, "sdraw");
  await fase(J, "sPlay");
  confere(!(await ev(J[1], () => !!document.querySelector("[data-si]"))), "modo papel: sem campos de resposta no app");
  await pausa(1900);
  await tocar(host, "force");                              /* host encerra a rodada */
  await fase(J, "sPaper");
  const papel = [35, 50, 0, 80, 15];                       /* Fábio não manda */
  for (let i = 0; i < papel.length; i++) {
    await digitar(J[i], "#sppv", String(papel[i]));
    await tocar(J[i], "sppsend");
  }
  await esperar(host, () => R().order.filter(id => S.players[id]?.pp?.k === R().step).length === 5, null, "pontos do papel");
  await tocar(host, "force");                              /* fecha sem esperar o Fábio */
  await fase(J, "sScore");
  st = await estado(host);
  const pp = {}; J.forEach((j, i) => pp[j.uid] = papel[i] || 0);
  igual(st.room.stop.result.perPlayer, pp, "modo papel: pontos digitados por cada um");
  igual(st.room.stop.result.missing, [J[5].uid], "quem não mandou fica com 0 e aparece no aviso");
  igual(st.room.scores, pp, "placar zerado na partida nova e somado certo");
}

/* =====================================================================
   execução
   ===================================================================== */
(async () => {
  console.log("Testando " + ALVO + " com " + NOMES.length + " jogadores…");
  let erro = null;
  try {
    await abrirJogadores();
    await testeCidadeDorme();
    await testeImpostor();
    await testeNota();
    await testeStop();
  } catch (e) { erro = e; }
  titulo("Fim");
  if (erro) { falhas++; console.log("  ERRO  " + (erro.stack || erro)); }
  confere(!violacoes.length, "nenhuma leitura ou gravação proibida pelas regras do Firebase" + (violacoes.length ? "\n         " + violacoes.slice(0, 10).join("\n         ") : ""));
  const errosJs = J.flatMap(j => j.erros.map(e => j.nome + ": " + e));
  confere(!errosJs.length, "nenhum erro de JavaScript nas páginas" + (errosJs.length ? "\n         " + errosJs.slice(0, 10).join("\n         ") : ""));
  console.log(`\n${ok} ok, ${falhas} falha(s) em ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  if (browser) await browser.close();
  process.exit(falhas ? 1 : 0);
})();
