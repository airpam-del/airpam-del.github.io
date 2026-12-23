'use strict';
/**
 * 화면 표시 일관성 검사 (계산 로직이 아니라 "페이지에 적힌 말"을 검사)
 *
 * 왜: 등급을 검증완료로 올리면서 데이터는 고쳤지만 화면 문구(베타 표기, "검증 진행 중",
 *     출처·카탈로그 연도)가 옛 상태로 남는 일이 반복됐다(2026-12 발견). 사람이 놓쳐도 여기서 걸리게 한다.
 *
 * 검사 항목
 *  1) 모든 계산기: 옛 버전 표기(Beta v1.0, BETA v0.9, v0.x)·지난 연도 저작권(© 2025 이하) 금지
 *  2) 검증완료 계산기: "검증 진행 중"·"부분 검증"·"참고용 추정/사전" 등 미검증을 뜻하는 문구 금지
 *  3) 페이지에 적힌 "카탈로그(연도)"가 calc/*.calc.js 데이터 주석의 연도와 일치
 *  4) 출처 정정 사항이 되돌아가지 않았는지(회귀 방지 규칙)
 *  5) 대표 이미지(og:image)가 페이지별 파일을 가리키고 실제로 존재
 *
 * 등급을 바꿀 때 함께 고칠 곳: js/common.js CALC_GRADES · 계산기 페이지 면책/검증 문구 ·
 *   verification.html · 해당 guide-*.html · og/ 대표 이미지(검증 배지)
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ── common.js에서 계산기 목록과 등급 읽기 ──
const common = read('js/common.js');
const CALC_FILES = [...common.matchAll(/\{\s*file:\s*'([^']+\.html)'/g)].map(m => m[1]);
const gradeBlock = common.slice(common.indexOf('var CALC_GRADES'), common.indexOf('var GRADE_META'));
const GRADES = {};
for (const m of gradeBlock.matchAll(/'([^']+\.html)'\s*:\s*'(verified|beta|reference)'/g)) GRADES[m[1]] = m[2];
const gradeOf = (f) => GRADES[f] || 'beta';

// 화면에 보이는 글자만 남기기(스크립트·주석 제거). 단, 결과 문구를 만드는 템플릿 문자열은 스크립트 안에 있으므로
// "면책/검증 문구" 검사용으로는 스크립트 내 백틱 문자열도 함께 본다.
function visible(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '').replace(/<script[\s\S]*?<\/script>/gi, ' ');
}
function templateStrings(html) {
  const out = [];
  for (const s of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)) {
    for (const t of s[1].matchAll(/`([^`]*)`/g)) out.push(t[1]);
  }
  return out.join('\n');
}

test('계산기 목록·등급을 common.js에서 읽었다', () => {
  assert.ok(CALC_FILES.length >= 28, `계산기 ${CALC_FILES.length}개`);
  assert.ok(Object.keys(GRADES).length >= 15);
});

// 1) 옛 버전 표기·지난 연도 저작권
const OLD_VERSION = [/\bBeta\s+v\d/i, /\bv0\.\d\b/, /PartsOn Linear/, /©\s*20(1\d|2[0-5])\b/];
for (const f of CALC_FILES) {
  test(`[표기] ${f}: 옛 버전·지난 연도 표기 없음`, () => {
    const v = visible(read(f));
    for (const re of OLD_VERSION) {
      const m = v.match(re);
      assert.ok(!m, `"${m && m[0]}" 발견 — 등급 배지(common.js)가 상태를 표시하므로 버전 표기는 쓰지 않는다`);
    }
  });
}

// 2) 검증완료인데 미검증 문구
const UNVERIFIED = [/검증\s*진행\s*중/, /대조\s*진행\s*중/, /부분\s*검증/, /검증\s*예정/, /대조\s*예정/,
  /참고용\s*(추정|사전)/, /BETA\s*버전/i, /초기 선정 참고용/];
for (const f of CALC_FILES.filter(f => gradeOf(f) === 'verified')) {
  test(`[검증완료] ${f}: 미검증을 뜻하는 문구 없음`, () => {
    const h = read(f);
    const text = visible(h) + '\n' + templateStrings(h);
    for (const re of UNVERIFIED) {
      const m = text.match(re);
      assert.ok(!m, `"${m && m[0]}" — 검증완료 페이지에 남은 옛 문구. 실제로 미검증이면 등급을 베타로 내리고, 검증했으면 문구를 고칠 것`);
    }
  });
}

// 3) 카탈로그 연도: 페이지 vs calc.js 데이터 주석
for (const f of CALC_FILES) {
  const calc = path.join('calc', f.replace('.html', '.calc.js'));
  if (!fs.existsSync(path.join(ROOT, calc))) continue;
  test(`[출처 연도] ${f}: 페이지의 "카탈로그(연도)"가 데이터 주석과 일치`, () => {
    const yearsIn = (s) => new Set([...s.matchAll(/카탈로그\s*\((20\d\d)\)/g)].map(m => m[1]));
    const page = yearsIn(visible(read(f)));
    const data = yearsIn(read(calc));
    if (page.size === 0 || data.size === 0) return; // 한쪽에만 연도가 없으면 비교 대상 아님
    for (const y of page) assert.ok(data.has(y), `페이지 ${y}년판 표기 ↔ 데이터 주석 ${[...data].join(',')}년판`);
  });
}

// 4) 회귀 방지 — 한 번 바로잡은 출처가 되돌아가지 않게 (발견할 때마다 여기에 추가)
const SOURCE_RULES = [
  { file: 'bearing.html', mustNot: /카탈로그(\s*의)?\s*(<[^>]+>\s*)?평균/, why: '실제 데이터는 NSK 카탈로그 정격(calc/bearing.calc.js) — "4사 평균" 표기 금지' },
  { file: 'bearing.html', mustNot: /NSK\s*·\s*SKF\s*·\s*FAG\s*·\s*INA\s*카탈로그의/, why: '베어링 출처를 4사로 적지 않는다' },
  { file: 'speed-controller.html', mustNot: /나사-호칭 매핑은 카탈로그 확인 중/, why: '3사 엘보형 나사×튜브 매트릭스는 카탈로그 확정(calc 주석)' },
  { file: 'servo_motor.html', mustNot: /LS산전/, why: '2020년 사명 변경 — LS일렉트릭' },
  { file: 'bearing.html', must: /NSK[^<]{0,20}카탈로그/, why: '베어링 출처는 NSK 카탈로그' },
  { file: 'screwjack.html', mustNot: /ZIMM[^<]{0,20}카탈로그\(2024\)/, why: '데이터는 ZIMM ZE 2021년판' },
  { file: 'servo_motor.html', mustNot: /시리즈 대표값/, why: '모터 데이터는 모델별 카탈로그 값' },
];
for (const r of SOURCE_RULES) {
  test(`[출처 규칙] ${r.file}: ${r.why}`, () => {
    const v = visible(read(r.file));
    if (r.mustNot) assert.ok(!r.mustNot.test(v), `금지 문구 재등장: ${r.why}`);
    if (r.must) assert.ok(r.must.test(v), `필수 문구 없음: ${r.why}`);
  });
}

// 4-2) "ISO 기준" 안내문은 실제로 ISO 표준이 근거인 계산기에만
const ISO_BASED = new Set(['lmguide.html', 'ballscrew.html', 'bearing.html', 'pneumatic-cylinder.html', 'solenoid-valve.html']);
for (const f of CALC_FILES) {
  test(`[ISO 표기] ${f}: "ISO 기준 기반" 안내는 ISO 근거 계산기에만`, () => {
    const has = /ISO 기준 기반의 빠른 사전 검토/.test(visible(read(f)));
    if (has) assert.ok(ISO_BASED.has(f), 'ISO 표준이 근거가 아닌 계산기 — "표준 계산식·제조사 카탈로그 기반"으로 표기');
  });
}

// 5) 대표 이미지
for (const f of CALC_FILES) {
  test(`[대표 이미지] ${f}: og:image가 페이지별 파일을 가리키고 파일이 존재`, () => {
    const m = read(f).match(/<meta property="og:image" content="https:\/\/partson\.co\.kr\/([^"]+)"/);
    assert.ok(m, 'og:image 없음');
    assert.strictEqual(m[1], 'og/' + f.replace('.html', '.png'), '공용 이미지가 아니라 페이지별 이미지여야 함');
    assert.ok(fs.existsSync(path.join(ROOT, m[1])), `${m[1]} 파일 없음`);
  });
}

// 6) 볼스크류 페이지의 LM가이드 추천 데이터는 lmguide와 같은 값이어야 함 (2026-12: 옛 값이 남아 있던 것 발견)
test('[동기화] ballscrew.html LM 데이터(C100·C0) = lmguide.html', () => {
  const grab = (src, name) => {
    const blk = src.slice(src.indexOf('const ' + name)); const body = blk.slice(0, blk.indexOf('};'));
    const out = {}; for (const m of body.matchAll(/(\w+)\s*:\s*\[([^\]]+)\]/g)) out[m[1]] = m[2].split(',').map(x => +x.trim());
    return out;
  };
  const lm = read('lmguide.html'), bs = read('ballscrew.html');
  for (const n of ['MAKER_DATA', 'MAKER_C0']) assert.deepStrictEqual(grab(bs, n), grab(lm, n), n + ' 불일치 — lmguide.html 값으로 맞출 것');
});
