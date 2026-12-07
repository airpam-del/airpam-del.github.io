'use strict';
/* ══════════════════════════════════════════════════════════════
   PartsOn 유성감속기 계산 테스트 — 순수 Node(node:test + assert)
   대상: ../calc/planetary-gearbox.calc.js (planetary-gearbox.html 무손실 사본)
   A) 단위  B) 골든(computePG)  C) 고유 불변식(시드 랜덤)
   ══════════════════════════════════════════════════════════════ */
const { test } = require('node:test');
const assert   = require('node:assert/strict');
const { calcDesignTorque, calcPGLife, computePG, PG_DATA } = require('../calc/planetary-gearbox.calc.js');

const near = (a, b, rel = 1e-9) => {
  if (a === b) return;
  const d = Math.abs(a - b), s = Math.max(Math.abs(a), Math.abs(b), 1);
  assert.ok(d / s <= rel, `expected ${a} ≈ ${b} (rel ${d / s})`);
};
const seriesOf = (mk, name) => PG_DATA[mk].series.find(s => s.series === name);

/* ── A) 단위 ── */
test('calcDesignTorque: T×Kf', () => { near(calcDesignTorque(50, 1.25), 62.5); });
test('calcPGLife: 20000×(rated/tDesign)^(10/3)', () => {
  near(calcPGLife(62.5, 110), Math.round(20000 * Math.pow(110 / 62.5, 10 / 3)));
});

/* ── B) 골든 (computePG) ── */
const ALL = { neugart: true, apex: true, shimpo: true };
const GOLDEN = [
  { label: '토크50·Kf1.25·감속비10·백래시10 → Neugart PLN090',
    input: { tLoad: 50, kf: 1.25, ratio: 10, nInput: 2000, lh: 20000, blMax: 10, jLoad: null, makers: ALL },
    expect: { tDesign: 62.5, n: 12, makerKey: 'neugart', series: 'PLN090', ratedTorque: 110, L10h: 131645, overall: 'ok' } },
  { label: '토크200·감속비5·백래시5 정밀 → Apex AB115',
    input: { tLoad: 200, kf: 1.0, ratio: 5, nInput: 1500, lh: 30000, blMax: 5, jLoad: null, makers: ALL },
    expect: { tDesign: 200, n: 8, makerKey: 'apex', series: 'AB115', ratedTorque: 250, L10h: 42079, overall: 'ok' } },
  { label: '과토크 감속비3 → 결과 없음',
    input: { tLoad: 2000, kf: 1.5, ratio: 3, nInput: 3000, lh: 20000, blMax: 20, jLoad: null, makers: ALL },
    expect: { tDesign: 3000, n: 0, makerKey: null } },
];
for (const g of GOLDEN) {
  test(`골든: ${g.label}`, () => {
    const r = computePG(g.input); const e = g.expect;
    near(r.tDesign, e.tDesign);
    assert.equal(r.results.length, e.n, '결과 수');
    if (e.makerKey === null) { assert.equal(r.recommended, null); return; }
    const c = r.recommended;
    assert.equal(c.makerKey, e.makerKey); assert.equal(c.series, e.series);
    assert.equal(c.ratedTorque, e.ratedTorque); assert.equal(c.L10h, e.L10h);
    assert.equal(c.overall, e.overall);
  });
}

/* ── C) 고유 불변식 — 시드 랜덤 120개 ── */
function makeRng(seed) { let s = seed >>> 0; return () => { s = (1664525 * s + 1013904223) >>> 0; return s / 4294967296; }; }
const rng = makeRng(20260817);
const pick = (a) => a[Math.floor(rng() * a.length)];
const ri = (lo, hi) => lo + rng() * (hi - lo);
const RATIOS = [3, 4, 5, 7, 9, 10, 11, 15, 20, 21, 25, 35, 50, 70, 100];
const order = { ok: 0, warn: 1, bad: 2 };

function randomInput() {
  const makers = { neugart: rng() < 0.8, apex: rng() < 0.8, shimpo: rng() < 0.8 };
  if (!makers.neugart && !makers.apex && !makers.shimpo) makers.neugart = true;
  return {
    tLoad: Math.round(ri(5, 1500)), kf: pick([1.0, 1.25, 1.5]), ratio: pick(RATIOS),
    nInput: Math.round(ri(500, 6000)), lh: pick([10000, 20000, 30000, 50000]),
    blMax: pick([1, 3, 5, 10, 15, 22]), jLoad: pick([null, 0.001, 0.01]), makers,
  };
}

test('불변식: 무작위 입력 120개', () => {
  let withResult = 0, warnSeen = 0, badSeen = 0;
  for (let i = 0; i < 120; i++) {
    const input = randomInput();
    const r = computePG(input);
    const ctx = `#${i} ${JSON.stringify(input)}`;

    // (4) 단위: tDesign
    near(r.tDesign, input.tLoad * input.kf);

    for (const x of r.results) {
      const s = seriesOf(x.makerKey, x.series);
      // (2) 필터
      assert.ok(s.ratios.includes(input.ratio), `감속비 미포함 — ${ctx}`);
      assert.ok(s.bl <= input.blMax, `백래시 초과 — ${ctx}`);
      assert.ok(x.ratedTorque >= r.tDesign, `토크 부족 — ${ctx}`);
      // (1) 판정 ↔ 조건
      assert.equal(x.rpmOk, input.nInput <= s.maxRpm, `rpmOk — ${ctx}`);
      assert.equal(x.lifeOk, x.L10h >= input.lh, `lifeOk — ${ctx}`);
      assert.equal(x.overall, (!x.rpmOk) ? 'bad' : (!x.lifeOk) ? 'warn' : 'ok', `overall — ${ctx}`);
      // (4) L10h 공식
      assert.equal(x.L10h, Math.round(20000 * Math.pow(x.ratedTorque / r.tDesign, 10 / 3)), `L10h — ${ctx}`);
      // (5) undefined/NaN 없음
      for (const k of ['ratedTorque', 'L10h', 'bl', 'eff']) assert.ok(Number.isFinite(x[k]), `${k} — ${ctx}`);
      if (x.overall === 'warn') warnSeen++; if (x.overall === 'bad') badSeen++;
    }

    // (3) 정렬 + 추천
    for (let j = 1; j < r.results.length; j++) {
      const a = r.results[j - 1], b = r.results[j];
      const cmp = order[a.overall] - order[b.overall] || a.ratedTorque - b.ratedTorque;
      assert.ok(cmp <= 0, `정렬 위반 — ${ctx}`);
    }
    assert.equal(r.recommended, r.results.length ? r.results[0] : null, `추천 — ${ctx}`);
    if (r.recommended) withResult++;
  }
  assert.ok(withResult >= 40, `결과 케이스 부족: ${withResult}`);
  assert.ok(warnSeen > 0 && badSeen > 0, `warn/bad 분기 미관측 (warn=${warnSeen} bad=${badSeen})`);
});

/* ══════════════════════════════════════════════════════════════
   D) G+ (지플러스) — 카탈로그 planetary.pdf 사양표 대조 (2026-11)
   ══════════════════════════════════════════════════════════════ */
const GP = PG_DATA.gplus;
const gp = (name) => GP.series.find(s => s.series === name);
const G_ONLY = { gplus: true };

test('G+: 12개 시리즈 62개 사이즈 수록', () => {
  assert.equal(GP.series.length, 62);
  assert.equal(new Set(GP.series.map(s => s.family)).size, 12);
});

test('G+: 카탈로그 정격토크 T2N 표본 (사이즈×감속비)', () => {
  const C = [ ['GPB090', 5, 160], ['GPB090', 10, 100], ['GPB220', 100, 1500], ['GPB142', 20, 542],
              ['GPD047', 25, 22], ['GPV060', 20, 50], ['GPE205', 20, 1050],
              ['GPBR060', 3, 36], ['GPBR115', 50, 230], ['GPBR180', 200, 900],
              ['GPF060', 12, 28], ['GPF160', 4, 605], ['GPL160', 100, 210], ['GPL040', 70, 7.5] ];
  for (const [m, r, t] of C) assert.equal(gp(m).tq[r], t, `${m} i=${r}`);
});

test('G+: 카탈로그 빈칸 조합은 선정에서 제외', () => {
  assert.equal(gp('GPF040').tq[12], undefined);          // GPF040 감속비 12 = '-'
  assert.ok(!gp('GPF040').ratios.includes(12));
  assert.ok(!gp('GPF160').ratios.includes(7));           // GPF160 감속비 7 = '-'
  const r = computePG({ tLoad: 1, kf: 1, ratio: 12, nInput: 1000, lh: 1000, blMax: 20, jLoad: null, makers: G_ONLY });
  assert.ok(!r.results.some(x => x.series === 'GPF040'));
});

test('G+: 단수·효율·정격 입력 회전수', () => {
  const r1 = computePG({ tLoad: 100, kf: 1, ratio: 10, nInput: 3000, lh: 1000, blMax: 20, jLoad: null, makers: G_ONLY });
  const a = r1.results.find(x => x.series === 'GPB090');
  assert.equal(a.stage, 1); assert.equal(a.eff, 97); assert.equal(a.ratedTorque, 100); assert.equal(a.rpmOk, true);  // n1N 4000
  const r2 = computePG({ tLoad: 100, kf: 1, ratio: 20, nInput: 4500, lh: 1000, blMax: 20, jLoad: null, makers: G_ONLY });
  const b = r2.results.find(x => x.series === 'GPB090');
  assert.equal(b.stage, 2); assert.equal(b.eff, 94); assert.equal(b.ratedTorque, 140); assert.equal(b.rpmOk, false); // 4500 > 4000
  // R형: 감속비 20은 1단, 15는 2단 (카탈로그 구분 그대로)
  const r3 = computePG({ tLoad: 30, kf: 1, ratio: 20, nInput: 1000, lh: 1000, blMax: 20, jLoad: null, makers: G_ONLY });
  assert.equal(r3.results.find(x => x.series === 'GPBR060').stage, 1);
  const r4 = computePG({ tLoad: 30, kf: 1, ratio: 15, nInput: 1000, lh: 1000, blMax: 20, jLoad: null, makers: G_ONLY });
  assert.equal(r4.results.find(x => x.series === 'GPBR060').stage, 2);
});

test('G+: 백래시 등급 — 표준 P2 우선, 요구가 더 작으면 정밀 P1, 둘 다 안 되면 제외', () => {
  const base = { tLoad: 50, kf: 1, ratio: 5, nInput: 2000, lh: 1000, jLoad: null, makers: G_ONLY };
  const p2 = computePG({ ...base, blMax: 5 }).results.find(x => x.series === 'GPB090');
  assert.equal(p2.bl, 5); assert.equal(p2.blGrade, 'P2');
  const p1 = computePG({ ...base, blMax: 3 }).results.find(x => x.series === 'GPB090');
  assert.equal(p1.bl, 3); assert.equal(p1.blGrade, 'P1');
  assert.ok(!computePG({ ...base, blMax: 2 }).results.some(x => x.makerKey === 'gplus'));
  // 표준형 계열(GPF)은 단일 백래시 10 — 요구 5면 제외, 등급 표기 없음
  assert.ok(!computePG({ ...base, blMax: 5 }).results.some(x => x.series.startsWith('GPF')));
  const f = computePG({ ...base, blMax: 10 }).results.find(x => x.series === 'GPF090');
  assert.equal(f.bl, 10); assert.equal(f.blGrade, null);
  // GPB042는 정밀 P1 미제공(카탈로그 '-') → 요구 3이면 제외
  assert.ok(!computePG({ ...base, tLoad: 10, blMax: 3 }).results.some(x => x.series === 'GPB042'));
});

test('G+: 관성비에 감속기 관성 J1 반영', () => {
  // GPB090 i=5: J1 = 0.47 kg·cm² = 0.47e-4 kg·m² → 관성비 = (jLoad/25 + 0.47e-4)/1e-4
  const r = computePG({ tLoad: 50, kf: 1, ratio: 5, nInput: 2000, lh: 1000, blMax: 5, jLoad: 0.005, makers: G_ONLY });
  const a = r.results.find(x => x.series === 'GPB090');
  assert.equal(a.irStr, ((0.005 / 25 + 0.47e-4) / 1e-4).toFixed(2));
});

test('G+: 기존 3사 결과는 G+ 추가 전과 동일(메이커 독립)', () => {
  const inp = { tLoad: 50, kf: 1.25, ratio: 10, nInput: 2000, lh: 20000, blMax: 10, jLoad: 0.002 };
  const a = computePG({ ...inp, makers: ALL }).results;
  const b = computePG({ ...inp, makers: { ...ALL, gplus: true } }).results.filter(x => x.makerKey !== 'gplus');
  assert.deepEqual(b.map(x => [x.series, x.ratedTorque, x.bl, x.L10h, x.eff, x.overall, x.irStr]),
                   a.map(x => [x.series, x.ratedTorque, x.bl, x.L10h, x.eff, x.overall, x.irStr]));
});

test('G+ 불변식: 추천 정격토크 ≥ 설계토크, 감속비 수록, 백래시 ≤ 요구', () => {
  let s = 20261117; const rnd = () => (s = (1664525 * s + 1013904223) >>> 0) / 4294967296;
  const RS = [3,4,5,7,10,12,14,15,16,20,25,28,30,35,40,50,60,70,80,100,140,200];
  for (let i = 0; i < 400; i++) {
    const inp = { tLoad: Math.round(rnd() * 1500) + 1, kf: [1, 1.3, 1.5][Math.floor(rnd() * 3)], ratio: RS[Math.floor(rnd() * RS.length)],
                  nInput: Math.round(rnd() * 6000) + 100, lh: 20000, blMax: [3, 5, 8, 10, 12][Math.floor(rnd() * 5)], jLoad: null, makers: G_ONLY };
    for (const x of computePG(inp).results) {
      const m = gp(x.series);
      assert.equal(x.ratedTorque, m.tq[inp.ratio]);
      assert.ok(x.ratedTorque >= inp.tLoad * inp.kf);
      assert.ok(x.bl <= inp.blMax);
      assert.equal(x.rpmOk, inp.nInput <= m.maxRpm);
    }
  }
});
