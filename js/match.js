/* 1 試合の進行と時計（DOM に頼らない）。画面（game.js）と自動プレイ（tests/sim.js）は、同じこれを動かす。場の状態はここだけが持つ。
 * 使い方：m = Match.create({...}); m.startHalf(1); m.tap(カードの番号); m.update(経過ms) → 前回からの出来事の一覧が返る。 */
(function (root) {
  "use strict";
  var node = typeof module !== "undefined" && module.exports;
  var L = node ? require("./logic.js") : root.Logic;
  var M = {};

  M.FLIP_MS = 250;       // めくる動き。2 枚目がめくり終わったら判定する
  M.BACK_MS = 700;       // ちがったとき、裏に戻るまで
  M.BACK_SLOW_MS = 1500; // 設定「ゆっくり」
  M.PEEK_MS = 1500;      // HC の作戦で見せる時間（時計は止まる）
  M.DEAL_MS = 1000;      // コートクリアの配り直し（時計は止まる）
  M.LAST_MS = 3000;      // ラストプレー

  /** o：{ court（コートの id）, pool：{ players, crew }, counts：出た回数, lineup：最初の場（省けば選ぶ）, slow, seed／rng } */
  M.create = function (o) {
    var rng = o.rng || L.rng(o.seed), court = L.court(o.court), counts = o.counts || {};
    var m = {
      rng: rng, court: court, pool: o.pool, counts: counts, first: o.lineup || L.pickLineup(o.pool, counts, court, rng), lineup: null,
      score: L.newScore(), backMs: o.slow ? M.BACK_SLOW_MS : M.BACK_MS,
      phase: "idle",         // idle／play（時計が進む）／peek（HC の作戦）／deal（配り直し）／last（ラストプレー）／done
      half: 1, time: L.HALF_MS, hold: 0, lastLeft: 0, cards: [], timeline: [],
      turn: null,            // いまのターン { a, b, help, nice, three, known }
      judge: null,           // 判定待ち { left }
      back: null,            // 裏に戻る待ち { a, b, left }
      help: -1,              // お助けで明るくしているカード
      missed: {},            // この場で「相手を見たことがあるのに外した」人
      used: {}, used2: {}, done2: {}, half1: { players: [], crew: [] }, events: []
    };
    ["startHalf", "tap", "update", "take", "upCards", "left"].forEach(function (k) { m[k] = API[k].bind(null, m); });
    return m;
  };

  function emit(m, ev) { m.events.push(ev); return ev; }
  function addOnce(list, id) { if (list.indexOf(id) < 0) list.push(id); }
  function everyone(q) { return q.players.concat([q.crew, q.hc]); }

  function deal(m, lineup) {
    m.lineup = lineup; m.cards = L.deal(lineup, m.half, m.rng); m.turn = m.judge = m.back = null; m.help = -1; m.missed = {};
    var used = m.half === 1 ? m.used : m.used2;
    everyone(lineup).forEach(function (id) { used[id] = (used[id] || 0) + 1; });
    if (m.half === 1) { lineup.players.forEach(function (id) { addOnce(m.half1.players, id); }); addOnce(m.half1.crew, lineup.crew); }
  }

  var API = {
    /** 表になっているカードの番号（HC の作戦で見えている分は入らない） */
    upCards: function (m) { var r = []; m.cards.forEach(function (c, i) { if (c.up) r.push(i); }); return r; },
    left: function (m) { return m.cards.filter(function (c) { return !c.gone; }).length; },
    take: function (m) { var e = m.events; m.events = []; return e; },
    startHalf: function (m, half) {
      if (half === 2) L.nextHalf(m.score);
      m.half = half; m.time = L.HALF_MS; m.phase = "play"; m.hold = 0;
      deal(m, m.first);                                        // 後半の最初の場は、前半の最初の場と同じ顔ぶれ
    },
    /** カードをタップ。めくれたら true */
    tap: function (m, i) {
      var c = m.cards[i];
      if ((m.phase !== "play" && m.phase !== "last") || !c || c.up || c.gone) return false;
      if (m.judge) {                                           // 2 枚目の動きの途中：すぐ判定してから
        if (m.phase === "last") return false;                  // ラストプレーでめくれるのは、あと 1 枚だけ
        resolve(m);
        if (m.phase !== "play") return false;                  // HC の作戦・配り直しが始まった
      }
      if (m.back) flipBack(m);
      flip(m, i);
      return true;
    },
    /** dt（ms）だけ進める。どれだけ大きな dt でも、起きる順に 1 つずつ片づける */
    update: function (m, dt) {
      while (dt > 0 && m.phase !== "idle" && m.phase !== "done") {
        var hold = m.phase === "peek" || m.phase === "deal", step = dt;
        if (hold) step = Math.min(step, m.hold);
        else {
          if (m.phase === "play") step = Math.min(step, m.time);
          if (m.judge) step = Math.min(step, m.judge.left);
          else if (m.phase === "last") step = Math.min(step, m.lastLeft);
          if (m.back) step = Math.min(step, m.back.left);
        }
        dt -= step;
        if (hold) {
          m.hold -= step;
          if (m.hold <= 0) { var was = m.phase; m.phase = "play"; emit(m, { t: was + "end" }); }
          continue;
        }
        if (m.phase === "last" && !m.judge) m.lastLeft -= step;
        if (m.phase === "play") { m.time -= step; L.recordTimeline(m.timeline, L.elapsed(m.half, m.time), m.score.score); }
        if (m.judge) m.judge.left -= step;
        if (m.back) m.back.left -= step;
        if (m.judge && m.judge.left <= 0) { resolve(m); if (m.phase === "last") { finish(m); break; } }
        if (m.back && m.back.left <= 0) flipBack(m);
        if (m.phase === "play" && m.time <= 0) timeUp(m);
        else if (m.phase === "last" && !m.judge && m.lastLeft <= 0) finish(m);
      }
      return API.take(m);
    }
  };

  function flip(m, i) {
    var c = m.cards[i], first = !m.turn;
    if (first) {
      var p = L.partner(m.cards, i), known = m.cards[p].seen, help = c.flips >= L.P.HELP_FLIPS;
      m.turn = { a: i, b: -1, help: help, known: known, nice: known && !m.missed[c.id], three: !c.seen };
    } else {
      m.turn.b = i; m.turn.three = m.turn.three && !c.seen;
      m.judge = { left: M.FLIP_MS };
    }
    c.up = true; c.seen = true; c.flips++;
    L.countFlip(m.score, c.id);
    emit(m, { t: "flip", i: i, id: c.id, kind: c.kind, first: first });
    if (first && m.turn.help) { m.help = p; L.useHelp(m.score); emit(m, { t: "help", i: i, partner: p }); }
  }
  function flipBack(m) {
    var b = m.back; m.back = null;
    m.cards[b.a].up = m.cards[b.b].up = false;
    emit(m, { t: "back", a: b.a, b: b.b });
  }

  /** 2 枚の判定 */
  function resolve(m) {
    var q = m.turn, a = m.cards[q.a], b = m.cards[q.b], s = m.score, last = m.phase === "last", go = m.phase === "play" && m.time > 0;   // go：試合が続く
    m.turn = m.judge = null; m.help = -1;
    if (!L.isPair(a, b, m.half)) {
      L.missPair(s);
      if (q.known) m.missed[a.id] = true;
      m.back = { a: q.a, b: q.b, left: m.backMs };
      emit(m, { t: "miss", a: q.a, b: q.b, who: m.half === 2 ? [q.a, q.b].filter(function (i) { return m.cards[i].kind === "face"; }) : [] });
      return;
    }
    a.up = b.up = false; a.gone = b.gone = true;
    var crew = a.id === m.lineup.crew, ev = L.scorePair(s, { id: a.id, crew: crew, flips: a.flips + b.flips, three: q.three, nice: q.nice, buzzer: last, help: q.help });
    ev.t = "match"; ev.a = q.a; ev.b = q.b; ev.crew = crew; ev.hc = a.id === L.HC_ID; emit(m, ev);
    if (m.half === 2) m.done2[a.id] = true;
    var rest = API.left(m);
    if (!go) return;                                           // 時間切れのあとは、場が空になってもコートクリアにしない。HC の作戦も無い
    if (!rest) {
      emit(m, { t: "clear", pts: L.scoreClear(s) });
      m.phase = "deal"; m.hold = M.DEAL_MS;
      deal(m, m.half === 1 ? L.refill1(m.pool, m.counts, m.used, m.lineup, m.court, m.rng) : L.refill2(m.half1, m.used2, m.done2, m.court, m.rng));
      emit(m, { t: "deal", ids: everyone(m.lineup) });
    } else if (ev.hc) {
      m.phase = "peek"; m.hold = M.PEEK_MS;
      m.cards.forEach(function (c) { if (!c.gone) c.seen = true; });
      emit(m, { t: "peek" });
    }
  }

  function timeUp(m) {
    m.time = 0;
    if (m.judge) resolve(m);                                   // 判定待ち：判定して終わり（ブザービーターにはしない）
    if (m.turn) { m.phase = "last"; m.lastLeft = M.LAST_MS; emit(m, { t: "last" }); return; }   // 1 枚だけ表：ラストプレー
    finish(m);
  }
  function finish(m) {
    m.phase = "done"; m.help = -1;
    L.closeTimeline(m.timeline, m.half, m.score.score);
    emit(m, { t: "half", half: m.half });
  }

  if (node) module.exports = M; else root.Match = M;
})(typeof window !== "undefined" ? window : this);
