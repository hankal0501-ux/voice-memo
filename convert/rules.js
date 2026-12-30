// 메모 TXT → 지적서 행. PC 프로그램 웹시험/rules.py 의 TXT 부분을 옮긴 것 (규칙 낱말은 rules_data.js).
// 용어 사전(dict)은 { 열쇠: [용어, 시설, 법규, 횟수] } — 저장소에 올리지 않고 폰에서 불러온다.
var Rules = (function () {
  const D = RULES_DATA;
  const FIXES = D.fixes.map(([p, to]) => [new RegExp(p, 'g'), to]);
  const RULES = D.rules.map(([p, kind, law]) => [new RegExp(p), kind, law]);
  const FAULT = new RegExp(D.fault);
  const BUILDING = /(?<![0-9])\d{2,4}동(?![가-힣])|사무동|공장동|복지동|기숙사동|관리동|생산동|창고동|지하주차장|커뮤니티\s*센터/;

  const HEADING = new RegExp('^(?:' + D.heading + ')$');
  const TAILS = D.tails;

  // 아는 말인가: 조사를 떼거나 아는 말 여러 개로 나뉘면 아는 말 (wordcheck.py 와 같다)
  function plain(word, words) {
    const single = c => D.single.includes(c);
    if (word.length === 1) return single(word);
    const stems = [word, ...TAILS.filter(t => word.endsWith(t) && word.length > t.length).map(t => word.slice(0, -t.length))];
    return stems.some(stem => {
      const ok = [true];
      for (let end = 1; end <= stem.length; end++)
        ok[end] = ok.some((yes, start) => yes && start < end &&
          (end - start > 1 ? words.has(stem.slice(start, end)) : single(stem[start])));
      return ok[stem.length];
    });
  }

  // 모르는 말 목록. PC에서 낱말 목록을 받지 못했으면 표시하지 않는다
  function unknownWords(text, words, extra) {
    if (!words || !words.length) return [];
    const all = new Set(words.concat(extra.match(/[가-힣]+/g) || []));
    return [...new Set((text || '').match(/[가-힣]+/g) || [])].filter(w => !plain(w, all));
  }

  const squash = s => String(s || '').split(/\s+/).filter(Boolean).join(' ');

  function readTxt(text) {
    text = text.replace(/^\uFEFF/, '');
    const title = text.match(/^제목\s*[:：]\s*(.+)$/m);
    const rows = [], dongs = [];
    let dong = '';
    for (const line of text.split(/\r\n|\r|\n/)) {
      if (line.includes('\t')) {
        const cells = line.split('\t');
        while (cells.length < 4) cells.push('');
        if (cells.some(c => c.trim())) { rows.push(cells); dongs.push(dong); }
      } else if (/^=== \d+페이지 ===$/.test(line.trim())) {
        dong = '';
      } else if (line.trim().startsWith('동:')) {
        dong = line.trim().slice(2).trim();
      }
    }
    const name = title ? title[1].trim() : '';
    return { name: name === '문서 제목' ? '' : name, rows, dongs };
  }

  function referenceOnly(place, result) {
    return /수신\s*[기반]/.test(place + ' ' + result) && !FAULT.test(result);
  }

  function floorNo(floor) {
    let m = floor.match(/(?:지하|B)\s*(\d*)/);
    if (m) return -Number(m[1] || 1);
    if (floor.includes('옥상')) return 99;
    m = floor.match(/(\d+)\s*층/);
    return m ? Number(m[1]) : 50;
  }

  function capital(text, word, offset) {
    if (['Ah', 'mAh', 'kg', 'mm', 'cm', 'kW', 'kPa', 'MPa'].includes(word)) return word;
    if (['m', 'g', 'l'].includes(word) && /\d\s*$/.test(text.slice(0, offset))) return word;
    return word.toUpperCase();
  }

  function fix(text, log) {
    let out = text;
    for (const [pattern, to] of FIXES) out = out.replace(pattern, to);
    out = out.replace(/(비치|제거|교체|폐기|부착|설치|이설)\s+요함/g, '$1요함')
      .replace(/예비\s+전원/g, '예비전원')
      .replace(/유도\s+등/g, '유도등')
      .replace(/(?<![가-힣\d(])(한|두|세|네|다섯|\d+)\s*개$/, (all, n) => '(' + (D.count[n] || n) + '개)');
    const before = out;
    out = out.replace(/[A-Za-z]+/g, (word, offset) => capital(before, word, offset));
    if (out !== text) log.push(text + ' → ' + out);
    return out;
  }

  function classify(place, result) {
    for (const source of [result, place + ' ' + result])
      for (const [pattern, kind, law] of RULES)
        if (pattern.test(source)) return [kind, law];
    return ['확인필요', ''];
  }

  // 사전을 먼저 보고, 없으면 낱말 규칙 (rules.py 의 infer 중 분류에 쓰는 부분)
  function infer(dict, place, result) {
    let [kind, law] = classify(place, result);
    const key = result.split(/\(\s*(?:각|총|\d+\s*개)|\s-\s/)[0].replace(/\s+/g, ' ').replace(/^[ .,:]+|[ .,:]+$/g, '').replace(/ /g, '');
    const exact = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : null;
    if (exact) {
      if (kind !== '소방관련사항' && D.order.includes(exact[1]) && (exact[3] >= 2 || kind === '확인필요'))
        return [exact[1], exact[2] || law];
      return [kind, law];
    }
    let inside = null, size = 0;
    for (const k in dict) {
      const v = dict[k];
      if (v[3] >= 2 && k.length >= 4 && key.includes(k) &&
          (!inside || k.length > size || (k.length === size && v[3] > inside[3]))) { inside = v; size = k.length; }
    }
    if (inside && kind === '확인필요' && D.order.includes(inside[1])) return [inside[1], inside[2]];
    return [kind, law];
  }

  function read(text, dict, words) {
    const memo = readTxt(text);
    const rows = [], fixes = [], skipped = [], refs = [], notes = [];
    let current = '';   // 건물 제목 줄(「기숙사」「공장동」) 아래는 그 건물의 지적
    const buildings = [];
    memo.rows.forEach((raw, index) => {
      const dong = memo.dongs[index] || current;
      const cells = raw.map(c => squash(c).replace(/__IMG__\d+(?:_\d+)?/g, ' ')).map(squash);
      if (cells[0] === '층') return;
      let floor = cells[0], place = cells[1], result = cells[2];
      const photo = raw.slice(3).join(' ').match(/사진_\d+\.[A-Za-z0-9]+/);
      const heading = !result && !photo && [floor, place].filter(Boolean).join(' ').match(HEADING);
      if (heading) {
        current = squash(heading[1]);
        if (!buildings.includes(current)) buildings.push(current);
        return;
      }
      if (/^\d+$/.test(floor)) floor += '층';
      const where = [dong, floor, place].join(' ').trim();
      const extra = squash(cells.slice(3).join(' ').replace(/사진_\d+\.[A-Za-z0-9]+/g, ' '));
      if (extra) notes.push([dong, floor, place, result].filter(Boolean).join(' ') + ' : ' + extra);
      if (referenceOnly(place, result)) {
        refs.push(where + (result ? ' (' + result + ')' : '') + (photo ? ' : ' + photo[0] + ' 그림 참조' : ' : 그림 참조'));
        return;
      }
      if (!result) { skipped.push(where); return; }
      floor = fix(floor, fixes); place = fix(place, fixes); result = fix(result, fixes);
      let [kind, law] = infer(dict, place, result);
      // 피난시설·방화구획 주위 적치물은 소방시설법 제16조 (rules.py 와 같다)
      const [thing, escape, article] = D.obstacle;
      if (new RegExp(thing).test(result) && new RegExp(escape).test(place + ' ' + result)) law = article;
      let group = dong;
      if (!group) { const b = (place + ' ' + result).match(BUILDING); if (b) group = b[0]; }
      const badP = unknownWords(place, words, memo.name), badT = unknownWords(result, words, memo.name);
      rows.push({ kind, floor, place, result, law, group, badP: badP.length > 0, badT: badT.length > 0,
                  doubt: [...new Set(badP.concat(badT))] });
    });
    rows.sort((a, b) => D.order.indexOf(a.kind) - D.order.indexOf(b.kind) || floorNo(a.floor) - floorNo(b.floor));
    return { name: memo.name, rows, fixes, skipped, refs, notes, buildings };
  }

  return { read };
})();
