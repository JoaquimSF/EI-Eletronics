/* Testes da lógica do Stop. Rodar: node jogos/prototipos/stop-logica.test.js */
const assert = require("assert");
const L = require("./stop-logica.js");

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log("ok   - " + name); }
  catch (e) { fail++; console.log("FAIL - " + name + "\n       " + (e && e.message)); }
}
const seq = vals => { let i = 0; return () => vals[i++ % vals.length]; };

/* ---------- normalização ---------- */
test("stopNorm: acentos e maiúsculas", () => {
  assert.strictEqual(L.stopNorm("ÉBANO"), "ebano");
  assert.strictEqual(L.stopNorm("São Paulo"), "sao paulo");
  assert.strictEqual(L.stopNorm("Maçã"), "maca");
  assert.strictEqual(L.stopNorm("Pão-de-Açúcar"), "pao de acucar");
});
test("stopNorm: espaços", () => {
  assert.strictEqual(L.stopNorm("   rio    de   janeiro  "), "rio de janeiro");
  assert.strictEqual(L.stopNorm("\tbanana\n"), "banana");
  assert.strictEqual(L.stopNorm(""), "");
  assert.strictEqual(L.stopNorm(null), "");
  assert.strictEqual(L.stopNorm("    "), "");
});
test("stopNorm: artigos iniciais", () => {
  assert.strictEqual(L.stopNorm("O Abacaxi"), "abacaxi");
  assert.strictEqual(L.stopNorm("a onça"), "onca");
  assert.strictEqual(L.stopNorm("Os Simpsons"), "simpsons");
  assert.strictEqual(L.stopNorm("AS Panteras"), "panteras");
  assert.strictEqual(L.stopNorm("um urso"), "urso");
  assert.strictEqual(L.stopNorm("Uma uva"), "uva");
  assert.strictEqual(L.stopNorm("Osasco"), "osasco", "não corta prefixo dentro da palavra");
  assert.strictEqual(L.stopNorm("Ana"), "ana");
  assert.strictEqual(L.stopNorm("a"), "a", "artigo sozinho fica");
});
test("stopNorm: pontuação nas pontas", () => {
  assert.strictEqual(L.stopNorm("Banana!"), "banana");
  assert.strictEqual(L.stopNorm("Banana..."), "banana");
  assert.strictEqual(L.stopNorm("banana?!"), "banana");
  assert.strictEqual(L.stopNorm("\"Bola\"."), "bola");
  assert.strictEqual(L.stopNorm("Ducktales…"), "ducktales");
});
test("stopNorm: iguais depois de normalizar", () => {
  assert.strictEqual(L.stopNorm(" O  Pêssego. "), L.stopNorm("pessego"));
});

/* ---------- validação da letra ---------- */
test("stopValidAnswer: primeira letra", () => {
  assert.strictEqual(L.stopValidAnswer("Banana", "B"), true);
  assert.strictEqual(L.stopValidAnswer("banana", "b"), true);
  assert.strictEqual(L.stopValidAnswer("Ébano", "E"), true);
  assert.strictEqual(L.stopValidAnswer("Índia", "I"), true);
  assert.strictEqual(L.stopValidAnswer("O Abacaxi", "A"), true);
  assert.strictEqual(L.stopValidAnswer("O Abacaxi", "O"), false);
  assert.strictEqual(L.stopValidAnswer("Uva", "B"), false);
  assert.strictEqual(L.stopValidAnswer("", "B"), false);
  assert.strictEqual(L.stopValidAnswer("   ", "B"), false);
  assert.strictEqual(L.stopValidAnswer("...", "B"), false);
  assert.strictEqual(L.stopValidAnswer("123", "B"), false);
  assert.strictEqual(L.stopValidAnswer("Banana", null), false);
});

/* ---------- sorteio ---------- */
test("stopDrawLetter: nunca repete e esgota em null", () => {
  const enabled = L.STOP_LETRAS.slice(), used = [];
  for (let i = 0; i < 26; i++) {
    const l = L.stopDrawLetter(enabled, used, Math.random);
    assert.ok(l && !used.includes(l), "repetiu " + l);
    used.push(l);
  }
  assert.strictEqual(new Set(used).size, 26);
  assert.strictEqual(L.stopDrawLetter(enabled, used, Math.random), null);
});
test("stopDrawLetter: respeita letras desligadas", () => {
  const enabled = ["A", "B", "C"];
  for (let i = 0; i < 200; i++) assert.ok(enabled.includes(L.stopDrawLetter(enabled, [], Math.random)));
  assert.strictEqual(L.stopDrawLetter(enabled, ["A", "C"], () => 0.99), "B");
  assert.strictEqual(L.stopDrawLetter([], [], Math.random), null);
  assert.strictEqual(L.stopDrawLetter(["A"], ["A"], Math.random), null);
});
test("stopDrawLetter: rng nos extremos", () => {
  assert.strictEqual(L.stopDrawLetter(["A", "B"], [], () => 0), "A");
  assert.strictEqual(L.stopDrawLetter(["A", "B"], [], () => 0.999999), "B");
  assert.strictEqual(L.stopDrawLetter(["A", "B"], [], () => 1), "B");
});
test("stopLettersLeft / stopCleanLetters", () => {
  assert.deepStrictEqual(L.stopLettersLeft(["a", "B", "B", "é", "1"], ["E"]), ["A", "B"]);
  assert.deepStrictEqual(L.stopLettersLeft("XYZ", ["Y"]), ["X", "Z"]);
});
test("stopNewRoundPatch / stopGameOverReason", () => {
  const st = { letters: ["A", "B"], used: [], round: 0, dur: 60, limit: 0 };
  const p = L.stopNewRoundPatch(st, 1000, () => 0);
  assert.strictEqual(p.letter, "A");
  assert.deepStrictEqual(p.used, ["A"]);
  assert.strictEqual(p.round, 1);
  assert.strictEqual(p.endsAt, 61000);
  assert.strictEqual(p.endedAt, null);
  assert.strictEqual(L.stopGameOverReason(p), null);
  const p2 = L.stopNewRoundPatch(p, 2000, () => 0);
  assert.strictEqual(p2.letter, "B");
  assert.strictEqual(L.stopGameOverReason(p2), "letters");
  assert.strictEqual(L.stopNewRoundPatch(p2, 3000, () => 0), null);
  assert.strictEqual(L.stopGameOverReason({ letters: L.STOP_LETRAS, used: ["A"], round: 10, limit: 10 }), "limit");
  assert.strictEqual(L.stopGameOverReason({ letters: L.STOP_LETRAS, used: ["A"], round: 9, limit: 10 }), null);
});

/* ---------- pontuação ---------- */
const P3 = ["u1", "u2", "u3"];
test("stopScoreRound: única 10, repetida 5, vazia 0, letra errada 0", () => {
  const r = L.stopScoreRound({
    letter: "B", categories: ["Fruta", "Animal", "Cor"], players: P3, votes: {},
    answers: {
      u1: { Fruta: "Banana", Animal: "Baleia", Cor: "" },
      u2: { Fruta: "banana!", Animal: "Búfalo", Cor: "Azul" },
      u3: { Fruta: "Abacate", Animal: "a baleia" }
    }
  });
  assert.strictEqual(r.perAnswer.u1.Fruta.points, 5);
  assert.strictEqual(r.perAnswer.u1.Fruta.repeated, true);
  assert.strictEqual(r.perAnswer.u2.Fruta.points, 5);
  assert.strictEqual(r.perAnswer.u3.Fruta.points, 0);
  assert.strictEqual(r.perAnswer.u3.Fruta.valid, false);
  assert.strictEqual(r.perAnswer.u1.Animal.points, 5, "Baleia = a baleia");
  assert.strictEqual(r.perAnswer.u3.Animal.points, 5);
  assert.strictEqual(r.perAnswer.u2.Animal.points, 10);
  assert.strictEqual(r.perAnswer.u2.Animal.repeated, false);
  assert.strictEqual(r.perAnswer.u1.Cor.points, 0);
  assert.strictEqual(r.perAnswer.u2.Cor.points, 0, "Azul com B");
  assert.strictEqual(r.perAnswer.u3.Cor.points, 0, "sem resposta");
  assert.deepStrictEqual(r.perPlayer, { u1: 10, u2: 15, u3: 5 });
  assert.deepStrictEqual(r.annulledKeys, []);
});
test("stopScoreRound: duas iguais valem 5 cada; sozinha vale 10", () => {
  const r = L.stopScoreRound({
    letter: "B", categories: ["Fruta"], players: ["a", "b"], votes: {},
    answers: { a: { Fruta: "Banana" }, b: { Fruta: "Banana" } }
  });
  assert.deepStrictEqual(r.perPlayer, { a: 5, b: 5 });
  const r2 = L.stopScoreRound({ letter: "B", categories: ["Fruta"], players: ["a", "b"], votes: {}, answers: { a: { Fruta: "Banana" } } });
  assert.deepStrictEqual(r2.perPlayer, { a: 10, b: 0 });
});
test("stopScoreRound: tudo vazio dá zero para todos", () => {
  const r = L.stopScoreRound({ letter: "M", categories: ["Nome", "Cor"], players: P3, votes: {}, answers: {} });
  assert.deepStrictEqual(r.perPlayer, { u1: 0, u2: 0, u3: 0 });
  const r2 = L.stopScoreRound({ letter: "M", categories: [], players: P3, votes: {}, answers: {} });
  assert.deepStrictEqual(r2.perPlayer, { u1: 0, u2: 0, u3: 0 });
});

/* ---------- "não vale" ---------- */
const P4 = ["a", "b", "c", "d"];
const K = L.stopAnswerKey;
test("anulação: exatamente metade NÃO anula", () => {
  const votes = { b: [K("a", "Fruta")] }; /* 4 jogadores: 3 eleitores, 1 voto */
  assert.strictEqual(L.stopIsAnnulled(K("a", "Fruta"), votes, P4), false);
  /* 5 jogadores: 4 eleitores, 2 votos = metade exata */
  const P5 = ["a", "b", "c", "d", "e"];
  const v5 = { b: [K("a", "Fruta")], c: [K("a", "Fruta")] };
  assert.strictEqual(L.stopIsAnnulled(K("a", "Fruta"), v5, P5), false);
  const r = L.stopScoreRound({ letter: "B", categories: ["Fruta"], players: P5, votes: v5, answers: { a: { Fruta: "Banana" } } });
  assert.strictEqual(r.perAnswer.a.Fruta.annulled, false);
  assert.strictEqual(r.perAnswer.a.Fruta.points, 10);
});
test("anulação: mais da metade anula", () => {
  const votes = { b: [K("a", "Fruta")], c: [K("a", "Fruta")] }; /* 2 de 3 */
  assert.strictEqual(L.stopIsAnnulled(K("a", "Fruta"), votes, P4), true);
  const r = L.stopScoreRound({ letter: "B", categories: ["Fruta"], players: P4, votes, answers: { a: { Fruta: "Bananaaaa" } } });
  assert.strictEqual(r.perAnswer.a.Fruta.annulled, true);
  assert.strictEqual(r.perAnswer.a.Fruta.votes, 2);
  assert.strictEqual(r.perAnswer.a.Fruta.points, 0);
  assert.deepStrictEqual(r.annulledKeys, [K("a", "Fruta")]);
  /* 2 jogadores: 1 eleitor, 1 voto anula */
  assert.strictEqual(L.stopIsAnnulled(K("a", "Fruta"), { b: [K("a", "Fruta")] }, ["a", "b"]), true);
});
test("anulação: duplicata anulada dá 0 para os dois", () => {
  const votes = { c: [K("a", "Animal"), K("b", "Animal")], d: [K("a", "Animal"), K("b", "Animal")], b: [K("a", "Animal")], a: [K("b", "Animal")] };
  const r = L.stopScoreRound({
    letter: "B", categories: ["Animal"], players: P4, votes,
    answers: { a: { Animal: "Bixo" }, b: { Animal: "bixo" }, c: { Animal: "Boi" }, d: { Animal: "Boi" } }
  });
  assert.strictEqual(r.perAnswer.a.Animal.points, 0);
  assert.strictEqual(r.perAnswer.b.Animal.points, 0);
  assert.strictEqual(r.perAnswer.c.Animal.points, 5);
  assert.strictEqual(r.perAnswer.d.Animal.points, 5);
});
test("anulação: anulada não torna a outra cópia 'repetida'", () => {
  /* a e b escrevem igual, só a de a é anulada (votos que b recebeu não bastam) */
  const votes = { c: [K("a", "Cor")], d: [K("a", "Cor")], b: [K("a", "Cor")] };
  const r = L.stopScoreRound({ letter: "B", categories: ["Cor"], players: P4, votes, answers: { a: { Cor: "Bege" }, b: { Cor: "Bege" } } });
  assert.strictEqual(r.perAnswer.a.Cor.points, 0);
  assert.strictEqual(r.perAnswer.b.Cor.points, 10);
  assert.strictEqual(r.perAnswer.b.Cor.repeated, false);
});
test("votos: não pode votar na própria resposta (ignorado)", () => {
  const votes = { a: [K("a", "Fruta")], b: [K("a", "Fruta")] }; /* só b conta: 1 de 3 */
  assert.strictEqual(L.stopTallyVotes(votes, P4)[K("a", "Fruta")], 1);
  assert.strictEqual(L.stopIsAnnulled(K("a", "Fruta"), votes, P4), false);
  /* 2 jogadores: autor votando em si não anula */
  assert.strictEqual(L.stopIsAnnulled(K("a", "Fruta"), { a: [K("a", "Fruta")] }, ["a", "b"]), false);
});
test("votos: duplicados, de fora da rodada e em categoria inexistente são ignorados", () => {
  const votes = { b: [K("a", "Fruta"), K("a", "Fruta")], zz: [K("a", "Fruta")], c: [K("a", "Nada"), "lixo", K("zz", "Fruta")] };
  const t = L.stopTallyVotes(votes, P4, ["Fruta"]);
  assert.deepStrictEqual(t, { [K("a", "Fruta")]: 1 });
});
test("votos: resposta vazia nunca aparece como anulada", () => {
  const votes = { b: [K("a", "Fruta")], c: [K("a", "Fruta")], d: [K("a", "Fruta")] };
  const r = L.stopScoreRound({ letter: "B", categories: ["Fruta"], players: P4, votes, answers: {} });
  assert.strictEqual(r.perAnswer.a.Fruta.annulled, false);
  assert.deepStrictEqual(r.annulledKeys, []);
});
test("stopAnswerKey / stopParseKey com categoria contendo '|'", () => {
  assert.deepStrictEqual(L.stopParseKey(L.stopAnswerKey("uid1", "Minha sogra é…")), { uid: "uid1", cat: "Minha sogra é…" });
  assert.deepStrictEqual(L.stopParseKey("u|a|b"), { uid: "u", cat: "a|b" });
});

/* ---------- papel ---------- */
test("stopPaperTotals", () => {
  const r = L.stopPaperTotals(["a", "b", "c", "d", "e"], { a: 40, b: "35", c: "abc", d: 5000, e: -3 });
  assert.deepStrictEqual(r.perPlayer, { a: 40, b: 35, c: 0, d: 999, e: 0 });
  assert.deepStrictEqual(r.missing, ["c"]);
  const r2 = L.stopPaperTotals(["a", "b"], { a: 0 });
  assert.deepStrictEqual(r2.perPlayer, { a: 0, b: 0 });
  assert.deepStrictEqual(r2.missing, ["b"]);
  assert.strictEqual(L.stopParsePaperPoints("12,6"), 13);
  assert.strictEqual(L.stopParsePaperPoints(""), null);
});
test("stopAddScores", () => {
  assert.deepStrictEqual(L.stopAddScores({ a: 10 }, { a: 5, b: 20 }), { a: 15, b: 20 });
});

/* ---------- ranking ---------- */
test("stopRanking: empates dividem posição", () => {
  const r = L.stopRanking({ a: 30, b: 50, c: 30, d: 10 }, { a: "Bia", b: "Ana", c: "Ana Clara", d: "Zé" });
  assert.deepStrictEqual(r.map(x => [x.uid, x.pos, x.tie]), [["b", 1, false], ["c", 2, true], ["a", 2, true], ["d", 4, false]]);
  const r2 = L.stopRanking({ a: 0, b: 0 }, {});
  assert.deepStrictEqual(r2.map(x => x.pos), [1, 1]);
  assert.strictEqual(r2[0].name, "Alguém");
  assert.deepStrictEqual(L.stopRanking({}, {}), []);
});

/* ---------- config ---------- */
test("config: padrão e limpeza", () => {
  const d = L.stopDefaultConfig();
  assert.strictEqual(d.mode, "app");
  assert.strictEqual(d.dur, 90);
  assert.strictEqual(d.limit, 0);
  assert.strictEqual(d.letters.length, 26);
  assert.strictEqual(d.cats.length, 8);
  assert.ok(L.STOP_CATEGORIAS_PADRAO.length >= 20);
  const s = L.stopSanitizeConfig({ mode: "x", dur: 45, limit: 7, letters: "abc", cats: ["Fruta", "fruta ", "", "X".repeat(40)] });
  assert.strictEqual(s.mode, "app");
  assert.strictEqual(s.dur, 90);
  assert.strictEqual(s.limit, 0);
  assert.deepStrictEqual(s.letters, ["A", "B", "C"]);
  assert.deepStrictEqual(s.cats, ["Fruta", "X".repeat(24)]);
  assert.strictEqual(L.stopSanitizeCategories(Array.from({ length: 30 }, (_, i) => "Cat " + i)).length, 16);
});
test("config: erros de início", () => {
  assert.strictEqual(L.stopConfigError(L.stopDefaultConfig(), 2), "");
  assert.ok(L.stopConfigError(L.stopDefaultConfig(), 1));
  assert.ok(L.stopConfigError({ ...L.stopDefaultConfig(), letters: [] }, 3));
  assert.ok(L.stopConfigError({ ...L.stopDefaultConfig(), cats: [] }, 3));
  assert.strictEqual(L.stopConfigError({ ...L.stopDefaultConfig(), cats: [], mode: "papel" }, 3), "");
});
test("config: categorias personalizadas e toggle", () => {
  let c = L.stopDefaultConfig();
  let r = L.stopAddCustomCategory(c, "  Coisa de praia ");
  assert.strictEqual(r.err, "");
  assert.ok(r.cfg.cats.includes("Coisa de praia"));
  assert.deepStrictEqual(r.cfg.custom, ["Coisa de praia"]);
  assert.ok(L.stopAddCustomCategory(r.cfg, "coisa de PRAIA").err);
  c = L.stopToggleCategory(r.cfg, "Nome");
  assert.ok(!c.cats.includes("Nome"));
  c = L.stopToggleCategory(c, "Nome");
  assert.strictEqual(c.cats[0], "Nome", "volta na posição da lista padrão");
  c = L.stopRemoveCustomCategory(c, "Coisa de praia");
  assert.ok(!c.cats.includes("Coisa de praia") && !c.custom.length);
  const r2 = L.stopAddCustomCategory(L.stopDefaultConfig(), "carro");
  assert.strictEqual(r2.err, "");
  assert.ok(r2.cfg.cats.includes("Carro"), "liga o padrão existente");
});

/* ---------- tempo ---------- */
test("tempo: fim da rodada, prazo do cliente e carência", () => {
  const st = { startedAt: 1000, endsAt: 91000, endedAt: null };
  assert.strictEqual(L.stopShouldEnd(st, 50000, false), false);
  assert.strictEqual(L.stopShouldEnd(st, 50000, true), true);
  assert.strictEqual(L.stopShouldEnd(st, 91000, false), true);
  assert.strictEqual(L.stopShouldEnd({ ...st, endedAt: 5 }, 99999, true), false);
  assert.strictEqual(L.stopClientDeadline(st, 1500), 91000, "relógio ok usa endsAt");
  assert.strictEqual(L.stopClientDeadline(st, 61000), 61000 + 90000, "relógio adiantado 60s usa seenAt+dur");
  assert.strictEqual(L.stopSecondsLeft(91000, 90001), 1);
  assert.strictEqual(L.stopSecondsLeft(91000, 95000), 0);
  assert.strictEqual(L.stopReadyToPublish(["a", "b"], { a: true, b: true }, 1000, 1001), true);
  assert.strictEqual(L.stopReadyToPublish(["a", "b"], { a: true }, 1000, 2000), false);
  assert.strictEqual(L.stopReadyToPublish(["a", "b"], { a: true }, 1000, 2500), true);
});
test("ordem: quem entra no meio joga na próxima, quem sai é retirado", () => {
  assert.deepStrictEqual(L.stopActivePlayers(["a", "b", "c"], ["c", "a", "x"]), ["a", "c"]);
  assert.deepStrictEqual(L.stopNextOrder(["a", "b", "c"], ["a", "c", "x"]), ["a", "c", "x"]);
});

console.log(`\n${pass} passaram, ${fail} falharam`);
if (fail) process.exit(1);
