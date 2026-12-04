/* =====================================================================
   STOP (Adedonha) — lógica pura do jogo. Sem DOM, sem Firebase.
   Para integrar: colar no index.html (declarações `function` e `const`
   simples). O bloco `module.exports` no fim só existe para os testes em
   Node e é ignorado no navegador.

   ---------------------------------------------------------------------
   MODELO DE ESTADO
   ---------------------------------------------------------------------
   room.game = "stop"

   room.settings.stop   (configuração do lobby, editada só pelo host)
     mode     "app" | "papel"     app = todos digitam; papel = só sorteio,
                                  timer e pontos manuais
     cats     string[]            categorias ATIVAS, na ordem de exibição
                                  (padrão ligadas + personalizadas ligadas)
     custom   string[]            categorias personalizadas criadas pelo host
                                  (podem estar ligadas ou não em `cats`)
     dur      60|90|120|180       segundos por rodada (padrão 90)
     letters  string[]            letras habilitadas (padrão A–Z)
     limit    0|10|15|20          limite de rodadas (0 = sem limite)

   room.order   string[]          uids que jogam (novos entram no próximo sorteio)
   room.names   {uid: nome}       nomes congelados (para o ranking de quem saiu)
   room.scores  {uid: total}      placar acumulado

   room.stop    (estado da partida, escrito só pelo host)
     mode, cats, dur, letters, limit   cópia congelada de settings.stop no início
     round      number            rodadas já sorteadas (1 na primeira)
     letter     "A".."Z" | null   letra da rodada atual
     used       string[]          letras já sorteadas (nunca voltam)
     startedAt  ms (relógio do host) início da rodada
     endsAt     ms (relógio do host) startedAt + dur*1000
     endedAt    ms | null         quando a rodada acabou (null = correndo)
     endBy      "stop" | "time" | "host" | null
     stopper    uid | null        quem apertou STOP (se endBy = "stop")
     answers    {uid: {cat: texto}} | null   respostas publicadas (sReview, só app)
     result     { letter, perAnswer, perPlayer, annulledKeys } | null  (sScore)
     history    [{ round, letter, pts: {uid: n} }]   rodadas encerradas
     endReason  "limit" | "letters" | "host" | null  (sEnd)

   ---------------------------------------------------------------------
   FASES (room.phase) — room.step aumenta a cada troca de fase
   ---------------------------------------------------------------------
   lobby    config em settings.stop
   sDraw    esperando o host tocar "Sortear letra"
   sPlay    letra sorteada, timer correndo, todos digitam (app) ou escrevem
            no papel; STOP de qualquer um ou fim do tempo encerra.
            Ao encerrar, o host grava stop.endedAt SEM trocar de fase
            (step continua igual) e espera o salvamento final (carência).
   sReview  (app) respostas publicadas em stop.answers; votação "não vale"
   sPaper   (papel) cada jogador digita os próprios pontos da rodada
   sScore   resultado da rodada (stop.result) e placar
   sEnd     ranking final / pódio

   MARCADORES NO DOC PÚBLICO players/{uid} (k = room.step da fase)
     stopk    = step de sPlay        apertou STOP
     sfk      = step de sPlay        salvamento final das respostas feito
     svotes   = { k: step de sReview, keys: [answerKey, …] }
     pp       = { k: step de sPaper, v: inteiro 0–999 }
   DOC PRIVADO acts/{uid}
     answers  = { k: step de sPlay, a: {cat: texto} }
   ===================================================================== */

const STOP_LETRAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const STOP_DURACOES = [60, 90, 120, 180];
const STOP_LIMITES = [0, 10, 15, 20];
const STOP_MAX_CATS = 16;
const STOP_MAX_CAT_LEN = 24;
const STOP_MAX_ANSWER_LEN = 40;
const STOP_MAX_PAPER_POINTS = 999;
const STOP_GRACE_MS = 1500;       /* carência após o fim para o salvamento final */
const STOP_AUTOSAVE_MS = 600;     /* debounce do autosave enquanto digita */
const STOP_SKEW_MS = 5000;        /* acima disso o relógio do cliente é considerado errado */
const STOP_PTS_UNIQUE = 10;
const STOP_PTS_REPEATED = 5;

/* on = ligada por padrão */
const STOP_CATEGORIAS_PADRAO = [
  { name: "Nome", on: true },
  { name: "Sobrenome", on: false },
  { name: "Fruta", on: true },
  { name: "Cidade", on: false },
  { name: "País", on: true },
  { name: "Animal", on: true },
  { name: "Cor", on: true },
  { name: "Objeto", on: true },
  { name: "Profissão", on: false },
  { name: "Marca", on: false },
  { name: "Filme ou série", on: true },
  { name: "Comida", on: true },
  { name: "Parte do corpo", on: false },
  { name: "Esporte", on: false },
  { name: "Flor ou planta", on: false },
  { name: "Carro", on: false },
  { name: "Celebridade", on: false },
  { name: "Música ou cantor", on: false },
  { name: "Time de futebol", on: false },
  { name: "Minha sogra é…", on: false }
];

const STOP_ARTIGOS = ["o", "a", "os", "as", "um", "uma", "uns", "umas"];

/* ---------- configuração ---------- */

function stopDefaultConfig() {
  return {
    mode: "app",
    cats: STOP_CATEGORIAS_PADRAO.filter(c => c.on).map(c => c.name),
    custom: [],
    dur: 90,
    letters: STOP_LETRAS.slice(),
    limit: 0
  };
}

/* Limpa o nome de uma categoria digitada pelo host. "" = inválida. */
function stopCleanCategory(text) {
  let s = String(text == null ? "" : text).replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  s = s.slice(0, STOP_MAX_CAT_LEN).trim();
  if (/^__.*__$/.test(s)) return ""; /* chaves reservadas do Firestore */
  return s;
}

/* Remove vazias e duplicadas (comparando normalizado) e corta em STOP_MAX_CATS. */
function stopSanitizeCategories(list) {
  const out = [], seen = new Set();
  (Array.isArray(list) ? list : []).forEach(c => {
    const s = stopCleanCategory(c), k = stopNorm(s);
    if (!s || !k || seen.has(k) || out.length >= STOP_MAX_CATS) return;
    seen.add(k); out.push(s);
  });
  return out;
}

/* Normaliza a lista de letras: maiúsculas, sem acento, só A–Z, sem repetir, em ordem alfabética. */
function stopCleanLetters(letters) {
  const arr = typeof letters === "string" ? letters.split("") : Array.isArray(letters) ? letters : [];
  const set = new Set(arr.map(l => stopStripAccents(String(l)).toUpperCase()).filter(l => /^[A-Z]$/.test(l)));
  return STOP_LETRAS.filter(l => set.has(l));
}

function stopSanitizeConfig(cfg) {
  const d = stopDefaultConfig(), c = cfg || {};
  return {
    mode: c.mode === "papel" ? "papel" : "app",
    cats: Array.isArray(c.cats) ? stopSanitizeCategories(c.cats) : d.cats,
    custom: Array.isArray(c.custom) ? stopSanitizeCategories(c.custom) : [],
    dur: STOP_DURACOES.includes(c.dur) ? c.dur : d.dur,
    letters: Array.isArray(c.letters) || typeof c.letters === "string" ? stopCleanLetters(c.letters) : d.letters,
    limit: STOP_LIMITES.includes(c.limit) ? c.limit : 0
  };
}

/* Mensagem de erro para o botão "Começar" do lobby, ou "" se pode começar. */
function stopConfigError(cfg, nPlayers) {
  const c = stopSanitizeConfig(cfg);
  if ((nPlayers || 0) < 2) return "Precisa de pelo menos 2 jogadores.";
  if (!c.letters.length) return "Ligue pelo menos uma letra.";
  if (c.mode === "app" && !c.cats.length) return "Escolha pelo menos uma categoria.";
  return "";
}

/* Liga/desliga uma categoria mantendo a ordem: padrões na ordem da lista, depois personalizadas. */
function stopToggleCategory(cfg, name) {
  const c = stopSanitizeConfig(cfg), k = stopNorm(name);
  const on = c.cats.some(x => stopNorm(x) === k);
  const wanted = on ? c.cats.filter(x => stopNorm(x) !== k) : [...c.cats, name];
  if (!on && c.cats.length >= STOP_MAX_CATS) return c;
  const order = [...STOP_CATEGORIAS_PADRAO.map(x => x.name), ...c.custom];
  const wk = new Set(wanted.map(stopNorm));
  const cats = order.filter(x => wk.has(stopNorm(x)));
  wanted.forEach(x => { if (!cats.some(y => stopNorm(y) === stopNorm(x))) cats.push(x); });
  return { ...c, cats: stopSanitizeCategories(cats) };
}

/* Adiciona uma categoria personalizada (já ligada). Retorna { cfg, err }. */
function stopAddCustomCategory(cfg, text) {
  const c = stopSanitizeConfig(cfg), s = stopCleanCategory(text), k = stopNorm(s);
  if (!s || !k) return { cfg: c, err: "Digite o nome da categoria." };
  const all = [...STOP_CATEGORIAS_PADRAO.map(x => x.name), ...c.custom];
  if (all.some(x => stopNorm(x) === k)) {
    const exists = c.cats.some(x => stopNorm(x) === k);
    return exists ? { cfg: c, err: "Essa categoria já existe." } : { cfg: stopToggleCategory(c, all.find(x => stopNorm(x) === k)), err: "" };
  }
  if (c.cats.length >= STOP_MAX_CATS) return { cfg: c, err: "Máximo de " + STOP_MAX_CATS + " categorias." };
  const next = { ...c, custom: [...c.custom, s] };
  return { cfg: stopToggleCategory(next, s), err: "" };
}

/* Remove uma categoria personalizada (e desliga). */
function stopRemoveCustomCategory(cfg, name) {
  const c = stopSanitizeConfig(cfg), k = stopNorm(name);
  return { ...c, custom: c.custom.filter(x => stopNorm(x) !== k), cats: c.cats.filter(x => stopNorm(x) !== k || STOP_CATEGORIAS_PADRAO.some(p => stopNorm(p.name) === k)) };
}

/* ---------- normalização e validação ---------- */

function stopStripAccents(s) {
  return String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/* trim, minúsculas, sem acentos, espaços colapsados, sem artigo inicial,
   sem pontuação nas pontas. Hífen e sublinhado viram espaço. */
function stopNorm(text) {
  let s = stopStripAccents(text).toLowerCase();
  s = s.replace(/[ \s_\-‐-―]+/g, " ").trim();
  s = s.replace(/^[\s"'`´“”‘’«»(\[{.,;:!?¡¿…*#\/\\|~^]+/, "");
  s = s.replace(/[\s"'`´“”‘’«»)\]}.,;:!?¡¿…*#\/\\|~^]+$/, "");
  const parts = s.split(" ").filter(Boolean);
  while (parts.length > 1 && STOP_ARTIGOS.includes(parts[0])) parts.shift();
  return parts.join(" ");
}

/* Texto digitado pelo jogador antes de salvar (sem normalizar). */
function stopCleanAnswer(text) {
  return String(text == null ? "" : text).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, STOP_MAX_ANSWER_LEN);
}

function stopValidAnswer(answer, letter) {
  const n = stopNorm(answer);
  const L = stopNorm(letter).charAt(0);
  if (!n || !/^[a-z]$/.test(L)) return false;
  return n.charAt(0) === L;
}

/* ---------- letras ---------- */

function stopLettersLeft(enabledLetters, usedLetters) {
  const used = new Set(stopCleanLetters(usedLetters || []));
  return stopCleanLetters(enabledLetters || []).filter(l => !used.has(l));
}

/* Sorteia uma letra habilitada ainda não usada. null se acabaram. rng() ∈ [0,1). */
function stopDrawLetter(enabledLetters, usedLetters, rng) {
  const left = stopLettersLeft(enabledLetters, usedLetters);
  if (!left.length) return null;
  const r = typeof rng === "function" ? rng() : Math.random();
  const i = Math.min(left.length - 1, Math.max(0, Math.floor(r * left.length)));
  return left[i];
}

/* Fim de jogo antes de sortear a próxima rodada: "limit" | "letters" | null. */
function stopGameOverReason(st) {
  const s = st || {};
  if (s.limit && (s.round || 0) >= s.limit) return "limit";
  if (!stopLettersLeft(s.letters, s.used).length) return "letters";
  return null;
}

/* Patch de room.stop para começar uma rodada (sPlay). Retorna null se não há letra. */
function stopNewRoundPatch(st, now, rng) {
  const letter = stopDrawLetter(st.letters, st.used, rng);
  if (!letter) return null;
  const dur = STOP_DURACOES.includes(st.dur) ? st.dur : 90;
  return {
    ...st, round: (st.round || 0) + 1, letter, used: [...(st.used || []), letter],
    startedAt: now, endsAt: now + dur * 1000, endedAt: null, endBy: null, stopper: null,
    answers: null, result: null
  };
}

/* ---------- tempo ---------- */

/* Host: a rodada deve acabar? (STOP de alguém ou tempo esgotado no relógio do host) */
function stopShouldEnd(st, now, stopPressed) {
  if (!st || st.endedAt) return false;
  return !!stopPressed || now >= (st.endsAt || 0);
}

/* Cliente: prazo local para desenhar a contagem. Se o relógio do cliente difere
   muito do host (startedAt longe de quando o cliente viu a rodada começar),
   usa seenAt + duração; senão usa endsAt direto. */
function stopClientDeadline(st, seenAtLocal) {
  if (!st || !st.endsAt) return 0;
  const dur = (st.endsAt - (st.startedAt || st.endsAt));
  if (seenAtLocal == null || Math.abs(seenAtLocal - (st.startedAt || 0)) <= STOP_SKEW_MS) return st.endsAt;
  return seenAtLocal + dur;
}

function stopSecondsLeft(deadline, now) {
  return Math.max(0, Math.ceil(((deadline || 0) - now) / 1000));
}

/* Host: pode publicar as respostas? Todos salvaram (marcador + doc privado) ou acabou a carência. */
function stopReadyToPublish(players, finalDone, endedAt, now, graceMs) {
  const g = graceMs == null ? STOP_GRACE_MS : graceMs;
  if ((players || []).every(id => finalDone && finalDone[id])) return true;
  return now - (endedAt || 0) >= g;
}

/* ---------- votos "não vale" ---------- */

function stopAnswerKey(uid, cat) { return uid + "|" + cat; }

function stopParseKey(key) {
  const s = String(key || ""), i = s.indexOf("|");
  return i < 0 ? null : { uid: s.slice(0, i), cat: s.slice(i + 1) };
}

/* Conta votos válidos por chave: só de jogadores da rodada, nunca na própria
   resposta, um voto por (eleitor, chave), só em autores/categorias existentes. */
function stopTallyVotes(votes, players, categories) {
  const ps = new Set(players || []), cs = categories ? new Set(categories) : null, tally = {};
  Object.entries(votes || {}).forEach(([voter, keys]) => {
    if (!ps.has(voter) || !Array.isArray(keys)) return;
    new Set(keys).forEach(key => {
      const p = stopParseKey(key);
      if (!p || p.uid === voter || !ps.has(p.uid) || (cs && !cs.has(p.cat))) return;
      tally[key] = (tally[key] || 0) + 1;
    });
  });
  return tally;
}

/* Anulada se votos > metade dos eleitores possíveis (todos menos o autor). */
function stopIsAnnulled(key, votes, players, categories) {
  const p = stopParseKey(key);
  if (!p || !(players || []).includes(p.uid)) return false;
  const eligible = (players || []).filter(id => id !== p.uid).length;
  if (eligible <= 0) return false;
  const n = stopTallyVotes(votes, players, categories)[key] || 0;
  return n * 2 > eligible;
}

/* ---------- pontuação ---------- */

/* { letter, categories, answers: {uid:{cat:text}}, votes: {voter:[keys]}, players: [uids] }
   → { perAnswer: {uid:{cat:{text, norm, valid, annulled, repeated, votes, points}}},
       perPlayer: {uid: pontos}, annulledKeys: [keys] } */
function stopScoreRound(input) {
  const { letter, categories = [], answers = {}, votes = {}, players = [] } = input || {};
  const tally = stopTallyVotes(votes, players, categories);
  const perAnswer = {}, perPlayer = {}, annulledKeys = [];
  players.forEach(id => { perAnswer[id] = {}; perPlayer[id] = 0; });
  categories.forEach(cat => {
    const counts = {};
    players.forEach(id => {
      const raw = answers[id] && answers[id][cat];
      const text = stopCleanAnswer(raw);
      const n = stopNorm(text);
      const key = stopAnswerKey(id, cat);
      const eligible = players.length - 1;
      const v = tally[key] || 0;
      const annulled = !!n && eligible > 0 && v * 2 > eligible;
      const valid = stopValidAnswer(text, letter);
      if (annulled) annulledKeys.push(key);
      perAnswer[id][cat] = { text, norm: n, valid, annulled, repeated: false, votes: v, points: 0 };
      if (valid && !annulled) counts[n] = (counts[n] || 0) + 1;
    });
    players.forEach(id => {
      const a = perAnswer[id][cat];
      if (!a.valid || a.annulled) return;
      a.repeated = counts[a.norm] > 1;
      a.points = a.repeated ? STOP_PTS_REPEATED : STOP_PTS_UNIQUE;
      perPlayer[id] += a.points;
    });
  });
  return { perAnswer, perPlayer, annulledKeys };
}

/* ---------- modo papel ---------- */

/* Converte o que o jogador digitou em inteiro 0–999, ou null se inválido. */
function stopParsePaperPoints(v) {
  if (v === "" || v == null) return null;
  const n = typeof v === "number" ? v : Number(String(v).trim().replace(",", "."));
  if (!Number.isFinite(n)) return null;
  return Math.min(STOP_MAX_PAPER_POINTS, Math.max(0, Math.round(n)));
}

/* entries: {uid: valor digitado}. Quem não mandou (ou mandou inválido) fica com 0 e entra em missing. */
function stopPaperTotals(players, entries) {
  const perPlayer = {}, missing = [];
  (players || []).forEach(id => {
    const n = stopParsePaperPoints(entries ? entries[id] : null);
    if (n == null) missing.push(id);
    perPlayer[id] = n == null ? 0 : n;
  });
  return { perPlayer, missing };
}

/* ---------- placar ---------- */

function stopAddScores(totals, perPlayer) {
  const out = { ...(totals || {}) };
  Object.entries(perPlayer || {}).forEach(([id, n]) => out[id] = (out[id] || 0) + (n || 0));
  return out;
}

/* Ranking com empates dividindo a posição (1, 1, 3). Desempate visual por nome.
   → [{ uid, name, pts, pos, tie }] */
function stopRanking(totals, names) {
  const nm = names || {};
  const rows = Object.entries(totals || {}).map(([uid, pts]) => ({ uid, name: nm[uid] || "Alguém", pts: pts || 0 }));
  rows.sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name, "pt-BR") || (a.uid < b.uid ? -1 : 1));
  rows.forEach((r, i) => {
    r.pos = i > 0 && rows[i - 1].pts === r.pts ? rows[i - 1].pos : i + 1;
  });
  rows.forEach(r => r.tie = rows.filter(x => x.pos === r.pos).length > 1);
  return rows;
}

/* Jogadores ativos da rodada: na ordem e ainda na sala. */
function stopActivePlayers(order, presentIds) {
  const p = new Set(presentIds || []);
  return (order || []).filter(id => p.has(id));
}

/* Ordem para a próxima rodada: mantém quem já jogava e está presente, adiciona quem entrou. */
function stopNextOrder(order, presentIds) {
  const cur = stopActivePlayers(order, presentIds);
  (presentIds || []).forEach(id => { if (!cur.includes(id)) cur.push(id); });
  return cur;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    STOP_LETRAS, STOP_DURACOES, STOP_LIMITES, STOP_MAX_CATS, STOP_MAX_CAT_LEN, STOP_MAX_ANSWER_LEN,
    STOP_MAX_PAPER_POINTS, STOP_GRACE_MS, STOP_AUTOSAVE_MS, STOP_SKEW_MS, STOP_PTS_UNIQUE, STOP_PTS_REPEATED,
    STOP_CATEGORIAS_PADRAO, STOP_ARTIGOS,
    stopDefaultConfig, stopCleanCategory, stopSanitizeCategories, stopCleanLetters, stopSanitizeConfig,
    stopConfigError, stopToggleCategory, stopAddCustomCategory, stopRemoveCustomCategory,
    stopStripAccents, stopNorm, stopCleanAnswer, stopValidAnswer,
    stopLettersLeft, stopDrawLetter, stopGameOverReason, stopNewRoundPatch,
    stopShouldEnd, stopClientDeadline, stopSecondsLeft, stopReadyToPublish,
    stopAnswerKey, stopParseKey, stopTallyVotes, stopIsAnnulled, stopScoreRound,
    stopParsePaperPoints, stopPaperTotals, stopAddScores, stopRanking, stopActivePlayers, stopNextOrder
  };
}
