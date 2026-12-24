/* 自動プレイで得点のバランスを確かめる。 node tests/sim.js [試合数]
 * 1 手＝カードを 1 枚めくること。ちがった 2 枚が戻るのは待たずに次をめくる。バルトのお助けが出たら、3 人とも光ったカードをめくる。
 * A：見たカードを全部覚えている（1 手 0.6 秒）／B：直近 4 枚だけ（0.9 秒）／C：覚えない（1.2 秒） */
"use strict";
const L = require("../js/logic.js"), M = require("../js/match.js"), POOL = L.pool(require("./helper.js").members());
const N = +process.argv[2] || 2000;
const KINDS = [["① 全部覚える 0.6秒", Infinity, 600], ["② 直近4枚 0.9秒", 4, 900], ["③ 覚えない 1.2秒", 0, 1200]];

function play(court, keep, ms, seed, counts) {
  const rng = L.rng(seed * 31 + 7), m = M.create({ court, pool: POOL, counts, seed });
  let mem = [];
  const pick = a => a[Math.floor(rng() * a.length)];
  const see = i => { mem = mem.filter(x => x !== i); mem.push(i); if (mem.length > keep) mem = mem.slice(mem.length - keep); };
  function on(ev) {
    ev.forEach(e => {
      if (e.t === "flip") see(e.i);
      if (e.t === "match") mem = mem.filter(x => x !== e.a && x !== e.b);
      if (e.t === "deal") mem = [];
      if (e.t === "peek") L.shuffleArray(m.cards.map((c, i) => i).filter(i => !m.cards[i].gone && !mem.includes(i)), rng).forEach(see);
    });
  }
  function choose() {
    const one = m.turn && m.turn.b < 0 ? m.turn.a : -1, down = m.cards.map((c, i) => i).filter(i => !m.cards[i].gone && i !== one);
    if (m.help >= 0) return m.help;
    if (one >= 0) {
      const p = L.partner(m.cards, one); if (mem.includes(p)) return p;
      return pick(down.filter(i => !mem.includes(i)).length ? down.filter(i => !mem.includes(i)) : down);   // 相手ではないと分かっているカードは選ばない
    }
    const pair = mem.find(i => mem.includes(L.partner(m.cards, i))); if (pair !== undefined) return pair;
    const fresh = down.filter(i => !mem.includes(i)); return pick(fresh.length ? fresh : down);
  }
  [1, 2].forEach(half => {
    m.startHalf(half); mem = [];
    const wait = () => ms * (0.85 + rng() * 0.3);     // 1 手の間隔は ±15% ゆらす（きっちり同じだと、24 秒ちょうどに重なって偏る）
    let next = wait();
    while (m.phase !== "done") {
      if (m.phase === "peek" || m.phase === "deal") { on(m.update(m.hold)); next = wait(); continue; }
      on(m.update(next)); if (m.phase === "done") break;
      if (m.phase === "peek" || m.phase === "deal") continue;
      m.tap(choose()); on(m.take()); next = wait();
    }
  });
  Object.keys(Object.assign({}, m.used, m.used2)).forEach(id => { counts[id] = (counts[id] || 0) + 1; });
  const s = m.score; return { score: s.score, pairs: s.pairs, clear: s.counts.clear, exp: Object.values(s.expGain).reduce((a, b) => a + b, 0), help: s.counts.help, buzzer: s.counts.buzzer, combo: s.counts.maxCombo, three: s.counts.three, nice: s.counts.nice };
}
console.log("各 " + N.toLocaleString() + " 試合の平均\n");
console.log("| 遊び手 | コート | 得点 | そろえた組 | コートクリア | 経験値/試合 | 連続ゴール最長 | 3 POINT | ナイスメモリー | お助け | ブザービーター |\n|---|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|");
KINDS.forEach(k => L.COURTS.forEach(c => {
  const sum = {}, counts = {};
  for (let i = 1; i <= N; i++) { const r = play(c.id, k[1], k[2], i, counts); Object.keys(r).forEach(x => { sum[x] = (sum[x] || 0) + r[x]; }); }
  const f = (x, d) => (sum[x] / N).toFixed(d);
  console.log(`| ${k[0]} | ${c.name} | ${Math.round(sum.score / N).toLocaleString()} | ${f("pairs", 1)} | ${f("clear", 2)} | ${f("exp", 0)} | ${f("combo", 1)} | ${f("three", 2)} | ${f("nice", 1)} | ${f("help", 1)} | ${f("buzzer", 2)} |`);
}));
