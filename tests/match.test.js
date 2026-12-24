// node tests/match.test.js ：1 試合の進み方（めくる・時計・HC の作戦・お助け・コートクリア・時間切れ・速いタップ）
"use strict";
var L = require("../js/logic.js"), M = require("../js/match.js"), H = require("./helper.js"), t = H.t, ok = H.ok, eq = H.eq;
var POOL = L.pool(H.members());
function start(o) { var m = M.create(Object.assign({ court: "rookie", pool: POOL, counts: {}, seed: 1 }, o)); m.startHalf(1); return m; }
function has(ev, k) { return ev.filter(function (e) { return e.t === k; }); }
function run(m, ms, dt) { var ev = [], n = 0; dt = dt || 10; while (n < ms) { var d = Math.min(dt, ms - n); ev = ev.concat(m.update(d)); n += d; } return ev; }
/** その人のカード 2 枚の番号 */
function of(m, id) { var r = []; m.cards.forEach(function (c, i) { if (c.id === id && !c.gone) r.push(i); }); return r; }
function two(m, a, b) { ok(m.tap(a), "1 枚目がめくれない"); var ev = run(m, 250); ok(m.tap(b), "2 枚目がめくれない"); return ev.concat(run(m, 250)); }
function match(m, id) { var q = of(m, id); return two(m, q[0], q[1]); }
/** ちがう 2 枚をめくり、裏に戻るまで待つ */
function miss(m, a, b) { var ev = two(m, a, b); eq(has(ev, "miss").length, 1, "不一致"); return ev.concat(run(m, m.backMs)); }
function clearAll(m) { var ev = []; m.lineup.players.concat([m.lineup.crew, m.lineup.hc]).forEach(function (id) { ev = ev.concat(match(m, id)); if (m.phase === "peek") ev = ev.concat(run(m, M.PEEK_MS)); }); return ev; }
function toHalf2(m) { m.time = Math.min(m.time, 5); run(m, 50); eq(m.phase, "done"); m.startHalf(2); return m; }

t("そろうと 2 枚が消え、すぐ次をめくれる", function () {
  var m = start(), p = m.lineup.players, ev = match(m, p[0]); eq(has(ev, "match").length, 1); eq(m.left(), 10); ok(m.tap(of(m, p[1])[0]));
});
t("ちがうと 0.7 秒で裏に戻る（ゆっくりは 1.5 秒）", function () {
  [[false, 700], [true, 1500]].forEach(function (c) {
    var m = start({ slow: c[0] }), p = m.lineup.players; two(m, of(m, p[0])[0], of(m, p[1])[0]);
    eq(has(run(m, c[1] - 10), "back").length, 0); eq(m.upCards().length, 2); eq(has(run(m, 10), "back").length, 1); eq(m.upCards().length, 0);
  });
});
t("戻る前に別のカードをタップすると、すぐ戻してそのカードをめくる", function () {
  var m = start(), p = m.lineup.players, a = of(m, p[0])[0], b = of(m, p[1])[0], c = of(m, p[2])[0]; two(m, a, b); ok(m.tap(c)); eq(m.upCards(), [c]);
});
t("めくる動きの途中に 3 枚目をタップすると、すぐ判定してからめくる", function () {
  var m = start(), p = m.lineup.players, q = of(m, p[0]), c = of(m, p[1])[0]; m.tap(q[0]); m.tap(q[1]); ok(m.tap(c)); eq(m.upCards(), [c]); eq(has(m.take(), "match").length, 1); eq(m.left(), 10);
});
t("表のカード・消えたカード・範囲外のタップは無視", function () {
  var m = start(), q = of(m, m.lineup.players[0]); m.tap(q[0]); eq([m.tap(q[0]), m.tap(99), m.tap(-1)], [false, false, false]); m.tap(q[1]); run(m, 250); eq([m.tap(q[0]), m.tap(q[1])], [false, false]);
  eq(m.score.flips[m.lineup.players[0]], 2);
});
t("3 POINT：2 枚とも初めてめくったとき。1 枚でも見ていれば付かない", function () {
  var m = start(), p = m.lineup.players; eq(has(match(m, p[0]), "match")[0].three, true);
  miss(m, of(m, p[1])[0], of(m, p[2])[0]); var e = has(match(m, p[1]), "match")[0]; eq(e.three, false);
});
t("ナイスメモリー：相手を見たことがあり、そのターンでそろえた", function () {
  var m = start(), p = m.lineup.players, a = of(m, p[0]), b = of(m, p[1]); miss(m, a[0], b[0]);
  var e = has(two(m, a[1], a[0]), "match")[0]; eq([e.nice, e.three, e.pts], [true, false, 1300]);
});
t("ナイスメモリー：1 枚目の時点で相手を見ていなければ付かない", function () {
  var m = start(), p = m.lineup.players, a = of(m, p[0]), b = of(m, p[1]); miss(m, a[0], b[0]); eq(has(two(m, a[0], a[1]), "match")[0].nice, false);
});
t("ナイスメモリー：その人で一度外していたら付かない", function () {
  var m = start(), p = m.lineup.players, a = of(m, p[0]), b = of(m, p[1]), c = of(m, p[2]); miss(m, a[0], b[0]); miss(m, a[1], c[0]);
  var e = has(two(m, a[0], a[1]), "match")[0]; eq([e.nice, e.help], [false, false]);
});
t("HC の作戦：1.5 秒見える・時計は止まる・めくれない・そのあとは 3 POINT にならず、ナイスメモリーになる", function () {
  var m = start(), p = m.lineup.players, ev = match(m, "s1"); eq(has(ev, "peek").length, 1); eq(m.phase, "peek");
  var at = m.time; eq(m.tap(of(m, p[0])[0]), false); eq(has(run(m, 1490), "peekend").length, 0); eq(m.time, at); eq(m.upCards().length, 0, "めくった扱いにしない");
  eq(has(run(m, 10), "peekend").length, 1); eq(m.phase, "play"); eq(m.time, at); run(m, 100); eq(m.time, at - 100);
  var e = has(match(m, p[0]), "match")[0]; eq([e.three, e.nice], [false, true]);
});
t("HC の作戦：残り 0 枚なら起きない（そのままコートクリア）", function () {
  var m = start(); m.lineup.players.concat([m.lineup.crew]).forEach(function (id) { match(m, id); }); var ev = match(m, "s1"); eq([has(ev, "peek").length, has(ev, "clear").length, m.phase], [0, 1, "deal"]);
});
t("お助け：2 回めくったカードを 1 枚目にめくると、相手が光る", function () {
  var m = start(), p = m.lineup.players, a = of(m, p[0]), o = [of(m, p[1])[0], of(m, p[2])[0]];
  miss(m, a[0], o[0]); miss(m, o[1], a[0]); eq(m.help, -1); eq(m.cards[a[0]].flips, 2);
  m.tap(a[0]); var e = has(m.take(), "help")[0]; eq([e.i, e.partner, m.help], [a[0], a[1], a[1]]); eq(m.score.expGain.m1, 10); eq(m.score.counts.help, 1);
});
t("お助け：2 枚目としてめくったときは出ない", function () {
  var m = start(), p = m.lineup.players, a = of(m, p[0]), b = of(m, p[1]), c = of(m, p[2]); miss(m, a[0], b[0]); miss(m, c[0], a[0]); eq(has(two(m, b[1], a[0]), "help").length, 0);
});
t("お助けのターンでそろえても、連続ゴールは動かない。3 POINT・ナイスメモリーも付かない", function () {
  var m = start(), p = m.lineup.players, a = of(m, p[0]), b = of(m, p[1]), c = of(m, p[2]); miss(m, a[0], b[0]); miss(m, a[0], c[0]);
  match(m, p[3]); eq(m.score.combo, 1); var e = has(two(m, a[0], a[1]), "match")[0]; eq([e.help, e.three, e.nice, e.pts, m.score.combo, m.help], [true, false, false, 1000, 1, -1]);
  match(m, p[1]); eq(m.score.combo, 2);
});
t("後半：前半と同じ顔合わせ。同じ人の 2 枚がそろい、1,000 点（＋3 POINT）", function () {
  var m = toHalf2(start()), p = m.lineup.players;
  eq(m.cards.length, 12); p.concat([m.lineup.crew, m.lineup.hc]).forEach(function (id) { eq(of(m, id).length, 2, "1 人 2 枚"); });
  var ev = miss(m, of(m, p[0])[0], of(m, p[1])[0]); eq(Object.keys(has(ev, "miss")[0]).sort(), ["a", "b", "t"]);
  eq(has(match(m, p[2]), "match")[0].pts, 1500);
});
t("時計：24 秒で終わる（刻み方を変えても同じ）", function () {
  [1, 7, 16.7, 333, 5000, 60000].forEach(function (dt) {
    var m = start(), n = 0; while (m.phase !== "done" && n < 60000) { m.update(dt); n += dt; } eq(m.time, 0); ok(n >= 24000 - 1e-6 && n < 24000 + dt + 1, "かかった時間 " + n); eq(m.timeline.length, 24);
  });
});
t("時間切れ・表 0 枚：すぐ終わり", function () { var m = start(), ev = run(m, 24000); eq([has(ev, "last").length, has(ev, "half").length, m.phase], [0, 1, "done"]); });
t("時間切れ・表 2 枚（判定待ち）：判定して終わり。ブザービーターではない", function () {
  var m = start(), q = of(m, m.lineup.players[0]); run(m, 23700); m.tap(q[0]); run(m, 200); m.tap(q[1]); var ev = run(m, 100), e = has(ev, "match")[0];
  eq([e.buzzer, e.pts, has(ev, "last").length, m.phase], [false, 1500, 0, "done"]);
  m = start(); var p = m.lineup.players; run(m, 23900); m.tap(of(m, p[0])[0]); m.tap(of(m, p[1])[0]); ev = run(m, 100); eq([has(ev, "miss").length, m.phase, m.score.score], [1, "done", 0]);
});
t("時間切れ・不一致を見せている途中（判定ずみ）：すぐ終わり", function () { var m = start(), p = m.lineup.players; run(m, 23600); two(m, of(m, p[0])[0], of(m, p[1])[0]); eq(m.phase, "done"); });
t("時間切れ・表 1 枚：ラストプレー。そろえばブザービーター +1,000", function () {
  var m = start(), q = of(m, m.lineup.players[0]); run(m, 23900); m.tap(q[0]); eq(has(run(m, 100), "last").length, 1); eq(m.phase, "last"); run(m, 2900); eq(m.phase, "last"); ok(m.tap(q[1]));
  eq(m.tap(of(m, m.lineup.players[1])[0]), false, "もう 1 枚だけ"); var ev = run(m, 250), e = has(ev, "match")[0]; eq([e.buzzer, e.pts, m.phase], [true, 1000 + 500 + 1000, "done"]); eq(m.timeline[23], 2500);
});
t("ラストプレー：不一致なら終わり。めくらなければ 3 秒で終わり", function () {
  var m = start(), p = m.lineup.players; run(m, 23900); m.tap(of(m, p[0])[0]); run(m, 100); m.tap(of(m, p[1])[0]); run(m, 250); eq(m.phase, "done"); eq(m.tap(of(m, p[2])[0]), false);
  m = start(); run(m, 23900); m.tap(0); run(m, 100); run(m, 2990); eq(m.phase, "last"); run(m, 10); eq(m.phase, "done");
});
t("時間切れのあとの HC：点は入るが、見せる時間は無い", function () {
  var m = start(), q = of(m, "s1"); run(m, 23900); m.tap(q[0]); run(m, 100); m.tap(q[1]); var ev = run(m, 250); eq([has(ev, "match").length, has(ev, "peek").length, m.phase], [1, 0, "done"]);
});
/** 最後の 1 組（SEIRENES）だけを残す */
function lastPair() { var m = start(); m.lineup.players.concat(["s1"]).forEach(function (id) { match(m, id); if (m.phase === "peek") run(m, 1500); }); eq(m.left(), 2); return m; }
/** 場が空で終わり、コートクリアが何も付いていない。得点は、その組の分（とブザービーター）だけ増える */
function noClear(m, ev, before, buzzer) {
  var e = has(ev, "match")[0]; eq([m.left(), m.phase, e.buzzer], [0, "done", buzzer]); eq([has(ev, "clear").length, has(ev, "deal").length, m.score.counts.clear, m.score.counts.buzzer], [0, 0, 0, buzzer ? 1 : 0]);
  eq(e.pts, 2000 + 500 + (buzzer ? 1000 : 0), "1,000×2.0＋3 POINT（＋ブザービーター）"); eq(m.score.score, before + e.pts); eq(m.timeline[23], m.score.score);
}
t("時間切れのあとに場が空・ラストプレー：コートクリアにしない。ブザービーターは付く", function () {
  var m = lastPair(), s = m.score.score, q = of(m, m.lineup.crew); m.cards[q[0]].seen = m.cards[q[1]].seen = false; m.time = 100; m.tap(q[0]); run(m, 100); eq(m.phase, "last"); m.tap(q[1]); noClear(m, run(m, 250), s, true);
});
t("時間切れのあとに場が空・表 2 枚の判定待ち：コートクリアにしない。ブザービーターも付かない", function () {
  var m = lastPair(), s = m.score.score, q = of(m, m.lineup.crew); m.cards[q[0]].seen = m.cards[q[1]].seen = false; m.time = 300; m.tap(q[0]); run(m, 200); m.tap(q[1]); noClear(m, run(m, 100), s, false);
});
t("コートクリア：+3,000・配り直しの 1.0 秒は時計が止まる・連続ゴールは続く", function () {
  var m = start(), ev = clearAll(m); eq(has(ev, "clear")[0].pts, 3000); eq(m.phase, "deal"); eq(m.score.combo, 6); var at = m.time; eq(m.tap(0), false); run(m, 990); eq([m.phase, m.time], ["deal", at]); run(m, 10); eq([m.phase, m.time, m.left()], ["play", at, 12]);
  match(m, m.lineup.players[0]); eq(m.score.combo, 7);
});
t("コートクリア・前半：まだ出ていない選手、別の SEIRENES、同じ HC", function () {
  L.COURTS.forEach(function (c) {
    for (var seed = 1; seed <= 20; seed++) {
      var m = start({ seed: seed, court: c.id }), a = m.lineup; clearAll(m); run(m, 1000); var b = m.lineup;
      var again = b.players.filter(function (id) { return a.players.indexOf(id) >= 0; }).length; eq(again, Math.max(0, c.players * 2 - 14), "前の場と重なる人数"); eq(new Set(b.players).size, c.players); ok(a.crew !== b.crew); eq(b.hc, "s1");
    }
  });
});
t("コートクリア・前半：出た回数の少ない人から", function () {
  var counts = {}; POOL.players.forEach(function (id) { counts[id] = 5; }); ["p1", "p2", "p3", "p5"].forEach(function (id) { counts[id] = 0; }); ["p8", "p11", "p13", "p14"].forEach(function (id) { counts[id] = 1; });
  var m = start({ counts: counts }); eq(m.lineup.players.slice().sort(), ["p1", "p2", "p3", "p5"]); clearAll(m); eq(m.lineup.players.slice().sort(), ["p11", "p13", "p14", "p8"]);
});
t("メンバーチェンジ：先に決めた後半の顔ぶれが、そのまま後半の場になる。何度聞いても同じ", function () {
  var m = start(); m.time = 5; run(m, 50); eq(m.phase, "done");
  var a = m.planHalf2(), b = m.planHalf2(); ok(a === b, "聞くたびに変わる");
  var first = m.lineup; m.startHalf(2);
  eq(m.lineup.players, a.players); eq(m.lineup.crew, a.crew); eq(m.lineup.hc, first.hc);
  ok(a.crew !== first.crew, "SEIRENES が同じ"); ok(a.players.every(function (id) { return first.players.indexOf(id) < 0; }), "ルーキーで選手が残った");
  ok(m.second === null);
});
t("後半：最初の場は、前半に出ていない選手を優先した新しい顔ぶれ。HC は同じ、SEIRENES は別の 1 人", function () {
  for (var seed = 1; seed <= 20; seed++) {
    var m = start({ seed: seed }), a = m.lineup; toHalf2(m); var b = m.lineup;
    ok(b.players.every(function (id) { return a.players.indexOf(id) < 0; }), "前半と同じ選手がいる"); ok(b.crew !== a.crew, "SEIRENES が同じ"); eq(b.hc, a.hc);
    m.time = 24000; clearAll(m); var c = m.lineup, seen = a.players.concat(b.players);
    ok(c.players.every(function (id) { return seen.indexOf(id) < 0; }), "配り直しも、まだ出ていない選手から"); ok(c.crew !== b.crew);
  }
});
t("スター：前半・後半・配り直しを重ねても落ちない。同じ場に同じ人は 1 組、SEIRENES と HC は 1 人ずつ", function () {
  for (var seed = 1; seed <= 20; seed++) {
    var m = start({ seed: seed, court: "star" });
    for (var half = 1; half <= 2; half++) {
      if (half === 2) toHalf2(m);
      for (var n = 0; n < 4; n++) {
        var ids = m.cards.map(function (c) { return c.id; }), u = ids.filter(function (x, i) { return ids.indexOf(x) === i; });
        eq([ids.length, u.length, u.filter(function (x) { return /^p/.test(x); }).length, u.filter(function (x) { return /^c/.test(x); }).length, u.filter(function (x) { return x === "s1"; }).length], [20, 10, 8, 1, 1]);
        m.time = 24000; clearAll(m); run(m, 1000);
      }
    }
  }
});
t("進み方（1 秒ごとの得点）は 48 個で、最後は試合の得点", function () {
  var m = start(); match(m, m.lineup.players[0]); run(m, 24000); m.startHalf(2); match(m, m.lineup.players[1]); run(m, 24000); ok(L.validTimeline(m.timeline, m.score.score)); eq(m.timeline[23], 1500);
});
t("速いタップを 1,000 通り：表のカードは 2 枚まで・消えたカードは残らない・必ず終わる", function () {
  for (var seed = 1; seed <= 1000; seed++) {
    var rng = L.rng(seed * 7919), m = start({ seed: seed, court: L.COURTS[seed % 3].id, slow: seed % 5 === 0 }), half = 1, guard = 0, max = 1 + rng() * 300, smart = rng() < 0.5;
    while (guard++ < 200000) {
      for (var k = Math.floor(rng() * 4); k > 0; k--) {
        var up = m.upCards(), i = smart && up.length === 1 && rng() < 0.7 ? L.partner(m.cards, up[0]) : Math.floor(rng() * m.cards.length); m.tap(i); check(m, seed);
      }
      m.update(m.hold > 0 ? 100 + rng() * 600 : rng() * max); check(m, seed);
      if (m.phase === "done") { if (half === 2) break; half = 2; m.startHalf(2); }
    }
    eq(m.phase, "done"); eq(m.timeline.length, 48);
  }
  function check(m, seed) {
    var up = m.upCards(), n = {}; if (up.length > 2) throw new Error("3 枚表 seed=" + seed);
    if (up.some(function (i) { return m.cards[i].gone; })) throw new Error("消えたカードが表 seed=" + seed);
    if ((m.phase === "peek" || m.phase === "deal") && up.length) throw new Error("止まっている間に表 seed=" + seed);
    m.cards.forEach(function (c) { if (!c.gone) n[c.id] = (n[c.id] || 0) + 1; }); Object.keys(n).forEach(function (id) { if (n[id] !== 2) throw new Error("片方だけ残った seed=" + seed); });
    if (m.score.cheer > 3 || m.time < 0) throw new Error("範囲外 seed=" + seed);
  }
});
H.done();
