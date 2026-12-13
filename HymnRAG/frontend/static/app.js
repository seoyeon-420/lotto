
const bookList = document.querySelector('#bookList');
const bookSearch = document.querySelector('#bookSearch');
const configTabs = document.querySelector('#configTabs');
const weightRows = document.querySelector('#weightRows');
const addSectionBtn = document.querySelector('#addSectionBtn');
const weightTotal = document.querySelector('#weightTotal');
const weightHelp = document.querySelector('#weightHelp');
const dateInput = document.querySelector('#dateInput');
const submitBtn = document.querySelector('#submitBtn');
const statusEl = document.querySelector('#status');
const resultsEl = document.querySelector('#results');
const tabList = document.querySelector('#tabs');
const songResults = document.querySelector('#songResults');

let selectedBook = null;
let books = [];
let current = null;
let activePosition = '입당';
let activeConfigPosition = '입당';

// 성가책 표시 이름
const BOOK_NAMES = {
  childrenDB: '어린이미사'
};

const positions = ['입당', '봉헌', '성체', '파견'];

const availableSections = [
  'celebration',
  '입당송',
  '본기도',
  '제1독서',
  '제2독서',
  '화답송',
  '복음 환호송',
  '복음',
  '영성체송'
];

const sectionLabel = section =>
  section === 'celebration' ? '전례명' : section;

// 기본 가중치
const configs = {
  '입당': [
    { section: '입당송', weight: 100 }
  ],
  '봉헌': [
    { section: '본기도', weight: 100 }
  ],
  '성체': [
    { section: '영성체송', weight: 100 }
  ],
  '파견': [
    { section: '복음', weight: 100 }
  ]
};

// HTML 요소 생성
function el(tag, cls, content) {
  const node = document.createElement(tag);

  if (cls) node.className = cls;

  if (content !== undefined) {
    node.textContent = String(content);
  }

  return node;
}

// =====================================
// 1. 전례문 가중치 설정
// =====================================

function renderConfig() {
  configTabs.replaceChildren();

  for (const position of positions) {
    const button = el(
      'button',
      'config-tab' +
        (position === activeConfigPosition ? ' active' : ''),
      position
    );

    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.setAttribute(
      'aria-selected',
      String(position === activeConfigPosition)
    );

    button.addEventListener('click', () => {
      activeConfigPosition = position;
      renderConfig();
    });

    configTabs.append(button);
  }

  const rows = configs[activeConfigPosition];
  weightRows.replaceChildren();

  rows.forEach((row, index) => {
    const wrapper = el('div', 'weight-row');

    const select = el('select', 'section-select');

    select.setAttribute(
      'aria-label',
      `${activeConfigPosition} ${index + 1}번째 전례문`
    );

    for (const section of availableSections) {
      const option = el(
        'option',
        '',
        sectionLabel(section)
      );

      option.value = section;

      option.disabled = rows.some(
        (other, j) =>
          j !== index && other.section === section
      );

      select.append(option);
    }

    select.value = row.section;

    select.addEventListener('change', () => {
      row.section = select.value;
      renderConfig();
    });

    const box = el('div', 'weight-input-box');
    const input = el('input', 'weight-input');

    input.type = 'number';
    input.min = '0';
    input.max = '100';
    input.step = '1';
    input.value = row.weight;

    input.setAttribute(
      'aria-label',
      `${activeConfigPosition} ${sectionLabel(row.section)} 비율`
    );

    input.addEventListener('input', () => {
      row.weight =
        input.value === '' ? null : Number(input.value);

      updateWeightState();
    });

    box.append(input, el('span', '', '%'));
    wrapper.append(select, box);

    if (rows.length > 1) {
      const remove = el('button', 'remove-section', '×');

      remove.type = 'button';
      remove.title = '이 항목 삭제';

      remove.setAttribute(
        'aria-label',
        `${index + 1}번째 항목 삭제`
      );

      remove.addEventListener('click', () => {
        rows.splice(index, 1);
        renderConfig();
      });

      wrapper.append(remove);
    }

    weightRows.append(wrapper);
  });

  updateWeightState();
}

function updateWeightState() {
  const rows = configs[activeConfigPosition];

  const total = rows.reduce(
    (sum, row) =>
      sum + (row.weight === null ? 0 : row.weight),
    0
  );

  weightTotal.textContent = `${total}%`;

  const valid =
    rows.every(
      row =>
        Number.isInteger(row.weight) &&
        row.weight >= 0 &&
        row.weight <= 100
    ) &&
    total === 100 &&
    rows.some(row => row.weight > 0);

  weightTotal.classList.toggle('invalid', !valid);

  weightHelp.textContent = valid
    ? '설정이 유효합니다.'
    : '이 순서의 가중치 합계를 100%로 맞춰 주세요.';

  addSectionBtn.disabled = rows.length >= 4;

  addSectionBtn.textContent =
    rows.length >= 4
      ? '전례문은 최대 4개까지 추가할 수 있습니다'
      : '＋ 전례 추가하기';
}

function collectConfigs() {
  const output = {};

  for (const position of positions) {
    const rows = configs[position];

    const total = rows.reduce(
      (sum, row) =>
        sum + (row.weight === null ? 0 : row.weight),
      0
    );

    const invalidWeight = rows.some(
      row =>
        !Number.isInteger(row.weight) ||
        row.weight < 0 ||
        row.weight > 100
    );

    const hasDuplicate =
      new Set(rows.map(row => row.section)).size !==
      rows.length;

    if (
      total !== 100 ||
      invalidWeight ||
      hasDuplicate
    ) {
      throw new Error(
        `${position}의 전례문과 반영 비율을 확인해 주세요. ` +
        '합계는 100%여야 합니다.'
      );
    }

    // NEW:
    // 0% 가중치 항목도 서버에 전달한다.
    // 추천 순위에는 반영되지 않지만
    // 개별 의미 유사도는 분석할 수 있다.
    output[position] = Object.fromEntries(
      rows.map(row => [
        row.section,
        row.weight / 100
      ])
    );
  }

  return output;
}

addSectionBtn.addEventListener('click', () => {
  const rows = configs[activeConfigPosition];

  if (rows.length >= 4) return;

  const next = availableSections.find(
    section =>
      !rows.some(row => row.section === section)
  );

  if (next) {
    rows.push({
      section: next,
      weight: 0
    });

    renderConfig();
  }
});

// =====================================
// 2. 성가책 목록
// =====================================

function renderBooks(filter = '') {
  bookList.replaceChildren();

  const options = books.map(name => ({
    value: name,
    label: BOOK_NAMES[name] || name
  }));

  const filtered = options.filter(option =>
    option.label
      .toLowerCase()
      .includes(filter.toLowerCase())
  );

  for (const item of filtered) {
    const button = el(
      'button',
      'book' +
        (selectedBook === item.value ? ' active' : '')
    );

    button.type = 'button';
    button.dataset.book = item.value;

    button.append(
      el('span', 'book-icon', '▣'),
      el('span', '', item.label)
    );

    button.addEventListener('click', () => {
      if (selectedBook === item.value) return;

      selectedBook = item.value;

      renderBooks(bookSearch.value);
      CategoryBrowser.setBook(selectedBook);

      current = null;
      resultsEl.classList.add('hidden');
      statusEl.textContent = '';
    });

    bookList.append(button);
  }
}

async function loadBooks() {
  try {
    const response = await fetch('/api/books');

    if (!response.ok) {
      throw new Error(
        '성가책 목록을 불러오지 못했습니다.'
      );
    }

    const data = await response.json();

    books = data.books || [];

    selectedBook =
      books.length > 0 ? books[0] : null;

  } catch (error) {
    books = [];
    selectedBook = null;

    console.error(
      '성가책 목록 불러오기 실패:',
      error
    );
  }

  renderBooks();
  CategoryBrowser.setBook(selectedBook);
}

// =====================================
// 3. 날짜 검증
// =====================================

function validDate(date) {
  if (!/^\d{8}$/.test(date)) return false;

  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(4, 6));
  const day = Number(date.slice(6, 8));

  const parsed = new Date(
    Date.UTC(year, month - 1, day)
  );

  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() + 1 === month &&
    parsed.getUTCDate() === day
  );
}

// =====================================
// 4. NEW: 전례문별 의미 유사도 표시
// =====================================

function renderSectionSimilarity(song, card) {
  const sectionScores = song.section_similarity;

  // 서버에서 분석 정보가 전달되지 않은 경우
  if (
    !sectionScores ||
    typeof sectionScores !== 'object' ||
    Object.keys(sectionScores).length === 0
  ) {
    return;
  }

  const wrapper = el(
    'div',
    'section-similarity'
  );

  wrapper.style.marginTop = '16px';
  wrapper.style.paddingTop = '12px';
  wrapper.style.borderTop =
    '1px solid rgba(128,128,128,0.2)';

  const heading = el(
    'div',
    '',
    '전례문별 의미 유사도'
  );

  heading.style.fontWeight = '600';
  heading.style.fontSize = '14px';
  heading.style.marginBottom = '12px';

  wrapper.append(heading);

  for (const [section, data] of Object.entries(
    sectionScores
  )) {
    const score = Number(data.display_score);

    if (!Number.isFinite(score)) continue;

    // 실제 코사인 유사도 환산 점수는 유지하고
    // 막대그래프의 너비만 0~100% 범위로 제한
    const barWidth = Math.max(
      0,
      Math.min(100, score)
    );

    const item = el('div', '');

    item.style.marginBottom = '13px';

    const labelRow = el('div', '');

    labelRow.style.display = 'flex';
    labelRow.style.justifyContent = 'space-between';
    labelRow.style.alignItems = 'center';
    labelRow.style.gap = '12px';
    labelRow.style.marginBottom = '6px';

    const name = el(
      'span',
      '',
      sectionLabel(section)
    );

    name.style.fontSize = '13px';

    const scoreText = el(
      'strong',
      '',
      `${score.toFixed(1)}점`
    );

    scoreText.style.fontSize = '13px';
    scoreText.style.whiteSpace = 'nowrap';

    labelRow.append(name, scoreText);

    const barBackground = el('div', '');

    barBackground.style.width = '100%';
    barBackground.style.height = '9px';
    barBackground.style.backgroundColor =
      '#e5e7eb';
    barBackground.style.borderRadius = '999px';
    barBackground.style.overflow = 'hidden';

    const bar = el('div', '');

    bar.style.width = `${barWidth}%`;
    bar.style.height = '100%';
    bar.style.backgroundColor = '#5487c8';
    bar.style.borderRadius = '999px';

    barBackground.append(bar);

    item.append(
      labelRow,
      barBackground
    );

    wrapper.append(item);
  }

  const note = el(
    'div',
    '',
    'BGE-M3 의미 유사도를 100배 환산한 점수이며, ' +
    '실제 적합 확률을 의미하지 않습니다.'
  );

  note.style.fontSize = '11px';
  note.style.color = '#888';
  note.style.lineHeight = '1.5';
  note.style.marginTop = '5px';

  wrapper.append(note);
  card.append(wrapper);
}

// =====================================
// 5. 추천 결과 화면
// =====================================

function renderResults() {
  if (!current) return;

  document.querySelector(
    '#resultTitle'
  ).textContent =
    current.celebration ||
    '매일미사 성가 추천';

  document.querySelector(
    '#resultDate'
  ).textContent = current.date;

  document.querySelector(
    '#resultNote'
  ).textContent = [
    current.note,
    current.book_filter_note
  ]
    .filter(Boolean)
    .join(' ');

  // 입당·봉헌·성체·파견 탭
  tabList.replaceChildren();

  for (const position of positions) {
    const button = el(
      'button',
      'tab' +
        (position === activePosition ? ' active' : ''),
      position
    );

    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.setAttribute(
      'aria-selected',
      String(position === activePosition)
    );

    button.addEventListener('click', () => {
      activePosition = position;
      renderResults();
    });

    tabList.append(button);
  }

  songResults.replaceChildren();

  const group =
    current.results?.[activePosition] || {};

  const used = (group.used_sections || [])
    .map(sectionLabel)
    .join(' · ');

  songResults.append(
    el(
      'div',
      'used-sections',
      `검색 참조 항목: ${used || '정보 없음'}`
    )
  );

  const songs = group.songs || [];

  if (!songs.length) {
    songResults.append(
      el(
        'p',
        'result-note',
        '해당 조건에서 표시할 검색 후보가 없습니다.'
      )
    );
    return;
  }

  for (const song of songs) {
    const card = el('article', 'song');

    // 성가 번호 표시
    const hymnNumber = String(
      song.hymn_id || ''
    )
      .split(':')
      .pop();

    card.append(
      el(
        'h3',
        '',
        `${hymnNumber}. ${song.title || '성가'}`
      )
    );

    // 카테고리만 표시
    const category = Array.isArray(song.category)
      ? song.category.join(', ')
      : (song.category || '-');

    card.append(
      el(
        'div',
        'meta',
        `카테고리: ${category}`
      )
    );

    // NEW:
    // 성가마다 전례문별 독립 유사도 표시
    renderSectionSimilarity(song, card);

    songResults.append(card);
  }
}

// =====================================
// 6. 추천 요청
// =====================================

async function submit() {
  const date = dateInput.value.trim();

  if (!validDate(date)) {
    statusEl.textContent =
      '날짜를 YYYYMMDD 형식의 유효한 숫자 ' +
      '8자리로 입력해 주세요.';

    statusEl.className = 'status error';
    dateInput.focus();
    return;
  }

  if (!selectedBook) {
    statusEl.textContent =
      '성가책을 먼저 선택해 주세요.';
    statusEl.className = 'status error';
    return;
  }

  let searchConfig;

  try {
    searchConfig = collectConfigs();
  } catch (error) {
    statusEl.textContent = error.message;
    statusEl.className = 'status error';
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = '검색 중...';

  statusEl.className = 'status';
  statusEl.textContent =
    '매일미사를 읽고 성가를 찾아보고 있어요 . . . ' +
    '(최대 5분 소요)';

  try {
    const response = await fetch(
      '/api/recommend',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          date,
          search_config: searchConfig,
          book: selectedBook
        })
      }
    );

    // 오류 응답이 JSON이 아닐 때도 처리
    const responseText = await response.text();

    let data;

    try {
      data = JSON.parse(responseText);
    } catch {
      throw new Error(
        `서버 응답 오류 (HTTP ${response.status}). ` +
        '서버 로그를 확인해 주세요.'
      );
    }

    if (!response.ok) {
      throw new Error(
        data.error || '검색에 실패했습니다.'
      );
    }

    current = data;
    activePosition = '입당';

    renderResults();
    resultsEl.classList.remove('hidden');

    statusEl.textContent =
      '추천 검색이 완료되었습니다.';

    resultsEl.scrollIntoView({
      behavior: 'smooth',
      block: 'start'
    });

  } catch (error) {
    statusEl.textContent = error.message;
    statusEl.className = 'status error';

  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = '추천받기';
  }
}

// =====================================
// 7. 이벤트 및 초기화
// =====================================

dateInput.addEventListener('input', () => {
  dateInput.value = dateInput.value
    .replace(/\D/g, '')
    .slice(0, 8);
});

bookSearch.addEventListener('input', () => {
  renderBooks(bookSearch.value);
});

submitBtn.addEventListener('click', submit);

// 기존 전례문 설정 초기화
renderConfig();

// 성가 카테고리 탐색 초기화
CategoryBrowser.init();

// 성가책 목록 불러오기
loadBooks();
