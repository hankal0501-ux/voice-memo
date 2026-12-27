// ════════════════════════════════════
// 자동저장 / 복원 (localStorage)
// ════════════════════════════════════
const STORAGE_KEY = 'voiceMemo_data';

function saveToStorage() {
  const title = document.getElementById('docName').textContent.trim() || '문서 제목';
  syncCurrent();
  sanPageData[currentSanPage] = getSanTableData();
  const data = { title, dongs, currentDong, currentPage, sanPageData: { ...sanPageData }, currentSanPage };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function loadFromStorage() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return;
  try {
    const data = JSON.parse(raw);
    if (data.title) document.getElementById('docName').textContent = data.title;
    restoreMemo(data);

    // 산출 멀티페이지 복원
    if (data.sanPageData) {
      Object.assign(sanPageData, data.sanPageData);
      currentSanPage = data.currentSanPage || 1;
      restoreSanTabs(sanPageData, currentSanPage);
      loadSanPageData(sanPageData[currentSanPage]);
    } else if (data.sanRows) {
      sanPageData[1] = { headers: data.sanHeaders || DEFAULT_SAN_HEADERS, rows: data.sanRows };
      loadSanPageData(sanPageData[1]);
    }
  } catch {}
}

// ── 동(棟)마다 페이지 1, 2 … 를 따로 가진다 ──
// 저장 줄 묶음 [{page, name, rows}] 을 동별로 나눈다 (동 이름이 바뀌거나 페이지 번호가 다시 작아지면 새 동)
function groupDongs(blocks) {
  const list = [];
  let prev = null;
  blocks.forEach(b => {
    if (!prev || b.name !== prev.name || b.page <= prev.page) list.push({ name: b.name, pages: {} });
    const pages = list[list.length - 1].pages;
    pages[Object.keys(pages).length + 1] = b.rows;
    prev = b;
  });
  return list.length ? list : [newDong()];
}

function newDong() {
  return { name: '', pages: { 1: [], 2: [] } };
}

// 화면의 현재 페이지와 동 이름을 기억한다
function syncCurrent() {
  if (!pageLoading) pageData[currentPage] = getTableRows();
  const name = document.getElementById('dongName').value;
  dongs[currentDong] = { name, pages: { ...pageData } };
  const chip = document.querySelector(`#dongTabsScroll .tab[data-dong="${currentDong}"]`);
  if (chip) chip.textContent = name.trim() || `동${currentDong + 1}`;
}

function renderTabs() {
  const dongScroll = document.getElementById('dongTabsScroll');
  const addDong = document.getElementById('addDongBtn');
  dongScroll.querySelectorAll('.tab:not(.add-tab)').forEach(t => t.remove());
  dongs.forEach((d, i) => {
    const tab = document.createElement('button');
    tab.className = 'tab' + (i === currentDong ? ' active' : '');
    tab.dataset.dong = i;
    tab.textContent = d.name.trim() || `동${i + 1}`;
    tab.addEventListener('click', () => { if (i !== currentDong) { syncCurrent(); showDong(i, 1); } });
    dongScroll.insertBefore(tab, addDong);
  });
  const scroll = document.getElementById('memoTabsScroll');
  const addPage = document.getElementById('addPageBtn');
  memoTabs().forEach(t => t.remove());
  Object.keys(pageData).map(Number).sort((a, b) => a - b).forEach(n => {
    const tab = document.createElement('button');
    tab.className = 'tab' + (n === currentPage ? ' active' : '');
    tab.dataset.page = n;
    tab.textContent = n;
    bindTabClick(tab);
    scroll.insertBefore(tab, addPage);
  });
  dongScroll.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// i번째 동의 page 쪽을 화면에 연다 (바꾸기 전에 syncCurrent 를 먼저 부를 것)
async function showDong(i, page) {
  currentDong = i;
  Object.keys(pageData).forEach(k => delete pageData[k]);
  Object.assign(pageData, dongs[i].pages);
  currentPage = pageData[page] ? page : 1;
  document.getElementById('dongName').value = dongs[i].name;
  renderTabs();
  await loadPageRows(pageData[currentPage] || []);
}

// 자동저장 자료 복원 (동 구분이 없던 예전 자료도 읽는다)
async function restoreMemo(data) {
  let list = data.dongs;
  if (!list) {
    const names = data.pageDongNames || {};
    const old = data.pageData || (data.rows && data.rows.length ? { 1: data.rows } : null);
    if (!old) return;
    list = groupDongs(Object.keys(old).map(Number).sort((a, b) => a - b)
      .map(n => ({ page: n, name: (names[n] || '').trim(), rows: old[n] })));
  }
  dongs.splice(0, dongs.length, ...list);
  await showDong(Math.min(data.currentDong || 0, dongs.length - 1), data.currentPage || 1);
}

function restoreSanTabs(savedSanPageData, savedCurrentSanPage) {
  const scroll = document.getElementById('sanTabsScroll');
  const addBtn = document.getElementById('addSanPageBtn');
  const keys = Object.keys(savedSanPageData).map(Number).sort((a, b) => a - b);
  keys.forEach(k => {
    if (k <= 1) return; // HTML에 이미 1탭 있음
    const newTab = document.createElement('button');
    newTab.className = 'tab sc-tab';
    newTab.dataset.scPage = k;
    newTab.textContent = k;
    bindSanTabClick(newTab);
    scroll.insertBefore(newTab, addBtn);
  });
  document.querySelectorAll('.sc-tab').forEach(t => {
    t.classList.toggle('active', parseInt(t.dataset.scPage) === savedCurrentSanPage);
  });
}

// 페이지 로드 시 복원 (IndexedDB 우선, 없으면 localStorage)
async function restoreOnLoad() {
  try {
    const saved = await idbGet('data', 'autosave');
    if (saved) {
      document.getElementById('docName').textContent = saved.title || '문서 제목';
      await restoreMemo(saved);
      // 산출 멀티페이지 복원
      if (saved.sanPageData) {
        Object.assign(sanPageData, saved.sanPageData);
        currentSanPage = saved.currentSanPage || 1;
        restoreSanTabs(sanPageData, currentSanPage);
        loadSanPageData(sanPageData[currentSanPage]);
      } else if (saved.sanRows) {
        // 구버전 단일 산출 호환
        sanPageData[1] = { headers: saved.sanHeaders || DEFAULT_SAN_HEADERS, rows: saved.sanRows };
        loadSanPageData(sanPageData[1]);
      }
      return;
    }
  } catch {}
  loadFromStorage(); // fallback
}

// 사진 읽기: IndexedDB 우선, 구버전 localStorage fallback
async function getImage(id) {
  try {
    const val = await idbGet('images', id);
    if (val && val.src) return { src: val.src, name: val.name || '' };
  } catch {}
  return {
    src: localStorage.getItem('img_' + id) || '',
    name: localStorage.getItem('img_name_' + id) || ''
  };
}

// 기존 localStorage의 이미지를 IndexedDB로 마이그레이션 (1회성)
async function migrateImagesToIdb() {
  if (localStorage.getItem('imgMigratedV2')) return;
  try {
    const ids = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('img_') && !k.startsWith('img_name_')) ids.push(k.slice(4));
    }
    for (const id of ids) {
      const src = localStorage.getItem('img_' + id);
      if (!src) continue;
      await idbSet('images', id, { src, name: localStorage.getItem('img_name_' + id) || '' });
    }
    // IDB 기록이 끝난 뒤에만 localStorage에서 제거
    ids.forEach(id => {
      localStorage.removeItem('img_' + id);
      localStorage.removeItem('img_name_' + id);
    });
    localStorage.setItem('imgMigratedV2', '1');
    if (ids.length > 0) {
      console.log(`✅ 사진 ${ids.length}장을 IndexedDB로 이전 완료`);
      await loadPageRows(pageData[currentPage] || []);
    }
  } catch (e) {
    console.error('마이그레이션 실패:', e);
  }
}

// ── 자동 업데이트: 새 버전이 올라오면 저장한 뒤 새로 연다 ──
let appReady = false; // 저장해 둔 내용을 다 불러온 뒤에만 새로 연다

async function checkUpdate() {
  if (!appReady || isRecording) return;
  try {
    const page = await (await fetch('index.html?t=' + Date.now(), { cache: 'no-store' })).text();
    const latest = Number((page.match(/ver\.(\d+)/) || [])[1]);
    const mine = Number((document.getElementById('appVer').textContent.match(/\d+/) || [])[0]);
    if (!(latest > mine) || sessionStorage.getItem('updatedTo') === String(latest)) return; // 한 버전에 한 번만
    sessionStorage.setItem('updatedTo', latest);
    showToast('새 버전으로 바꾸는 중...');
    saveToStorage();
    await autoSaveToDevice();
    location.replace(location.pathname + '?v=' + latest);
  } catch {} // 인터넷이 없으면 지금 버전 그대로
}

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkUpdate(); });

(async () => {
  await restoreOnLoad();
  await migrateImagesToIdb();
  appReady = true;
  checkUpdate();
})();

// ── 자동저장 표시 ──
function showAutoSaveIndicator() {
  const el = document.getElementById('autoSaveIndicator');
  if (!el) return;
  el.textContent = '자동저장중';
  el.classList.add('saving');
  clearTimeout(el._t);
  el._t = setTimeout(() => {
    el.textContent = '저장됨';
    el.classList.remove('saving');
  }, 800);
}

// ── IndexedDB 자동저장 ──
const DB_NAME = 'voiceMemoDb';
const DB_VER = 1;
let db = null;

function openDb() {
  return new Promise((resolve, reject) => {
    if (db) { resolve(db); return; }
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = (e) => {
      const d = e.target.result;
      if (!d.objectStoreNames.contains('data')) d.createObjectStore('data');
      if (!d.objectStoreNames.contains('images')) d.createObjectStore('images');
    };
    req.onsuccess = (e) => { db = e.target.result; resolve(db); };
    req.onerror = reject;
  });
}

async function idbSet(store, key, value) {
  const d = await openDb();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, 'readwrite');
    tx.objectStore(store).put(value, key);
    tx.oncomplete = resolve;
    tx.onerror = reject;
  });
}

async function idbGet(store, key) {
  const d = await openDb();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = reject;
  });
}

async function idbClear(store) {
  const d = await openDb();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, 'readwrite');
    tx.objectStore(store).clear();
    tx.oncomplete = resolve;
    tx.onerror = reject;
  });
}

async function autoSaveToDevice() {
  try {
    const title = document.getElementById('docName').textContent.trim() || '자동저장중';
    syncCurrent();
    sanPageData[currentSanPage] = getSanTableData();
    await idbSet('data', 'autosave', { title, dongs, currentDong, currentPage, sanPageData: { ...sanPageData }, currentSanPage, savedAt: Date.now() });
  } catch (e) {
    console.error('IndexedDB 저장 실패:', e);
  }
}

// 변경 시 자동저장 (debounce 500ms)
let saveTimer = null;
function scheduleAutoSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveToStorage();
    showAutoSaveIndicator();
    autoSaveToDevice();
  }, 500);
}

document.getElementById('tableBody').addEventListener('input', scheduleAutoSave);
document.getElementById('docName').addEventListener('input', scheduleAutoSave);
document.getElementById('dongName')?.addEventListener('input', scheduleAutoSave);

// 1초마다 자동저장 + 앱 전환시 즉시 저장
setInterval(() => { saveToStorage(); autoSaveToDevice(); }, 1000);
window.addEventListener('pagehide', () => { saveToStorage(); autoSaveToDevice(); });
window.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { saveToStorage(); autoSaveToDevice(); }
});

// ════════════════════════════════════
// 토스트 알림 (alert 대체)
// ════════════════════════════════════
function showToast(msg, type = 'info') {
  let toast = document.getElementById('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    document.querySelector('.phone-frame').appendChild(toast);
  }
  toast.textContent = msg;
  toast.className = 'toast show ' + type;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('show'), 2500);
}

// ════════════════════════════════════
// 불러오기
// ════════════════════════════════════
// ── 새로 시작 ──
async function resetAllData() {
  document.getElementById('docName').textContent = '문서 제목';

  // 메모 초기화: 동 하나에 페이지 1, 2
  dongs.splice(0, dongs.length, newDong());
  await showDong(0, 1);

  // 산출 페이지 초기화 (1,2만 남기기)
  Object.keys(sanPageData).forEach(k => delete sanPageData[k]);
  currentSanPage = 1;
  document.querySelectorAll('#sanTabsScroll .sc-tab').forEach(tab => {
    if (parseInt(tab.dataset.scPage) > 2) tab.remove();
  });
  if (!document.querySelector('#sanTabsScroll .sc-tab[data-sc-page="2"]')) {
    const addBtn = document.getElementById('addSanPageBtn');
    const tab2 = document.createElement('button');
    tab2.className = 'tab sc-tab';
    tab2.dataset.scPage = 2;
    tab2.textContent = 2;
    bindSanTabClick(tab2);
    document.getElementById('sanTabsScroll').insertBefore(tab2, addBtn);
  }
  document.querySelectorAll('#sanTabsScroll .sc-tab').forEach(t => {
    t.classList.toggle('active', parseInt(t.dataset.scPage) === 1);
  });
  loadSanPageData(null);

  const keysToRemove = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && (k.startsWith('img_') || k === 'imgCounter')) keysToRemove.push(k);
  }
  keysToRemove.forEach(k => localStorage.removeItem(k));

  // IndexedDB 확실히 비우기 (메모리 회수 보장)
  try { await idbClear('data'); } catch {}
  try { await idbClear('images'); } catch {}

  localStorage.removeItem(STORAGE_KEY);
}

async function autoBackupAndReset() {
  showToast('💾 용량 부족: ZIP 자동 백업 중...');
  try {
    await doSaveToDevice();
  } catch (err) {
    console.error('자동 백업 실패:', err);
    showToast('⚠️ ZIP 백업 실패: ' + (err.message || ''), 'error');
  }
  await resetAllData();
  showToast('✅ 백업 완료, 새 문서 시작');
}

document.getElementById('newBtn').addEventListener('click', async () => {
  if (!confirm('현재 내용을 지우고 새로 시작할까요?')) return;
  await resetAllData();
  showToast('✅ 새 문서가 시작됐습니다. (메모리 정리 완료)');
});

// ── 불러오기 ──
document.getElementById('loadBtn').addEventListener('click', () => {
  document.getElementById('fileInput').click();
});

document.getElementById('fileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = '';

  syncCurrent();
  const hasContent = dongs.some(d => Object.values(d.pages).some(rows => rows.some(row => row.some(c => String(c).trim()))));
  if (hasContent && !confirm('지금 내용을 지우고 불러올까요?')) return;

  try {
    if (file.name.endsWith('.zip')) {
      // ── ZIP 불러오기 ──
      showToast('📂 불러오는 중...');
      const zip = await JSZip.loadAsync(file);

      // 사진 먼저 복원 (구버전 photos/, 신버전 사진/ 모두 지원)
      const photoMap = {};
      let storageFull = false;
      for (const [path, zipFile] of Object.entries(zip.files)) {
        if (zipFile.dir) continue;
        if (!(path.startsWith('photos/') || path.startsWith('사진/'))) continue;
        const base64 = await zipFile.async('base64');
        const src = 'data:image/jpeg;base64,' + base64;
        // 파일명에서 id 추출 (이름_1234567890.jpg)
        const fileName = path.split('/').pop();
        const match = fileName.match(/_(\d{13}(?:_\d+)?)\.jpg$/i);
        if (!match) continue;
        const id = match[1];
        const name = fileName.replace(/_(\d{13}(?:_\d+)?)\.jpg$/i, '');
        try {
          await idbSet('images', id, { src, name });
          photoMap[id] = src;
        } catch (err) {
          storageFull = true;
          break;
        }
      }
      if (storageFull) {
        showToast('⚠️ 저장 공간 부족: 일부 사진만 복원됨', 'error');
      }

      // txt 파일 찾아 복원
      let txtContent = null;
      for (const [path, zipFile] of Object.entries(zip.files)) {
        if (path.endsWith('.txt') && !zipFile.dir && !path.split('/').pop().startsWith('산출')) {
          txtContent = await zipFile.async('string');
          break;
        }
      }
      if (txtContent) {
        await loadTxtContent(txtContent);
        const san = Object.values(zip.files).find(f => !f.dir && f.name.endsWith('.html') && f.name.split('/').pop().startsWith('산출'));
        loadSanFromHtml(san ? await san.async('string') : '');
      }
      showToast(`✅ 불러오기 완료 (사진 ${Object.keys(photoMap).length}장)`);

    } else {
      // ── TXT 불러오기 ──
      const reader = new FileReader();
      reader.onload = async (ev) => {
        await loadTxtContent(ev.target.result);
        showToast('✅ 불러오기 완료');
      };
      reader.readAsText(file);
    }
  } catch {
    showToast('❌ 파일을 읽을 수 없습니다.', 'error');
  }
});

async function loadTxtContent(text) {
  const lines = text.replace(/^\uFEFF/, '').split('\n').map(l => l.replace(/\r$/, ''));
  const title = lines[0].replace('제목:', '').trim();
  if (title) document.getElementById('docName').textContent = title;

  const blocks = [];
  let block = null;
  const open = page => { block = { page, name: '', rows: [] }; blocks.push(block); };
  for (const line of lines.slice(1)) {
    const tabbed = line.includes('\t');
    const head = !tabbed && line.match(/^=== (\d+)페이지 ===$/);
    if (head) { open(Number(head[1])); continue; }
    const dong = !tabbed && line.match(/^동:(.*)$/);
    if (dong) { if (!block) open(1); block.name = dong[1].trim(); continue; }
    if (!line.trim()) continue;
    if (!block) open(1);
    block.rows.push(line.split('\t'));
  }

  // 이전 문서를 비우고 동별로 다시 만든다
  dongs.splice(0, dongs.length, ...groupDongs(blocks));
  await showDong(0, 1);
  saveToStorage();
}

// ZIP 안의 산출 HTML에서 산출 표를 되살린다 (없으면 비운다)
function loadSanFromHtml(html) {
  Object.keys(sanPageData).forEach(k => delete sanPageData[k]);
  document.querySelectorAll('#sanTabsScroll .sc-tab').forEach(t => { if (Number(t.dataset.scPage) > 1) t.remove(); });
  const tables = html ? [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('table')] : [];
  tables.forEach((table, i) => {
    sanPageData[i + 1] = {
      headers: [...table.querySelectorAll('thead th')].map(th => th.textContent),
      rows: [...table.querySelectorAll('tbody tr')].map(tr => [...tr.cells].map(td => td.textContent)),
    };
  });
  currentSanPage = 1;
  restoreSanTabs(sanPageData, 1);
  loadSanPageData(sanPageData[1]);
}

// ════════════════════════════════════
// 저장 공통: txt 파일 생성
// ════════════════════════════════════
function buildTxtContent() {
  const title = document.getElementById('docName').textContent.trim() || '문서 제목';
  // 현재 페이지 반영
  syncCurrent();
  const lines = [`제목:${title}`, ''];
  const many = dongs.length > 1 || Object.keys(dongs[0].pages).length > 1;
  dongs.forEach(d => {
    Object.keys(d.pages).map(Number).sort((a, b) => a - b).forEach(pg => {
      if (many) lines.push(`=== ${pg}페이지 ===`);
      if (d.name.trim()) lines.push(`동:${d.name.trim()}`);
      (d.pages[pg] || []).forEach(row => lines.push(row.join('\t')));
    });
  });
  return { title, text: lines.join('\n') };
}

function buildTxtBlob() {
  const { title, text } = buildTxtContent();
  return { title, blob: new Blob([text], { type: 'text/plain;charset=utf-8' }) };
}

// ════════════════════════════════════
// 저장 모달
// ════════════════════════════════════
document.getElementById('saveBtn').addEventListener('click', () => {
  document.getElementById('saveModal').classList.add('open');
});
document.getElementById('saveModalClose').addEventListener('click', () => {
  document.getElementById('saveModal').classList.remove('open');
});
document.getElementById('saveModal').addEventListener('click', (e) => {
  if (e.target === document.getElementById('saveModal'))
    document.getElementById('saveModal').classList.remove('open');
});

// ── 기기에 저장 (ZIP: 문서 + 사진폴더) ──
async function doSaveToDevice(customName) {
  showToast('📦 저장 파일 만드는 중...');

  const today = new Date();
  const dateStr = `${today.getFullYear()}${String(today.getMonth()+1).padStart(2,'0')}${String(today.getDate()).padStart(2,'0')}`;
  const biz = customName || document.getElementById('docName').textContent.trim() || '문서';
  const zipName = `${biz}-${dateStr}`;

  const zip = new JSZip();

  // ① 메인 문서 txt (v93 이전 방식)
  const { title, text } = buildTxtContent();
  zip.file(`${biz}-${dateStr}.txt`, text);

  // ② 사진 폴더 - 모든 페이지에서 수집
  const photoIds = [];
  const addPhotoId = id => { if (id && !photoIds.includes(id)) photoIds.push(id); };

  // 현재 페이지 DOM에서 수집
  document.querySelectorAll('.cell-photo-icon').forEach(el => addPhotoId(el.dataset.imgId));

  // 다른 페이지 pageData에서 수집 (__IMG__id 형식)
  dongs.flatMap(d => Object.values(d.pages)).forEach(rows => {
    rows.forEach(row => row.forEach(cell => {
      for (const m of String(cell).matchAll(/__IMG__([A-Za-z0-9_]+)/g)) addPhotoId(m[1]);
    }));
  });
  if (photoIds.length > 0) {
    const folder = zip.folder('사진');
    let missingCount = 0;
    for (let idx = 0; idx < photoIds.length; idx++) {
      const id = photoIds[idx];
      const { src, name } = await getImage(id);
      if (!src) { missingCount++; continue; }
      const base64 = src.replace(/^data:image\/\w+;base64,/, '');
      folder.file(`${name || ('photo_' + (idx + 1))}_${id}.jpg`, base64, { base64: true });
    }
    if (missingCount > 0) {
      showToast(`⚠️ 사진 ${missingCount}장을 찾을 수 없습니다`, 'error');
    }
  }

  // ③ 산출 멀티페이지 - HTML 표 (가로 스크롤, 한 줄 표시)
  sanPageData[currentSanPage] = getSanTableData();
  const sanPgNums = Object.keys(sanPageData).map(Number).sort((a, b) => a - b);
  let hasSanData = false;
  const escape = s => String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

  let sanBodyHtml = '';
  sanPgNums.forEach(pg => {
    const d = sanPageData[pg];
    if (!d) return;
    const hasData = d.rows && d.rows.some(row => row.some(cell => cell.trim()));
    if (hasData) hasSanData = true;

    if (sanPgNums.length > 1) sanBodyHtml += `<h3>${pg}페이지</h3>`;
    sanBodyHtml += `<table><thead><tr>`;
    d.headers.forEach(h => { sanBodyHtml += `<th>${escape(h)}</th>`; });
    sanBodyHtml += `</tr></thead><tbody>`;
    d.rows.forEach(row => {
      sanBodyHtml += `<tr>`;
      row.forEach(c => { sanBodyHtml += `<td>${escape(c)}</td>`; });
      sanBodyHtml += `</tr>`;
    });
    sanBodyHtml += `</tbody></table>`;
  });

  const sanHtml = `<!DOCTYPE html><html lang="ko"><head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>산출 - ${escape(biz)}</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  body{font-family:'Malgun Gothic',sans-serif;padding:12px;margin:0;}
  h2{margin:0 0 8px;font-size:18px;}
  .info{color:#666;margin-bottom:12px;font-size:13px;}
  .table-wrap{overflow-x:auto;border:1px solid #d1d1d6;border-radius:8px;}
  table{border-collapse:collapse;width:100%;}
  th,td{border:1px solid #888;padding:6px 8px;font-size:12px;text-align:center;white-space:nowrap;}
  th{background:#3a3a3c;color:#fff;font-weight:600;}
  tr:nth-child(even) td{background:#f5f5f7;}
  h3{margin:16px 0 6px;font-size:14px;color:#555;}
  .btn-print{position:fixed;bottom:16px;right:16px;padding:12px 20px;background:#007aff;color:#fff;border:none;border-radius:24px;font-size:14px;font-weight:600;box-shadow:0 4px 12px rgba(0,0,0,0.2);cursor:pointer;}
  @media print {
    .btn-print{display:none;}
    .table-wrap{border:none;overflow:visible;}
    body{padding:0;}
    table{width:100% !important;}
    th,td{white-space:normal;font-size:10px;padding:4px 6px;}
  }
</style></head><body>
<h2>산출 - ${escape(biz)}</h2>
<div class="info">날짜: ${dateStr}</div>
<div class="table-wrap">
${hasSanData ? sanBodyHtml : '<p style="padding:12px;color:#999;">데이터 없음</p>'}
</div>
<button class="btn-print" onclick="window.print()">📄 PDF 저장 (세로)</button>
</body></html>`;

  zip.file(`산출-${biz}-${dateStr}.html`, sanHtml);

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${zipName}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  showToast(`✅ ${zipName}.zip 저장 완료`);
}

document.getElementById('saveDeviceBtn').addEventListener('click', () => {
  document.getElementById('saveModal').classList.remove('open');
  const defaultName = document.getElementById('docName').textContent.trim() || '문서';
  document.getElementById('filenameInput').value = defaultName;
  document.getElementById('filenameModal').classList.add('open');
  setTimeout(() => document.getElementById('filenameInput').focus(), 100);
});

document.getElementById('filenameConfirmBtn').addEventListener('click', () => {
  const name = document.getElementById('filenameInput').value.trim() || document.getElementById('docName').textContent.trim() || '문서';
  document.getElementById('filenameModal').classList.remove('open');
  doSaveToDevice(name);
});

document.getElementById('filenameModalClose').addEventListener('click', () => {
  document.getElementById('filenameModal').classList.remove('open');
});

document.getElementById('filenameInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') document.getElementById('filenameConfirmBtn').click();
});

// ── 카카오톡 공유 ──
document.getElementById('saveKakaoBtn').addEventListener('click', async () => {
  const { title, blob } = buildTxtBlob();
  document.getElementById('saveModal').classList.remove('open');
  try {
    const file = new File([blob], `${title}.txt`, { type: 'text/plain' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title });
    } else if (navigator.share) {
      const text = await blob.text();
      await navigator.share({ title, text });
    } else {
      showToast('❌ 공유 기능을 지원하지 않는 브라우저입니다.', 'error');
    }
  } catch (err) {
    if (err.name !== 'AbortError') showToast('❌ 공유 실패: ' + err.message, 'error');
  }
});

// ════════════════════════════════════
// 구글 드라이브 (백엔드 API 사용)
// ════════════════════════════════════
let gFolderId   = localStorage.getItem('gdrive_folder_id')   || null;
let gFolderName = localStorage.getItem('gdrive_folder_name') || null;

// 로그인 상태 확인 및 헤더 표시
async function checkLoginStatus() {
  try {
    const res = await fetch('/api/status');
    const data = await res.json();
    updateLoginUI(data);
  } catch {}
}

function updateLoginUI(data) {
  let loginBtn = document.getElementById('loginBtn');
  if (!loginBtn) {
    loginBtn = document.createElement('button');
    loginBtn.id = 'loginBtn';
    loginBtn.className = 'login-btn';
    document.querySelector('.app-header').appendChild(loginBtn);
  }
  if (data.loggedIn) {
    loginBtn.textContent = data.email.split('@')[0];
    loginBtn.onclick = async () => {
      await fetch('/auth/logout');
      updateLoginUI({ loggedIn: false });
      showToast('로그아웃됐습니다.');
    };
  } else {
    loginBtn.textContent = '구글 로그인';
    loginBtn.onclick = () => { window.location.href = '/auth/login'; };
  }
}

// checkLoginStatus();

// 폴더 선택 UI
let folderStack = [{ id: 'root', name: '내 드라이브' }];

async function openFolderPicker() {
  const res = await fetch('/api/status');
  const status = await res.json();
  if (!status.loggedIn) {
    window.location.href = '/auth/login';
    return;
  }
  folderStack = [{ id: 'root', name: '내 드라이브' }];
  await renderFolderList('root');
  document.getElementById('folderModal').classList.add('open');
}

async function renderFolderList(parentId) {
  const listEl = document.getElementById('folderList');
  const confirmBtn = document.getElementById('folderConfirmBtn');
  listEl.innerHTML = '<div class="folder-loading">불러오는 중...</div>';
  confirmBtn.style.display = 'none';

  // 브레드크럼
  const bc = document.getElementById('folderBreadcrumb');
  bc.innerHTML = folderStack.map((f, i) =>
    `<span class="bc-item" data-idx="${i}">${f.name}</span>`
  ).join(' › ');
  bc.querySelectorAll('.bc-item').forEach(el => {
    el.addEventListener('click', async () => {
      const idx = parseInt(el.dataset.idx);
      folderStack = folderStack.slice(0, idx + 1);
      await renderFolderList(folderStack[idx].id);
    });
  });

  try {
    const url = parentId === 'root'
      ? '/api/drive/folders'
      : `/api/drive/folders/${parentId}`;
    const res = await fetch(url);
    const folders = await res.json();

    listEl.innerHTML = '';

    // 현재 폴더 선택 버튼
    const current = folderStack[folderStack.length - 1];
    confirmBtn.style.display = 'flex';
    confirmBtn.querySelector('span').nextSibling.textContent = ` "${current.name}" 에 저장`;

    if (folders.length === 0) {
      listEl.innerHTML = '<div class="folder-empty">하위 폴더 없음</div>';
      return;
    }

    folders.forEach(f => {
      const item = document.createElement('button');
      item.className = 'folder-item';
      item.innerHTML = `<span>📁</span><span>${f.name}</span><span class="folder-arrow">›</span>`;
      item.addEventListener('click', async () => {
        folderStack.push({ id: f.id, name: f.name });
        await renderFolderList(f.id);
      });
      listEl.appendChild(item);
    });
  } catch (e) {
    listEl.innerHTML = '<div class="folder-empty">폴더를 불러올 수 없습니다.</div>';
  }
}

document.getElementById('folderConfirmBtn').addEventListener('click', () => {
  const selected = folderStack[folderStack.length - 1];
  gFolderId   = selected.id;
  gFolderName = selected.name;
  localStorage.setItem('gdrive_folder_id',   gFolderId);
  localStorage.setItem('gdrive_folder_name', gFolderName);
  document.getElementById('folderModal').classList.remove('open');
  showToast(`✅ 폴더 설정: ${gFolderName}`);
  driveUpload();
});

document.getElementById('folderModalClose').addEventListener('click', () => {
  document.getElementById('folderModal').classList.remove('open');
});

// Drive 업로드
async function driveUpload() {
  const { title, text } = buildTxtContent();
  showToast('📤 드라이브에 저장 중...');
  try {
    const res = await fetch('/api/drive/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, content: text, folderId: gFolderId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    showToast(`✅ 드라이브 저장 완료 (${gFolderName})`);
  } catch (e) {
    showToast('❌ 저장 실패: ' + e.message, 'error');
  }
}


// ════════════════════════════════════
// 행 추가
// ════════════════════════════════════
document.getElementById('addRowBtn').addEventListener('click', () => {
  const tbody = document.getElementById('tableBody');
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td contenteditable="true" inputmode="text" autocorrect="on" autocapitalize="sentences" spellcheck="true"></td>
    <td contenteditable="true" inputmode="text" autocorrect="on" autocapitalize="sentences" spellcheck="true"></td>
    <td contenteditable="true" inputmode="text" autocorrect="on" autocapitalize="sentences" spellcheck="true"></td>
    <td contenteditable="true" inputmode="text" autocorrect="on" autocapitalize="sentences" spellcheck="true"></td>
  `;
  tbody.appendChild(tr);
  scheduleAutoSave();
});

// ── 페이지 삭제 (현재 동 안에서만) ──
document.getElementById('delPageBtn').addEventListener('click', async () => {
  if (memoTabs().length <= 1) {
    showToast('마지막 페이지는 삭제할 수 없습니다.', 'error');
    return;
  }
  syncCurrent();
  const deleted = currentPage;
  const rest = Object.keys(pageData).map(Number).sort((a, b) => a - b).filter(n => n !== deleted).map(n => pageData[n]);
  dongs[currentDong].pages = Object.fromEntries(rest.map((rows, i) => [i + 1, rows]));
  await showDong(currentDong, Math.min(deleted, rest.length));
  scheduleAutoSave();
  showToast(`${deleted}페이지 삭제됨`);
});

// ── 동 추가: 새 페이지 1, 2 가 생긴다 ──
document.getElementById('addDongBtn').addEventListener('click', async () => {
  syncCurrent();
  dongs.push(newDong());
  await showDong(dongs.length - 1, 1);
  document.getElementById('dongName').focus();
  scheduleAutoSave();
});

// ── 동 삭제 ──
document.getElementById('delDongBtn').addEventListener('click', async () => {
  if (dongs.length <= 1) {
    showToast('마지막 동은 삭제할 수 없습니다.', 'error');
    return;
  }
  syncCurrent();
  const label = dongs[currentDong].name.trim() || `동${currentDong + 1}`;
  if (!confirm(`「${label}」의 모든 페이지를 삭제할까요?`)) return;
  dongs.splice(currentDong, 1);
  await showDong(Math.min(currentDong, dongs.length - 1), 1);
  scheduleAutoSave();
});

// ════════════════════════════════════
// 페이지 탭 (멀티페이지)
// ════════════════════════════════════
let currentPage = 1;
const pageData = { 1: [], 2: [] }; // 현재 동의 { pageNum: rows[] }
const dongs = [{ name: '', pages: { 1: [], 2: [] } }]; // [{ name, pages }]
let currentDong = 0;
let pageLoading = false; // 표를 그리는 동안에는 화면을 저장하지 않는다

const CELL_ATTR = 'contenteditable="true" inputmode="text" autocorrect="on" autocapitalize="sentences" spellcheck="true"';

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// 칸 하나의 저장값: 글 사이에 사진을 __IMG__id 로 적는다 (사진이 여러 장이어도 모두 남는다)
function cellValue(td) {
  const parts = [];
  const walk = node => node.childNodes.forEach(c => {
    if (c.nodeType === 3) parts.push(c.textContent);
    else if (c.classList && c.classList.contains('cell-photo-icon')) parts.push(' __IMG__' + c.dataset.imgId + ' ');
    else walk(c);
  });
  walk(td);
  const text = parts.join('').replace(/[\t\r\n]+/g, ' ');
  return td.querySelector('.cell-photo-icon') ? text.replace(/ {2,}/g, ' ').trim() : text;
}

async function cellHtml(value) {
  const pieces = String(value).split(/__IMG__([A-Za-z0-9_]+)/); // 홀수 번째가 사진 id
  let html = '';
  for (let i = 0; i < pieces.length; i++) {
    if (i % 2 === 0) { html += esc(pieces[i]); continue; }
    const { src, name } = await getImage(pieces[i]);
    html += makeCellImg(pieces[i], src, name || '사진');
  }
  return `<td ${CELL_ATTR}${pieces.length > 1 ? ' style="text-align:center"' : ''}>${html}</td>`;
}

function getTableRows() {
  const rows = [];
  document.querySelectorAll('#tableBody tr').forEach(tr => {
    rows.push([...tr.querySelectorAll('td')].map(cellValue));
  });
  return rows;
}

async function loadPageRows(rows) {
  const tbody = document.getElementById('tableBody');
  if (!rows || rows.length === 0) {
    tbody.innerHTML = Array(5).fill(0).map(() =>
      `<tr>
        <td contenteditable="true" inputmode="text" autocorrect="on" autocapitalize="sentences" spellcheck="true"></td>
        <td contenteditable="true" inputmode="text" autocorrect="on" autocapitalize="sentences" spellcheck="true"></td>
        <td contenteditable="true" inputmode="text" autocorrect="on" autocapitalize="sentences" spellcheck="true"></td>
        <td contenteditable="true" inputmode="text" autocorrect="on" autocapitalize="sentences" spellcheck="true"></td>
      </tr>`
    ).join('');
    return;
  }
  pageLoading = true;
  try {
    const trs = [];
    for (const row of rows) {
      const tr = document.createElement('tr');
      const cells = [];
      for (const cell of row) cells.push(await cellHtml(cell));
      tr.innerHTML = cells.join('');
      trs.push(tr);
    }
    tbody.replaceChildren(...trs);
  } finally {
    pageLoading = false;
  }
  bindImgClick();
}

function switchToPage(pageNum) {
  syncCurrent();
  currentPage = pageNum;
  loadPageRows(pageData[currentPage] || []);
  scheduleAutoSave();
}

function memoTabs() {
  return [...document.querySelectorAll('#memoTabsScroll .tab:not(.add-tab)')];
}

function bindTabClick(tab) {
  tab.addEventListener('click', () => {
    const pg = parseInt(tab.dataset.page);
    if (pg === currentPage) return;
    memoTabs().forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    switchToPage(pg);
  });
}

document.querySelectorAll('#memoTabsScroll .tab:not(.add-tab)').forEach(bindTabClick);

document.getElementById('addPageBtn').addEventListener('click', () => {
  const scroll = document.getElementById('memoTabsScroll');
  const addBtn = document.getElementById('addPageBtn');
  const count = memoTabs().length + 1;
  pageData[count] = [];
  const newTab = document.createElement('button');
  newTab.className = 'tab';
  newTab.dataset.page = count;
  newTab.textContent = count;
  bindTabClick(newTab);
  scroll.insertBefore(newTab, addBtn);
  memoTabs().forEach(t => t.classList.remove('active'));
  newTab.classList.add('active');
  switchToPage(count);
});

// ════════════════════════════════════
// 음성인식
// ════════════════════════════════════
const recordBtn = document.getElementById('recordBtn');
const recordBtn2 = document.getElementById('recordBtn2');
let isRecording = false;
let recognition = null;
let lastFocusedCell = null;
let lastFocusedTarget = null; // 셀 또는 제목

document.addEventListener('focusin', (e) => {
  if (e.target.closest('td[contenteditable]')) {
    lastFocusedCell = e.target.closest('td[contenteditable]');
    lastFocusedTarget = lastFocusedCell;
  } else if (e.target.id === 'docName' || e.target.id === 'dongName') {
    lastFocusedTarget = e.target;
  }
});

function initRecognition() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    showToast('❌ 크롬 브라우저에서만 음성인식이 가능합니다.', 'error');
    return null;
  }
  const r = new SR();
  r.lang = 'ko-KR';
  r.continuous = true;
  r.interimResults = false;
  r.onresult = (e) => {
    const text = e.results[e.results.length - 1][0].transcript.trim();
    insertTextToCell(text);
    scheduleAutoSave();
  };
  r.onerror = (e) => {
    if (e.error !== 'aborted') showToast('음성인식 오류: ' + e.error, 'error');
  };
  r.onend = () => { if (isRecording) r.start(); };
  return r;
}

function insertTextToCell(text) {
  const target = lastFocusedTarget || lastFocusedCell || document.querySelector('td[contenteditable]');
  if (!target) return;

  // input 요소인 경우 (dongName)
  if (target.tagName === 'INPUT') {
    target.value = target.value ? target.value + ' ' + text : text;
    scheduleAutoSave();
    return;
  }

  // contenteditable (cell 또는 docName)
  if (target.querySelector('.cell-photo-icon')) {
    target.appendChild(document.createTextNode(' ' + text)); // 글만 덧붙여 사진을 남긴다
  } else {
    const current = target.textContent;
    target.textContent = current ? current + ' ' + text : text;
  }
  const range = document.createRange();
  const sel = window.getSelection();
  range.selectNodeContents(target);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
  if (target.id === 'docName') scheduleAutoSave();
}

function syncMicBtns() {
  document.querySelectorAll('.record-btn').forEach(b => {
    b.classList.toggle('recording', isRecording);
    b.textContent = isRecording ? '⏹' : '🎤';
  });
}

// 200ms마다 강제 동기화
setInterval(syncMicBtns, 200);

recordBtn.addEventListener('click', toggleRecording);

function toggleRecording() {
  isRecording = !isRecording;
  if (isRecording) {
    recognition = initRecognition();
    if (!recognition) { isRecording = false; return; }
    recognition.start();
    syncMicBtns();
    showRecordingIndicator(true);
  } else {
    if (recognition) { recognition.onend = null; recognition.stop(); recognition = null; }
    syncMicBtns();
    showRecordingIndicator(false);
  }
}

function showRecordingIndicator(on) {
  let indicator = document.getElementById('recIndicator');
  if (!indicator) {
    indicator = document.createElement('span');
    indicator.id = 'recIndicator';
    indicator.textContent = '● REC';
    document.querySelector('.app-header').prepend(indicator);
  }
  indicator.style.display = on ? 'flex' : 'none';
}

// ════════════════════════════════════
// 사진 삽입
// ════════════════════════════════════
function makeCellImg(id, src, name) {
  const label = name || '사진';
  return `<span class="cell-photo-icon" contenteditable="false" data-img-id="${esc(id)}" data-img-src="${esc(src)}" data-img-name="${esc(label)}" title="${esc(label)}">📷 <span class="photo-name">${esc(label)}</span></span>`;
}

function bindImgClick() {
  document.querySelectorAll('.cell-photo-icon').forEach(el => {
    el.onclick = () => {
      document.getElementById('imgModalSrc').src = el.dataset.imgSrc;
      document.getElementById('imgModalName').textContent = el.dataset.imgName || '사진';
      document.getElementById('imgModal').classList.add('open');
    };
  });
}

document.getElementById('imgModalClose').addEventListener('click', () => {
  document.getElementById('imgModal').classList.remove('open');
});
document.getElementById('imgModal').addEventListener('click', (e) => {
  if (e.target === document.getElementById('imgModal'))
    document.getElementById('imgModal').classList.remove('open');
});

// { dataURL, srcW, srcH } 반환. srcW/srcH 는 압축 전 원본 해상도.
function compressImage(file, maxPx, quality) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const image = new Image();
      image.onload = () => {
        const srcW = image.width, srcH = image.height;
        let w = srcW, h = srcH;
        if (w > maxPx || h > maxPx) {
          if (w > h) { h = Math.round(h * maxPx / w); w = maxPx; }
          else       { w = Math.round(w * maxPx / h); h = maxPx; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(image, 0, 0, w, h);
        resolve({ dataURL: canvas.toDataURL('image/jpeg', quality), srcW, srcH });
      };
      image.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

document.getElementById('photoBtn').addEventListener('click', () => {
  document.getElementById('photoModal').classList.add('open');
});
document.getElementById('photoCameraBtn').addEventListener('click', () => {
  document.getElementById('photoModal').classList.remove('open');
  document.getElementById('photoInput').click();
});
document.getElementById('photoGalleryBtn').addEventListener('click', () => {
  document.getElementById('photoModal').classList.remove('open');
  document.getElementById('photoGalleryInput').click();
});
document.getElementById('photoModalClose').addEventListener('click', () => {
  document.getElementById('photoModal').classList.remove('open');
});

async function handlePhotoFile(e) {
  const files = Array.from(e.target.files || []);
  if (files.length === 0) return;

  // 촬영분에만 원본 해상도·용량을 완료 토스트에 표시한다
  const fromCamera = e.target.id === 'photoInput';

  const cell = lastFocusedCell || document.querySelector('td[contenteditable]');
  if (!cell) {
    showToast('❌ 먼저 셀을 선택해주세요.', 'error');
    e.target.value = '';
    return;
  }

  let successCount = 0;
  let lastOrig = null;
  for (const file of files) {
    const imgCounter = (parseInt(localStorage.getItem('imgCounter') || '0')) + 1;
    localStorage.setItem('imgCounter', imgCounter);
    const imgName = String(imgCounter);

    // 초대용량은 canvas 디코딩에서 메모리가 터지므로 건너뛴다
    if (file.size > 10 * 1024 * 1024) {
      showToast('❌ 10MB 초과 사진 건너뜀', 'error');
      continue;
    }

    showToast(`📷 사진 처리 중... (${successCount + 1}/${files.length})`);
    // ZIP 사진/ 폴더용 고화질 축소본. PDF 삽입용 축소는 변환기가 따로 한다.
    const { dataURL: compressed, srcW, srcH } = await compressImage(file, 2048, 0.92);

    // 카메라가 넘겨준 원본이 실제로 몇 픽셀·몇 KB인지 확인용
    if (fromCamera) {
      lastOrig = `${srcW}×${srcH}, ${Math.round(file.size / 1024)}KB`;
      console.log('[촬영 원본]', { w: srcW, h: srcH, bytes: file.size, type: file.type });
    }

    const id = Date.now().toString() + '_' + successCount;

    try {
      await idbSet('images', id, { src: compressed, name: imgName });
    } catch (err) {
      if (err && err.name === 'QuotaExceededError') {
        await autoBackupAndReset();
        showToast('❌ 기기 저장공간 부족: 백업 후 새 문서로 시작합니다', 'error');
      } else {
        showToast('❌ 저장 실패: ' + (err.message || ''), 'error');
      }
      break;
    }

    // 셀에 사진 추가 (기존 내용 유지하면서 append)
    const tmp = document.createElement('span');
    tmp.innerHTML = makeCellImg(id, compressed, imgName);
    cell.appendChild(tmp.firstChild);
    cell.appendChild(document.createTextNode(' '));
    successCount++;
  }

  bindImgClick();
  scheduleAutoSave();
  if (successCount > 0) {
    showToast(lastOrig
      ? `✅ ${successCount}장 삽입 · 촬영원본 ${lastOrig}`
      : `✅ 사진 ${successCount}장 삽입 완료`);
  }
  e.target.value = '';
}
document.getElementById('photoInput').addEventListener('change', handlePhotoFile);
document.getElementById('photoGalleryInput').addEventListener('change', handlePhotoFile);

// ════════════════════════════════════
// 산출 멀티페이지
// ════════════════════════════════════
const DEFAULT_SAN_HEADERS = ['층', '소화기', '주방자동소화장치', '점검결과', '피난기구'];
let currentSanPage = 1;
const sanPageData = {}; // { pageNum: { headers:[], rows:[] } }

function getSanTableData() {
  const headers = [...document.querySelectorAll('#sanChulHeadRow th')].map(th => th.textContent);
  const rows    = [...document.querySelectorAll('#sanChulBody tr')].map(tr =>
    [...tr.querySelectorAll('td')].map(td => td.textContent)
  );
  return { headers, rows };
}

function loadSanPageData(data) {
  const headers = data?.headers || DEFAULT_SAN_HEADERS;
  const colCount = headers.length;
  const headRow = document.getElementById('sanChulHeadRow');
  headRow.innerHTML = headers.map(h =>
    `<th contenteditable="true" inputmode="text" spellcheck="false">${esc(h)}</th>`
  ).join('');
  const sanBody = document.getElementById('sanChulBody');
  const emptyRow = () =>
    `<tr>${Array(colCount).fill('<td contenteditable="true" inputmode="numeric"></td>').join('')}</tr>`;

  const rows = data?.rows;
  const hasData = rows && rows.length > 0 && rows.some(r => r.length > 0);
  if (hasData) {
    // 모든 행의 셀 수를 헤더에 맞춰 정규화
    sanBody.innerHTML = rows.map(row => {
      const cells = Array(colCount).fill('').map((_, i) => row[i] ?? '');
      return `<tr>${cells.map(cell => `<td contenteditable="true" inputmode="numeric">${esc(cell)}</td>`).join('')}</tr>`;
    }).join('');
  } else {
    sanBody.innerHTML = Array(3).fill(null).map(emptyRow).join('');
  }
}

function switchToSanPage(pageNum) {
  sanPageData[currentSanPage] = getSanTableData();
  currentSanPage = pageNum;
  loadSanPageData(sanPageData[currentSanPage]);
  scheduleAutoSave();
}

function bindSanTabClick(tab) {
  tab.addEventListener('click', () => {
    const pg = parseInt(tab.dataset.scPage);
    if (pg === currentSanPage) return;
    document.querySelectorAll('.sc-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    switchToSanPage(pg);
  });
}

document.querySelectorAll('.sc-tab').forEach(bindSanTabClick);

document.getElementById('addSanPageBtn').addEventListener('click', () => {
  const scroll = document.getElementById('sanTabsScroll');
  const addBtn = document.getElementById('addSanPageBtn');
  const count  = document.querySelectorAll('.sc-tab').length + 1;
  const newTab = document.createElement('button');
  newTab.className = 'tab sc-tab';
  newTab.dataset.scPage = count;
  newTab.textContent = count;
  bindSanTabClick(newTab);
  scroll.insertBefore(newTab, addBtn);
  document.querySelectorAll('.sc-tab').forEach(t => t.classList.remove('active'));
  newTab.classList.add('active');
  switchToSanPage(count);
});

document.getElementById('delSanPageBtn').addEventListener('click', async () => {
  const allTabs = [...document.querySelectorAll('.sc-tab')];
  if (allTabs.length <= 1) {
    showToast('마지막 페이지는 삭제할 수 없습니다.', 'error');
    return;
  }
  const deletedPage = currentSanPage;
  const activeTab = document.querySelector(`.sc-tab[data-sc-page="${deletedPage}"]`);
  if (activeTab) activeTab.remove();
  delete sanPageData[deletedPage];

  const remaining = [...document.querySelectorAll('.sc-tab')]
    .sort((a, b) => parseInt(a.dataset.scPage) - parseInt(b.dataset.scPage));
  const newData = {};
  remaining.forEach((tab, i) => {
    const oldNum = parseInt(tab.dataset.scPage);
    const newNum = i + 1;
    if (sanPageData[oldNum]) newData[newNum] = sanPageData[oldNum];
    tab.dataset.scPage = newNum;
    tab.textContent = newNum;
  });
  Object.keys(sanPageData).forEach(k => delete sanPageData[k]);
  Object.assign(sanPageData, newData);

  currentSanPage = Math.min(deletedPage, remaining.length);
  remaining.forEach(tab => {
    tab.classList.toggle('active', parseInt(tab.dataset.scPage) === currentSanPage);
  });
  loadSanPageData(sanPageData[currentSanPage]);
  scheduleAutoSave();
  showToast(`산출 ${deletedPage}페이지 삭제됨`);
});

// ── Service Worker 등록 ──
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// ── 홈 화면 설치 안내 (최초 1회) ──
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  if (!localStorage.getItem('pwa_prompted')) {
    showToast('📲 홈 화면에 추가하면 데이터가 안전하게 보관됩니다.');
    localStorage.setItem('pwa_prompted', '1');
  }
});

// ════════════════════════════════════
// 문서 이름 편집
// ════════════════════════════════════
const docName = document.getElementById('docName');
docName.contentEditable = 'true';
docName.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); docName.blur(); }
});

// ════════════════════════════════════
// 산출하기
// ════════════════════════════════════
let isSanChulMode = false;
let lastFocusedSanCell = null;

function setMode(sanChul) {
  isSanChulMode = sanChul;
  const memoArea      = document.querySelector('.memo-area');
  const sanArea       = document.getElementById('sanChulArea');
  const sanToolbar    = document.getElementById('sanChulToolbar');
  const pageTabsRow   = document.getElementById('pageTabsRow');
  const sanPageTabsRow = document.getElementById('sanPageTabsRow');

  document.getElementById('memoModeBtn').classList.toggle('active', !sanChul);
  document.getElementById('sanChulBtn').classList.toggle('active', sanChul);

  const scBtns = document.querySelectorAll('.sc-num-btn');
  if (sanChul) {
    memoArea.style.display       = 'none';
    sanArea.style.display        = 'flex';
    sanToolbar.style.display     = 'flex';
    pageTabsRow.style.display    = 'none';
    document.getElementById('dongRow').style.display = 'none';
    sanPageTabsRow.style.display = 'flex';
    scBtns.forEach(b => b.style.display = 'flex');
  } else {
    memoArea.style.display       = 'flex';
    sanArea.style.display        = 'none';
    sanToolbar.style.display     = 'none';
    pageTabsRow.style.display    = 'flex';
    document.getElementById('dongRow').style.display = 'flex';
    sanPageTabsRow.style.display = 'none';
    scBtns.forEach(b => b.style.display = 'none');
  }
}

document.getElementById('memoModeBtn').addEventListener('click', () => setMode(false));
document.getElementById('sanChulBtn').addEventListener('click',  () => setMode(true));

// 산출 셀 포커스 기억
document.getElementById('sanChulArea').addEventListener('focusin', (e) => {
  if (e.target.tagName === 'TD') {
    document.querySelectorAll('.sanchul-table td.selected').forEach(td => td.classList.remove('selected'));
    e.target.classList.add('selected');
    lastFocusedSanCell = e.target;
  }
});
document.getElementById('sanChulArea').addEventListener('input', scheduleAutoSave);

// + 셀 숫자 증가
document.getElementById('scPlus').addEventListener('click', () => {
  if (!lastFocusedSanCell) return;
  const text = lastFocusedSanCell.textContent.trim();
  if (text !== '' && isNaN(Number(text))) return;
  const val = Number(text) || 0;
  lastFocusedSanCell.textContent = val + 1;
  scheduleAutoSave();
});

// - 셀 숫자 감소
document.getElementById('scMinus').addEventListener('click', () => {
  if (!lastFocusedSanCell) return;
  const text = lastFocusedSanCell.textContent.trim();
  if (text !== '' && isNaN(Number(text))) return;
  const val = Number(text) || 0;
  lastFocusedSanCell.textContent = val - 1;
  scheduleAutoSave();
});

// 행 추가
document.getElementById('scAddRow').addEventListener('click', () => {
  const tbody = document.getElementById('sanChulBody');
  const colCount = document.querySelectorAll('#sanChulHeadRow th').length;
  const tr = document.createElement('tr');
  for (let i = 0; i < colCount; i++) {
    const td = document.createElement('td');
    td.contentEditable = 'true';
    td.setAttribute('inputmode', 'numeric');
    tr.appendChild(td);
  }
  tbody.appendChild(tr);
  scheduleAutoSave();
});

// 열 추가
document.getElementById('scAddCol').addEventListener('click', () => {
  const head = document.getElementById('sanChulHeadRow');
  const th = document.createElement('th');
  th.contentEditable = 'true';
  th.setAttribute('inputmode', 'text');
  th.spellcheck = false;
  th.textContent = '열' + (head.children.length + 1);
  head.appendChild(th);
  document.querySelectorAll('#sanChulBody tr').forEach(tr => {
    const td = document.createElement('td');
    td.contentEditable = 'true';
    td.setAttribute('inputmode', 'numeric');
    tr.appendChild(td);
  });
  scheduleAutoSave();
});
