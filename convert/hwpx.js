// 1차 지적서를 HWPX 로 만든다. PC 프로그램 웹시험/hwpx.py 를 옮긴 것 — 배치를 바꾸면 양쪽을 함께 고친다.
var Hwpx = (function () {
  const HEAD = ['소방시설', '층', '위치', '점 검 결 과', '관계법규'];
  const WIDTHS = [7400, 5000, 9000, 22380, 6900];
  const ROW = 2130;
  const TWO_LINES = 3500;
  const EDGES = ['left', 'top', 'right', 'bottom'];
  const total = list => list.reduce((a, b) => a + b, 0);

  const textOf = value => String(value || '').replace(/[\x00-\x08\x0b-\x1f]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  async function skeleton(template) {
    const zip = await JSZip.loadAsync(template);
    const names = Object.keys(zip.files).filter(n => !zip.files[n].dir);
    const files = {};
    for (const n of names) files[n] = await zip.files[n].async('uint8array');
    const header = await zip.file('Contents/header.xml').async('string');
    const body = await zip.file('Contents/section0.xml').async('string');
    const s = { files, names };
    s.root = body.match(/^[\s\S]*?<hs:sec [^>]*>/)[0];
    s.setup = body.match(/<hp:secPr [\s\S]*?<\/hp:secPr>(?:<hp:ctrl>[\s\S]*?<\/hp:ctrl>)?/)[0];
    const runs = [...body.matchAll(/paraPrIDRef="(\d+)"[^>]*><hp:run charPrIDRef="(\d+)">(?:<hp:t>([^<]*)<\/hp:t>)?/g)]
      .map(m => [m[1], m[2], m[3] || '']);
    const shape = prefix => runs.find(r => r[2].startsWith(prefix)).slice(0, 2);
    s.name = shape('대 상 명'); s.group = shape('■ '); s.unknownHead = shape('※ 오타');
    s.unknown = shape('  - '); s.footer = shape('※ 상기'); s.head = shape('소방시설');
    s.law = shape('NFPC');
    s.left = runs.find(r => r[1] === s.head[1] && r[0] !== s.head[0]).slice(0, 2);
    s.title = body.match(/<hp:p [^>]*paraPrIDRef="(\d+)"[\s\S]*?<hp:run charPrIDRef="(\d+)"><hp:t>소방시설등/).slice(1, 3);
    s.tableBorder = body.match(/<hp:tbl [^>]*borderFillIDRef="(\d+)"/)[1];

    // 바깥은 0.4mm, 안쪽은 0.12mm 테두리를 조합 16가지만큼 덧붙인다
    const fills = header.match(/<hh:borderFill id=[\s\S]*?<\/hh:borderFill>/g);
    const thin = fills.find(f => (f.match(/Border type="SOLID" width="0\.12 mm"/g) || []).length >= 4);
    const first = fills.length + 1;
    let made = '';
    for (let n = 0; n < 16; n++) {
      let item = thin.replace(/id="\d+"/, `id="${first + n}"`);
      EDGES.forEach((edge, b) => {
        if (n >> b & 1) item = item.replace(new RegExp(`(<hh:${edge}Border type="SOLID" width=")0\\.12 mm`, 'g'), '$10.4 mm');
      });
      made += item;
    }
    s.border = edges => first + total(edges.map((on, b) => (on ? 1 << b : 0)));
    const last = fills[fills.length - 1];
    s.header = header.replace(last, () => last + made)
      .replace(/(<hh:borderFills itemCnt=")\d+/, (all, head) => head + (fills.length + 16));
    // 「점검요함」용 파란 글자 모양: 표 글자와 같은 모양에 색만 바꿔 하나 덧붙인다
    const chars = s.header.match(/<hh:charPr id=[\s\S]*?<\/hh:charPr>/g);
    const base = chars.find(c => c.startsWith(`<hh:charPr id="${s.head[1]}"`));
    const blue = String(Math.max(...chars.map(c => Number(c.match(/id="(\d+)"/)[1]))) + 1);
    const tail = chars[chars.length - 1];
    s.header = s.header.replace(tail, () => tail + base.replace(/id="\d+"/, `id="${blue}"`).replace(/textColor="[^"]*"/, 'textColor="#0000FF"'))
      .replace(/(<hh:charProperties itemCnt=")\d+/, (all, head) => head + (chars.length + 1));
    s.blue = [s.head[0], blue];
    s.blueLeft = [s.left[0], blue];
    return s;
  }

  function documentOf(s) {
    const body = [], plain = [];
    let count = 0;

    function paragraph(shape, text = '', inner = null) {
      const [para, char] = shape;
      if (inner === null) { inner = text ? `<hp:t>${textOf(text)}</hp:t>` : ''; plain.push(String(text)); }
      const first = body.length ? '' : `<hp:run charPrIDRef="${char}">${s.setup}</hp:run>`;  // 용지 설정은 첫 문단에
      body.push(`<hp:p id="0" paraPrIDRef="${para}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">` +
        `${first}<hp:run charPrIDRef="${char}">${inner}</hp:run></hp:p>`);
    }

    function cell(col, row, span, heights, lines, shape) {
      const edges = [col === 0, row === 0, col === WIDTHS.length - 1, row + span === heights.length];
      const [para, char] = shape;
      const inside = lines.map(line =>
        `<hp:p id="0" paraPrIDRef="${para}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">` +
        `<hp:run charPrIDRef="${char}">` + (line ? `<hp:t>${textOf(line)}</hp:t>` : '') + '</hp:run></hp:p>').join('');
      plain.push(lines.filter(Boolean).join(' '));
      return `<hp:tc name="" header="0" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${s.border(edges)}">` +
        '<hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" ' +
        'linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">' +
        `${inside}</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${row}"/>` +
        `<hp:cellSpan colSpan="1" rowSpan="${span}"/><hp:cellSz width="${WIDTHS[col]}" height="${total(heights.slice(row, row + span))}"/>` +
        '<hp:cellMargin left="510" right="510" top="141" bottom="141"/></hp:tc>';
    }

    function table(rows) {
      const size = rows.length + 1;
      const spans = key => {  // 같은 값이 이어지는 첫 줄 → 줄 수
        const found = new Map();
        let start = 0;
        for (let i = 1; i <= rows.length; i++)
          if (i === rows.length || key(rows[i]) !== key(rows[start])) { found.set(start, i - start); start = i; }
        return found;
      };
      const kinds = spans(r => r.kind);
      const laws = spans(r => r.kind + '\u0000' + (r.law || ''));
      const high = Array(size).fill(ROW);
      laws.forEach((n, i) => { if (n === 1 && /^\d/.test(String(rows[i].law || ''))) high[i + 1] = TWO_LINES; });
      const lines = [HEAD.map((text, c) => cell(c, 0, 1, high, [text], s.head)).join('')];
      rows.forEach((r, i) => {
        let tr = kinds.has(i) ? cell(0, i + 1, kinds.get(i), high, [r.kind], s.head) : '';
        tr += cell(1, i + 1, 1, high, [r.floor], s.head);
        tr += cell(2, i + 1, 1, high, [r.place], r.badP ? s.blue : s.head);
        tr += cell(3, i + 1, 1, high, [r.badP || r.badT ? r.result + ' (점검요함)' : r.result], r.badP || r.badT ? s.blueLeft : s.left);
        if (laws.has(i)) {
          const law = String(r.law || '');
          tr += cell(4, i + 1, laws.get(i), high, /^\d/.test(law) ? [`NFPC ${law}`, `NFTC ${law}`] : [law], s.law);
        }
        lines.push(tr);
      });
      count += 1;
      const xml = `<hp:tbl id="${1284441000 + count}" zOrder="${count - 1}" numberingType="TABLE" ` +
        'textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" ' +
        `repeatHeader="1" rowCnt="${size}" colCnt="${WIDTHS.length}" cellSpacing="0" ` +
        `borderFillIDRef="${s.tableBorder}" noAdjust="0">` +
        `<hp:sz width="${total(WIDTHS)}" widthRelTo="ABSOLUTE" height="${total(high)}" heightRelTo="ABSOLUTE" protect="0"/>` +
        '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" ' +
        'vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
        '<hp:outMargin left="283" right="283" top="283" bottom="283"/>' +
        '<hp:inMargin left="510" right="510" top="141" bottom="141"/>' +
        lines.map(tr => `<hp:tr>${tr}</hp:tr>`).join('') + '</hp:tbl><hp:t/>';
      paragraph([s.head[0], s.name[1]], '', xml);
      paragraph([s.head[0], s.name[1]]);
    }

    async function save() {
      const files = Object.assign({}, s.files, {
        'Contents/header.xml': s.header,
        'Contents/section0.xml': s.root + body.join('') + '</hs:sec>',
        'Preview/PrvText.txt': plain.filter(Boolean).join('\r\n').slice(0, 1000),
      });
      const zip = new JSZip();
      const names = [...s.names].sort((a, b) => (a !== 'mimetype') - (b !== 'mimetype'));  // mimetype 은 맨 앞, 압축 없이
      names.forEach(n => zip.file(n, files[n], { createFolders: false, compression: n === 'mimetype' ? 'STORE' : 'DEFLATE' }));
      return zip.generateAsync({ type: 'base64', compression: 'DEFLATE' });
    }

    return { paragraph, table, save };
  }

  // payload: { name, rows(분류·정렬됨), unknown, footer, type }
  async function make(template, payload) {
    const s = await skeleton(template);
    let rows = payload.rows.map(r => Object.assign({}, r, { group: String(r.group || '').trim() }));
    if (rows.some(r => r.group)) rows.forEach(r => { r.group = r.group || '공용부'; });
    const used = rows.map(r => r.group);
    const groups = [...new Set([...(payload.order || []), ...used.filter(g => /^(공용|공통)/.test(g)), ...used])]
      .filter(g => used.includes(g));
    const doc = documentOf(s);
    let mark = '□작동점검, □종합점검';  // 일정표에 있는 종류만 체크한다
    if (payload.check === '작동' || payload.check === '종합') mark = mark.replace('□' + payload.check, '☑' + payload.check);
    if (payload.check === '최초') mark = mark.replace('□종합점검', '☑종합점검(최초)');
    const title = (suffix, head = true) => {   // 「점검 결과」 제목은 맨 위에 한 번만
      if (head) doc.paragraph(s.title, `소방시설등 자체점검 결과 (${mark})`);
      doc.paragraph(s.name, `대 상 명 : ${payload.name || ''}${suffix}`);
    };
    if (!groups.length) {
      title('');
    } else {
      for (const group of groups) {
        title(group ? ` (${group})` : '', group === groups[0]);
        doc.table(rows.filter(r => r.group === group));
      }
    }
    doc.paragraph(s.footer, `※ 상기내역 ${payload.footer || '정비요함'}`);
    const doubt = rows.filter(r => r.doubt && r.doubt.length);
    if (doubt.length) {   // 당구장표 아래 파란색
      doc.paragraph(s.blueLeft, '※ 점검요함');
      doubt.forEach(r => {
        const where = String(r.place || '').startsWith(r.floor || '') ? r.place : [r.floor, r.place].filter(Boolean).join(' ');
        doc.paragraph(s.blueLeft, `  - ${where} : ${r.result} (「${r.doubt.join(', ')}」 확인)`);
      });
    }
    if (payload.unknown && payload.unknown.length) {
      doc.paragraph(s.unknownHead, '※ 오타 확인 필요');
      payload.unknown.forEach(line => doc.paragraph(s.unknown, `  - ${line}`));
      doc.paragraph(s.unknown);
    }
    // 표에 넣지 않은 줄과 기록
    for (const [head, key] of [['수신기 그림 참조', 'refs'], ['점검내용이 없어 뺀 줄', 'skipped'], ['기타 기록', 'notes'], ['고친 말', 'fixes']]) {
      const items = (payload[key] || []).filter(x => String(x).trim());
      if (!items.length) continue;
      doc.paragraph(s.unknownHead, `※ ${head}`);
      items.forEach(line => doc.paragraph(s.unknown, `  - ${line}`));
      doc.paragraph(s.unknown);
    }
    return doc.save();
  }

  return { make };
})();
