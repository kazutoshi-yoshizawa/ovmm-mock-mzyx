// node tests/logic.test.js ：配る・判定・得点・MVP・お助けの得点・出場メンバー・称号
"use strict";
var L = require("../js/logic.js"), H = require("./helper.js"), t = H.t, ok = H.ok, eq = H.eq;
var MEMBERS = L.gameMembers(H.members()), POOL = L.pool(MEMBERS), CREW = "c1";
function count(list, f) { return list.filter(f).length; }
function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
function pair(s, id, o) { return L.scorePair(s, Object.assign({ id: id, crew: /^c/.test(id), flips: 2 }, o)); }

t("データ：24 人（選手 14・HC 1・バルト 1・SEIRENES 8）", function () { eq([MEMBERS.length, POOL.players.length, POOL.crew.length], [24, 14, 8]); });
L.COURTS.forEach(function (c) {
  [1, 2].forEach(function (half) {
    t("配る：" + c.name + "・" + (half === 1 ? "前半" : "後半"), function () {
      for (var seed = 1; seed <= 50; seed++) {
        var rng = L.rng(seed), cards = L.deal(L.pickLineup(POOL, {}, c, rng), half, rng), ids = uniq(cards.map(function (x) { return x.id; }));
        eq(cards.length, c.cols * c.rows, "枚数"); eq(ids.length, cards.length / 2, "人数");
        ids.forEach(function (id) {
          var two = cards.filter(function (x) { return x.id === id; }).map(function (x) { return x.kind; }).sort();
          eq(two, half === 1 ? ["face", "face"] : ["face", "name"], "1 人 2 枚");
        });
        eq([count(ids, function (x) { return /^p/.test(x); }), count(ids, function (x) { return /^c/.test(x); }), count(ids, function (x) { return x === "s1"; }), count(ids, function (x) { return x === "m1"; })], [c.players, 1, 1, 0], "顔ぶれ");
      }
    });
  });
});
t("枚数は 12・16・20", function () { eq(L.COURTS.map(function (c) { return c.cols * c.rows; }), [12, 16, 20]); });
t("判定：前半は同じ人の顔どうし", function () {
  var a = { id: "p1", kind: "face" }, b = { id: "p1", kind: "face" }, c = { id: "p2", kind: "face" };
  eq([L.isPair(a, b, 1), L.isPair(a, c, 1), L.isPair(a, a, 1)], [true, false, false]);
});
t("判定：後半は顔と名前だけ。顔どうし・名前どうしは必ず不一致", function () {
  function k(id, kind) { return { id: id, kind: kind }; }
  eq([L.isPair(k("p1", "face"), k("p1", "name"), 2), L.isPair(k("p1", "name"), k("p1", "face"), 2), L.isPair(k("p1", "face"), k("p2", "name"), 2),
    L.isPair(k("p1", "face"), k("p1", "face"), 2), L.isPair(k("p1", "name"), k("p1", "name"), 2)], [true, true, false, false, false]);
});
t("連続ゴール：1.0 → 1.2 → … → 上限 2.0、不一致で数え直し", function () {
  var s = L.newScore(), m = [];
  for (var i = 0; i < 8; i++) m.push(pair(s, "p1").mult);
  eq(m, [1, 1.2, 1.4, 1.6, 1.8, 2, 2, 2]); eq(s.score, 1000 + 1200 + 1400 + 1600 + 1800 + 6000); eq(s.counts.maxCombo, 8);
  L.missPair(s); eq(s.combo, 0); eq(pair(s, "p1").pts, 1000);
});
t("後半は 1,500 点。ハーフが変わると連続ゴールは 0 から", function () {
  var s = L.newScore(); pair(s, "p1"); pair(s, "p2"); L.nextHalf(s); eq(s.combo, 0); eq(pair(s, "p1").pts, 1500); eq(pair(s, "p2").pts, 1800);
});
t("CHEER TIME：そのあとの 3 組だけ +1.0（SEIRENES の組そのものには付かない）", function () {
  var s = L.newScore(), m = [];
  m.push(pair(s, CREW).mult); eq(s.cheer, 3);
  for (var i = 0; i < 4; i++) { L.missPair(s); m.push(pair(s, "p1").mult); }
  eq(m, [1, 2, 2, 2, 1]);
});
t("CHEER TIME：重ねても残りは 3・ハーフをまたいで続く・不一致では減らない", function () {
  var s = L.newScore(); pair(s, CREW); pair(s, "p1"); eq(s.cheer, 2);
  eq(pair(s, "c2").mult, 1.4 + 1); eq(s.cheer, 3);
  L.missPair(s); eq(s.cheer, 3); L.nextHalf(s); eq(s.cheer, 3); eq(pair(s, "p1").pts, 3000); eq(s.cheer, 2);
});
t("3 POINT・ナイスメモリー・ブザービーター・コートクリアは倍率なし", function () {
  [[{ three: true }, 500], [{ nice: true }, 300], [{ buzzer: true }, 1000], [{ three: true, buzzer: true }, 1500]].forEach(function (c) {
    var s = L.newScore(); pair(s, CREW); pair(s, "p1"); var e = pair(s, "p2", c[0]);   // 3 組目・CHEER 中：×2.4
    eq([e.mult, e.base, e.pts], [2.4, 2400, 2400 + c[1]]);
  });
  var s = L.newScore(); pair(s, CREW); pair(s, "p1"); var before = s.score; eq(L.scoreClear(s), 3000); eq(s.score - before, 3000); eq(s.combo, 2, "コートクリアでは連続ゴールが続く");
});
t("お助けの組：連続ゴールは動かず、3 POINT・ナイスメモリーは付かない", function () {
  var s = L.newScore(); pair(s, "p1"); pair(s, "p2"); var e = pair(s, "p3", { help: true, three: true, nice: true });
  eq([s.combo, e.pts, e.three, e.nice], [2, 1200, false, false]);
});
t("経験値：1 組 +10・お助け 1 回でバルトに +10", function () { var s = L.newScore(); pair(s, "p1"); pair(s, "p1"); L.useHelp(s); eq(s.expGain, { p1: 20, m1: 10 }); });
t("MVP：めくった回数がいちばん少ない選手。HC・SEIRENES は対象外", function () {
  var s = L.newScore(); pair(s, "s1", { flips: 2 }); pair(s, CREW, { flips: 2 }); pair(s, "p1", { flips: 5 }); pair(s, "p2", { flips: 3 });
  eq(L.pickMvp(s, POOL.players, "p1"), { id: "p2", n: 3, mvp: true });
});
t("MVP：同数は先にそろえた人・同じ人の 2 組目は少ないほうで比べる", function () {
  var s = L.newScore(); pair(s, "p3", { flips: 4 }); pair(s, "p1", { flips: 4 }); eq(L.pickMvp(s, POOL.players, "p1").id, "p3");
  pair(s, "p1", { flips: 2 }); eq(L.pickMvp(s, POOL.players, "p1"), { id: "p1", n: 2, mvp: true });
});
t("MVP：選手 0 組なら、いちばん多くめくった選手を注目選手に", function () {
  var s = L.newScore(); pair(s, "s1"); ["p1", "p2", "p2", "s1", "s1", "s1"].forEach(function (id) { L.countFlip(s, id); });
  eq(L.pickMvp(s, POOL.players, "p1"), { id: "p2", n: 2, mvp: false }); eq(L.pickMvp(L.newScore(), POOL.players, "p8"), { id: "p8", n: 0, mvp: false });
});
t("ハーフタイムの選手：前半でいちばん早くそろえた選手、いなければ 1 人目", function () {
  var s = L.newScore(); eq(L.halftimeStar(s, POOL.players, "p8"), "p8"); pair(s, "s1"); pair(s, "p5"); pair(s, "p1"); eq(L.halftimeStar(s, POOL.players, "p8"), "p5");
});
t("出場メンバー：出た回数の少ない人が優先", function () {
  var counts = {}; POOL.players.concat(POOL.crew).forEach(function (id) { counts[id] = 3; }); ["p5", "p8", "p44", "p78", "c7"].forEach(function (id) { counts[id] = 1; });
  for (var i = 1; i < 30; i++) { var q = L.pickLineup(POOL, counts, L.court("rookie"), L.rng(i)); eq(q.players.slice().sort(), ["p44", "p5", "p78", "p8"]); eq([q.crew, q.hc], ["c7", "s1"]); }
});
t("コートの解放：ルーキー → レギュラー → スター", function () {
  function open(c) { return L.COURTS.map(function (x) { return L.courtOpen(x.id, c); }); }
  eq(open({}), [true, false, false]); eq(open({ rookie: { plays: 1 }, regular: { plays: 0 } }), [true, true, false]); eq(open({ rookie: { plays: 1 }, regular: { plays: 1 } }), [true, true, true]);
});
t("カードのレベル：0・20・60・150・300", function () { eq([0, 19, 20, 59, 60, 150, 300, 999].map(L.levelFromExp), [1, 1, 2, 2, 3, 4, 5, 5]); });
t("称号：8 個。条件のちょうど境目", function () {
  eq(L.TITLES.length, 8); eq(L.evalTitles({}, MEMBERS), []);
  eq(L.evalTitles({ stats: { clears: 0, maxCombo: 5, buzzers: 0, maxThree: 2, maxPairs: 14 }, courts: { star: { plays: 0 } } }, MEMBERS), []);
  var all = { stats: { clears: 1, maxCombo: 6, buzzers: 1, maxThree: 3, maxPairs: 15 }, courts: { star: { plays: 1 } }, cards: {}, mvp: {} };
  MEMBERS.forEach(function (m) { all.cards[m.id] = { met: true, exp: 0 }; if (m.type === "player") all.mvp[m.id] = 1; });
  eq(L.evalTitles(all, MEMBERS), L.TITLES.map(function (x) { return x.id; }));
  all.cards.m1.met = false; delete all.mvp.p5; var g = L.evalTitles(all, MEMBERS); ok(g.indexOf("allmet") < 0 && g.indexOf("mvpall") < 0);
});
t("カウントダウンは残り 3 秒から", function () { eq([24000, 3001, 3000, 2001, 2000, 1, 0].map(L.countdown), [0, 0, 3, 3, 2, 1, 0]); });
H.done();
