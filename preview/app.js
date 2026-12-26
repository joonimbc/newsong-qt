(() => {
  'use strict';

  const STORAGE_PREFIX = 'qt_entry_';
  const PREFS_KEY = 'qt_user_prefs_v2';
  const NOTIFY_KEY = 'qt_notify_prefs_v1';
  const ANON_ID_KEY = 'qt_anon_id_v1';
  const COACH_KEY_STORAGE = 'qt_coach_key_v1';
  const FONT_STEPS = ['sm', 'md', 'lg'];
  const FONT_LABELS = { sm: '가-', md: '가', lg: '가+' };
  const LANG_MODES = ['ko', 'fbv', 'en', 'both'];
  const EN_VERSIONS = ['fbv', 'bsb'];
  const LEVELS = ['easy', 'medium', 'advanced'];
  const QT_MODES = ['story', 'discovery', 'study'];
  const STUDY_MARKS = ['god', 'key', 'promise', 'contrast'];
  const AUDIO_VOICES = ['male', 'female'];
  const AUDIO_SPEEDS = [1, 1.5, 2, 2.5, 3];
  const LEVEL_INFO = {
    easy: { label: '쉬운', desc: '처음 믿는 분을 위한 질문 · 본문에서 바로 찾을 수 있어요' },
    medium: { label: '중간', desc: '성도·집사님을 위한 질문 · 관찰과 해석을 균형 있게' },
    advanced: { label: '고급', desc: '깊이 묵상하는 분을 위한 질문 · 구조, 맥락, 그리스도와의 연결까지' }
  };

  const state = {
    schedule: null,
    day: null,
    entry: null,
    prefs: {
      theme: 'light',
      font: 'md',
      lang: 'ko',
      enVer: 'fbv',
      level: 'medium',
      mode: 'discovery',
      voice: 'male',
      speed: 1,
      bgmVol: 0.35
    },
    studyActiveMark: 'god',
    studyMarkScope: 'verse',
    studySplitMode: false,
    studyActiveKeyword: '',
    studyPhase: 'obs',
    studyDigestFolded: false,
    activeNavTab: 'qt',
    storySpeaking: false,
    storyAudioEl: null,
    storyUsingSpeechFallback: false,
    bgm: {
      playing: false,
      classicEl: null,
      tracks: [
        { id: 'qt-piano-dawn', title: '고요한 피아노 · 새벽', file: '../data/bgm/qt-piano-dawn.mp3' },
        { id: 'qt-piano-cello', title: '피아노와 첼로 · 깊은 묵상', file: '../data/bgm/qt-piano-cello.mp3' },
        { id: 'qt-guitar-flute', title: '기타와 플루트 · 평안한 쉼', file: '../data/bgm/qt-guitar-flute.mp3' },
        { id: 'qt-organ-worship', title: '잔잔한 오르간 · 예배의 숨결', file: '../data/bgm/qt-organ-worship.mp3' }
      ],
      classicIndex: -1
    },
    deferredInstallPrompt: null,
    saveTimer: null,
    toastTimer: null,
    breathTimer: null,
    calendarMonth: '',
    selectedCalendarDate: '',
    memoryDismissed: false,
    manualExpanded: new Set(),
    speaking: false,
    speakingNum: null,
    audioEl: null,
    usingSpeechFallback: false,
    feedbackCategory: 'suggestion',
    notifyPreviewKind: 'morning',
    notify: {
      enabled: false,
      morningEnabled: true,
      morningTime: '07:00',
      eveningEnabled: true,
      eveningTime: '20:00',
      subId: ''
    }
  };

  const $ = (id) => document.getElementById(id);

  function getKstTodayDate() {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(new Date());
    } catch (_err) {
      const now = new Date(Date.now() + 9 * 60 * 60 * 1000);
      return now.toISOString().slice(0, 10);
    }
  }

  function shiftDate(dateStr, deltaDays) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return utc.toISOString().slice(0, 10);
  }

  // 한국시간 기준 현재 시각 (분 단위)과 날짜
  function getKstNowParts() {
    const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    return {
      date: kst.toISOString().slice(0, 10),
      minutes: kst.getUTCHours() * 60 + kst.getUTCMinutes()
    };
  }

  function getReleaseMinutes() {
    const raw = (state.schedule && state.schedule.releaseTime) || '05:30';
    const [hh, mm] = String(raw).split(':').map(Number);
    return (Number.isFinite(hh) ? hh : 5) * 60 + (Number.isFinite(mm) ? mm : 30);
  }

  // 새벽 공개 시각(기본 05:30 KST)이 지나면 오늘, 그 전이면 어제 본문이 '현재 본문'
  function getReleaseDate() {
    const now = getKstNowParts();
    return now.minutes >= getReleaseMinutes() ? now.date : shiftDate(now.date, -1);
  }

  function getVisibleDates() {
    const all = (state.schedule && state.schedule.availableDates) || [];
    const releaseDate = getReleaseDate();
    return all.filter((d) => d <= releaseDate).sort().reverse();
  }

  function getLatestVisibleDate() {
    const visible = getVisibleDates();
    if (visible.length > 0) return visible[0];
    const all = ((state.schedule && state.schedule.availableDates) || []).slice().sort();
    return all[0] || (state.schedule && state.schedule.latestDate);
  }

  // 페이지를 열어둔 채 05:30이 지나면 새 본문으로 자연스럽게 전환
  function startReleaseWatcher() {
    let lastLatest = getLatestVisibleDate();
    const check = async () => {
      const latest = getLatestVisibleDate();
      if (latest === lastLatest) return;
      const wasOnLatest = state.day && state.day.date === lastLatest;
      lastLatest = latest;
      if (wasOnLatest) {
        await loadDay(latest);
        showToast('새벽 05:30, 오늘의 말씀이 열렸습니다.');
      } else {
        renderDateSelector();
      }
    };
    setInterval(check, 60 * 1000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') check();
    });
  }

  function showToast(message) {
    const el = $('toast');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2600);
  }

  function autoResizeTextarea(el) {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, 64)}px`;
  }

  function autoResizeAllTextareas() {
    document.querySelectorAll('.qt-textarea').forEach(autoResizeTextarea);
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.theme === 'dark' || parsed.theme === 'light') {
          state.prefs.theme = parsed.theme;
        }
        if (FONT_STEPS.includes(parsed.font)) {
          state.prefs.font = parsed.font;
        }
        if (LANG_MODES.includes(parsed.lang)) {
          state.prefs.lang = parsed.lang;
        }
        if (EN_VERSIONS.includes(parsed.enVer)) {
          state.prefs.enVer = parsed.enVer;
        }
        if (LEVELS.includes(parsed.level)) {
          state.prefs.level = parsed.level;
        }
        if (QT_MODES.includes(parsed.mode)) {
          state.prefs.mode = parsed.mode;
        }
        if (AUDIO_VOICES.includes(parsed.voice)) {
          state.prefs.voice = parsed.voice;
        }
        if (AUDIO_SPEEDS.includes(Number(parsed.speed))) {
          state.prefs.speed = Number(parsed.speed);
        }
        const bv = Number(parsed.bgmVol);
        if (Number.isFinite(bv) && bv >= 0.1 && bv <= 1) {
          state.prefs.bgmVol = bv;
        }
      }
    } catch (_err) {
      // ignore storage errors
    }
    applyPrefs();
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(state.prefs));
    } catch (_err) {
      // ignore storage errors
    }
  }

  function applyPrefs() {
    document.documentElement.setAttribute('data-theme', state.prefs.theme);
    document.documentElement.setAttribute('data-font', state.prefs.font);

    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.setAttribute(
        'content',
        state.prefs.theme === 'dark' ? '#171512' : '#F8F5EE'
      );
    }

    const fontBtn = $('fontSizeBtn');
    if (fontBtn) fontBtn.textContent = FONT_LABELS[state.prefs.font] || '가';

    const themeBtn = $('themeToggleBtn');
    if (themeBtn) {
      themeBtn.setAttribute(
        'aria-label',
        state.prefs.theme === 'dark' ? '아침 모드로 전환' : '새벽 모드로 전환'
      );
    }
    const themeLbl = $('themeToggleLabel');
    if (themeLbl) {
      themeLbl.textContent = state.prefs.theme === 'dark' ? '아침 밝은 모드' : '새벽 다크 모드';
    }

    updateLangButtons();
    updateLevelButtons();
    updateModeButtons();
    updateAudioControlsUi();
  }

  function setActiveNavTab(tab) {
    const next = ['qt', 'library', 'my'].includes(tab) ? tab : 'qt';
    state.activeNavTab = next;

    const qtMain = document.querySelector('main.main-content');
    const qtFooter = document.querySelector('footer.app-footer');
    const libView = $('libraryTabView');
    const myView = $('myTabView');
    const dateSel = $('dateSelect');

    if (qtMain) qtMain.hidden = next !== 'qt';
    if (qtFooter) qtFooter.hidden = next !== 'qt';
    if (libView) libView.hidden = next !== 'library';
    if (myView) myView.hidden = next !== 'my';
    if (dateSel) dateSel.hidden = next !== 'qt';

    const tabMap = {
      qt: $('navTabQt'),
      library: $('navTabLibrary'),
      my: $('navTabMy')
    };
    Object.entries(tabMap).forEach(([k, btn]) => {
      if (!btn) return;
      const active = k === next;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    if (next !== 'qt') {
      closeScriptureSheet();
      const fab = $('scriptureFab');
      if (fab) fab.hidden = true;
      const sticky = $('stickyStepNav');
      if (sticky) {
        sticky.classList.remove('is-visible');
        sticky.setAttribute('inert', '');
      }
    } else {
      updateFabVisibility();
    }

    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function updateModeButtons() {
    const mode = state.prefs.mode || 'discovery';
    const map = {
      story: $('modeStoryBtn'),
      discovery: $('modeDiscoveryBtn'),
      study: $('modeStudyBtn')
    };
    Object.entries(map).forEach(([k, btn]) => {
      if (!btn) return;
      const active = k === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    const storyView = $('storyModeView');
    const discView = $('discoveryModeView');
    const studyView = $('studyModeView');
    if (storyView) storyView.hidden = mode !== 'story';
    if (discView) discView.hidden = mode !== 'discovery';
    if (studyView) studyView.hidden = mode !== 'study';

    const heroNav = $('heroStepNav');
    if (heroNav) heroNav.hidden = mode !== 'discovery';

    const stickyNav = $('stickyStepNav');
    if (stickyNav && mode !== 'discovery') {
      stickyNav.classList.remove('is-visible');
      stickyNav.setAttribute('inert', '');
    }
    if (mode === 'story') {
      closeScriptureSheet();
      const fab = $('scriptureFab');
      if (fab) fab.hidden = true;
    }
  }

  function setQtMode(mode) {
    if (!QT_MODES.includes(mode) || state.prefs.mode === mode) return;
    stopListening();
    stopStoryListening();
    state.prefs.mode = mode;
    updateModeButtons();
    savePrefs();
    if (state.day) {
      if (mode === 'story') renderStoryMode();
      if (mode === 'study') renderStudyMode();
      renderCompletionControls();
      autoResizeAllTextareas();
      scheduleFeaturePing();
    }
    updateFabVisibility();
  }

  function updateLevelButtons() {
    const map = {
      easy: $('levelEasyBtn'),
      medium: $('levelMediumBtn'),
      advanced: $('levelAdvancedBtn')
    };
    Object.entries(map).forEach(([level, btn]) => {
      if (!btn) return;
      const active = state.prefs.level === level;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  // 날짜 파일의 questionSets(easy/medium/advanced)에서 현재 수준의 질문을 고름
  // (예전 형식인 questions 배열만 있으면 '중간'으로 간주)
  function getQuestionSet() {
    if (!state.day) return [];
    const sets = state.day.questionSets;
    if (sets && typeof sets === 'object') {
      return sets[state.prefs.level] || sets.medium || [];
    }
    return state.day.questions || [];
  }

  function setLevel(level) {
    if (!LEVELS.includes(level)) return;
    state.prefs.level = level;
    updateLevelButtons();
    savePrefs();
    renderQuestions();
    autoResizeAllTextareas();
    updateStepProgress();
  }

  function isEnglishOnlyMode(mode = state.prefs.lang) {
    return mode === 'en' || mode === 'fbv';
  }

  function getActiveEnVersion(mode = state.prefs.lang) {
    if (mode === 'fbv') return 'fbv';
    if (mode === 'en') return 'bsb';
    return state.prefs.enVer === 'bsb' ? 'bsb' : 'fbv';
  }

  function getVerseEnText(v, mode = state.prefs.lang) {
    if (!v) return '';
    if (getActiveEnVersion(mode) === 'fbv') {
      return v.fbv || v.en || '';
    }
    return v.en || '';
  }

  function getActiveEnShortLabel(mode = state.prefs.lang) {
    return getActiveEnVersion(mode) === 'fbv' ? '쉬운 영어 · FBV' : 'BSB';
  }

  function updateLangButtons() {
    const map = {
      ko: $('langKoBtn'),
      fbv: $('langEasyEnBtn'),
      en: $('langEnBtn'),
      both: $('langBothBtn')
    };
    Object.entries(map).forEach(([mode, btn]) => {
      if (!btn) return;
      const active = state.prefs.lang === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const studyLangMap = {
      ko: $('studyLangKoBtn'),
      fbv: $('studyLangFbvBtn'),
      en: $('studyLangEnBtn'),
      both: $('studyLangBothBtn')
    };
    Object.entries(studyLangMap).forEach(([mode, btn]) => {
      if (!btn) return;
      const active = state.prefs.lang === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const bothBar = $('bothEnBar');
    if (bothBar) {
      bothBar.hidden = state.prefs.lang !== 'both';
    }
    const easySubBtn = $('bothEasyEnBtn');
    const bsbSubBtn = $('bothBsbBtn');
    const isFbvInBoth = state.prefs.enVer !== 'bsb';
    if (easySubBtn) {
      easySubBtn.classList.toggle('is-active', isFbvInBoth);
      easySubBtn.setAttribute('aria-pressed', String(isFbvInBoth));
    }
    if (bsbSubBtn) {
      bsbSubBtn.classList.toggle('is-active', !isFbvInBoth);
      bsbSubBtn.setAttribute('aria-pressed', String(!isFbvInBoth));
    }
  }

  function createEmptyStudy() {
    return {
      marks: {},
      wordMarks: {},
      splits: [],
      headings: {},
      verseNotes: {},
      obs: '',
      questions: '',
      bigIdea: '',
      interp: '',
      gospelLens: '',
      gospel: '',
      apply: ''
    };
  }

  function createEmptyEntry(dateStr) {
    return {
      date: dateStr,
      icebreaker: '',
      highlightedVerses: [],
      answers: {},
      grace: '',
      area: '',
      applyWhen: '',
      applyAction: '',
      obstacle: '',
      prayBack: '',
      prayBackCustomized: false,
      reviewStatus: '',
      completedAt: '',
      study: createEmptyStudy(),
      coachThreads: {},
      savedSummary: null,
      updatedAt: ''
    };
  }

  function hasMeaningfulMemo(item) {
    if (!item || typeof item !== 'object') return false;
    if (Array.isArray(item.highlightedVerses) && item.highlightedVerses.length > 0) return true;
    if ((item.icebreaker || '').trim()) return true;
    if ((item.grace || '').trim()) return true;
    if ((item.applyWhen || '').trim()) return true;
    if ((item.applyAction || '').trim()) return true;
    if ((item.obstacle || '').trim()) return true;
    if (item.prayBackCustomized && (item.prayBack || '').trim()) return true;
    if (item.answers && typeof item.answers === 'object') {
      if (Object.values(item.answers).some((v) => String(v || '').trim().length > 0)) {
        return true;
      }
    }
    if (item.study && typeof item.study === 'object') {
      const s = item.study;
      if (s.marks && Object.keys(s.marks).length > 0) return true;
      if (s.wordMarks && Object.values(s.wordMarks).some((m) => m && Object.keys(m).length > 0)) return true;
      if (Array.isArray(s.splits) && s.splits.length > 0) return true;
      if (s.headings && Object.values(s.headings).some((v) => String(v || '').trim().length > 0)) return true;
      if (s.verseNotes && Object.values(s.verseNotes).some((v) => String(v || '').trim().length > 0)) return true;
      if (
        (s.obs || '').trim() ||
        (s.questions || '').trim() ||
        (s.bigIdea || '').trim() ||
        (s.interp || '').trim() ||
        (s.gospel || '').trim() ||
        (s.apply || '').trim()
      ) return true;
    }
    return false;
  }

  function isActiveEntry(item) {
    return Boolean(item && (item.completedAt || hasMeaningfulMemo(item)));
  }

  function loadEntry(dateStr) {
    const base = createEmptyEntry(dateStr);
    try {
      const raw = localStorage.getItem(STORAGE_PREFIX + dateStr);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      const rawStudy = parsed.study && typeof parsed.study === 'object' ? parsed.study : {};
      return {
        ...base,
        ...parsed,
        highlightedVerses: Array.isArray(parsed.highlightedVerses)
          ? parsed.highlightedVerses
          : [],
        answers:
          parsed.answers && typeof parsed.answers === 'object'
            ? parsed.answers
            : {},
        study: {
          ...createEmptyStudy(),
          ...rawStudy,
          marks: rawStudy.marks && typeof rawStudy.marks === 'object' ? rawStudy.marks : {},
          wordMarks: rawStudy.wordMarks && typeof rawStudy.wordMarks === 'object' ? rawStudy.wordMarks : {},
          splits: Array.isArray(rawStudy.splits) ? rawStudy.splits : [],
          headings: rawStudy.headings && typeof rawStudy.headings === 'object' ? rawStudy.headings : {},
          verseNotes: rawStudy.verseNotes && typeof rawStudy.verseNotes === 'object' ? rawStudy.verseNotes : {}
        },
        coachThreads:
          parsed.coachThreads && typeof parsed.coachThreads === 'object'
            ? parsed.coachThreads
            : {}
      };
    } catch (_err) {
      return base;
    }
  }

  function persistEntry() {
    if (!state.entry || !state.day) return;
    state.entry.updatedAt = new Date().toISOString();
    const picked = getSelectedVerseSummary();
    state.entry.savedSummary = {
      reference: state.day.reference,
      shortLabel: state.day.shortLabel,
      title: state.day.title,
      pickedRef: picked.ref,
      pickedVerse: picked.text
    };
    try {
      localStorage.setItem(
        STORAGE_PREFIX + state.day.date,
        JSON.stringify(state.entry)
      );
      const status = $('saveStatus');
      if (status) status.textContent = '이 기기에 저장됨';
    } catch (_err) {
      const status = $('saveStatus');
      if (status) status.textContent = '저장 제한됨';
    }
    updateMonthlyHeaderBadge();
  }

  function scheduleSave() {
    const status = $('saveStatus');
    if (status) status.textContent = '저장 중...';
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(() => {
      persistEntry();
    }, 260);
    renderSummaryCard();
  }

  async function fetchJsonWithFallback(path, fallbackValue) {
    if (window.location.protocol !== 'file:') {
      try {
        const res = await fetch(path, { cache: 'no-store' });
        if (res.ok) return await res.json();
      } catch (_err) {
        // fallback below
      }
    }
    if (fallbackValue) return fallbackValue;
    throw new Error(`데이터를 불러올 수 없습니다: ${path}`);
  }

  async function loadSchedule() {
    const fallback = window.QT_FALLBACK_DATA ? window.QT_FALLBACK_DATA.schedule : null;
    const data = await fetchJsonWithFallback('../data/schedule.json', fallback);
    state.schedule = data;

    const churchEl = $('churchName');
    if (churchEl && data.churchName) {
      churchEl.textContent = data.churchName;
    }

    const footerLink = $('footerChurchLink');
    if (footerLink && data.churchUrl) {
      footerLink.href = data.churchUrl;
      if (data.churchName) footerLink.textContent = data.churchName;
    }
  }

  // 개역한글 합절(예: 사 48:1-2, 시 92:1-3 등)로 연속 절에 같은 한글 문장이 중복된 경우
  // 실제 개역한글 성경 표기처럼 '1–2' 한 절로 깔끔하게 합치고 영어 본문은 이어 붙입니다.
  function normalizeDayMergedVerses(day) {
    if (!day || !Array.isArray(day.verses) || day.verses.length < 2) return day;
    const merged = [];
    day.verses.forEach((v) => {
      const prev = merged[merged.length - 1];
      const ko = String((v && v.text) || '').trim();
      if (prev && ko && String(prev.text || '').trim() === ko) {
        const pNum = String(prev.num);
        const cNum = String(v.num);
        const pHasCh = pNum.includes(':');
        const cHasCh = cNum.includes(':');
        const sameCh =
          (!pHasCh && !cHasCh) ||
          (pHasCh && cHasCh && pNum.split(':')[0] === cNum.split(':')[0]);
        if (sameCh) {
          if (!Array.isArray(prev._mergedNums)) prev._mergedNums = [prev.num];
          prev._mergedNums.push(v.num);
          const firstPart = pNum.split(/[–-]/)[0];
          const lastV = cHasCh ? cNum.split(':')[1] : cNum;
          prev.num = `${firstPart}–${lastV}`;
          ['en', 'fbv'].forEach((k) => {
            const a = String(prev[k] || '').trim();
            const b = String(v[k] || '').trim();
            if (b && a !== b) prev[k] = a ? `${a} ${b}` : b;
          });
          return;
        }
      }
      merged.push({ ...v });
    });
    day.verses = merged;
    return day;
  }

  async function loadDay(dateStr) {
    const fallbackDays = window.QT_FALLBACK_DATA ? window.QT_FALLBACK_DATA.days : {};
    const dayData = await fetchJsonWithFallback(
      `../data/days/${dateStr}.json`,
      fallbackDays[dateStr] || null
    );
    state.day = normalizeDayMergedVerses(dayData);
    state.entry = loadEntry(dayData.date);

    stopListening();
    stopStoryListening();
    resetStepFolding();
    renderDateSelector();
    renderYesterdayReview();
    renderDayContent();
  }

  function renderDateSelector() {
    const select = $('dateSelect');
    if (!select || !state.schedule) return;
    select.innerHTML = '';

    const dates = getVisibleDates();
    if (state.day && !dates.includes(state.day.date)) dates.unshift(state.day.date);

    dates.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d;
      const parts = d.split('-');
      const short = parts.length === 3 ? `${Number(parts[1])}/${Number(parts[2])}` : d;
      opt.textContent = short;
      if (state.day && d === state.day.date) opt.selected = true;
      select.appendChild(opt);
    });
  }

  function renderYesterdayReview() {
    const card = $('yesterdayReviewCard');
    if (!card || !state.day) return;

    const prevDate = shiftDate(state.day.date, -1);
    const prevEntry = loadEntry(prevDate);
    const hasAction = Boolean(prevEntry.applyAction && prevEntry.applyAction.trim());

    if (!hasAction) {
      card.hidden = true;
      return;
    }

    const fallbackDays = window.QT_FALLBACK_DATA ? window.QT_FALLBACK_DATA.days : {};
    const prevDayMeta = fallbackDays[prevDate];
    $('yesterdayReviewRef').textContent = prevDayMeta
      ? `${prevDayMeta.shortLabel} · ${prevDayMeta.reference}`
      : prevDate;

    const whenPrefix = prevEntry.applyWhen ? `[${prevEntry.applyWhen}] ` : '';
    $('yesterdayReviewText').textContent = `${whenPrefix}${prevEntry.applyAction}`;

    const doneBtn = $('yesterdayDoneBtn');
    const retryBtn = $('yesterdayRetryBtn');
    const msgEl = $('yesterdayStatusMsg');

    const updateStatusUi = (status) => {
      doneBtn.classList.toggle('is-active', status === 'done');
      retryBtn.classList.toggle('is-active', status === 'retry');
      if (status === 'done') {
        msgEl.textContent = '주님과 동행한 작은 한 걸음을 기뻐합니다. 오늘도 은혜로 시작해 보세요.';
        msgEl.hidden = false;
      } else if (status === 'retry') {
        msgEl.textContent = '괜찮아요. 성화는 우리의 완벽함이 아니라 은혜로 자라가는 여정입니다.';
        msgEl.hidden = false;
      } else {
        msgEl.hidden = true;
      }
    };

    updateStatusUi(prevEntry.reviewStatus);

    doneBtn.onclick = () => {
      prevEntry.reviewStatus = 'done';
      try {
        localStorage.setItem(STORAGE_PREFIX + prevDate, JSON.stringify(prevEntry));
      } catch (_err) {}
      updateStatusUi('done');
    };

    retryBtn.onclick = () => {
      prevEntry.reviewStatus = 'retry';
      try {
        localStorage.setItem(STORAGE_PREFIX + prevDate, JSON.stringify(prevEntry));
      } catch (_err) {}
      updateStatusUi('retry');
    };

    card.hidden = false;
  }

  function getSelectedVerseSummary() {
    if (!state.day || !state.entry) return { ref: '', enRef: '', text: '', enText: '' };
    const chosen = state.day.verses.filter((v) => state.entry.highlightedVerses.includes(v.num));
    if (chosen.length === 0) {
      const app = state.day.application || {};
      const useFbv = getActiveEnVersion() === 'fbv';
      let defaultEnRef = state.day.englishReference || '';
      const defSuffix = String(app.defaultVerseRef || '').match(/(\d+:\d+.*)$/);
      const enBookMatch = String(state.day.englishReference || '').match(/^(.+?)\s+\d/);
      if (defSuffix && enBookMatch) {
        defaultEnRef = `${enBookMatch[1].trim()} ${defSuffix[1]}`;
      }
      return {
        ref: app.defaultVerseRef,
        enRef: defaultEnRef,
        text: app.defaultVerseText,
        enText: useFbv
          ? app.defaultVerseTextFbv || app.defaultVerseTextEn || ''
          : app.defaultVerseTextEn || ''
      };
    }

    const pickedNums = chosen.map((v) => v.num);
    const isMultiChap = pickedNums.some((n) => String(n).includes(':'));

    const koBookMatch = state.day.reference.match(/^(.+?)\s+\d/);
    const bookName = koBookMatch ? koBookMatch[1].trim() : state.day.reference;
    const chapterMatch = state.day.reference.match(/(\d+):/);
    const chapter = !isMultiChap && chapterMatch ? `${chapterMatch[1]}:` : '';
    const ref = `${bookName} ${chapter}${pickedNums.join(', ')}`;

    let enRef = '';
    if (state.day.englishReference) {
      const enBookMatch = state.day.englishReference.match(/^(.+?)\s+\d/);
      const enBook = enBookMatch ? enBookMatch[1].trim() : state.day.englishReference;
      const enChapMatch = state.day.englishReference.match(/(\d+):/);
      const enChap = !isMultiChap && enChapMatch ? `${enChapMatch[1]}:` : '';
      enRef = `${enBook} ${enChap}${pickedNums.join(', ')}`;
    }

    const text = chosen.map((v) => v.text).join(' ');
    const enText = chosen.map((v) => getVerseEnText(v)).filter(Boolean).join(' ');

    return { ref, enRef, text, enText };
  }

  function ensureJesusNameAmen(text) {
    const t = String(text || '').trim();
    if (!t) return '';
    if (/예수님의\s*이름으로\s*기도/.test(t)) {
      return t.replace(/아멘[.!]?\s*$/, '아멘!');
    }
    if (/아멘[.!]?\s*$/.test(t)) {
      return t.replace(/\s*아멘[.!]?\s*$/, ' 예수님의 이름으로 기도합니다. 아멘!');
    }
    return `${t} 예수님의 이름으로 기도합니다. 아멘!`;
  }

  function buildPrayBackDraft() {
    if (!state.day) return '';
    const picked = getSelectedVerseSummary();
    const actionText =
      (state.entry.applyAction || '').trim() || '오늘 주신 마음대로 작게 순종';
    const template =
      state.day.application.prayBackTemplate ||
      '주님, "{verse}" 말씀대로 {action} 할 수 있도록 은혜를 주세요. 예수님의 이름으로 기도합니다. 아멘!';
    const raw = template
      .replace('{verse}', picked.text)
      .replace('{action}', actionText);
    return ensureJesusNameAmen(raw);
  }

  function syncPrayBackIfAuto() {
    if (!state.entry || state.entry.prayBackCustomized) return;
    const draft = buildPrayBackDraft();
    state.entry.prayBack = draft;
    const el = $('prayBackInput');
    if (el) {
      el.value = draft;
      autoResizeTextarea(el);
    }
  }

  function renderHeaderTranslationMeta() {
    if (!state.day) return;
    const mode = state.prefs.lang;
    const badge = $('translationBadge');
    const refEl = $('passageReference');
    const noteEl = $('scriptureSourceNote');

    if (mode === 'fbv') {
      refEl.textContent = state.day.englishReference || state.day.reference;
      badge.textContent = '쉬운 영어 · Free Bible Version (FBV)';
      if (noteEl) {
        noteEl.textContent =
          '본문 출처: 쉬운 영어 Free Bible Version (FBV · © Dr. Jonathan Gallagher, CC BY-SA 4.0)';
      }
    } else if (mode === 'en') {
      refEl.textContent = state.day.englishReference || state.day.reference;
      badge.textContent = 'Berean Standard Bible (BSB · Public Domain)';
      if (noteEl) {
        noteEl.textContent =
          'Scripture Source: Berean Standard Bible (BSB · Public Domain CC0 1.0)';
      }
    } else if (mode === 'both') {
      refEl.textContent = state.day.englishReference
        ? `${state.day.reference} · ${state.day.englishReference}`
        : state.day.reference;
      if (getActiveEnVersion('both') === 'fbv') {
        badge.textContent = '개역한글판 (1961) · 쉬운 영어 (FBV)';
        if (noteEl) {
          noteEl.textContent =
            '본문 출처: 한글 개역한글판 (1961 · 저작권 만료) / 쉬운 영어 Free Bible Version (FBV · © Dr. Jonathan Gallagher, CC BY-SA 4.0)';
        }
      } else {
        badge.textContent = '개역한글판 (1961) · BSB (Public Domain)';
        if (noteEl) {
          noteEl.textContent =
            '본문 출처: 한글 개역한글판 (1961 · 저작권 만료) / 영어 Berean Standard Bible (BSB · CC0)';
        }
      }
    } else {
      refEl.textContent = state.day.reference;
      badge.textContent = '개역한글판 (1961 · 저작권 만료)';
      if (noteEl) {
        noteEl.textContent =
          '본문 출처: 성경전서 개역한글판 (1961년 초판 · 저작재산권 만료 공개본)';
      }
    }
  }

  function renderVerses() {
    const container = $('versesContainer');
    if (!container || !state.day) return;
    container.innerHTML = '';

    const mode = state.prefs.lang;
    const count = state.entry.highlightedVerses.length;
    const countChip = $('pickedCountChip');
    const clearBtn = $('clearHighlightBtn');

    if (count > 0) {
      countChip.textContent = `${count}절 붙잡음`;
      countChip.hidden = false;
      clearBtn.hidden = false;
    } else {
      countChip.hidden = true;
      clearBtn.hidden = true;
    }

    state.day.verses.forEach((v) => {
      container.appendChild(buildVerseRow(v, mode));
    });
  }

  function buildVerseRow(v, mode, extraClass) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = extraClass ? `verse-item ${extraClass}` : 'verse-item';
    btn.setAttribute('role', 'listitem');
    btn.dataset.num = String(v.num);
    const isHighlighted = state.entry.highlightedVerses.includes(v.num);
    if (isHighlighted) btn.classList.add('is-highlighted');
    if (state.speaking && state.speakingNum === v.num) btn.classList.add('is-speaking');
    btn.setAttribute('aria-pressed', String(isHighlighted));

    const numSpan = document.createElement('span');
    numSpan.className = 'verse-num';
    numSpan.textContent = String(v.num);

    const bodyDiv = document.createElement('div');
    bodyDiv.className = 'verse-body';

    if (mode === 'ko' || mode === 'both') {
      const koSpan = document.createElement('span');
      koSpan.className = 'verse-ko';
      koSpan.textContent = v.text;
      bodyDiv.appendChild(koSpan);
    }

    const enTxt = getVerseEnText(v, mode);
    if ((isEnglishOnlyMode(mode) || mode === 'both') && enTxt) {
      const enSpan = document.createElement('span');
      enSpan.className = isEnglishOnlyMode(mode) ? 'verse-en is-primary' : 'verse-en';
      enSpan.textContent = enTxt;
      bodyDiv.appendChild(enSpan);
    }

    btn.append(numSpan, bodyDiv);
    btn.addEventListener('click', () => toggleHighlight(v.num));
    return btn;
  }

  function toggleHighlight(num) {
    const idx = state.entry.highlightedVerses.indexOf(num);
    if (idx >= 0) {
      state.entry.highlightedVerses.splice(idx, 1);
    } else {
      state.entry.highlightedVerses.push(num);
    }
    renderVerses();
    renderPickedVerse();
    syncPrayBackIfAuto();
    scheduleSave();
    if (isSheetOpen()) renderScriptureSheet([], false);
  }

  // ② 질문의 verseHint("22–26절", "26, 28–29절", "1:23–2:3절 · 히 2:12")를 오늘 본문 구절로 변환
  function parseHintVerses(hint) {
    if (!hint || !state.day || !Array.isArray(state.day.verses)) return [];
    const nums = state.day.verses.map((v) => v.num);
    const multi = nums.some((n) => String(n).includes(':'));
    const main = String(hint).split('·')[0].replace(/절/g, '').replace(/[–—~]/g, '-');
    const picked = new Set();

    main.split(/[,，]/).forEach((part) => {
      const t = part.trim();
      if (!t || /[가-힣A-Za-z]/.test(t)) return;
      if (!multi) {
        const m = t.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
        if (!m) return;
        const a = Number(m[1]);
        const b = m[2] ? Number(m[2]) : a;
        for (let i = a; i <= b; i++) picked.add(i);
      } else {
        const m = t.match(/^(\d+):(\d+)(?:\s*-\s*(?:(\d+):)?(\d+))?$/);
        if (!m) return;
        const startKey = `${m[1]}:${m[2]}`;
        const endKey = m[4] ? `${m[3] || m[1]}:${m[4]}` : startKey;
        const si = nums.indexOf(startKey);
        if (si < 0) return;
        const eiRaw = nums.indexOf(endKey);
        const ei = eiRaw < 0 ? si : eiRaw;
        for (let i = si; i <= ei; i++) picked.add(nums[i]);
      }
    });

    return state.day.verses.filter((v) => {
      if (picked.has(v.num)) return true;
      if (Array.isArray(v._mergedNums) && v._mergedNums.some((n) => picked.has(n))) return true;
      const m = String(v.num).match(/^(\d+)[–-](\d+)$/);
      if (m) {
        const a = Number(m[1]);
        const b = Number(m[2]);
        for (let i = a; i <= b; i++) {
          if (picked.has(i)) return true;
        }
      }
      return false;
    });
  }

  function buildVersePeek(verses) {
    const mode = state.prefs.lang;
    const enOnly = isEnglishOnlyMode(mode);
    const box = document.createElement('div');
    box.className = 'verse-peek';
    verses.forEach((v) => {
      const p = document.createElement('p');
      p.className = 'peek-line';
      const sup = document.createElement('sup');
      sup.textContent = String(v.num);
      p.appendChild(sup);
      if (!enOnly) p.appendChild(document.createTextNode(v.text));
      const enTxt = getVerseEnText(v, mode);
      if ((enOnly || mode === 'both') && enTxt) {
        if (enOnly) {
          p.appendChild(document.createTextNode(enTxt));
        } else {
          const en = document.createElement('span');
          en.className = 'peek-en';
          en.textContent = enTxt;
          p.appendChild(en);
        }
      }
      box.appendChild(p);
    });
    const foot = document.createElement('div');
    foot.className = 'peek-foot';
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'btn-text-sage';
    more.textContent = '앞뒤 문맥까지 함께 보기 ↓';
    more.addEventListener('click', () => openScriptureSheet(verses.map((v) => v.num)));
    foot.appendChild(more);
    box.appendChild(foot);
    return box;
  }

  function isSheetOpen() {
    const sheet = $('scriptureSheet');
    return Boolean(sheet && !sheet.hidden);
  }

  function renderScriptureSheet(focusNums, scrollToFocus) {
    const list = $('sheetVerses');
    if (!list || !state.day) return;
    const keepScroll = list.scrollTop;
    const mode = state.prefs.lang;
    $('sheetRef').textContent =
      isEnglishOnlyMode(mode) && state.day.englishReference
        ? state.day.englishReference
        : state.day.reference;
    list.innerHTML = '';
    let firstFocusEl = null;
    state.day.verses.forEach((v) => {
      if (state.prefs.mode === 'study' && state.entry && state.entry.study) {
        const study = state.entry.study;
        const numKey = String(v.num);
        const mark = (study.marks && study.marks[numKey]) || '';
        const row = document.createElement('div');
        row.className = mark
          ? `verse-item study-sheet-verse study-verse-row mark-${mark}`
          : 'verse-item study-sheet-verse';
        const numSpan = document.createElement('span');
        numSpan.className = 'verse-num';
        numSpan.textContent = numKey;
        const bodyDiv = document.createElement('div');
        bodyDiv.className = 'verse-body';
        if (mode === 'ko' || mode === 'both') {
          const koSpan = document.createElement('span');
          koSpan.className = 'verse-ko';
          renderStudySheetVerseText(koSpan, v.text, numKey, 'ko', study);
          bodyDiv.appendChild(koSpan);
        }
        const enTxt = getVerseEnText(v, mode);
        if ((isEnglishOnlyMode(mode) || mode === 'both') && enTxt) {
          const enSpan = document.createElement('span');
          enSpan.className = isEnglishOnlyMode(mode) ? 'verse-en is-primary' : 'verse-en';
          renderStudySheetVerseText(enSpan, enTxt, numKey, 'en', study);
          bodyDiv.appendChild(enSpan);
        }
        row.append(numSpan, bodyDiv);
        list.appendChild(row);
        return;
      }
      const isFocus = (focusNums || []).includes(v.num);
      const row = buildVerseRow(v, mode, isFocus ? 'is-focus' : '');
      if (isFocus && !firstFocusEl) firstFocusEl = row;
      list.appendChild(row);
    });
    if (scrollToFocus && firstFocusEl) {
      list.scrollTop = Math.max(0, firstFocusEl.offsetTop - list.offsetTop - 8);
    } else {
      list.scrollTop = keepScroll;
    }
  }

  function openScriptureSheet(focusNums) {
    const sheet = $('scriptureSheet');
    if (!sheet || !state.day) return;
    sheet.hidden = false;
    document.body.classList.add('sheet-open');
    renderScriptureSheet(focusNums || [], true);
    updateFabVisibility();
  }

  function closeScriptureSheet() {
    const sheet = $('scriptureSheet');
    if (!sheet) return;
    sheet.hidden = true;
    sheet.classList.remove('is-compact');
    document.body.classList.remove('sheet-open');
    updateFabVisibility();
  }

  // 발견 모드(질문·적용) 또는 직접 연구 모드(연구 노트)에서 본문이 화면 밖일 때 '본문 함께 보기' 버튼 노출
  function updateFabVisibility() {
    const fab = $('scriptureFab');
    if (!fab) return;
    if (state.activeNavTab !== 'qt' || isSheetOpen()) {
      fab.hidden = true;
      return;
    }
    const vh = window.innerHeight;
    if (state.prefs.mode === 'study') {
      const sv = $('studyVersesContainer');
      const sn = document.querySelector('.study-notes-card');
      if (!sv || !sn) {
        fab.hidden = true;
        return;
      }
      const passageGone = sv.getBoundingClientRect().bottom < 120;
      const inNotes = sn.getBoundingClientRect().top < vh * 0.88;
      fab.hidden = !(passageGone && inNotes);
      return;
    }
    if (state.prefs.mode !== 'discovery') {
      fab.hidden = true;
      return;
    }
    const s2 = $('versesContainer');
    const s3 = $('step-3');
    const s5 = $('step-5');
    if (!s2 || !s3 || !s5) return;
    const passageGone = s2.getBoundingClientRect().bottom < 120;
    const inQuestions = s3.getBoundingClientRect().top < vh * 0.7;
    const beforeShare = s5.getBoundingClientRect().top > vh * 0.45;
    fab.hidden = !(passageGone && inQuestions && beforeShare);
  }

  function formatPickedRefLabel(picked, mode) {
    const enLabel = getActiveEnShortLabel(mode);
    if (isEnglishOnlyMode(mode) && picked.enRef) {
      return `${picked.enRef} (${enLabel})`;
    }
    if (mode === 'both' && picked.enRef) {
      return `${picked.ref} (개역한글) · ${picked.enRef} (${enLabel})`;
    }
    return `${picked.ref} (개역한글)`;
  }

  function renderPickedVerse() {
    const picked = getSelectedVerseSummary();
    const mode = state.prefs.lang;

    $('pickedVerseRef').textContent = formatPickedRefLabel(picked, mode);

    const koEl = $('pickedVerseText');
    const enEl = $('pickedVerseEnText');

    if (isEnglishOnlyMode(mode) && picked.enText) {
      koEl.hidden = true;
      enEl.textContent = `"${picked.enText}"`;
      enEl.hidden = false;
    } else if (mode === 'both' && picked.enText) {
      koEl.hidden = false;
      koEl.textContent = `"${picked.text}"`;
      enEl.textContent = `"${picked.enText}"`;
      enEl.hidden = false;
    } else {
      koEl.hidden = false;
      koEl.textContent = `"${picked.text}"`;
      enEl.hidden = true;
    }
  }

  function buildQuestionCrossRef(q) {
    const mode = state.prefs.lang;
    const enOnly = isEnglishOnlyMode(mode);
    const useFbv = getActiveEnVersion(mode) === 'fbv';
    const enText = useFbv
      ? q.crossRefTextFbv || q.crossRefTextEn || ''
      : q.crossRefTextEn || '';
    const refLabel =
      enOnly && q.crossRefEn
        ? `${q.crossRefEn} (${getActiveEnShortLabel(mode)})`
        : mode === 'both' && q.crossRefEn
          ? `${q.crossRef} · ${q.crossRefEn}`
          : q.crossRef;

    const box = document.createElement('div');
    box.className = 'q-crossref';

    const head = document.createElement('div');
    head.className = 'q-crossref-head';
    const tag = document.createElement('span');
    tag.className = 'q-crossref-tag';
    tag.textContent = '함께 읽는 연결 말씀';
    const chip = document.createElement('span');
    chip.className = 'meta-chip';
    chip.textContent = refLabel;
    head.append(tag, chip);
    box.appendChild(head);

    if (!enOnly && q.crossRefText) {
      const koP = document.createElement('p');
      koP.className = 'q-crossref-ko';
      koP.textContent = `"${q.crossRefText}"`;
      box.appendChild(koP);
    }
    if ((enOnly || mode === 'both') && enText) {
      const enP = document.createElement('p');
      enP.className = enOnly ? 'q-crossref-en is-primary' : 'q-crossref-en';
      enP.textContent = `"${enText}"`;
      box.appendChild(enP);
    }
    return box;
  }

  function renderQuestions() {
    const stack = $('questionsContainer');
    if (!stack || !state.day) return;
    stack.innerHTML = '';

    const questions = getQuestionSet();
    const descEl = $('levelDesc');
    if (descEl) {
      const info = LEVEL_INFO[state.prefs.level] || LEVEL_INFO.medium;
      descEl.textContent = `${info.desc} · ${questions.length}문항`;
    }

    questions.forEach((q, idx) => {
      const isChrist = q.type === 'christ';
      const isDeep = ['interpretation', 'christ', 'reflection'].includes(q.type);
      const card = document.createElement('article');
      card.className = isChrist
        ? 'question-card is-interpret is-christ'
        : isDeep
          ? 'question-card is-interpret'
          : 'question-card';

      const meta = document.createElement('div');
      meta.className = 'q-meta';

      const left = document.createElement('div');
      left.className = 'q-meta-left';

      const num = document.createElement('span');
      num.className = 'q-index';
      num.textContent = String(idx + 1).padStart(2, '0');

      const badge = document.createElement('span');
      badge.className = isDeep ? 'q-badge q-badge-interpret' : 'q-badge';
      badge.textContent = q.badge;

      left.append(num, badge);

      const prompt = document.createElement('p');
      prompt.className = 'question-text';
      prompt.textContent = q.prompt;

      const hintVerses = parseHintVerses(q.verseHint);
      let peekBox = null;
      let ref;
      if (hintVerses.length > 0) {
        ref = document.createElement('button');
        ref.type = 'button';
        ref.className = 'q-hint-ref is-peekable';
        ref.textContent = `${q.verseHint} ▾`;
        ref.setAttribute('aria-expanded', 'false');
        ref.setAttribute('aria-label', `${q.verseHint} 말씀 바로 펼쳐 보기`);
        ref.addEventListener('click', () => {
          if (peekBox) {
            peekBox.remove();
            peekBox = null;
            card._refreshPeek = null;
            ref.setAttribute('aria-expanded', 'false');
            ref.textContent = `${q.verseHint} ▾`;
          } else {
            peekBox = buildVersePeek(hintVerses);
            prompt.after(peekBox);
            card._refreshPeek = () => {
              if (!peekBox) return;
              const updated = buildVersePeek(hintVerses);
              peekBox.replaceWith(updated);
              peekBox = updated;
            };
            ref.setAttribute('aria-expanded', 'true');
            ref.textContent = `${q.verseHint} ▴`;
          }
        });
      } else {
        ref = document.createElement('span');
        ref.className = 'q-hint-ref';
        ref.textContent = q.verseHint || '';
      }

      meta.append(left, ref);

      card.append(meta);

      if (q.crossRef && (q.crossRefText || q.crossRefTextEn || q.crossRefTextFbv)) {
        let crossRefBox = buildQuestionCrossRef(q);
        card.appendChild(crossRefBox);
        card._refreshCrossRef = () => {
          const updated = buildQuestionCrossRef(q);
          crossRefBox.replaceWith(updated);
          crossRefBox = updated;
        };
      }

      card.append(prompt);

      if (q.leaderNudge || q.sampleAnswer) {
        const toolsRow = document.createElement('div');
        toolsRow.className = 'q-tools-row';

        let nudgeBox = null;
        if (q.leaderNudge) {
          const nudgeBtn = document.createElement('button');
          nudgeBtn.type = 'button';
          nudgeBtn.className = 'nudge-toggle';
          nudgeBtn.textContent = '생각의 방향 힌트';
          nudgeBtn.setAttribute('aria-expanded', 'false');

          nudgeBox = document.createElement('div');
          nudgeBox.className = 'nudge-box';
          nudgeBox.hidden = true;
          nudgeBox.textContent = q.leaderNudge;

          nudgeBtn.addEventListener('click', () => {
            const open = nudgeBox.hidden;
            nudgeBox.hidden = !open;
            nudgeBtn.setAttribute('aria-expanded', String(open));
            nudgeBtn.textContent = open ? '힌트 접기' : '생각의 방향 힌트';
          });
          toolsRow.appendChild(nudgeBtn);
        }

        let guideBox = null;
        if (q.sampleAnswer) {
          const guideBtn = document.createElement('button');
          guideBtn.type = 'button';
          guideBtn.className = 'nudge-toggle guide-toggle';
          guideBtn.textContent = '✨ 참고 묵상 길잡이';
          guideBtn.setAttribute('aria-expanded', 'false');

          guideBox = document.createElement('div');
          guideBox.className = 'guide-box';
          guideBox.hidden = true;

          const head = document.createElement('div');
          head.className = 'guide-head';
          const kicker = document.createElement('span');
          kicker.className = 'guide-kicker';
          kicker.textContent = '참고 길잡이 · 정답이 아닌 함께 살펴보는 시선';
          const proPill = document.createElement('span');
          proPill.className = 'guide-pro-pill';
          proPill.textContent = '심화 가이드';
          head.append(kicker, proPill);
          guideBox.appendChild(head);

          const ans = typeof q.sampleAnswer === 'string' ? { summary: q.sampleAnswer } : q.sampleAnswer;
          if (ans.summary) {
            const sec = document.createElement('div');
            sec.className = 'guide-sec';
            const lbl = document.createElement('span');
            lbl.className = 'guide-sec-lbl';
            lbl.textContent = '본문에서 보이는 핵심';
            const txt = document.createElement('p');
            txt.className = 'guide-sec-txt';
            txt.textContent = ans.summary;
            sec.append(lbl, txt);
            guideBox.appendChild(sec);
          }
          if (ans.gospel) {
            const sec = document.createElement('div');
            sec.className = 'guide-sec';
            const lbl = document.createElement('span');
            lbl.className = 'guide-sec-lbl';
            lbl.textContent = '예수님 · 복음의 시선';
            const txt = document.createElement('p');
            txt.className = 'guide-sec-txt';
            txt.textContent = ans.gospel;
            sec.append(lbl, txt);
            guideBox.appendChild(sec);
          }
          if (ans.keyword) {
            const kw = document.createElement('div');
            kw.className = 'guide-keyword';
            kw.textContent = `📌 원어·배경 한 조각: ${ans.keyword}`;
            guideBox.appendChild(kw);
          }

          guideBtn.addEventListener('click', () => {
            const open = guideBox.hidden;
            guideBox.hidden = !open;
            guideBtn.setAttribute('aria-expanded', String(open));
            guideBtn.textContent = open ? '길잡이 접기' : '✨ 참고 묵상 길잡이';
          });
          toolsRow.appendChild(guideBtn);
        }

        card.appendChild(toolsRow);
        if (nudgeBox) card.appendChild(nudgeBox);
        if (guideBox) card.appendChild(guideBox);
      }

      // 고급 1번: 절 범위가 미리 나뉜 문단별 소제목 붙이기 UI
      if (q.type === 'outline' && Array.isArray(q.sections) && q.sections.length > 0) {
        let savedMap = {};
        try {
          const raw = state.entry.answers[q.id];
          if (raw && typeof raw === 'string' && raw.trim().startsWith('{')) {
            savedMap = JSON.parse(raw);
          }
        } catch (_err) {
          savedMap = {};
        }

        const secWrap = document.createElement('div');
        secWrap.className = 'outline-sections';

        q.sections.forEach((sec, sIdx) => {
          const row = document.createElement('div');
          row.className = 'outline-row';

          const rHead = document.createElement('div');
          rHead.className = 'outline-row-head';

          const badgeEl = document.createElement('span');
          badgeEl.className = 'outline-range-badge';
          badgeEl.textContent = `${sIdx + 1}문단 · ${sec.range}`;

          rHead.appendChild(badgeEl);
          if (sec.guide) {
            const gSpan = document.createElement('span');
            gSpan.className = 'outline-guide-hint';
            gSpan.textContent = sec.guide;
            rHead.appendChild(gSpan);
          }

          const inp = document.createElement('input');
          inp.type = 'text';
          inp.className = 'outline-title-input';
          inp.placeholder = `${sIdx + 1}문단(${sec.range})의 소제목을 내 말로 붙여 보세요`;
          inp.value = savedMap[sec.range] || '';
          inp.addEventListener('input', (e) => {
            savedMap[sec.range] = e.target.value;
            const hasAny = Object.values(savedMap).some((v) => String(v || '').trim().length > 0);
            state.entry.answers[q.id] = hasAny ? JSON.stringify(savedMap) : '';
            scheduleSave();
          });

          row.append(rHead, inp);
          secWrap.appendChild(row);
        });

        card.appendChild(secWrap);
      } else {
        const textarea = document.createElement('textarea');
        textarea.className = 'qt-textarea qt-textarea-lined';
        textarea.rows = 2;
        const neutralPlaceholders = {
          fact: '본문에서 발견한 내용을 내 말로 적어 보세요.',
          structure: '본문의 흐름이나 눈에 띄는 구조를 적어 보세요.',
          interpretation: '말씀을 천천히 읽고 떠오른 의미를 적어 보세요.',
          reflection: '오늘 내 삶과 마음에 비추어 편하게 적어 보세요.',
          christ: '연결 말씀과 함께 발견한 예수님의 은혜를 적어 보세요.'
        };
        textarea.placeholder =
          neutralPlaceholders[q.type] || '본문에서 발견한 내용을 편하게 적어 보세요.';
        textarea.value = state.entry.answers[q.id] || '';
        textarea.addEventListener('input', (e) => {
          state.entry.answers[q.id] = e.target.value;
          autoResizeTextarea(e.target);
          scheduleSave();
        });

        card.appendChild(textarea);
      }

      if (getCoachKey()) {
        card.appendChild(buildCoachBetaWidget(q));
      }

      stack.appendChild(card);
    });
  }

  function renderApplicationControls() {
    const app = state.day.application;
    $('gracePromptLabel').textContent = app.gracePrompt;
    $('obstaclePromptLabel').textContent = app.obstaclePrompt;

    // 오늘 본문 맞춤 적용 질문 (마음의 거울 · 주님께 내어드림)
    const focusBox = $('applyPassageFocus');
    const heartRow = $('applyHeartRow');
    const yieldRow = $('applyYieldRow');
    const hasHeart = Boolean((app.heartQuestion || '').trim());
    const hasYield = Boolean((app.yieldPrompt || '').trim());
    if (focusBox) {
      focusBox.hidden = !(hasHeart || hasYield);
    }
    if (heartRow) {
      heartRow.hidden = !hasHeart;
      if (hasHeart) $('applyHeartQuestion').textContent = app.heartQuestion;
    }
    if (yieldRow) {
      yieldRow.hidden = !hasYield;
      if (hasYield) $('applyYieldPrompt').textContent = app.yieldPrompt;
    }
    const actionLbl = $('applyActionLabel');
    if (actionLbl) {
      actionLbl.textContent = (app.actionPrompt || '').trim() || '무엇을 작게 실천할까요?';
    }

    $('graceInput').value = state.entry.grace || '';
    $('applyWhenInput').value = state.entry.applyWhen || '';
    $('applyActionInput').value = state.entry.applyAction || '';
    $('obstacleInput').value = state.entry.obstacle || '';

    if (!state.entry.prayBackCustomized) {
      state.entry.prayBack = buildPrayBackDraft();
    }
    $('prayBackInput').value = state.entry.prayBack || '';

    const areaWrap = $('areaChips');
    areaWrap.innerHTML = '';
    app.areas.forEach((area) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      if (state.entry.area === area) btn.classList.add('is-active');
      btn.textContent = area;
      btn.addEventListener('click', () => {
        state.entry.area = state.entry.area === area ? '' : area;
        renderApplicationControls();
        scheduleSave();
      });
      areaWrap.appendChild(btn);
    });

    const sugWrap = $('suggestionChips');
    sugWrap.innerHTML = '';
    const sorted = [...app.suggestions].sort((a, b) => {
      const aMatch = state.entry.area && a.area === state.entry.area ? -1 : 0;
      const bMatch = state.entry.area && b.area === state.entry.area ? -1 : 0;
      return aMatch - bMatch;
    });

    sorted.forEach((sug) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'suggestion-chip';
      if (state.entry.area && sug.area === state.entry.area) {
        btn.classList.add('is-matched');
      }

      const strong = document.createElement('strong');
      strong.textContent = `[${sug.area}]`;
      const span = document.createElement('span');
      span.textContent = `${sug.when} · ${sug.action}`;

      btn.append(strong, span);
      btn.addEventListener('click', () => {
        state.entry.area = sug.area;
        state.entry.applyWhen = sug.when;
        state.entry.applyAction = sug.action;
        renderApplicationControls();
        syncPrayBackIfAuto();
        autoResizeAllTextareas();
        scheduleSave();
        showToast('적용 예시를 채웠습니다. 내 상황에 맞게 다듬어 보세요.');
      });
      sugWrap.appendChild(btn);
    });
  }

  function renderSummaryCard() {
    if (!state.day || !state.entry) return;
    const picked = getSelectedVerseSummary();
    const mode = state.prefs.lang;

    const refLabel = formatPickedRefLabel(picked, mode);
    $('cardDateRef').textContent = `${state.day.shortLabel} · ${refLabel}`;

    const koCardEl = $('cardVerseText');
    const enCardEl = $('cardVerseEnText');
    if (isEnglishOnlyMode(mode) && picked.enText) {
      koCardEl.hidden = true;
      enCardEl.textContent = picked.enText;
      enCardEl.hidden = false;
    } else if (mode === 'both' && picked.enText) {
      koCardEl.hidden = false;
      koCardEl.textContent = picked.text;
      enCardEl.textContent = picked.enText;
      enCardEl.hidden = false;
    } else {
      koCardEl.hidden = false;
      koCardEl.textContent = picked.text;
      enCardEl.hidden = true;
    }

    $('cardGraceText').textContent =
      (state.entry.grace || '').trim() || '묵상한 은혜를 위 칸에 적어 보세요.';

    const areaTag = state.entry.area ? `[${state.entry.area}] ` : '';
    const whenTag = state.entry.applyWhen ? `(${state.entry.applyWhen}) ` : '';
    const actionBody = (state.entry.applyAction || '').trim();
    $('cardActionText').textContent = actionBody
      ? `${areaTag}${whenTag}${actionBody}`
      : '오늘 살아볼 작은 한 걸음을 적어 보세요.';

    $('cardPrayerText').textContent =
      (state.entry.prayBack || '').trim() || buildPrayBackDraft();
    updateStepProgress();
  }

  // ───── ③-1 단계별 진행 ✓ 표시 · ③-2 끝낸 단계 자동 접기 ─────
  const FOLDABLE_STEPS = ['step-1', 'step-2', 'step-3', 'step-4'];

  function getStepStatus() {
    const e = state.entry;
    if (!e || !state.day) return { answered: 0, total: 0 };
    const qs = getQuestionSet();
    const answered = qs.filter((q) => String(e.answers[q.id] || '').trim()).length;
    return {
      'step-1': Boolean((e.icebreaker || '').trim()),
      'step-2': e.highlightedVerses.length > 0,
      'step-3': qs.length > 0 && answered === qs.length,
      'step-4': Boolean((e.applyAction || '').trim()),
      'step-5': Boolean(e.completedAt),
      answered,
      total: qs.length
    };
  }

  function clip(text, n) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    return t.length > n ? `${t.slice(0, n)}…` : t;
  }

  function stepSummaryText(id, st) {
    const e = state.entry;
    if (!e) return '';
    if (id === 'step-1') return `마음 열기 · ${clip(e.icebreaker, 34)}`;
    if (id === 'step-2') {
      const picked = getSelectedVerseSummary();
      return `붙잡은 말씀 · ${picked.ref || state.day.reference}`;
    }
    if (id === 'step-3') return `${st.total}개 질문에 모두 답했어요`;
    if (id === 'step-4') return `오늘의 한 걸음 · ${clip(e.applyAction, 30)}`;
    return '';
  }

  function updateStepProgress() {
    if (!state.entry || !state.day) return;
    const st = getStepStatus();
    document.querySelectorAll('.step-pill').forEach((pill) => {
      const id = (pill.getAttribute('href') || '').slice(1);
      pill.classList.toggle('is-done', Boolean(st[id]));
    });
    FOLDABLE_STEPS.forEach((id) => {
      const sec = $(id);
      if (!sec) return;
      const line = sec.querySelector('.step-summary-line');
      if (line) line.textContent = stepSummaryText(id, st);
      const btn = sec.querySelector('.step-fold-btn');
      if (!st[id] && sec.classList.contains('is-collapsed')) setStepCollapsed(sec, false, false);
      if (btn) btn.hidden = !st[id];
    });
  }

  function setStepCollapsed(sec, collapse, keepViewportStill) {
    if (!sec || sec.classList.contains('is-collapsed') === collapse) return;
    // 접히는 카드 바로 다음 요소를 기준점으로 삼아, 접힌 뒤에도 같은 자리에 머물게 보정
    const anchor = keepViewportStill ? sec.nextElementSibling : null;
    const anchorTopBefore = anchor ? anchor.getBoundingClientRect().top : 0;
    sec.classList.toggle('is-collapsed', collapse);
    const btn = sec.querySelector('.step-fold-btn');
    if (btn) {
      btn.textContent = collapse ? '펼치기' : '접기';
      btn.setAttribute('aria-expanded', String(!collapse));
    }
    if (anchor) {
      const shift = anchor.getBoundingClientRect().top - anchorTopBefore;
      if (Math.abs(shift) > 1) {
        window.scrollTo({ top: window.scrollY + shift, behavior: 'instant' });
      }
    }
  }

  function expandStep(id) {
    const sec = $(id);
    if (!sec) return;
    state.manualExpanded.add(id);
    setStepCollapsed(sec, false, false);
  }

  function autoCollapsePassedSteps() {
    if (!state.entry || !state.day) return;
    if (state.navLockUntil && Date.now() < state.navLockUntil) return;
    const st = getStepStatus();
    const topbar = document.querySelector('.topbar');
    const limit = topbar ? topbar.getBoundingClientRect().bottom : 0;
    FOLDABLE_STEPS.forEach((id) => {
      const sec = $(id);
      if (!sec || !st[id] || state.manualExpanded.has(id) || sec.classList.contains('is-collapsed')) return;
      if (sec.contains(document.activeElement)) return;
      if (sec.getBoundingClientRect().bottom < limit + 6) setStepCollapsed(sec, true, true);
    });
  }

  function resetStepFolding() {
    state.manualExpanded = new Set();
    FOLDABLE_STEPS.forEach((id) => {
      const sec = $(id);
      if (sec) setStepCollapsed(sec, false, false);
    });
  }

  function setupStepFolding() {
    FOLDABLE_STEPS.forEach((id) => {
      const sec = $(id);
      if (!sec) return;
      const head = sec.querySelector('.step-head');
      const headText = sec.querySelector('.step-head-text');
      if (!head || !headText) return;

      const line = document.createElement('p');
      line.className = 'step-summary-line';
      headText.appendChild(line);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'step-fold-btn';
      btn.textContent = '접기';
      btn.hidden = true;
      btn.setAttribute('aria-expanded', 'true');
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (sec.classList.contains('is-collapsed')) {
          expandStep(id);
        } else {
          state.manualExpanded.delete(id);
          setStepCollapsed(sec, true, false);
        }
      });
      head.appendChild(btn);

      head.addEventListener('click', (ev) => {
        if (!sec.classList.contains('is-collapsed')) return;
        if (ev.target.closest('button') && ev.target !== btn) return;
        expandStep(id);
      });
    });

    // 단계 바: 앞의 끝낸 단계를 먼저 접고 → 목표 단계를 펼친 뒤 → 한 번에 부드럽게 이동
    document.querySelectorAll('.step-pill').forEach((pill) => {
      pill.addEventListener('click', (ev) => {
        const id = (pill.getAttribute('href') || '').slice(1);
        const target = $(id);
        if (!target) return;
        ev.preventDefault();
        const st = getStepStatus();
        const targetIdx = FOLDABLE_STEPS.indexOf(id);
        FOLDABLE_STEPS.forEach((sid, i) => {
          const isBefore = targetIdx === -1 || i < targetIdx;
          if (isBefore && st[sid] && !state.manualExpanded.has(sid)) {
            setStepCollapsed($(sid), true, false);
          }
        });
        if (target.classList.contains('is-collapsed')) expandStep(id);
        if (id === 'step-5') {
          const shBtn = $('shareToggleBtn');
          const shDrawer = $('shareDrawer');
          if (shBtn && shDrawer && shDrawer.hidden) {
            shDrawer.hidden = false;
            shBtn.setAttribute('aria-expanded', 'true');
          }
        }
        state.navLockUntil = Date.now() + 1200;
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  // ───── ③-3 말씀 듣기 (AI 고품질 남·여 성우 오디오 + 1x~3x 배속 + 내장 음성 폴백) ─────
  function pickVoice(prefix) {
    if (!('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    return voices.find((v) => (v.lang || '').toLowerCase().startsWith(prefix)) || null;
  }

  function updateAudioControlsUi() {
    const maleBtn = $('voiceMaleBtn');
    const femaleBtn = $('voiceFemaleBtn');
    const voiceGroup = $('voiceSelectGroup');
    const speedBtn = $('audioSpeedBtn');
    const isMale = state.prefs.voice !== 'female';

    if (maleBtn && femaleBtn) {
      maleBtn.classList.toggle('is-active', isMale);
      maleBtn.setAttribute('aria-pressed', String(isMale));
      femaleBtn.classList.toggle('is-active', !isMale);
      femaleBtn.setAttribute('aria-pressed', String(!isMale));
    }
    if (voiceGroup) {
      voiceGroup.hidden = isEnglishOnlyMode();
    }
    if (speedBtn) {
      speedBtn.textContent = `${state.prefs.speed}×`;
    }

    // 스토리 AI 오디오 컨트롤도 동일하게 동기화
    const stMale = $('storyVoiceMaleBtn');
    const stFemale = $('storyVoiceFemaleBtn');
    const stSpeed = $('storyAudioSpeedBtn');
    if (stMale && stFemale) {
      stMale.classList.toggle('is-active', isMale);
      stMale.setAttribute('aria-pressed', String(isMale));
      stFemale.classList.toggle('is-active', !isMale);
      stFemale.setAttribute('aria-pressed', String(!isMale));
    }
    if (stSpeed) {
      stSpeed.textContent = `${state.prefs.speed}×`;
    }
  }

  function applyPlaybackRate(audio) {
    if (!audio) return;
    audio.preservesPitch = true;
    audio.mozPreservesPitch = true;
    audio.webkitPreservesPitch = true;
    audio.playbackRate = state.prefs.speed || 1;
  }

  function markSpeaking(num) {
    if (state.speakingNum === num) return;
    state.speakingNum = num;
    document.querySelectorAll('.verse-item.is-speaking').forEach((el) => el.classList.remove('is-speaking'));
    if (num === null || num === undefined) return;
    const key = String(num);
    document.querySelectorAll('.verse-item').forEach((el) => {
      if (el.dataset.num === key) el.classList.add('is-speaking');
    });
    const s2 = $('step-2');
    const mainEl = document.querySelector(`#versesContainer .verse-item[data-num="${key}"]`);
    if (s2 && mainEl && !s2.classList.contains('is-collapsed')) {
      const r2 = s2.getBoundingClientRect();
      const inView = r2.top < window.innerHeight && r2.bottom > 120;
      const r = mainEl.getBoundingClientRect();
      if (inView && (r.top < 120 || r.bottom > window.innerHeight - 30)) {
        mainEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
  }

  function updateListenButton() {
    const btn = $('listenBtn');
    if (!btn) return;
    btn.classList.toggle('is-playing', state.speaking);
    btn.setAttribute('aria-pressed', String(state.speaking));
    $('listenIcon').textContent = state.speaking ? '■' : '▶';
    $('listenLabel').textContent = state.speaking ? '멈추기' : '말씀 듣기';
    syncBgmDucking();
  }

  function stopListening() {
    if (state.audioEl) {
      state.audioEl.onended = null;
      state.audioEl.onerror = null;
      state.audioEl.ontimeupdate = null;
      state.audioEl.pause();
      state.audioEl.removeAttribute('src');
      state.audioEl = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    state.speaking = false;
    state.usingSpeechFallback = false;
    markSpeaking(null);
    updateListenButton();
  }

  function buildAudioVerseTimeline() {
    if (!state.day || !Array.isArray(state.day.verses)) return { total: 1, segments: [] };
    const introWeight = String(state.day.reference || '').length + 22;
    let cursor = introWeight;
    const segments = [];
    state.day.verses.forEach((v) => {
      const txt = String(v.text || '').replace(/\(셀라\)/g, '').trim();
      if (!txt || txt === '(없음)') return;
      const w = txt.length + 9;
      segments.push({ num: v.num, start: cursor, end: cursor + w });
      cursor += w;
    });
    return { total: Math.max(cursor, 1), segments };
  }

  function startSpeechSynthesisFallback() {
    if (!state.day || !('speechSynthesis' in window) || typeof window.SpeechSynthesisUtterance !== 'function') {
      stopListening();
      showToast('이 기기에서는 음성 낭독을 지원하지 않습니다.');
      return;
    }
    const synth = window.speechSynthesis;
    synth.cancel();
    const mode = state.prefs.lang;
    const enOnly = isEnglishOnlyMode(mode);
    const items = [];
    state.day.verses.forEach((v) => {
      if (!enOnly && v.text && v.text !== '(없음)') {
        items.push({ num: v.num, text: v.text.replace(/\(셀라\)/g, ''), lang: 'ko-KR' });
      }
      if (enOnly) {
        const enTxt = getVerseEnText(v, mode);
        if (enTxt && !enTxt.startsWith('(')) {
          items.push({ num: v.num, text: enTxt, lang: 'en-US' });
        }
      }
    });
    if (items.length === 0) {
      stopListening();
      return;
    }

    const koVoice = pickVoice('ko');
    const enVoice = pickVoice('en');
    state.speaking = true;
    state.usingSpeechFallback = true;
    updateListenButton();

    items.forEach((it, i) => {
      const u = new SpeechSynthesisUtterance(it.text);
      u.lang = it.lang;
      const voice = it.lang === 'ko-KR' ? koVoice : enVoice;
      if (voice) u.voice = voice;
      u.rate = Math.min(Math.max(state.prefs.speed || 1, 0.8), 3);
      u.onstart = () => {
        if (state.speaking) markSpeaking(it.num);
      };
      if (i === items.length - 1) {
        u.onend = () => {
          if (state.speaking) {
            state.speaking = false;
            state.usingSpeechFallback = false;
            markSpeaking(null);
            updateListenButton();
            showToast('오늘 본문 듣기를 마쳤습니다.');
          }
        };
      }
      synth.speak(u);
    });
  }

  function playStudioAudio(resumeRatio = 0) {
    if (!state.day) return;
    if (isEnglishOnlyMode()) {
      startSpeechSynthesisFallback();
      return;
    }

    const voice = state.prefs.voice === 'female' ? 'female' : 'male';
    const src = `../data/audio/${state.day.date}-${voice}.m4a`;
    const timeline = buildAudioVerseTimeline();

    if (state.audioEl) {
      state.audioEl.onended = null;
      state.audioEl.onerror = null;
      state.audioEl.ontimeupdate = null;
      state.audioEl.pause();
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();

    const audio = new Audio(src);
    audio.preload = 'auto';
    applyPlaybackRate(audio);
    state.audioEl = audio;
    state.speaking = true;
    state.usingSpeechFallback = false;
    updateListenButton();
    scheduleFeaturePing({ usedAudio: true });

    audio.addEventListener('loadedmetadata', () => {
      applyPlaybackRate(audio);
      if (resumeRatio > 0 && resumeRatio < 0.98 && Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = resumeRatio * audio.duration;
      }
    });

    audio.ontimeupdate = () => {
      if (!state.speaking || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
      const pos = (audio.currentTime / audio.duration) * timeline.total;
      const hit = timeline.segments.find((s) => pos >= s.start && pos < s.end);
      markSpeaking(hit ? hit.num : null);
    };

    audio.onended = () => {
      state.speaking = false;
      state.audioEl = null;
      markSpeaking(null);
      updateListenButton();
      showToast('오늘 본문 듣기를 마쳤습니다.');
    };

    audio.onerror = () => {
      if (state.audioEl !== audio) return;
      state.audioEl = null;
      startSpeechSynthesisFallback();
    };

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        if (state.audioEl !== audio) return;
        state.audioEl = null;
        startSpeechSynthesisFallback();
      });
    }
  }

  function startListening() {
    playStudioAudio(0);
  }

  function setAudioVoice(voice) {
    if (!AUDIO_VOICES.includes(voice) || state.prefs.voice === voice) return;
    let ratio = 0;
    const wasPlayingAudio = Boolean(
      state.speaking && state.audioEl && Number.isFinite(state.audioEl.duration) && state.audioEl.duration > 0
    );
    if (wasPlayingAudio) {
      ratio = state.audioEl.currentTime / state.audioEl.duration;
    }
    let storyRatio = 0;
    const wasPlayingStory = Boolean(
      state.storySpeaking &&
        state.storyAudioEl &&
        Number.isFinite(state.storyAudioEl.duration) &&
        state.storyAudioEl.duration > 0
    );
    if (wasPlayingStory) {
      storyRatio = state.storyAudioEl.currentTime / state.storyAudioEl.duration;
    }

    state.prefs.voice = voice;
    updateAudioControlsUi();
    savePrefs();
    if (wasPlayingAudio) {
      playStudioAudio(ratio);
    }
    if (wasPlayingStory) {
      playStoryStudioAudio(storyRatio);
    }
  }

  function cycleAudioSpeed() {
    const idx = AUDIO_SPEEDS.indexOf(state.prefs.speed);
    const nextSpeed = AUDIO_SPEEDS[(idx + 1) % AUDIO_SPEEDS.length];
    state.prefs.speed = nextSpeed;
    updateAudioControlsUi();
    savePrefs();

    if (state.speaking && state.audioEl) {
      applyPlaybackRate(state.audioEl);
    } else if (state.speaking && state.usingSpeechFallback) {
      startSpeechSynthesisFallback();
    }
    if (state.storySpeaking && state.storyAudioEl) {
      applyPlaybackRate(state.storyAudioEl);
    } else if (state.storySpeaking && state.storyUsingSpeechFallback) {
      startStorySpeechFallback();
    }
    showToast(`낭독 속도: ${nextSpeed}배속`);
  }

  function setupListening() {
    const btn = $('listenBtn');
    if (!btn) return;
    if ('speechSynthesis' in window) window.speechSynthesis.getVoices();
    updateAudioControlsUi();
    btn.addEventListener('click', () => (state.speaking ? stopListening() : startListening()));
    $('voiceMaleBtn').addEventListener('click', () => setAudioVoice('male'));
    $('voiceFemaleBtn').addEventListener('click', () => setAudioVoice('female'));
    $('audioSpeedBtn').addEventListener('click', cycleAudioSpeed);
  }

  // ───── 묵상 피아노 배경음악 (매주 자동 순환 퍼블릭 도메인 연주 + 낭독 시 자동 덕킹) ─────
  function getWeeklyClassicIndex(len) {
    if (!len || len <= 0) return 0;
    const today = (state.day && state.day.date) || getKstTodayDate();
    const [y, m, d] = today.split('-').map(Number);
    const utcDays = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
    // 월요일 기준으로 매주 자동 순환
    const weekIdx = Math.floor((utcDays + 3) / 7);
    return ((weekIdx % len) + len) % len;
  }

  function getEffectiveBgmVolume() {
    const base = Math.min(1, Math.max(0.1, Number(state.prefs.bgmVol) || 0.35));
    const ducking = state.speaking || state.storySpeaking ? 0.25 : 1.0;
    return base * ducking;
  }

  function syncBgmDucking() {
    if (state.bgm.classicEl) {
      state.bgm.classicEl.volume = Math.min(1, Math.max(0, getEffectiveBgmVolume() * 0.85));
    }
  }

  function stopClassicalBgm() {
    if (state.bgm.classicEl) {
      state.bgm.classicEl.onended = null;
      state.bgm.classicEl.onerror = null;
      state.bgm.classicEl.pause();
      state.bgm.classicEl.removeAttribute('src');
      state.bgm.classicEl = null;
    }
    state.bgm.playing = false;
    updateBgmUi();
  }

  function startClassicalBgm(customIndex) {
    if (state.bgm.classicEl) {
      state.bgm.classicEl.onended = null;
      state.bgm.classicEl.onerror = null;
      state.bgm.classicEl.pause();
      state.bgm.classicEl.removeAttribute('src');
      state.bgm.classicEl = null;
    }
    const tracks = state.bgm.tracks || [];
    if (tracks.length === 0) {
      showToast('배경음악 목록을 찾을 수 없습니다.');
      return;
    }
    const idx =
      typeof customIndex === 'number' && customIndex >= 0
        ? customIndex % tracks.length
        : state.bgm.classicIndex >= 0
          ? state.bgm.classicIndex % tracks.length
          : getWeeklyClassicIndex(tracks.length);
    state.bgm.classicIndex = idx;
    const track = tracks[idx];

    const audio = new Audio(track.file);
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = Math.min(1, Math.max(0, getEffectiveBgmVolume() * 0.85));
    state.bgm.classicEl = audio;
    state.bgm.playing = true;
    updateBgmUi();
    scheduleFeaturePing({ usedBgm: true });

    audio.onerror = () => {
      if (state.bgm.classicEl !== audio) return;
      state.bgm.classicEl = null;
      state.bgm.playing = false;
      updateBgmUi();
      showToast('배경음악 파일을 불러오는 중 문제가 발생했습니다.');
    };

    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (state.bgm.classicEl !== audio) return;
        state.bgm.classicEl = null;
        state.bgm.playing = false;
        updateBgmUi();
      });
    }
  }

  function updateBgmUi() {
    const playing = Boolean(state.bgm.playing);
    const toggleBtn = $('bgmToggleBtn');
    if (toggleBtn) {
      toggleBtn.classList.toggle('is-playing', playing);
    }

    const playBtn = $('bgmPlayToggleBtn');
    const playIcon = $('bgmPlayIcon');
    const playLabel = $('bgmPlayLabel');
    if (playBtn) {
      playBtn.classList.toggle('is-playing', playing);
      playBtn.setAttribute('aria-pressed', String(playing));
    }
    if (playIcon) playIcon.textContent = playing ? '■' : '▶';
    if (playLabel) playLabel.textContent = playing ? '끄기' : '켜기';

    const classicLabel = $('bgmClassicLabel');
    const tracks = state.bgm.tracks || [];
    const idx =
      state.bgm.classicIndex >= 0
        ? state.bgm.classicIndex % Math.max(1, tracks.length)
        : getWeeklyClassicIndex(tracks.length);
    const weeklyIdx = getWeeklyClassicIndex(tracks.length);
    const track = tracks[idx];
    if (classicLabel && track) {
      const prefix = idx === weeklyIdx ? '이번 주 · ' : '';
      classicLabel.textContent = `${prefix}${track.title}`;
    }

    const volInput = $('bgmVolumeInput');
    const volVal = $('bgmVolumeValue');
    const pct = Math.round((Number(state.prefs.bgmVol) || 0.35) * 100);
    if (volInput) volInput.value = String(pct);
    if (volVal) volVal.textContent = `${pct}%`;
  }

  async function loadBgmCatalog() {
    if (window.location.protocol === 'file:') return;
    try {
      const res = await fetch('../data/bgm/catalog.json', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data && Array.isArray(data.tracks) && data.tracks.length > 0) {
        state.bgm.tracks = data.tracks;
        updateBgmUi();
      }
    } catch (_err) {
      // 기본 목록 유지
    }
  }

  function setupBgmControls() {
    const toggleBtn = $('bgmToggleBtn');
    const popover = $('bgmPopover');
    if (!toggleBtn || !popover) return;

    const closePop = () => {
      popover.hidden = true;
      toggleBtn.setAttribute('aria-expanded', 'false');
    };

    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = popover.hidden;
      popover.hidden = !willOpen;
      toggleBtn.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) updateBgmUi();
    });

    $('bgmCloseBtn').addEventListener('click', closePop);
    document.addEventListener('click', (e) => {
      if (popover.hidden) return;
      if (!popover.contains(e.target) && !toggleBtn.contains(e.target)) {
        closePop();
      }
    });

    $('bgmPlayToggleBtn').addEventListener('click', () => {
      if (state.bgm.playing) {
        stopClassicalBgm();
      } else {
        startClassicalBgm();
      }
    });

    $('bgmClassicNextBtn').addEventListener('click', () => {
      const tracks = state.bgm.tracks || [];
      if (tracks.length === 0) return;
      const cur =
        state.bgm.classicIndex >= 0
          ? state.bgm.classicIndex
          : getWeeklyClassicIndex(tracks.length);
      startClassicalBgm((cur + 1) % tracks.length);
    });

    $('bgmVolumeInput').addEventListener('input', (e) => {
      const pct = Math.min(100, Math.max(10, Number(e.target.value) || 35));
      state.prefs.bgmVol = pct / 100;
      const volVal = $('bgmVolumeValue');
      if (volVal) volVal.textContent = `${pct}%`;
      syncBgmDucking();
      savePrefs();
    });

    updateBgmUi();
    loadBgmCatalog();
  }

  const BSKOREA_BOOK_CODES = {
    Genesis: 'gen', Exodus: 'exo', Leviticus: 'lev', Numbers: 'num', Deuteronomy: 'deu',
    Joshua: 'jos', Judges: 'jdg', Ruth: 'rut', '1 Samuel': '1sa', '2 Samuel': '2sa',
    '1 Kings': '1ki', '2 Kings': '2ki', '1 Chronicles': '1ch', '2 Chronicles': '2ch',
    Ezra: 'ezr', Nehemiah: 'neh', Esther: 'est', Job: 'job', Psalm: 'psa', Proverbs: 'pro',
    Ecclesiastes: 'ecc', 'Song of Solomon': 'sng', Isaiah: 'isa', Jeremiah: 'jer',
    Lamentations: 'lam', Ezekiel: 'ezk', Daniel: 'dan', Hosea: 'hos', Joel: 'jol',
    Amos: 'amo', Obadiah: 'oba', Jonah: 'jon', Micah: 'mic', Nahum: 'nam', Habakkuk: 'hab',
    Zephaniah: 'zep', Haggai: 'hag', Zechariah: 'zec', Malachi: 'mal', Matthew: 'mat',
    Mark: 'mrk', Luke: 'luk', John: 'jhn', Acts: 'act', Romans: 'rom',
    '1 Corinthians': '1co', '2 Corinthians': '2co', Galatians: 'gal', Ephesians: 'eph',
    Philippians: 'php', Colossians: 'col', '1 Thessalonians': '1th', '2 Thessalonians': '2th',
    '1 Timothy': '1ti', '2 Timothy': '2ti', Titus: 'tit', Philemon: 'phm', Hebrews: 'heb',
    James: 'jas', '1 Peter': '1pe', '2 Peter': '2pe', '1 John': '1jn', '2 John': '2jn',
    '3 John': '3jn', Jude: 'jud', Revelation: 'rev'
  };

  function resolveBookAndChap(englishRef) {
    const m = String(englishRef || '').match(/^(.+?)\s+(\d+)/);
    if (!m) return null;
    const book = m[1].trim();
    const chap = m[2];
    const code = BSKOREA_BOOK_CODES[book] || BSKOREA_BOOK_CODES[book.replace(/s$/, '')];
    return code ? { code, chap } : null;
  }

  function buildBskoreaUrl(englishRef, version = 'NKRV') {
    const hit = resolveBookAndChap(englishRef);
    if (!hit) return `https://bible.bskorea.or.kr/bible/${version}/GEN.1`;
    return `https://bible.bskorea.or.kr/bible/${version}/${hit.code.toUpperCase()}.${hit.chap}`;
  }

  function renderExternalLinks() {
    if (!state.day) return;
    const dailyBibleEl = $('dailyBibleLink');
    if (dailyBibleEl) {
      dailyBibleEl.href = 'https://sum.su.or.kr:8888/bible/today';
    }
    const officialEl = $('officialLink');
    if (officialEl) {
      officialEl.href = buildBskoreaUrl(state.day.englishReference, 'NKRV');
    }
    const rnksvEl = $('rnksvLink');
    if (rnksvEl) {
      rnksvEl.href = buildBskoreaUrl(state.day.englishReference, 'RNKSV');
    }

    const searchRef = (state.day.englishReference || state.day.reference).replace(/(\d)[ab]\b/gi, '$1');
    const encoded = encodeURIComponent(searchRef);
    const nivEl = $('nivLink');
    const nltEl = $('nltLink');
    if (nivEl) nivEl.href = `https://www.biblegateway.com/passage/?search=${encoded}&version=NIV`;
    if (nltEl) nltEl.href = `https://www.biblegateway.com/passage/?search=${encoded}&version=NLT`;
  }

  function renderDayContent() {
    const d = state.day;
    $('dayLabel').textContent = d.dayLabel;
    $('passageTitle').textContent = d.title;
    $('passageEnglishTitle').textContent = d.englishTitle || '';

    $('openingPrayerText').textContent = d.openingPrayer;
    $('icebreakerPrompt').textContent = d.icebreaker;
    $('icebreakerInput').value = state.entry.icebreaker || '';

    // Context collapsed by default on day switch
    const ctxBtn = $('contextToggleBtn');
    const ctxDrawer = $('contextDrawer');
    ctxBtn.setAttribute('aria-expanded', 'false');
    ctxDrawer.hidden = true;

    const stageRow = $('contextStageRow');
    const stageVal = (d.context && d.context.redemptiveStage) || '';
    if (stageRow) {
      if (stageVal) {
        $('contextRedemptiveStage').textContent = stageVal;
        stageRow.hidden = false;
      } else {
        stageRow.hidden = true;
      }
    }

    const genreRow = $('contextGenreRow');
    const genreVal = (d.context && d.context.genreTip) || '';
    if (genreRow) {
      if (genreVal) {
        $('contextGenreTip').textContent = genreVal;
        genreRow.hidden = false;
      } else {
        genreRow.hidden = true;
      }
    }

    $('contextAuthor').textContent = d.context.author;
    $('contextSummary').textContent = d.context.summary;

    const glossaryEl = $('contextGlossary');
    glossaryEl.innerHTML = '';
    (d.context.glossary || []).forEach((g) => {
      const li = document.createElement('li');
      const strong = document.createElement('strong');
      strong.textContent = `${g.term}: `;
      li.append(strong, document.createTextNode(g.meaning));
      glossaryEl.appendChild(li);
    });

    // Step 4 보조 서랍 & Step 5 나누기 서랍은 기본 접힘 상태로 초기화
    const amBtn = $('applyMoreToggleBtn');
    const amDrawer = $('applyMoreDrawer');
    if (amBtn && amDrawer) {
      amBtn.setAttribute('aria-expanded', 'false');
      amDrawer.hidden = true;
    }
    const shBtn = $('shareToggleBtn');
    const shDrawer = $('shareDrawer');
    if (shBtn && shDrawer) {
      shBtn.setAttribute('aria-expanded', 'false');
      shDrawer.hidden = true;
    }

    renderHeaderTranslationMeta();
    renderExternalLinks();
    renderVerses();
    renderQuestions();
    renderPickedVerse();
    renderApplicationControls();
    renderSummaryCard();
    renderStoryMode();
    renderStudyMode();
    renderCompletionControls();
    updateMonthlyHeaderBadge();
    renderPastMemoryCard();
    reportUsagePing();
    if (isSheetOpen()) renderScriptureSheet([], false);
    autoResizeAllTextareas();
    if (isActiveEntry(state.entry)) {
      persistEntry();
    }
  }

  // ───── MODE 1: 🌱 스토리 큐티 (초신자·바쁜 하루 3분 묵상) ─────
  function getDayStoryCopy() {
    const d = state.day || {};
    const st = d.story && typeof d.story === 'object' ? d.story : {};
    const ctx = d.context || {};
    const app = d.application || {};
    const ref = d.reference || '오늘의 말씀';
    const title = d.title || '오늘의 발견';

    const narrative =
      (st.narrative || '').trim() ||
      `${ctx.summary || `오늘 말씀(${ref})은 '${title}'의 은혜를 조용히 들려줍니다.`} 바쁜 하루 속에서도 하나님은 우리를 멀리서 바라보지 않으시고, 이 말씀을 통해 우리 곁에 가까이 다가오십니다. 잠시 마음을 열고 오늘 주님이 건네시는 따뜻한 한마디를 받아 보세요.`;
    const takeaway =
      (st.takeaway || '').trim() ||
      (d.reminders && d.reminders.morningBody) ||
      `오늘 '${title}'의 주님이 내 하루의 걸음과 함께하십니다.`;
    const prayer =
      (st.prayer || '').trim() ||
      d.openingPrayer ||
      `하나님, 오늘 ${ref} 말씀을 마음에 품고 하루를 살아가게 도와주세요. 예수님의 이름으로 기도합니다. 아멘.`;

    return { narrative, takeaway, prayer };
  }

  function updateStoryListenButton() {
    const btn = $('storyListenBtn');
    if (!btn) return;
    btn.classList.toggle('is-playing', state.storySpeaking);
    btn.setAttribute('aria-pressed', String(state.storySpeaking));
    const icon = $('storyListenIcon');
    const label = $('storyListenLabel');
    if (icon) icon.textContent = state.storySpeaking ? '■' : '▶';
    if (label) label.textContent = state.storySpeaking ? '멈추기' : '이야기로 듣기';
    syncBgmDucking();
  }

  function stopStoryListening() {
    if (state.storyAudioEl) {
      state.storyAudioEl.onended = null;
      state.storyAudioEl.onerror = null;
      state.storyAudioEl.pause();
      state.storyAudioEl.removeAttribute('src');
      state.storyAudioEl = null;
    }
    if (state.storySpeaking && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    state.storySpeaking = false;
    state.storyUsingSpeechFallback = false;
    updateStoryListenButton();
  }

  function startStorySpeechFallback() {
    if (!state.day || !('speechSynthesis' in window) || typeof window.SpeechSynthesisUtterance !== 'function') {
      stopStoryListening();
      showToast('이 기기에서는 음성 듣기를 지원하지 않습니다.');
      return;
    }
    const copy = getDayStoryCopy();
    const picked = getSelectedVerseSummary();
    const parts = [
      `${state.day.title}. ${copy.narrative}`,
      picked.text ? `오늘 붙잡을 한 구절. ${picked.text}` : '',
      copy.takeaway,
      `함께 기도하겠습니다. ${copy.prayer}`
    ].filter(Boolean);

    const synth = window.speechSynthesis;
    synth.cancel();
    const koVoice = pickVoice('ko');
    state.storySpeaking = true;
    state.storyUsingSpeechFallback = true;
    updateStoryListenButton();

    parts.forEach((txt, i) => {
      const u = new SpeechSynthesisUtterance(txt);
      u.lang = 'ko-KR';
      if (koVoice) u.voice = koVoice;
      u.rate = Math.min(Math.max(state.prefs.speed || 1, 0.8), 3);
      if (i === parts.length - 1) {
        u.onend = () => {
          state.storySpeaking = false;
          state.storyUsingSpeechFallback = false;
          updateStoryListenButton();
        };
        u.onerror = () => {
          state.storySpeaking = false;
          state.storyUsingSpeechFallback = false;
          updateStoryListenButton();
        };
      }
      synth.speak(u);
    });
  }

  function playStoryStudioAudio(resumeRatio = 0) {
    if (!state.day) return;
    stopListening();
    if (state.storyAudioEl) {
      state.storyAudioEl.onended = null;
      state.storyAudioEl.onerror = null;
      state.storyAudioEl.pause();
      state.storyAudioEl = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();

    const voice = state.prefs.voice === 'female' ? 'female' : 'male';
    const src = `../data/audio/${state.day.date}-story-${voice}.m4a`;
    const audio = new Audio(src);
    audio.preload = 'auto';
    applyPlaybackRate(audio);

    state.storyAudioEl = audio;
    state.storySpeaking = true;
    state.storyUsingSpeechFallback = false;
    updateStoryListenButton();
    scheduleFeaturePing({ usedAudio: true });

    audio.addEventListener('loadedmetadata', () => {
      applyPlaybackRate(audio);
      if (resumeRatio > 0 && resumeRatio < 0.98 && Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = resumeRatio * audio.duration;
      }
    });

    audio.onended = () => {
      state.storySpeaking = false;
      state.storyAudioEl = null;
      updateStoryListenButton();
      showToast('오늘의 이야기 듣기를 마쳤습니다.');
    };

    audio.onerror = () => {
      if (state.storyAudioEl !== audio) return;
      state.storyAudioEl = null;
      startStorySpeechFallback();
    };

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        if (state.storyAudioEl !== audio) return;
        state.storyAudioEl = null;
        startStorySpeechFallback();
      });
    }
  }

  function toggleStoryListening() {
    if (state.storySpeaking) {
      stopStoryListening();
      return;
    }
    playStoryStudioAudio(0);
  }

  function renderStoryMode() {
    if (!state.day || !state.entry) return;
    const copy = getDayStoryCopy();
    const picked = getSelectedVerseSummary();
    const langMode = state.prefs.lang;

    // 스토리 일러스트 (해당 날짜 이미지가 있으면 자연스럽게 노출, 없으면 숨김)
    const imgWrap = $('storyImageWrap');
    const imgEl = $('storyImage');
    if (imgWrap && imgEl) {
      const targetSrc = `../data/images/${state.day.date}.jpg`;
      if (imgEl.dataset.date !== state.day.date) {
        imgEl.dataset.date = state.day.date;
        imgEl.alt = `${state.day.title} — ${state.day.reference} 묵상 일러스트`;
        imgEl.onload = () => {
          if (imgEl.dataset.date === state.day.date) imgWrap.hidden = false;
        };
        imgEl.onerror = () => {
          if (imgEl.dataset.date === state.day.date) imgWrap.hidden = true;
        };
        imgWrap.hidden = false;
        imgEl.src = targetSrc;
      } else if (imgEl.complete && imgEl.naturalWidth > 0) {
        imgWrap.hidden = false;
      }
    }

    const narEl = $('storyNarrativeText');
    if (narEl) narEl.textContent = copy.narrative;

    const refEl = $('storyVerseRef');
    if (refEl) refEl.textContent = formatPickedRefLabel(picked, langMode);

    const koEl = $('storyVerseText');
    const enEl = $('storyVerseEnText');
    if (koEl && enEl) {
      if (isEnglishOnlyMode(langMode) && picked.enText) {
        koEl.textContent = `"${picked.enText}"`;
        enEl.hidden = true;
      } else if (langMode === 'both' && picked.enText) {
        koEl.textContent = `"${picked.text}"`;
        enEl.textContent = `"${picked.enText}"`;
        enEl.hidden = false;
      } else {
        koEl.textContent = `"${picked.text}"`;
        enEl.hidden = true;
      }
    }

    const takeEl = $('storyTakeawayText');
    if (takeEl) takeEl.textContent = copy.takeaway;

    const prayerEl = $('storyPrayerText');
    if (prayerEl) prayerEl.textContent = copy.prayer;

    const missionWrap = $('storyMissionList');
    if (missionWrap) {
      missionWrap.innerHTML = '';
      const suggestions = ((state.day.application && state.day.application.suggestions) || []).slice(0, 3);
      suggestions.forEach((sug) => {
        const selected = (state.entry.applyAction || '').trim() === String(sug.action || '').trim();
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = selected ? 'story-mission-btn is-selected' : 'story-mission-btn';
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', String(selected));

        const check = document.createElement('span');
        check.className = 'story-mission-check';
        check.setAttribute('aria-hidden', 'true');
        check.textContent = '✓';

        const body = document.createElement('span');
        body.className = 'story-mission-copy';

        const meta = document.createElement('span');
        meta.className = 'story-mission-meta';
        meta.textContent = `${sug.area} · ${sug.when}`;

        const txt = document.createElement('span');
        txt.className = 'story-mission-text';
        txt.textContent = sug.action;

        body.append(meta, txt);
        btn.append(check, body);
        btn.addEventListener('click', () => {
          state.entry.area = sug.area;
          state.entry.applyWhen = sug.when;
          state.entry.applyAction = sug.action;
          renderApplicationControls();
          syncPrayBackIfAuto();
          renderStoryMode();
          scheduleSave();
          showToast('오늘의 작은 실천을 골랐습니다.');
        });
        missionWrap.appendChild(btn);
      });
    }
    updateStoryListenButton();
  }

  // ───── MODE 3: 🔍 직접 연구 (날것 본문 · 귀납적 성경연구 작업대) ─────
  function setStudyActiveMark(mark) {
    if (!STUDY_MARKS.includes(mark)) return;
    state.studyActiveMark = mark;
    const map = {
      god: $('studyPenGod'),
      key: $('studyPenKey'),
      promise: $('studyPenPromise'),
      contrast: $('studyPenContrast')
    };
    Object.entries(map).forEach(([k, btn]) => {
      if (!btn) return;
      const active = k === mark;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function setStudyMarkScope(scope) {
    state.studyMarkScope = scope === 'word' ? 'word' : 'verse';
    const vBtn = $('studyScopeVerseBtn');
    const wBtn = $('studyScopeWordBtn');
    const isWord = state.studyMarkScope === 'word';
    if (vBtn) {
      vBtn.classList.toggle('is-active', !isWord);
      vBtn.setAttribute('aria-pressed', String(!isWord));
    }
    if (wBtn) {
      wBtn.classList.toggle('is-active', isWord);
      wBtn.setAttribute('aria-pressed', String(isWord));
    }
    renderStudyMode();
  }

  function toggleStudySplitMode() {
    state.studySplitMode = !state.studySplitMode;
    const btn = $('studySplitToggleBtn');
    if (btn) {
      btn.classList.toggle('is-active', state.studySplitMode);
      btn.setAttribute('aria-pressed', String(state.studySplitMode));
      btn.textContent = state.studySplitMode ? '✂️ 나누기 완료' : '✂️ 문단 나누기';
    }
    renderStudyMode();
  }

  const STUDY_PHASES = ['obs', 'interp', 'gospel', 'apply'];
  const STUDY_PHASE_LABELS = {
    obs: '1 관찰',
    interp: '2 해석',
    gospel: '3 예수님',
    apply: '4 삶·기도'
  };

  function extractKoreanKeywords(verses, limit) {
    const stop = new Set([
      '너희', '우리', '그들', '그가', '내가', '나는', '너는', '이는', '것이', '것을', '것은',
      '것이라', '모든', '아니', '없는', '있는', '하며', '하고', '하니', '하노니', '하리라',
      '하여', '하는', '이라', '이니', '에도', '에서', '으로', '에게', '부터', '까지', '같이',
      '자도', '자가', '자의', '자를', '없어', '있어', '없으며', '있으며', '아니며', '아니고',
      '또한', '그리고', '그러나', '그러므로', '또', '곧', '다', '그', '이', '저', '수', '자'
    ]);
    const counts = new Map();
    (verses || []).forEach((v) => {
      const tokens = String(v.text || '').match(/[가-힣]{2,}/g) || [];
      tokens.forEach((raw) => {
        const stem = raw.replace(/(들은|들이|들을|들에게|에서|에게|으로|까지|부터|처럼|같이|이나|이나마|이며|이고|이라|이니|은|는|이|가|을|를|의|에|로|와|과|도)$/, '');
        const word = stem.length >= 2 ? stem : raw;
        if (word.length < 2 || stop.has(word) || stop.has(raw)) return;
        counts.set(word, (counts.get(word) || 0) + 1);
      });
    });
    return Array.from(counts.entries())
      .filter(([, c]) => c >= 2)
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
      .slice(0, limit)
      .map(([w, c]) => ({ word: w, count: c, lang: 'ko' }));
  }

  function extractEnglishKeywords(verses, langMode, limit) {
    const stop = new Set([
      'the', 'and', 'that', 'with', 'for', 'from', 'they', 'them', 'will', 'shall', 'have',
      'this', 'what', 'who', 'not', 'are', 'was', 'were', 'your', 'our', 'his', 'her', 'its',
      'but', 'into', 'unto', 'all', 'one', 'out', 'can', 'has', 'had', 'been', 'their', 'there',
      'when', 'where', 'which', 'like', 'says', 'said', 'let', 'you', 'him', 'she', 'whom',
      'nor', 'than', 'then', 'also', 'only', 'even', 'just', 'make', 'made', 'come', 'came',
      'now', 'may', 'how', 'why', 'did', 'does', 'done', 'about', 'over', 'back', 'here',
      'those', 'these', 'such', 'too', 'very', 'would', 'could', 'should', 'any', 'some',
      'each', 'more', 'most', 'other', 'after', 'before', 'again', 'away', 'down', 'off',
      'own', 'same', 'because', 'through', 'while', 'until', 'about', 'against', 'among'
    ]);
    const counts = new Map();
    (verses || []).forEach((v) => {
      const txt = getVerseEnText(v, langMode);
      const tokens = String(txt || '').match(/[A-Za-z]{3,}/g) || [];
      tokens.forEach((raw) => {
        const lower = raw.toLowerCase();
        if (lower.length < 3 || stop.has(lower)) return;
        counts.set(lower, (counts.get(lower) || 0) + 1);
      });
    });
    return Array.from(counts.entries())
      .filter(([, c]) => c >= 2)
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
      .slice(0, limit)
      .map(([w, c]) => ({ word: w, count: c, lang: 'en' }));
  }

  function extractRepeatedKeywords(verses, langMode) {
    if (isEnglishOnlyMode(langMode)) {
      return extractEnglishKeywords(verses, langMode, 6);
    }
    if (langMode === 'both') {
      return [
        ...extractKoreanKeywords(verses, 4),
        ...extractEnglishKeywords(verses, langMode, 4)
      ];
    }
    return extractKoreanKeywords(verses, 6);
  }

  function appendKeywordHighlighted(parent, text, keyword, isEn) {
    const str = String(text || '');
    if (!keyword) {
      parent.appendChild(document.createTextNode(str));
      return;
    }
    const isKwEn = /^[A-Za-z]+$/.test(keyword);
    if (Boolean(isEn) !== isKwEn) {
      parent.appendChild(document.createTextNode(str));
      return;
    }
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = isKwEn ? new RegExp(`(\\b${escaped}\\b)`, 'gi') : new RegExp(`(${escaped})`, 'g');
    const parts = str.split(re);
    const kwLower = keyword.toLowerCase();
    parts.forEach((part) => {
      if (!part) return;
      const matched = isKwEn ? part.toLowerCase() === kwLower : part === keyword;
      if (matched) {
        const mk = document.createElement('mark');
        mk.className = 'study-kw-hit';
        mk.textContent = part;
        parent.appendChild(mk);
      } else {
        parent.appendChild(document.createTextNode(part));
      }
    });
  }

  function renderStudyVerseText(parent, text, numKey, langTag, study) {
    const isWordScope = state.studyMarkScope === 'word';
    const isEn = langTag === 'en';
    const vWordMarks = (study.wordMarks && study.wordMarks[numKey]) || {};
    const hasWordMarksInLang = Object.keys(vWordMarks).some((k) => k.startsWith(`${langTag}_`));

    if (!isWordScope && !hasWordMarksInLang) {
      appendKeywordHighlighted(parent, text, state.studyActiveKeyword, isEn);
      return;
    }

    const parts = String(text || '').split(/(\s+)/);
    let wordIdx = 0;
    parts.forEach((part) => {
      if (!part) return;
      if (/^\s+$/.test(part)) {
        parent.appendChild(document.createTextNode(part));
        return;
      }
      const wKey = `${langTag}_${wordIdx}`;
      wordIdx += 1;
      const wMark = vWordMarks[wKey] || '';

      if (!isWordScope && !wMark) {
        appendKeywordHighlighted(parent, part, state.studyActiveKeyword, isEn);
        return;
      }

      const span = document.createElement('span');
      const cls = ['study-word-token'];
      if (isWordScope) cls.push('is-word-mode');
      if (wMark) cls.push(`wmark-${wMark}`);
      span.className = cls.join(' ');
      appendKeywordHighlighted(span, part, state.studyActiveKeyword, isEn);

      if (isWordScope) {
        span.setAttribute('role', 'button');
        span.setAttribute('tabindex', '0');
        span.setAttribute('aria-pressed', String(Boolean(wMark)));
        const toggleWord = (e) => {
          e.stopPropagation();
          if (!study.wordMarks || typeof study.wordMarks !== 'object') study.wordMarks = {};
          if (!study.wordMarks[numKey] || typeof study.wordMarks[numKey] !== 'object') {
            study.wordMarks[numKey] = {};
          }
          if (study.wordMarks[numKey][wKey] === state.studyActiveMark) {
            delete study.wordMarks[numKey][wKey];
            if (Object.keys(study.wordMarks[numKey]).length === 0) {
              delete study.wordMarks[numKey];
            }
          } else {
            study.wordMarks[numKey][wKey] = state.studyActiveMark;
          }
          renderStudyMode();
          scheduleSave();
          scheduleFeaturePing({ usedStudyTools: true });
        };
        span.addEventListener('click', toggleWord);
        span.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleWord(e);
          }
        });
      }

      parent.appendChild(span);
    });
  }

  function renderStudyKeywordBar() {
    const bar = $('studyKeywordBar');
    const chips = $('studyKeywordChips');
    if (!bar || !chips || !state.day) return;
    const kws = extractRepeatedKeywords(state.day.verses, state.prefs.lang);
    if (kws.length === 0) {
      bar.hidden = true;
      return;
    }
    if (state.studyActiveKeyword && !kws.some((item) => item.word === state.studyActiveKeyword)) {
      state.studyActiveKeyword = '';
    }
    chips.innerHTML = '';
    kws.forEach(({ word, count }) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = state.studyActiveKeyword === word;
      btn.className = active ? 'study-kw-chip is-active' : 'study-kw-chip';
      btn.setAttribute('aria-pressed', String(active));
      btn.append(document.createTextNode(word));
      const sm = document.createElement('small');
      sm.textContent = `${count}`;
      btn.appendChild(sm);
      btn.addEventListener('click', () => {
        state.studyActiveKeyword = state.studyActiveKeyword === word ? '' : word;
        renderStudyMode();
      });
      chips.appendChild(btn);
    });
    bar.hidden = false;
  }

  function countStudyWordMarks(study) {
    if (!study || !study.wordMarks || typeof study.wordMarks !== 'object') return 0;
    return Object.values(study.wordMarks).reduce((acc, m) => {
      return acc + (m && typeof m === 'object' ? Object.keys(m).length : 0);
    }, 0);
  }

  function collectStudyMarkedSummary() {
    const empty = {
      god: [],
      key: [],
      promise: [],
      contrast: [],
      totalWords: 0,
      totalVerses: 0
    };
    if (!state.day || !state.entry || !state.entry.study) return empty;
    const s = state.entry.study;
    const verses = state.day.verses || [];
    const langMode = state.prefs.lang;

    verses.forEach((v) => {
      const numKey = String(v.num);
      const vMark = (s.marks && s.marks[numKey]) || '';
      if (vMark && empty[vMark]) {
        empty[vMark].push({ text: `${numKey}절 전체`, ref: '', isVerse: true });
        empty.totalVerses += 1;
      }

      const wm = (s.wordMarks && s.wordMarks[numKey]) || null;
      if (!wm || typeof wm !== 'object') return;

      const extractLangRuns = (rawText, langTag) => {
        if (!rawText) return;
        const words = String(rawText).trim().split(/\s+/).filter(Boolean);
        let runMark = '';
        let runTokens = [];
        const flush = () => {
          if (runMark && runTokens.length > 0 && empty[runMark]) {
            const cleaned = runTokens.join(' ').replace(/^["'“‘(\[]+|["'”’.,;:?!)\]]+$/g, '').trim() || runTokens.join(' ');
            empty[runMark].push({ text: cleaned, ref: `${numKey}절`, isVerse: false });
          }
          runMark = '';
          runTokens = [];
        };

        words.forEach((word, idx) => {
          const mk = wm[`${langTag}_${idx}`] || '';
          if (mk) {
            empty.totalWords += 1;
            if (mk === runMark) {
              runTokens.push(word);
            } else {
              flush();
              runMark = mk;
              runTokens = [word];
            }
          } else {
            flush();
          }
        });
        flush();
      };

      extractLangRuns(v.text, 'ko');
      extractLangRuns(getVerseEnText(v, langMode) || v.fbv || v.en || '', 'en');
    });

    return empty;
  }

  function renderStudyMarkedDigest() {
    const el = $('studyMarkedDigest');
    if (!el || !state.entry || !state.entry.study) return;
    const s = state.entry.study;
    const summary = collectStudyMarkedSummary();
    const splitCnt = Array.isArray(s.splits) ? s.splits.length : 0;

    const metaParts = [];
    if (summary.totalWords > 0) metaParts.push(`단어 ${summary.totalWords}개`);
    if (summary.totalVerses > 0) metaParts.push(`${summary.totalVerses}절`);
    if (splitCnt > 0) metaParts.push(`${splitCnt + 1}개 문단`);

    const hasMarkItems = STUDY_MARKS.some((mk) => summary[mk].length > 0);
    if (!hasMarkItems && splitCnt === 0) {
      el.hidden = true;
      return;
    }

    el.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'digest-head';

    const title = document.createElement('span');
    title.className = 'digest-title';
    title.textContent = `📌 내가 표시한 흔적 · ${metaParts.join(' · ')}`;
    head.appendChild(title);

    if (hasMarkItems) {
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'btn-text-muted btn-xs';
      toggleBtn.textContent = state.studyDigestFolded ? '펼치기 ▾' : '접기 ▴';
      toggleBtn.addEventListener('click', () => {
        state.studyDigestFolded = !state.studyDigestFolded;
        renderStudyMarkedDigest();
      });
      head.appendChild(toggleBtn);
    }

    el.appendChild(head);

    if (hasMarkItems) {
      const rows = document.createElement('div');
      rows.className = 'digest-rows';
      rows.hidden = Boolean(state.studyDigestFolded);

      const meta = {
        god: { label: '하나님', dot: 'pen-dot-god' },
        key: { label: '반복', dot: 'pen-dot-key' },
        promise: { label: '약속', dot: 'pen-dot-promise' },
        contrast: { label: '대조', dot: 'pen-dot-contrast' }
      };

      STUDY_MARKS.forEach((mk) => {
        const items = summary[mk];
        if (!items || items.length === 0) return;

        const row = document.createElement('div');
        row.className = 'digest-row';

        const badge = document.createElement('span');
        badge.className = 'digest-cat-badge';
        const dot = document.createElement('i');
        dot.className = `pen-dot ${meta[mk].dot}`;
        dot.setAttribute('aria-hidden', 'true');
        badge.append(dot, document.createTextNode(meta[mk].label));

        const chipsWrap = document.createElement('div');
        chipsWrap.className = 'digest-chips';

        items.forEach((item) => {
          const chip = document.createElement('span');
          chip.className = `digest-chip dmark-${mk}`;
          chip.append(document.createTextNode(item.text));
          if (item.ref) {
            const sm = document.createElement('small');
            sm.textContent = item.ref;
            chip.appendChild(sm);
          }
          chipsWrap.appendChild(chip);
        });

        row.append(badge, chipsWrap);
        rows.appendChild(row);
      });

      el.appendChild(rows);
    }

    el.hidden = false;
  }

  function renderStudySheetVerseText(parent, text, numKey, langTag, study) {
    const isEn = langTag === 'en';
    const vWordMarks = (study.wordMarks && study.wordMarks[numKey]) || {};
    const hasWordMarksInLang = Object.keys(vWordMarks).some((k) => k.startsWith(`${langTag}_`));
    if (!hasWordMarksInLang) {
      appendKeywordHighlighted(parent, text, state.studyActiveKeyword, isEn);
      return;
    }
    const parts = String(text || '').split(/(\s+)/);
    let wordIdx = 0;
    parts.forEach((part) => {
      if (!part) return;
      if (/^\s+$/.test(part)) {
        parent.appendChild(document.createTextNode(part));
        return;
      }
      const wKey = `${langTag}_${wordIdx}`;
      wordIdx += 1;
      const wMark = vWordMarks[wKey] || '';
      if (!wMark) {
        appendKeywordHighlighted(parent, part, state.studyActiveKeyword, isEn);
        return;
      }
      const span = document.createElement('span');
      span.className = `study-word-token wmark-${wMark}`;
      appendKeywordHighlighted(span, part, state.studyActiveKeyword, isEn);
      parent.appendChild(span);
    });
  }

  function getStudyParagraphGroups() {
    if (!state.day || !state.entry || !state.entry.study) return [];
    const verses = state.day.verses || [];
    const splitSet = new Set((state.entry.study.splits || []).map(String));
    const groups = [];
    let current = [];
    verses.forEach((v, idx) => {
      if (idx > 0 && splitSet.has(String(v.num))) {
        groups.push(current);
        current = [];
      }
      current.push(v);
    });
    if (current.length > 0) groups.push(current);
    return groups;
  }

  function renderStudyFlowRecaps(groupsInput) {
    if (!state.day || !state.entry || !state.entry.study) return;
    const study = state.entry.study;
    const groups = Array.isArray(groupsInput) ? groupsInput : getStudyParagraphGroups();

    // 2 해석 상단: 내가 정리한 문단 흐름 요약
    const interpBox = $('studyInterpFlowBox');
    if (interpBox) {
      interpBox.innerHTML = '';
      const hasSplits = groups.length > 1;
      const hasAnyHeading = groups.some((gv) => {
        const k = String(gv[0].num);
        return Boolean((study.headings && study.headings[k] || '').trim());
      });

      if (hasSplits || hasAnyHeading) {
        const head = document.createElement('div');
        head.className = 'study-flow-recap-head';
        const title = document.createElement('span');
        title.className = 'study-flow-recap-title';
        title.textContent = '✂️ 내가 정리한 문단 흐름';
        const sub = document.createElement('span');
        sub.className = 'study-flow-recap-sub';
        sub.textContent = '이 흐름을 아래 한 문장 주제로 엮어 보세요';
        head.append(title, sub);
        interpBox.appendChild(head);

        const list = document.createElement('div');
        list.className = 'study-flow-recap-list';
        groups.forEach((gv, gIdx) => {
          const firstNum = gv[0].num;
          const lastNum = gv[gv.length - 1].num;
          const rangeLabel = firstNum === lastNum ? `${firstNum}절` : `${firstNum}–${lastNum}절`;
          const val = ((study.headings && study.headings[String(firstNum)]) || '').trim();

          const item = document.createElement('div');
          item.className = val ? 'study-flow-recap-item' : 'study-flow-recap-item is-empty';

          const badge = document.createElement('span');
          badge.className = 'outline-range-badge';
          badge.textContent = groups.length === 1 ? `전체 · ${rangeLabel}` : `${gIdx + 1}문단 · ${rangeLabel}`;

          const txt = document.createElement('span');
          txt.className = 'study-flow-recap-text';
          txt.textContent = val || '(소제목 미입력)';

          item.append(badge, txt);
          list.appendChild(item);
        });
        interpBox.appendChild(list);
      } else {
        const emptyRow = document.createElement('div');
        emptyRow.className = 'study-flow-recap-empty';
        const span = document.createElement('span');
        span.textContent = '💡 1 관찰에서 문단을 나누고 소제목을 적어두면 여기에 흐름이 정리되어 나타납니다.';
        const goBtn = document.createElement('button');
        goBtn.type = 'button';
        goBtn.className = 'btn-text-sage btn-xs';
        goBtn.textContent = '1 관찰로';
        goBtn.addEventListener('click', () => setStudyPhase('obs'));
        emptyRow.append(span, goBtn);
        interpBox.appendChild(emptyRow);
      }
      interpBox.hidden = false;
    }

    // 3 예수님 상단: 내가 적은 한 문장 핵심 요약(Big Idea) 리마인드
    const gospelBox = $('studyGospelRecapBox');
    if (gospelBox) {
      const big = (study.bigIdea || '').trim();
      if (big) {
        gospelBox.innerHTML = '';
        const head = document.createElement('div');
        head.className = 'study-flow-recap-head';
        const title = document.createElement('span');
        title.className = 'study-flow-recap-title';
        title.textContent = '🎯 내가 정리한 핵심 요약 (Big Idea)';
        head.appendChild(title);

        const txt = document.createElement('p');
        txt.className = 'study-flow-recap-text';
        txt.style.margin = '0';
        txt.textContent = big;
        gospelBox.append(head, txt);
        gospelBox.hidden = false;
      } else {
        gospelBox.hidden = true;
      }
    }
  }

  function renderStudyOutlineBridge(groups) {
    const listEl = $('studyOutlineSummaryList');
    if (!listEl || !state.entry || !state.entry.study) return;
    const study = state.entry.study;
    listEl.innerHTML = '';

    groups.forEach((groupVerses, gIdx) => {
      const firstNum = groupVerses[0].num;
      const lastNum = groupVerses[groupVerses.length - 1].num;
      const rangeLabel = firstNum === lastNum ? `${firstNum}절` : `${firstNum}–${lastNum}절`;
      const headKey = String(firstNum);

      const row = document.createElement('div');
      row.className = 'study-outline-mini-row';

      const badge = document.createElement('span');
      badge.className = 'outline-range-badge';
      badge.textContent = groups.length === 1 ? `전체 · ${rangeLabel}` : `${gIdx + 1}문단 · ${rangeLabel}`;

      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'study-outline-mini-input';
      inp.dataset.headKey = headKey;
      inp.placeholder =
        groups.length === 1
          ? '본문 전체의 소제목이나 핵심 흐름을 적어 보세요 (위에서 2~6개로 나눌 수도 있어요)'
          : `${gIdx + 1}문단(${rangeLabel})의 소제목을 내 말로 붙여 보세요`;
      inp.value = (study.headings && study.headings[headKey]) || '';
      inp.addEventListener('input', (e) => {
        const val = e.target.value;
        study.headings[headKey] = val;
        const topInput = document.querySelector(`.study-heading-input[data-head-key="${headKey}"]`);
        if (topInput && topInput.value !== val) topInput.value = val;
        renderStudyFlowRecaps();
        updateStudyPhaseDots();
        scheduleSave();
      });

      row.append(badge, inp);
      listEl.appendChild(row);
    });
  }

  function renderStudyGuides() {
    if (!state.day) return;

    // 1. 관찰 단계 문단 나누기 길라잡이
    const outlineBox = $('studyOutlineGuideBox');
    if (outlineBox) {
      outlineBox.innerHTML = '';
      const head = document.createElement('div');
      head.className = 'guide-head';
      const kicker = document.createElement('span');
      kicker.className = 'guide-kicker';
      kicker.textContent = '문단 나누기 길라잡이 · 정답이 없는 자유로운 관찰';
      head.appendChild(kicker);
      outlineBox.appendChild(head);

      const pSec = document.createElement('div');
      pSec.className = 'guide-sec';
      const pLbl = document.createElement('span');
      pLbl.className = 'guide-sec-lbl';
      pLbl.textContent = '문단을 나누는 3가지 신호 (1~6개 자유)';
      const pTxt = document.createElement('p');
      pTxt.className = 'guide-sec-txt';
      pTxt.textContent =
        '정답은 없습니다. ① 말하는 이(화자)나 대상이 바뀔 때 ② 시간·장소·장면이 전환될 때 ③ "그러나 · 그러므로 · 보라 · 이제" 같은 전환어가 나올 때 문단을 끊어 소제목을 붙이면 전체 맥락과 주제가 자연스럽게 드러납니다.';
      pSec.append(pLbl, pTxt);
      outlineBox.appendChild(pSec);

      const advSet = (state.day.questionSets && state.day.questionSets.advanced) || [];
      const outlineQ = advSet.find((q) => q && q.type === 'outline' && Array.isArray(q.sections) && q.sections.length > 0);
      if (outlineQ) {
        const refSec = document.createElement('div');
        refSec.className = 'guide-sec';
        const refLbl = document.createElement('span');
        refLbl.className = 'guide-sec-lbl';
        refLbl.textContent = '참고 예시 문단 나눔 (먼저 직접 나눠본 뒤 비교해 보세요)';
        refSec.appendChild(refLbl);

        outlineQ.sections.forEach((s, idx) => {
          const line = document.createElement('p');
          line.className = 'guide-sec-txt';
          line.textContent = `${idx + 1}문단 (${s.range})${s.guide ? ` — ${s.guide}` : ''}`;
          refSec.appendChild(line);
        });
        if (outlineQ.sampleAnswer && outlineQ.sampleAnswer.summary) {
          const sumP = document.createElement('p');
          sumP.className = 'guide-keyword';
          sumP.textContent = `📌 흐름 요약 예시: ${outlineQ.sampleAnswer.summary}`;
          refSec.appendChild(sumP);
        }
        outlineBox.appendChild(refSec);
      }
    }

    // 2. 예수님 단계 복음 길라잡이
    const gospelBox = $('studyGospelGuideBox');
    if (gospelBox) {
      gospelBox.innerHTML = '';
      const head = document.createElement('div');
      head.className = 'guide-head';
      const kicker = document.createElement('span');
      kicker.className = 'guide-kicker';
      kicker.textContent = '복음 연결 길라잡이 · 신약 말씀과 함께 비추어 보기';
      head.appendChild(kicker);
      gospelBox.appendChild(head);

      const ctx = state.day.context || {};
      if (ctx.redemptiveStage) {
        const stSec = document.createElement('div');
        stSec.className = 'guide-sec';
        const stLbl = document.createElement('span');
        stLbl.className = 'guide-sec-lbl';
        stLbl.textContent = '구속사 큰 그림에서의 자리';
        const stTxt = document.createElement('p');
        stTxt.className = 'guide-sec-txt';
        stTxt.textContent = ctx.redemptiveStage;
        stSec.append(stLbl, stTxt);
        gospelBox.appendChild(stSec);
      }

      const sets = state.day.questionSets || {};
      const seenRefs = new Set();
      const crossRefs = [];
      ['easy', 'medium', 'advanced'].forEach((lvl) => {
        (sets[lvl] || []).forEach((q) => {
          if (q && q.crossRef && !seenRefs.has(q.crossRef)) {
            seenRefs.add(q.crossRef);
            crossRefs.push({ ref: q.crossRef, text: q.crossRefText || '' });
          }
        });
      });

      if (crossRefs.length > 0) {
        const crSec = document.createElement('div');
        crSec.className = 'guide-sec';
        const crLbl = document.createElement('span');
        crLbl.className = 'guide-sec-lbl';
        crLbl.textContent = '함께 읽어볼 신약 연결 말씀';
        crSec.appendChild(crLbl);
        crossRefs.forEach((cr) => {
          const p = document.createElement('p');
          p.className = 'guide-sec-txt';
          p.textContent = cr.text ? `• ${cr.ref}: "${cr.text}"` : `• ${cr.ref}`;
          crSec.appendChild(p);
        });
        gospelBox.appendChild(crSec);
      }
    }
  }

  function updateStudyPhaseDots() {
    const s = (state.entry && state.entry.study) || {};
    const hasHeading = s.headings && Object.values(s.headings).some((v) => String(v || '').trim().length > 0);
    const hasSplit = Array.isArray(s.splits) && s.splits.length > 0;
    const dotObs = $('studyDotObs');
    const dotInterp = $('studyDotInterp');
    const dotGospel = $('studyDotGospel');
    const dotApply = $('studyDotApply');
    if (dotObs) dotObs.hidden = !((s.obs || '').trim() || (s.questions || '').trim() || hasHeading || hasSplit);
    if (dotInterp) dotInterp.hidden = !((s.bigIdea || '').trim() || (s.interp || '').trim());
    if (dotGospel) dotGospel.hidden = !((s.gospelLens || '').trim() || (s.gospel || '').trim());
    if (dotApply) dotApply.hidden = !(s.apply || '').trim();
  }

  function setStudyPhase(phase) {
    if (!STUDY_PHASES.includes(phase)) return;
    state.studyPhase = phase;
    const tabMap = {
      obs: $('studyTabObs'),
      interp: $('studyTabInterp'),
      gospel: $('studyTabGospel'),
      apply: $('studyTabApply')
    };
    const panelMap = {
      obs: $('studyPhaseObs'),
      interp: $('studyPhaseInterp'),
      gospel: $('studyPhaseGospel'),
      apply: $('studyPhaseApply')
    };
    STUDY_PHASES.forEach((p) => {
      const active = p === phase;
      if (tabMap[p]) {
        tabMap[p].classList.toggle('is-active', active);
        tabMap[p].setAttribute('aria-selected', String(active));
      }
      if (panelMap[p]) panelMap[p].hidden = !active;
    });
    const idx = STUDY_PHASES.indexOf(phase);
    const prevBtn = $('studyPrevPhaseBtn');
    const nextBtn = $('studyNextPhaseBtn');
    if (prevBtn) prevBtn.hidden = idx === 0;
    if (nextBtn) {
      if (idx < STUDY_PHASES.length - 1) {
        nextBtn.hidden = false;
        nextBtn.textContent = `다음 단계: ${STUDY_PHASE_LABELS[STUDY_PHASES[idx + 1]]} ›`;
      } else {
        nextBtn.hidden = true;
      }
    }
    autoResizeAllTextareas();
  }

  async function copyStudyNotes() {
    if (!state.day || !state.entry || !state.entry.study) return;
    const s = state.entry.study;
    const lines = [
      `[New Song 복음 중심 귀납 연구 · ${state.day.shortLabel}]`,
      `${state.day.reference} — ${state.day.title}`,
      ''
    ];
    const markedSummary = collectStudyMarkedSummary();
    const markLabels = { god: '하나님', key: '반복', promise: '약속', contrast: '대조' };
    const markLines = [];
    STUDY_MARKS.forEach((mk) => {
      if (markedSummary[mk].length > 0) {
        const txt = markedSummary[mk]
          .map((it) => (it.ref ? `${it.text}(${it.ref})` : it.text))
          .join(', ');
        markLines.push(`  • ${markLabels[mk]}: ${txt}`);
      }
    });
    if (markLines.length > 0) {
      lines.push('🖍️ 본문 형광펜 정리', ...markLines, '');
    }
    const headEntries = Object.entries(s.headings || {}).filter(([, v]) => String(v || '').trim());
    if (headEntries.length > 0) {
      lines.push('✂️ 문단 소제목');
      headEntries.forEach(([k, v], i) => lines.push(`  ${i + 1}. (${k}절~) ${v}`));
      lines.push('');
    }
    if ((s.obs || '').trim()) lines.push('💡 1. 관찰', s.obs.trim(), '');
    if ((s.questions || '').trim()) lines.push('❓ 나의 질문', s.questions.trim(), '');
    if ((s.bigIdea || '').trim()) lines.push('🎯 2. 한 문장 핵심 요약', s.bigIdea.trim(), '');
    if ((s.interp || '').trim()) lines.push('👑 본문이 드러내는 하나님', s.interp.trim(), '');
    if ((s.gospelLens || '').trim() || (s.gospel || '').trim()) {
      lines.push(`✝️ 3. 예수님·복음 연결${s.gospelLens ? ` (${s.gospelLens})` : ''}`);
      if ((s.gospel || '').trim()) lines.push(s.gospel.trim());
      lines.push('');
    }
    if ((s.apply || '').trim()) lines.push('➡️ 4. 삶과 기도', s.apply.trim(), '');
    const text = lines.join('\n').trim();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast('나의 귀납 연구 노트가 복사되었습니다.');
        return;
      }
    } catch (_err) {}
    const tmp = document.createElement('textarea');
    tmp.value = text;
    tmp.style.position = 'fixed';
    tmp.style.opacity = '0';
    document.body.appendChild(tmp);
    tmp.select();
    document.execCommand('copy');
    tmp.remove();
    showToast('나의 귀납 연구 노트가 복사되었습니다.');
  }

  function renderStudyMode() {
    if (!state.day || !state.entry) return;
    if (!state.entry.study) state.entry.study = createEmptyStudy();
    const study = state.entry.study;
    const verses = state.day.verses || [];
    const langMode = state.prefs.lang;

    const splitBtn = $('studySplitToggleBtn');
    if (splitBtn) {
      splitBtn.classList.toggle('is-active', state.studySplitMode);
      splitBtn.setAttribute('aria-pressed', String(state.studySplitMode));
      splitBtn.textContent = state.studySplitMode ? '✂️ 나누기 완료' : '✂️ 문단 나누기';
    }

    const isWordScope = state.studyMarkScope === 'word';
    const scopeVerseBtn = $('studyScopeVerseBtn');
    const scopeWordBtn = $('studyScopeWordBtn');
    if (scopeVerseBtn) {
      scopeVerseBtn.classList.toggle('is-active', !isWordScope);
      scopeVerseBtn.setAttribute('aria-pressed', String(!isWordScope));
    }
    if (scopeWordBtn) {
      scopeWordBtn.classList.toggle('is-active', isWordScope);
      scopeWordBtn.setAttribute('aria-pressed', String(isWordScope));
    }

    const markCount = Object.keys(study.marks || {}).length;
    const wordMarkCount = countStudyWordMarks(study);
    const splitSet = new Set((study.splits || []).map(String));
    const clearBtn = $('studyClearMarksBtn');
    if (clearBtn) {
      clearBtn.hidden = markCount === 0 && wordMarkCount === 0 && splitSet.size === 0;
    }

    const hintEl = $('studyHintText');
    if (hintEl) {
      if (state.studySplitMode) {
        hintEl.textContent = '절 사이의 [＋ 여기서 문단 나누기]를 눌러 내 방식대로 문단을 나눠 보세요.';
      } else if (isWordScope) {
        const parts = [];
        if (wordMarkCount > 0) parts.push(`단어 ${wordMarkCount}개 표시됨`);
        if (splitSet.size > 0) parts.push(`${splitSet.size + 1}개 문단`);
        hintEl.textContent =
          parts.length > 0
            ? `${parts.join(' · ')} · 원하는 단어를 톡 누르면 해당 단어만 형광펜 표시됩니다.`
            : '원하는 단어를 톡 누르면 해당 단어만 선택한 색으로 형광펜 표시됩니다.';
      } else if (markCount > 0 || wordMarkCount > 0 || splitSet.size > 0) {
        const parts = [];
        if (markCount > 0) parts.push(`${markCount}절 표시됨`);
        if (wordMarkCount > 0) parts.push(`단어 ${wordMarkCount}개`);
        if (splitSet.size > 0) parts.push(`${splitSet.size + 1}개 문단`);
        hintEl.textContent = `${parts.join(' · ')} · 구절을 누르면 선택한 색으로 표시됩니다.`;
      } else {
        hintEl.textContent = '구절을 누르면 선택한 색으로 표시되고, 한 번 더 누르면 지워집니다.';
      }
    }

    // 문단 그룹 구성 (splits에 포함된 구절 번호에서 새 문단 시작)
    const groups = [];
    let current = [];
    verses.forEach((v, idx) => {
      if (idx > 0 && splitSet.has(String(v.num))) {
        groups.push(current);
        current = [];
      }
      current.push(v);
    });
    if (current.length > 0) groups.push(current);

    const hasSplits = groups.length > 1;
    const wrap = $('studyVersesContainer');
    if (wrap) {
      wrap.innerHTML = '';

      groups.forEach((groupVerses, gIdx) => {
        const groupEl = document.createElement('div');
        groupEl.className = hasSplits ? 'study-para-group is-split-group' : 'study-para-group';

        if (hasSplits) {
          const firstNum = groupVerses[0].num;
          const lastNum = groupVerses[groupVerses.length - 1].num;
          const rangeLabel = firstNum === lastNum ? `${firstNum}절` : `${firstNum}–${lastNum}절`;

          const head = document.createElement('div');
          head.className = 'study-para-head';

          const badge = document.createElement('span');
          badge.className = 'study-para-badge';
          badge.textContent = `문단 ${gIdx + 1} · ${rangeLabel}`;

          const headingInput = document.createElement('input');
          headingInput.type = 'text';
          headingInput.className = 'study-heading-input';
          headingInput.placeholder = '이 문단의 소제목을 적어 보세요';
          const headKey = String(firstNum);
          headingInput.dataset.headKey = headKey;
          headingInput.value = (study.headings && study.headings[headKey]) || '';
          headingInput.addEventListener('input', (e) => {
            const val = e.target.value;
            study.headings[headKey] = val;
            const miniInput = document.querySelector(`.study-outline-mini-input[data-head-key="${headKey}"]`);
            if (miniInput && miniInput.value !== val) miniInput.value = val;
            renderStudyFlowRecaps();
            updateStudyPhaseDots();
            scheduleSave();
          });

          head.append(badge, headingInput);

          if (gIdx > 0) {
            const mergeBtn = document.createElement('button');
            mergeBtn.type = 'button';
            mergeBtn.className = 'study-merge-btn';
            mergeBtn.textContent = '× 합치기';
            mergeBtn.addEventListener('click', () => {
              study.splits = (study.splits || []).filter((x) => String(x) !== String(firstNum));
              delete study.headings[headKey];
              renderStudyMode();
              scheduleSave();
            });
            head.appendChild(mergeBtn);
          }

          groupEl.appendChild(head);
        }

        groupVerses.forEach((v, vIdx) => {
          const numKey = String(v.num);
          const mark = study.marks[numKey] || '';
          const noteVal = (study.verseNotes && study.verseNotes[numKey]) || '';

          const block = document.createElement('div');
          block.className = 'study-verse-block';

          const row = document.createElement('div');
          row.className = mark ? `study-verse-row mark-${mark}` : 'study-verse-row';
          row.setAttribute('role', 'listitem');

          const vBtn = document.createElement('button');
          vBtn.type = 'button';
          vBtn.className = 'study-verse-btn';
          vBtn.setAttribute('aria-pressed', String(Boolean(mark)));

          const numSpan = document.createElement('span');
          numSpan.className = 'verse-num';
          numSpan.textContent = numKey;

          const bodyDiv = document.createElement('div');
          bodyDiv.className = 'verse-body';

          if (langMode === 'ko' || langMode === 'both') {
            const koSpan = document.createElement('span');
            koSpan.className = 'verse-ko';
            renderStudyVerseText(koSpan, v.text, numKey, 'ko', study);
            bodyDiv.appendChild(koSpan);
          }
          const enTxt = getVerseEnText(v, langMode);
          if ((isEnglishOnlyMode(langMode) || langMode === 'both') && enTxt) {
            const enSpan = document.createElement('span');
            enSpan.className = isEnglishOnlyMode(langMode) ? 'verse-en is-primary' : 'verse-en';
            renderStudyVerseText(enSpan, enTxt, numKey, 'en', study);
            bodyDiv.appendChild(enSpan);
          }

          vBtn.append(numSpan, bodyDiv);
          vBtn.addEventListener('click', () => {
            if (state.studyMarkScope === 'word') return;
            if (study.marks[numKey] === state.studyActiveMark) {
              delete study.marks[numKey];
            } else {
              study.marks[numKey] = state.studyActiveMark;
            }
            renderStudyMode();
            scheduleSave();
            scheduleFeaturePing({ usedStudyTools: true });
          });

          const noteWrap = document.createElement('div');
          noteWrap.className = 'study-verse-note-wrap';
          noteWrap.hidden = !noteVal;

          const noteInput = document.createElement('input');
          noteInput.type = 'text';
          noteInput.className = 'study-verse-note-input';
          noteInput.placeholder = `${numKey}절 여백 메모 (짧은 관찰·질문)`;
          noteInput.value = noteVal;
          noteInput.addEventListener('input', (e) => {
            const val = e.target.value;
            if (val.trim()) {
              study.verseNotes[numKey] = val;
            } else {
              delete study.verseNotes[numKey];
            }
            memoBtn.classList.toggle('has-note', Boolean(val.trim()));
            scheduleSave();
          });
          noteWrap.appendChild(noteInput);

          const memoBtn = document.createElement('button');
          memoBtn.type = 'button';
          memoBtn.className = noteVal ? 'study-memo-toggle has-note' : 'study-memo-toggle';
          memoBtn.textContent = noteVal ? '메모' : '+메모';
          memoBtn.addEventListener('click', () => {
            const willOpen = noteWrap.hidden;
            noteWrap.hidden = !willOpen;
            if (willOpen) noteInput.focus();
          });

          row.append(vBtn, memoBtn);
          block.append(row, noteWrap);

          if (state.studySplitMode && vIdx < groupVerses.length - 1) {
            const nextV = groupVerses[vIdx + 1];
            const splitInsert = document.createElement('button');
            splitInsert.type = 'button';
            splitInsert.className = 'study-split-insert-btn';
            splitInsert.textContent = `＋ ${nextV.num}절부터 새 문단 나누기`;
            splitInsert.addEventListener('click', () => {
              if (!splitSet.has(String(nextV.num))) {
                study.splits = [...(study.splits || []), nextV.num];
                renderStudyMode();
                scheduleSave();
              }
            });
            block.appendChild(splitInsert);
          }

          groupEl.appendChild(block);
        });

        wrap.appendChild(groupEl);
      });
    }

    renderStudyKeywordBar();
    renderStudyMarkedDigest();
    renderStudyOutlineBridge(groups);
    renderStudyFlowRecaps(groups);
    renderStudyGuides();

    const obsEl = $('studyObsInput');
    const qEl = $('studyQuestionsInput');
    const bigEl = $('studyBigIdeaInput');
    const interpEl = $('studyInterpInput');
    const gospelEl = $('studyGospelInput');
    const applyEl = $('studyApplyInput');
    if (obsEl) obsEl.value = study.obs || '';
    if (qEl) qEl.value = study.questions || '';
    if (bigEl) bigEl.value = study.bigIdea || '';
    if (interpEl) interpEl.value = study.interp || '';
    if (gospelEl) gospelEl.value = study.gospel || '';
    if (applyEl) applyEl.value = study.apply || '';

    document.querySelectorAll('.study-lens-btn').forEach((btn) => {
      const active = (study.gospelLens || '') === btn.dataset.lens;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    updateStudyPhaseDots();
    setStudyPhase(state.studyPhase || 'obs');
  }

  function buildShareText() {
    const picked = getSelectedVerseSummary();
    const mode = state.prefs.lang;
    const grace = (state.entry.grace || '').trim();
    const areaTag = state.entry.area ? `[${state.entry.area}] ` : '';
    const whenTag = state.entry.applyWhen ? `${state.entry.applyWhen} — ` : '';
    const action = (state.entry.applyAction || '').trim();
    const prayer = (state.entry.prayBack || '').trim();

    const pickedRefLabel = formatPickedRefLabel(picked, mode);
    const lines = [
      `[New Song 오늘의 발견 · ${state.day.shortLabel}]`,
      `${state.day.title} (${state.day.reference})`,
      '',
      `📖 붙잡은 말씀 (${pickedRefLabel})`
    ];

    if (isEnglishOnlyMode(mode) && picked.enText) {
      lines.push(`"${picked.enText}"`);
    } else {
      lines.push(`"${picked.text}"`);
      if (mode === 'both' && picked.enText) {
        lines.push(`"${picked.enText}"`);
      }
    }
    if (grace) {
      lines.push('', `✨ 오늘 만난 주님`, grace);
    }
    if (action) {
      lines.push('', `👣 오늘의 한 걸음`, `${areaTag}${whenTag}${action}`);
    }
    if (prayer) {
      lines.push('', `🙏 한 줄 기도`, prayer);
    }

    lines.push('', `🔗 함께 묵상하기: ${getShareUrl(state.day.date)}`);

    return lines.join('\n');
  }

  function getShareUrl(dateStr) {
    const loc = window.location;
    let base;
    if (loc.protocol === 'https:') {
      base = `${loc.origin}${loc.pathname.replace(/index\.html$/, '')}`;
    } else {
      base =
        (state.schedule && state.schedule.siteUrl) ||
        `https://${(state.schedule && state.schedule.qtDomain) || 'qt.new-song.org'}/`;
    }
    if (!base.endsWith('/')) base += '/';
    return `${base}?d=${dateStr}`;
  }

  async function copyShareText() {
    const text = buildShareText();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast('소그룹·카톡 나눔 문구가 복사되었습니다.');
        return;
      }
    } catch (_err) {
      // fallback below
    }
    const tmp = document.createElement('textarea');
    tmp.value = text;
    tmp.style.position = 'fixed';
    tmp.style.opacity = '0';
    document.body.appendChild(tmp);
    tmp.select();
    document.execCommand('copy');
    tmp.remove();
    showToast('소그룹·카톡 나눔 문구가 복사되었습니다.');
  }

  async function shareNative() {
    const text = buildShareText();
    if (navigator.share) {
      try {
        await navigator.share({
          title: `New Song 오늘의 발견 — ${state.day.reference}`,
          text
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    await copyShareText();
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function escapeIcsText(str) {
    return String(str || '')
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');
  }

  function downloadReminderIcs(hour) {
    if (!state.day || !state.entry) return;
    const dateCompact = state.day.date.replace(/-/g, '');
    const start = `${dateCompact}T${pad2(hour)}0000`;
    const end = `${dateCompact}T${pad2(hour)}1500`;
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';

    const picked = getSelectedVerseSummary();
    const actionText =
      (state.entry.applyAction || '').trim() || '오늘 붙잡은 말씀을 잠깐 떠올리며 기도하기';
    const desc = [
      `말씀: ${picked.ref} - "${picked.text}"`,
      `적용: ${actionText}`,
      state.entry.prayBack ? `기도: ${state.entry.prayBack}` : ''
    ]
      .filter(Boolean)
      .join('\n');

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//NewSong//DailyDiscoveryQT//KO',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:qt-${state.day.date}-${hour}@new-song.org`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:${escapeIcsText(`[큐티 적용] ${state.day.reference}`)}`,
      `DESCRIPTION:${escapeIcsText(desc)}`,
      'BEGIN:VALARM',
      'TRIGGER:-PT5M',
      'ACTION:DISPLAY',
      'DESCRIPTION:오늘의 큐티 한 걸음을 기억해 보세요.',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n');

    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qt-reminder-${state.day.date}-${hour}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`${hour === 13 ? '오후 1시' : '저녁 8시'} 캘린더 알림 파일을 저장했습니다.`);
  }

  function collectAllSavedEntries() {
    const items = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) {
          const raw = localStorage.getItem(k);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date || '') && isActiveEntry(parsed)) {
              items.push(parsed);
            }
          }
        }
      }
    } catch (_err) {
      // ignore
    }
    return items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }

  function resolveEntryMeta(item) {
    const fallbackDays = window.QT_FALLBACK_DATA ? window.QT_FALLBACK_DATA.days : {};
    const dayMeta = fallbackDays[item.date] || (state.day && state.day.date === item.date ? state.day : null);
    const snap = item.savedSummary || {};
    return {
      reference: snap.reference || (dayMeta && dayMeta.reference) || '저장된 말씀',
      shortLabel: snap.shortLabel || (dayMeta && dayMeta.shortLabel) || item.date.slice(5).replace('-', '/'),
      title: snap.title || (dayMeta && dayMeta.title) || '나의 말씀 묵상',
      pickedRef: snap.pickedRef || (dayMeta && dayMeta.application && dayMeta.application.defaultVerseRef) || '',
      pickedVerse: snap.pickedVerse || (dayMeta && dayMeta.application && dayMeta.application.defaultVerseText) || ''
    };
  }

  function getMonthCompletedCount(ym, entries) {
    const list = entries || collectAllSavedEntries();
    return list.filter((x) => (x.date || '').startsWith(ym) && Boolean(x.completedAt)).length;
  }

  function updateMonthlyHeaderBadge() {
    const badge = $('monthlyCountBadge');
    const btn = $('historyOpenBtn');
    if (!badge || !btn) return;
    const baseYm = ((state.day && state.day.date) || getKstTodayDate()).slice(0, 7);
    const entries = collectAllSavedEntries();
    const count = getMonthCompletedCount(baseYm, entries);
    if (count > 0) {
      badge.textContent = String(count);
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
    const doneToday = Boolean(state.entry && state.entry.completedAt);
    btn.classList.toggle('is-done-today', doneToday);
  }

  function renderCompletionControls() {
    const btn = $('completeQtBtn');
    const label = $('completeQtLabel');
    const sub = $('completeQtSub');
    const actionsRow = $('completedActionsRow');
    if (!btn || !label || !sub || !state.day || !state.entry) return;

    const ym = state.day.date.slice(0, 7);
    const monthNum = Number(ym.split('-')[1]);
    const count = getMonthCompletedCount(ym);
    const isDone = Boolean(state.entry.completedAt);

    btn.classList.toggle('is-completed', isDone);
    btn.setAttribute('aria-pressed', String(isDone));

    if (isDone) {
      label.textContent = '오늘의 묵상 완료됨';
      sub.textContent = `${monthNum}월 ${Math.max(1, count)}번째 말씀과 만났어요 · 눌러서 발견 달력 보기`;
      if (actionsRow) actionsRow.hidden = false;
    } else {
      label.textContent = '오늘의 묵상 완료하기';
      sub.textContent =
        count > 0
          ? `완료 도장을 찍으면 ${monthNum}월 ${count + 1}번째 발견이 기록됩니다`
          : '완료 도장을 찍고 이번 달 나의 발견 달력을 확인해 보세요';
      if (actionsRow) actionsRow.hidden = true;
    }

    // 스토리 · 직접 연구 모드의 완료 버튼도 동일하게 동기화
    const extraBtns = [
      {
        btn: $('storyCompleteBtn'),
        label: $('storyCompleteLabel'),
        sub: $('storyCompleteSub'),
        row: $('storyCompletedActionsRow'),
        defaultTitle: '오늘의 3분 큐티 완료하기'
      },
      {
        btn: $('studyCompleteBtn'),
        label: $('studyCompleteLabel'),
        sub: $('studyCompleteSub'),
        row: $('studyCompletedActionsRow'),
        defaultTitle: '오늘의 말씀 연구 완료하기'
      }
    ];
    extraBtns.forEach((item) => {
      if (!item.btn || !item.label || !item.sub) return;
      item.btn.classList.toggle('is-completed', isDone);
      item.btn.setAttribute('aria-pressed', String(isDone));
      if (isDone) {
        item.label.textContent = '오늘의 묵상 완료됨';
        item.sub.textContent = `${monthNum}월 ${Math.max(1, count)}번째 말씀과 만났어요 · 눌러서 발견 달력 보기`;
        if (item.row) item.row.hidden = false;
      } else {
        item.label.textContent = item.defaultTitle;
        item.sub.textContent =
          count > 0
            ? `완료 도장을 찍으면 ${monthNum}월 ${count + 1}번째 발견이 기록됩니다`
            : '완료 도장을 찍고 이번 달 나의 발견 달력을 확인해 보세요';
        if (item.row) item.row.hidden = true;
      }
    });

    updateStepProgress();
  }

  function handleCompleteQtClick() {
    if (!state.day || !state.entry) return;
    if (!state.entry.completedAt) {
      state.entry.completedAt = new Date().toISOString();
      persistEntry();
      renderCompletionControls();
      syncCompletionToPushServer(state.day.date, true);
      reportUsagePing(true);
      openHistoryModal({ celebrate: true, focusDate: state.day.date });
    } else {
      openHistoryModal({ celebrate: false, focusDate: state.day.date });
    }
  }

  function undoCompleteQt() {
    if (!state.day || !state.entry || !state.entry.completedAt) return;
    state.entry.completedAt = '';
    persistEntry();
    renderCompletionControls();
    syncCompletionToPushServer(state.day.date, false);
    reportUsagePing(false);
    showToast('오늘의 완료 표시를 해제했습니다.');
  }

  function renderPastMemoryCard() {
    const card = $('pastMemoryCard');
    if (!card || !state.day || state.memoryDismissed) {
      if (card) card.hidden = true;
      return;
    }

    const prevDate = shiftDate(state.day.date, -1);
    const yesterdayShown = !$('yesterdayReviewCard').hidden;
    const pastItems = collectAllSavedEntries().filter((item) => {
      if (!item.date || item.date >= state.day.date) return false;
      if (yesterdayShown && item.date === prevDate) return false;
      return true;
    });

    if (pastItems.length === 0) {
      card.hidden = true;
      return;
    }

    const weekAgo = shiftDate(state.day.date, -7);
    const monthAgo = shiftDate(state.day.date, -30);
    let pickedItem = pastItems.find((x) => x.date === weekAgo);
    let badgeText = '일주일 전 오늘의 발견';

    if (!pickedItem) {
      pickedItem = pastItems.find((x) => x.date === monthAgo);
      badgeText = '한 달 전 오늘의 발견';
    }
    if (!pickedItem) {
      const completedPool = pastItems.filter((x) => Boolean(x.completedAt));
      const pool = completedPool.length > 0 ? completedPool : pastItems;
      const seed = state.day.date.split('-').reduce((acc, n) => acc + Number(n), 0);
      pickedItem = pool[seed % pool.length];
      badgeText = '지난 발견 리마인드';
    }

    const meta = resolveEntryMeta(pickedItem);
    $('pastMemoryBadge').textContent = badgeText;
    $('pastMemoryRef').textContent = `${meta.shortLabel} · ${meta.reference}`;
    $('pastMemoryVerse').textContent = meta.pickedVerse
      ? `"${meta.pickedVerse}"`
      : meta.title;

    const myNote =
      (pickedItem.applyAction || '').trim()
        ? `나의 한 걸음: ${(pickedItem.applyAction || '').trim()}`
        : (pickedItem.grace || '').trim()
          ? `만난 주님: ${(pickedItem.grace || '').trim()}`
          : '';
    const noteEl = $('pastMemoryNote');
    if (myNote) {
      noteEl.textContent = myNote;
      noteEl.hidden = false;
    } else {
      noteEl.hidden = true;
    }

    $('pastMemoryOpenBtn').onclick = () => {
      openHistoryModal({ celebrate: false, focusDate: pickedItem.date });
    };

    card.hidden = false;
  }

  function shiftYearMonth(ym, deltaMonths) {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
  }

  function renderSelectedCalendarCard(dateStr, entryMap) {
    const box = $('selectedDayCard');
    if (!box) return;
    const item = dateStr ? entryMap.get(dateStr) : null;
    if (!item) {
      box.hidden = true;
      return;
    }

    const meta = resolveEntryMeta(item);
    const isDone = Boolean(item.completedAt);
    const visibleDates = getVisibleDates();
    const canNavigate = visibleDates.includes(item.date);

    box.innerHTML = '';

    const top = document.createElement('div');
    top.className = 'selected-day-top';
    const dateSpan = document.createElement('span');
    dateSpan.className = 'selected-day-date';
    dateSpan.textContent = `${item.date} · ${meta.reference}`;
    const statusSpan = document.createElement('span');
    statusSpan.className = isDone ? 'selected-day-status' : 'selected-day-status is-memo';
    statusSpan.textContent = isDone ? '✓ 묵상 완료' : '작성 메모';
    top.append(dateSpan, statusSpan);

    const titleEl = document.createElement('h4');
    titleEl.className = 'selected-day-title';
    titleEl.textContent = meta.title;

    box.append(top, titleEl);

    if (meta.pickedVerse) {
      const verseP = document.createElement('p');
      verseP.className = 'selected-day-verse';
      verseP.textContent = meta.pickedVerse;
      box.appendChild(verseP);
    }

    const notesWrap = document.createElement('div');
    notesWrap.className = 'selected-day-notes';
    const addNoteRow = (labelTxt, valTxt) => {
      const clean = (valTxt || '').trim();
      if (!clean) return;
      const row = document.createElement('div');
      row.className = 'selected-note-row';
      const st = document.createElement('strong');
      st.textContent = labelTxt;
      row.append(st, document.createTextNode(clean));
      notesWrap.appendChild(row);
    };
    addNoteRow('만난 주님', item.grace);
    const actionCombined = [
      item.area ? `[${item.area}]` : '',
      item.applyWhen ? `(${item.applyWhen})` : '',
      (item.applyAction || '').trim()
    ]
      .filter(Boolean)
      .join(' ');
    if ((item.applyAction || '').trim()) {
      addNoteRow('한 걸음', actionCombined);
    }
    if (item.prayBackCustomized || isDone) {
      addNoteRow('한 줄 기도', item.prayBack);
    }
    if (notesWrap.childElementCount > 0) {
      box.appendChild(notesWrap);
    }

    const actions = document.createElement('div');
    actions.className = 'selected-day-actions';

    if (!isDone) {
      const stampBtn = document.createElement('button');
      stampBtn.type = 'button';
      stampBtn.className = 'btn-soft-primary';
      stampBtn.textContent = '✓ 이 날도 완료 도장 찍기';
      stampBtn.addEventListener('click', () => {
        item.completedAt = new Date().toISOString();
        try {
          localStorage.setItem(STORAGE_PREFIX + item.date, JSON.stringify(item));
        } catch (_err) {}
        if (state.day && state.day.date === item.date) {
          state.entry = loadEntry(item.date);
          renderCompletionControls();
        }
        updateMonthlyHeaderBadge();
        renderCalendarModal();
        showToast(`${meta.shortLabel} 묵상 완료 도장을 찍었습니다.`);
      });
      actions.appendChild(stampBtn);
    } else {
      const spacer = document.createElement('span');
      actions.appendChild(spacer);
    }

    if (canNavigate) {
      const goBtn = document.createElement('button');
      goBtn.type = 'button';
      goBtn.className = 'btn-text-sage';
      goBtn.textContent = '이 날짜 본문 전체 보기 →';
      goBtn.addEventListener('click', async () => {
        $('historyModal').hidden = true;
        try {
          await loadDay(item.date);
        } catch (_err) {
          showToast('해당 날짜의 본문 파일을 찾을 수 없습니다.');
        }
      });
      actions.appendChild(goBtn);
    }

    box.appendChild(actions);
    box.hidden = false;
  }

  function renderCalendarModal() {
    const items = collectAllSavedEntries();
    const entryMap = new Map(items.map((x) => [x.date, x]));
    const ym = state.calendarMonth || ((state.day && state.day.date) || getKstTodayDate()).slice(0, 7);
    state.calendarMonth = ym;

    const [year, month] = ym.split('-').map(Number);
    $('calendarMonthLabel').textContent = `${year}년 ${month}월`;

    const monthCompleted = items.filter((x) => x.date.startsWith(ym) && Boolean(x.completedAt)).length;
    const totalCompleted = items.filter((x) => Boolean(x.completedAt)).length;
    $('monthCompletedStat').textContent = `이번 달 ${monthCompleted}일 완료`;
    $('totalSavedStat').textContent = `누적 ${Math.max(totalCompleted, items.length)}일`;
    $('monthlyFeedTitle').textContent = `${month}월에 남긴 묵상 모아보기`;

    const celebBanner = $('calendarCelebrationBanner');
    if (celebBanner && !celebBanner.hidden) {
      $('celebrationTitle').textContent = `${month}월 ${Math.max(1, monthCompleted)}번째 말씀과 깊이 만났어요!`;
    }

    const grid = $('calendarGrid');
    grid.innerHTML = '';

    const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const releaseDate = getReleaseDate();
    const todayStr = (state.day && state.day.date) || releaseDate;

    for (let i = 0; i < firstWeekday; i++) {
      const empty = document.createElement('span');
      empty.className = 'cal-cell-empty';
      grid.appendChild(empty);
    }

    const monthItems = items.filter((x) => x.date.startsWith(ym));
    if (!state.selectedCalendarDate || !state.selectedCalendarDate.startsWith(ym)) {
      state.selectedCalendarDate = monthItems[0] ? monthItems[0].date : '';
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${ym}-${pad2(d)}`;
      const item = entryMap.get(dateStr);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cal-day';
      btn.textContent = String(d);

      if (dateStr === todayStr) btn.classList.add('is-today');
      if (item && item.completedAt) {
        btn.classList.add('is-completed');
      } else if (item) {
        btn.classList.add('has-memo');
      }
      if (state.selectedCalendarDate === dateStr && item) {
        btn.classList.add('is-selected');
      }

      if (dateStr > releaseDate && !item) {
        btn.disabled = true;
      } else {
        btn.addEventListener('click', async () => {
          if (item) {
            state.selectedCalendarDate = dateStr;
            renderCalendarModal();
          } else if (getVisibleDates().includes(dateStr)) {
            $('historyModal').hidden = true;
            await loadDay(dateStr);
          } else {
            showToast(`${month}월 ${d}일에는 저장된 묵상 기록이 없습니다.`);
          }
        });
      }

      grid.appendChild(btn);
    }

    renderSelectedCalendarCard(state.selectedCalendarDate, entryMap);

    const listEl = $('historyList');
    listEl.innerHTML = '';

    if (monthItems.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'modal-desc';
      empty.textContent = `${month}월에는 아직 남긴 묵상 기록이 없습니다. 오늘 말씀을 읽고 완료 도장을 찍어 보세요.`;
      listEl.appendChild(empty);
    } else {
      monthItems.forEach((item) => {
        const meta = resolveEntryMeta(item);
        const isDone = Boolean(item.completedAt);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = isDone ? 'history-item is-completed-item' : 'history-item';

        const top = document.createElement('div');
        top.className = 'history-item-top';
        const dSpan = document.createElement('span');
        dSpan.textContent = `${meta.shortLabel} · ${meta.reference}`;
        const tagSpan = document.createElement('span');
        tagSpan.className = 'history-stamp-tag';
        tagSpan.textContent = isDone ? '✓ 완료' : '메모';
        top.append(dSpan, tagSpan);

        const title = document.createElement('div');
        title.className = 'history-item-title';
        title.textContent = meta.title;

        const action = document.createElement('div');
        action.className = 'history-item-action';
        action.textContent =
          (item.applyAction || '').trim() ||
          (item.grace || '').trim() ||
          meta.pickedVerse ||
          '본문 하이라이트/메모 저장됨';

        btn.append(top, title, action);
        btn.addEventListener('click', () => {
          state.selectedCalendarDate = item.date;
          renderCalendarModal();
          const cardEl = $('selectedDayCard');
          if (cardEl) cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
        listEl.appendChild(btn);
      });
    }
  }

  function openHistoryModal(opts = {}) {
    const celebrate = Boolean(opts && opts.celebrate);
    const focusDate = (opts && typeof opts.focusDate === 'string' && opts.focusDate) || (state.day && state.day.date) || getKstTodayDate();
    state.calendarMonth = focusDate.slice(0, 7);
    state.selectedCalendarDate = focusDate;

    const celebBanner = $('calendarCelebrationBanner');
    if (celebBanner) {
      celebBanner.hidden = !celebrate;
    }

    renderCalendarModal();
    $('historyModal').hidden = false;
  }

  function exportAllHistoryJson() {
    const items = collectAllSavedEntries();
    const blob = new Blob([JSON.stringify(items, null, 2)], {
      type: 'application/json;charset=utf-8'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `newsong-qt-backup-${getKstTodayDate()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('전체 묵상 기록 백업 파일을 저장했습니다.');
  }

  function importAllHistoryJson(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '[]'));
        if (!Array.isArray(parsed)) throw new Error('올바른 백업 파일 형식이 아닙니다.');
        let restored = 0;
        parsed.forEach((item) => {
          if (item && /^\d{4}-\d{2}-\d{2}$/.test(item.date || '')) {
            localStorage.setItem(STORAGE_PREFIX + item.date, JSON.stringify(item));
            restored += 1;
          }
        });
        if (state.day) {
          state.entry = loadEntry(state.day.date);
          renderDayContent();
          renderYesterdayReview();
        }
        renderCalendarModal();
        showToast(`${restored}일 치 묵상 기록을 복원했습니다.`);
      } catch (_err) {
        showToast('백업 파일을 읽을 수 없습니다. JSON 파일을 확인해 주세요.');
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  function stopBreathPause() {
    clearInterval(state.breathTimer);
    state.breathTimer = null;
    const guide = $('breathGuide');
    const btn = $('breathToggleBtn');
    if (guide) guide.hidden = true;
    if (btn) {
      btn.setAttribute('aria-expanded', 'false');
      btn.textContent = '잠시 숨 고르기';
    }
  }

  function toggleBreathPause() {
    const guide = $('breathGuide');
    const btn = $('breathToggleBtn');
    const prompt = $('breathPrompt');
    if (!guide || !btn || !prompt) return;

    if (!guide.hidden) {
      stopBreathPause();
      return;
    }

    guide.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    btn.textContent = '멈추기';

    const phases = [
      '4초간 천천히 들이쉬며, 주님이 여기에 계심을 기억합니다',
      '4초간 고요히 내쉬며, 마음의 분주함을 내려놓습니다',
      '한 번 더 깊이 들이쉬며, 말씀 들을 마음을 엽니다',
      '평안히 내쉬며, 오늘 주시는 음성을 기다립니다'
    ];
    let step = 0;
    prompt.textContent = phases[0];

    clearInterval(state.breathTimer);
    state.breathTimer = setInterval(() => {
      step += 1;
      if (step >= phases.length) {
        stopBreathPause();
        return;
      }
      prompt.textContent = phases[step];
    }, 4000);
  }

  function setupScrollProgress() {
    const bar = $('readingProgressBar');
    const pills = Array.from(document.querySelectorAll('.step-pill'));
    const sections = ['step-1', 'step-2', 'step-3', 'step-4', 'step-5']
      .map((id) => $(id))
      .filter(Boolean);
    const heroNav = document.querySelector('.hero-card .step-nav');
    const stickyNav = $('stickyStepNav');
    const topbarInner = document.querySelector('.topbar-inner');

    const onScroll = () => {
      const scrollTop = window.scrollY || document.documentElement.scrollTop;
      const docHeight =
        document.documentElement.scrollHeight - window.innerHeight;
      const pct = docHeight > 0 ? Math.min(100, Math.max(0, (scrollTop / docHeight) * 100)) : 0;
      if (bar) bar.style.width = `${pct.toFixed(1)}%`;

      // ① 큰 히어로 단계 바가 상단 바 뒤로 사라지면 미니 단계 바를 고정 노출 (발견 모드에서만)
      if (heroNav && stickyNav && topbarInner) {
        const showMini =
          state.prefs.mode === 'discovery' &&
          heroNav.getBoundingClientRect().bottom < topbarInner.getBoundingClientRect().bottom;
        if (showMini !== stickyNav.classList.contains('is-visible')) {
          stickyNav.classList.toggle('is-visible', showMini);
          if (showMini) stickyNav.removeAttribute('inert');
          else stickyNav.setAttribute('inert', '');
        }
      }

      let currentId = sections[0] ? sections[0].id : '';
      sections.forEach((sec) => {
        const rect = sec.getBoundingClientRect();
        if (rect.top <= 150) currentId = sec.id;
      });
      pills.forEach((pill) => {
        pill.classList.toggle(
          'is-current',
          pill.getAttribute('href') === `#${currentId}`
        );
      });

      updateFabVisibility();
      if (!state.collapseQueued) {
        state.collapseQueued = true;
        window.requestAnimationFrame(() => {
          state.collapseQueued = false;
          autoCollapsePassedSteps();
        });
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    onScroll();
  }

  function isStandaloneMode() {
    return Boolean(
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
        window.navigator.standalone
    );
  }

  function isIosDevice() {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function isIosSafariBrowser() {
    if (!isIosDevice()) return false;
    const ua = (navigator.userAgent || '').toLowerCase();
    const isOther =
      ua.includes('crios') ||
      ua.includes('fxios') ||
      ua.includes('kakaotalk') ||
      ua.includes('naver') ||
      ua.includes('line/') ||
      ua.includes('instagram') ||
      ua.includes('fban') ||
      ua.includes('fbav');
    return ua.includes('safari') && !isOther;
  }

  function openInstallGuideModal() {
    const modal = $('installGuideModal');
    if (!modal) return;
    const iosSafari = $('installIosSafariSteps');
    const iosInApp = $('installIosInAppSteps');
    const androidEl = $('installAndroidSteps');

    iosSafari.hidden = true;
    iosInApp.hidden = true;
    androidEl.hidden = true;

    if (isIosDevice()) {
      if (isIosSafariBrowser()) {
        iosSafari.hidden = false;
      } else {
        iosInApp.hidden = false;
      }
    } else {
      androidEl.hidden = false;
    }
    modal.hidden = false;
  }

  async function triggerInstallExperience() {
    if (isStandaloneMode()) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      const choice = await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      if (choice && choice.outcome === 'accepted') {
        $('pwaInstallBanner').hidden = true;
      }
      return;
    }
    openInstallGuideModal();
  }

  function setupKakaoAndPwaBanners() {
    const ua = navigator.userAgent.toLowerCase();
    const isKakao = ua.includes('kakaotalk');
    const standalone = isStandaloneMode();
    const dismissKey = 'qt_install_banner_dismissed_v1';
    let dismissedRecently = false;
    try {
      const ts = Number(localStorage.getItem(dismissKey) || 0);
      dismissedRecently = ts > 0 && Date.now() - ts < 7 * 24 * 60 * 60 * 1000;
    } catch (_err) {}

    if (isKakao) {
      $('kakaoBanner').hidden = false;
      $('kakaoOpenExternalBtn').addEventListener('click', () => {
        const target = window.location.href;
        window.location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(target)}`;
      });
      $('kakaoBannerCloseBtn').addEventListener('click', () => {
        $('kakaoBanner').hidden = true;
      });
    }

    // 미설치 모바일 브라우저(아이폰 Safari 포함)에서 1줄 설치 안내 배너 표시
    const isMobileLike = isIosDevice() || /android|mobile/i.test(ua);
    if (!standalone && !isKakao && isMobileLike && !dismissedRecently) {
      const cta = $('pwaInstallCta');
      if (cta && isIosDevice()) cta.textContent = '10초 설치 방법 →';
      $('pwaInstallBanner').hidden = false;
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredInstallPrompt = e;
      if (!standalone && !isKakao && !dismissedRecently) {
        const cta = $('pwaInstallCta');
        if (cta) cta.textContent = '홈에 추가';
        $('pwaInstallBanner').hidden = false;
      }
    });

    window.addEventListener('appinstalled', () => {
      state.deferredInstallPrompt = null;
      $('pwaInstallBanner').hidden = true;
      $('installGuideModal').hidden = true;
      showToast('홈 화면에 New Song QT가 추가되었습니다!');
    });

    $('pwaInstallBtn').addEventListener('click', triggerInstallExperience);

    $('pwaInstallCloseBtn').addEventListener('click', () => {
      $('pwaInstallBanner').hidden = true;
      try {
        localStorage.setItem(dismissKey, String(Date.now()));
      } catch (_err) {}
    });

    // 상단 왼쪽 '오늘의 발견' 로고 클릭 시: 미설치면 설치 안내, 설치 상태면 맨 위로 이동
    const brandBtn = $('topbarBrandBtn');
    if (brandBtn) {
      brandBtn.addEventListener('click', triggerInstallExperience);
      brandBtn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          triggerInstallExperience();
        }
      });
    }

    $('installGuideCloseBtn').addEventListener('click', () => {
      $('installGuideModal').hidden = true;
    });
    $('installGuideModal').addEventListener('click', (e) => {
      if (e.target === $('installGuideModal')) $('installGuideModal').hidden = true;
    });
  }

  // ───── 매일 말씀 알림 (Web Push) ─────
  function loadNotifyPrefs() {
    try {
      const raw = localStorage.getItem(NOTIFY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        state.notify = {
          enabled: Boolean(parsed.enabled),
          morningEnabled: parsed.morningEnabled !== false,
          morningTime: /^\d{2}:00$/.test(parsed.morningTime || '') ? parsed.morningTime : '07:00',
          eveningEnabled: parsed.eveningEnabled !== false,
          eveningTime: /^\d{2}:00$/.test(parsed.eveningTime || '') ? parsed.eveningTime : '20:00',
          subId: String(parsed.subId || '')
        };
      }
    } catch (_err) {
      // ignore
    }
    updateNotifyHeaderIndicator();
  }

  function saveNotifyPrefs() {
    try {
      localStorage.setItem(NOTIFY_KEY, JSON.stringify(state.notify));
    } catch (_err) {
      // ignore
    }
    updateNotifyHeaderIndicator();
  }

  function getPushConfig() {
    const api = String((state.schedule && state.schedule.pushApiUrl) || '').replace(/\/+$/, '');
    const key = String((state.schedule && state.schedule.vapidPublicKey) || '').trim();
    return { api, key, ready: Boolean(api && key) };
  }

  function isIosNonStandalone() {
    const ua = navigator.userAgent || '';
    const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone =
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      Boolean(window.navigator.standalone);
    return isIos && !isStandalone;
  }

  function urlBase64ToUint8Array(base64String) {
    const pad = '='.repeat((4 - (base64String.length % 4)) % 4);
    const b64 = (base64String + pad).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(b64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function formatKoreanHour(hhmm) {
    const h = Number(String(hhmm || '07:00').split(':')[0]);
    if (h < 12) return `오전 ${h}:00`;
    if (h === 12) return '낮 12:00';
    return `오후 ${h - 12}:00`;
  }

  function getTodayReminderCopy(kind) {
    const d = state.day || {};
    const rem = d.reminders || {};
    const ref = d.reference || '오늘의 말씀';
    const titleText = d.title || '오늘의 발견';
    if (kind === 'evening') {
      return {
        title: rem.eveningTitle || `하루를 마치기 전 · ${ref}`,
        body: rem.eveningBody || `잠시 숨을 고르고, 오늘 ${ref} 말씀 안에서 주님의 음성을 들어볼까요?`
      };
    }
    return {
      title: rem.morningTitle || `${ref} · ${titleText}`,
      body: rem.morningBody || `오늘 ${ref} 말씀 안에서 주님의 음성을 들으며 하루를 열어볼까요?`
    };
  }

  function updateNotifyHeaderIndicator() {
    const btn = $('notifyOpenBtn');
    const dot = $('notifyActiveDot');
    if (btn) btn.classList.toggle('is-enabled', Boolean(state.notify.enabled));
    if (dot) dot.hidden = !state.notify.enabled;
  }

  function renderNotifyPreview(kind) {
    state.notifyPreviewKind = kind === 'evening' ? 'evening' : 'morning';
    const isMorning = state.notifyPreviewKind === 'morning';
    const mBtn = $('previewMorningBtn');
    const eBtn = $('previewEveningBtn');
    if (mBtn) mBtn.classList.toggle('is-active', isMorning);
    if (eBtn) eBtn.classList.toggle('is-active', !isMorning);

    const copy = getTodayReminderCopy(state.notifyPreviewKind);
    const timeVal = isMorning
      ? ($('notifyMorningTime') && $('notifyMorningTime').value) || state.notify.morningTime
      : ($('notifyEveningTime') && $('notifyEveningTime').value) || state.notify.eveningTime;
    $('notifyPreviewTime').textContent = formatKoreanHour(timeVal);
    $('notifyPreviewTitle').textContent = copy.title;
    $('notifyPreviewText').textContent = copy.body;
  }

  function renderNotifyModal() {
    const cfg = getPushConfig();
    $('notifyMorningToggle').checked = state.notify.morningEnabled;
    $('notifyMorningTime').value = state.notify.morningTime;
    $('notifyEveningToggle').checked = state.notify.eveningEnabled;
    $('notifyEveningTime').value = state.notify.eveningTime;

    $('notifyIosGuide').hidden = !isIosNonStandalone();
    $('notifySaveBtn').textContent = state.notify.enabled ? '알림 설정 저장' : '매일 말씀 알림 켜기';
    $('notifyDisableBtn').hidden = !state.notify.enabled;

    const noteEl = $('notifyStatusNote');
    if (state.notify.enabled) {
      const parts = [];
      if (state.notify.morningEnabled) parts.push(`아침 ${formatKoreanHour(state.notify.morningTime)}`);
      if (state.notify.eveningEnabled) parts.push(`저녁 ${formatKoreanHour(state.notify.eveningTime)} (미완료 시)`);
      noteEl.textContent = cfg.ready
        ? `알림이 켜져 있습니다 · ${parts.join(' / ')}`
        : `설정이 저장되었습니다 (${parts.join(' / ')}). 서버 연결 후 자동 발송이 시작됩니다.`;
      noteEl.hidden = false;
    } else if (!cfg.ready) {
      noteEl.textContent = '알림 서버 연결 준비 중입니다. 먼저 아래 [미리 받아보기]로 오늘 알림 화면을 체험해 보실 수 있어요.';
      noteEl.hidden = false;
    } else {
      noteEl.hidden = true;
    }

    renderNotifyPreview(state.notifyPreviewKind);
  }

  function openNotifyModal() {
    renderNotifyModal();
    $('notifyModal').hidden = false;
  }

  async function ensurePushSubscription(vapidPublicKey) {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      throw new Error('이 브라우저에서는 푸시 알림을 지원하지 않습니다.');
    }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey)
      });
    }
    return sub;
  }

  async function saveNotificationSettings() {
    const morningEnabled = $('notifyMorningToggle').checked;
    const morningTime = $('notifyMorningTime').value;
    const eveningEnabled = $('notifyEveningToggle').checked;
    const eveningTime = $('notifyEveningTime').value;

    if (!morningEnabled && !eveningEnabled) {
      showToast('아침 초대 또는 저녁 리마인드 중 하나 이상을 선택해 주세요.');
      return;
    }

    if (isIosNonStandalone()) {
      showToast('아이폰에서는 먼저 "홈 화면에 추가" 후 아이콘으로 열어 알림을 켜 주세요.');
      return;
    }

    if (!('Notification' in window)) {
      showToast('이 기기에서는 브라우저 알림을 지원하지 않습니다.');
      return;
    }

    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      showToast('알림 권한이 허용되지 않았습니다. 브라우저 설정에서 알림을 허용해 주세요.');
      return;
    }

    const cfg = getPushConfig();
    state.notify.morningEnabled = morningEnabled;
    state.notify.morningTime = morningTime;
    state.notify.eveningEnabled = eveningEnabled;
    state.notify.eveningTime = eveningTime;

    if (cfg.ready) {
      try {
        const sub = await ensurePushSubscription(cfg.key);
        const completedDate =
          state.entry && state.entry.completedAt && state.day ? state.day.date : '';
        const res = await fetch(`${cfg.api}/api/subscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subscription: sub.toJSON(),
            morningEnabled,
            morningTime,
            eveningEnabled,
            eveningTime,
            completedDate
          })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || '알림 등록에 실패했습니다.');
        state.notify.subId = data.id || '';
        state.notify.enabled = true;
        saveNotifyPrefs();
        renderNotifyModal();
        showToast('매일 말씀 알림이 켜졌습니다. 완료한 날엔 저녁 알림이 울리지 않아요.');
      } catch (err) {
        showToast(err.message || '알림 서버 연결 중 문제가 발생했습니다.');
      }
      return;
    }

    state.notify.enabled = true;
    saveNotifyPrefs();
    renderNotifyModal();
    showToast('알림 시간 설정을 저장했습니다.');
  }

  async function disableNotifications() {
    const cfg = getPushConfig();
    try {
      if ('serviceWorker' in navigator && 'PushManager' in window) {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          if (cfg.ready) {
            await fetch(`${cfg.api}/api/unsubscribe`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: state.notify.subId, endpoint: sub.endpoint })
            }).catch(() => {});
          }
          await sub.unsubscribe().catch(() => {});
        }
      }
    } catch (_err) {
      // ignore
    }
    state.notify.enabled = false;
    state.notify.subId = '';
    saveNotifyPrefs();
    renderNotifyModal();
    showToast('매일 말씀 알림을 껐습니다.');
  }

  async function sendTestNotification() {
    if (isIosNonStandalone()) {
      showToast('아이폰에서는 "홈 화면에 추가" 후 아이콘으로 열면 알림을 받아보실 수 있어요.');
      return;
    }
    if (!('Notification' in window)) {
      showToast('이 기기에서는 브라우저 알림을 지원하지 않습니다.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      showToast('알림 권한을 허용해 주시면 미리 받아보실 수 있어요.');
      return;
    }

    const kind = state.notifyPreviewKind;
    const cfg = getPushConfig();
    if (cfg.ready && 'serviceWorker' in navigator && 'PushManager' in window) {
      try {
        const sub = await ensurePushSubscription(cfg.key);
        const res = await fetch(`${cfg.api}/api/test`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subscription: sub.toJSON(), kind })
        });
        if (res.ok) {
          showToast('오늘의 말씀 초대 알림을 보냈습니다.');
          return;
        }
      } catch (_err) {
        // 아래 로컬 미리보기 폴백
      }
    }

    const copy = getTodayReminderCopy(kind);
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.ready;
        await reg.showNotification(copy.title, {
          body: copy.body,
          icon: '../icons/icon-192.png',
          badge: '../icons/badge-96.png',
          tag: 'qt-preview-test'
        });
        showToast('오늘의 말씀 초대 알림을 미리 띄워드렸습니다.');
        return;
      }
    } catch (_err) {
      // fallback to Notification constructor
    }
    new Notification(copy.title, { body: copy.body, icon: '../icons/icon-192.png' });
    showToast('오늘의 말씀 초대 알림을 미리 띄워드렸습니다.');
  }

  async function syncCompletionToPushServer(dateStr, completed) {
    const cfg = getPushConfig();
    if (!cfg.ready || !state.notify.enabled || !state.notify.subId) return;
    try {
      await fetch(`${cfg.api}/api/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: state.notify.subId,
          date: dateStr,
          completed: Boolean(completed)
        })
      });
    } catch (_err) {
      // 오프라인 등은 무시
    }
  }

  // ───── 익명 사용 집계 & 함께 묵상 카운터 (개인정보 수집 없음) ─────
  function getOrCreateAnonId() {
    try {
      let id = localStorage.getItem(ANON_ID_KEY);
      if (id && id.length >= 8) return id;
      if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        id = window.crypto.randomUUID();
      } else {
        id = `qt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      }
      localStorage.setItem(ANON_ID_KEY, id);
      return id;
    } catch (_err) {
      return '';
    }
  }

  function renderCommunityCount(users, completed) {
    const el = $('communityCountBanner');
    if (!el) return;
    const u = Number(users || 0);
    const c = Number(completed || 0);
    if (c >= 1 && u > c) {
      el.textContent = `🌱 오늘 ${u}명이 말씀을 열고, ${c}명이 함께 묵상을 마쳤어요`;
      el.hidden = false;
    } else if (c >= 1) {
      el.textContent = `🌱 오늘 ${c}명이 함께 말씀 앞에 머물렀어요`;
      el.hidden = false;
    } else if (u >= 1) {
      el.textContent = `🌱 오늘 ${u}명이 함께 오늘 말씀을 열었어요`;
      el.hidden = false;
    } else {
      el.hidden = true;
    }
  }

  function hasUsedStudyToolsToday() {
    const s = state.entry && state.entry.study;
    if (!s || typeof s !== 'object') return false;
    if (s.marks && Object.keys(s.marks).length > 0) return true;
    if (s.wordMarks && Object.values(s.wordMarks).some((m) => m && Object.keys(m).length > 0)) return true;
    if (Array.isArray(s.splits) && s.splits.length > 0) return true;
    if (s.verseNotes && Object.keys(s.verseNotes).length > 0) return true;
    return Boolean(
      (s.obs || '').trim() ||
      (s.questions || '').trim() ||
      (s.bigIdea || '').trim() ||
      (s.interp || '').trim() ||
      (s.gospel || '').trim() ||
      (s.apply || '').trim()
    );
  }

  let featurePingTimer = null;
  let pendingFeatureFlags = {};

  function scheduleFeaturePing(flags = {}) {
    pendingFeatureFlags = { ...pendingFeatureFlags, ...flags };
    clearTimeout(featurePingTimer);
    featurePingTimer = setTimeout(() => {
      const merged = pendingFeatureFlags;
      pendingFeatureFlags = {};
      reportUsagePing(undefined, merged);
    }, 1200);
  }

  async function reportUsagePing(completedOverride, extraFlags = {}) {
    const cfg = getPushConfig();
    if (!cfg.api || !state.day || window.location.protocol === 'file:') return;

    const releaseDate = getReleaseDate();
    const targetDate = state.day.date;

    // 지난 날짜를 볼 때는 오늘 집계에 섞지 않고 해당 날짜 통계만 조회
    if (targetDate !== releaseDate && typeof completedOverride !== 'boolean') {
      try {
        const res = await fetch(`${cfg.api}/api/today-count?date=${encodeURIComponent(targetDate)}`);
        if (res.ok) {
          const data = await res.json();
          if (data && data.ok) renderCommunityCount(data.users, data.completed);
        }
      } catch (_err) {}
      return;
    }

    const anonId = getOrCreateAnonId();
    if (!anonId) return;

    const payload = {
      anonId,
      date: targetDate,
      lang: state.prefs.lang,
      level: state.prefs.level,
      mode: state.prefs.mode || 'discovery',
      theme: state.prefs.theme || 'light',
      voice: state.prefs.voice || 'male',
      isStandalone: isStandaloneMode(),
      usedBgm: Boolean(extraFlags.usedBgm || (state.bgm && state.bgm.playing)),
      usedAudio: Boolean(extraFlags.usedAudio || state.speaking || state.storySpeaking),
      usedStudyTools: Boolean(extraFlags.usedStudyTools || hasUsedStudyToolsToday())
    };
    if (typeof completedOverride === 'boolean') {
      payload.completed = completedOverride;
    } else if (state.entry && state.entry.completedAt) {
      payload.completed = true;
    }

    try {
      const res = await fetch(`${cfg.api}/api/ping`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok) renderCommunityCount(data.users, data.completed);
      }
    } catch (_err) {
      // 오프라인 등은 조용히 무시
    }
  }

  // ───── 1:1 AI 묵상 코치 (비밀키 베타 전용 · 일반 성도 화면에는 숨김) ─────
  function getCoachKey() {
    try {
      return String(localStorage.getItem(COACH_KEY_STORAGE) || '').trim();
    } catch (_err) {
      return '';
    }
  }

  function updateCoachBetaFooter() {
    const el = $('coachBetaStatus');
    if (el) el.hidden = !getCoachKey();
  }

  function initCoachBetaFromUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      const raw = params.get('coach');
      if (raw !== null) {
        const clean = raw.trim();
        if (clean === 'off' || clean === '0' || clean === '') {
          localStorage.removeItem(COACH_KEY_STORAGE);
          showToast('AI 묵상 코치 베타를 껐습니다.');
        } else {
          localStorage.setItem(COACH_KEY_STORAGE, clean);
          showToast('1:1 AI 묵상 코치 베타가 활성화되었습니다.');
        }
        params.delete('coach');
        const nextQuery = params.toString();
        const nextUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash || ''}`;
        if (window.history && window.history.replaceState) {
          window.history.replaceState({}, '', nextUrl);
        }
      }
    } catch (_err) {}
    updateCoachBetaFooter();
  }

  function formatAnswerForCoach(q) {
    const raw = (state.entry && state.entry.answers && state.entry.answers[q.id]) || '';
    if (q.type === 'outline' && String(raw).trim().startsWith('{')) {
      try {
        const obj = JSON.parse(raw);
        return Object.entries(obj)
          .filter(([, v]) => String(v || '').trim())
          .map(([k, v]) => `${k}: ${v}`)
          .join('\n');
      } catch (_err) {}
    }
    return String(raw).trim();
  }

  function getCoachRounds(qId) {
    if (!state.entry) return [];
    if (!state.entry.coachThreads || typeof state.entry.coachThreads !== 'object') {
      state.entry.coachThreads = {};
    }
    const list = state.entry.coachThreads[qId];
    return Array.isArray(list) ? list : [];
  }

  function buildCoachBetaWidget(q) {
    const wrap = document.createElement('div');
    wrap.className = 'coach-widget';

    const actionsBar = document.createElement('div');
    actionsBar.className = 'coach-actions-bar';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'nudge-toggle coach-toggle';
    actionsBar.appendChild(trigger);

    const roundsList = document.createElement('div');
    roundsList.className = 'coach-rounds-list';

    wrap.append(actionsBar, roundsList);

    let busy = false;
    let activeOpenId = null;

    const requestCoachApi = async (round, followUpText) => {
      const key = getCoachKey();
      const cfg = getPushConfig();
      if (!key || !cfg.api) {
        throw new Error('코치 서버 설정을 확인해 주세요.');
      }
      const versesText = ((state.day && state.day.verses) || [])
        .map((v) => `${v.num}절: ${v.text}`)
        .join('\n');
      const res = await fetch(`${cfg.api}/api/coach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key,
          reference: (state.day && state.day.reference) || '',
          versesText,
          level: state.prefs.level || 'medium',
          question: {
            badge: q.badge || '',
            prompt: q.prompt || '',
            crossRef: q.crossRef || '',
            crossRefText: q.crossRefText || ''
          },
          userAnswer: round.answerSnapshot || '',
          history: round.messages || [],
          followUp: followUpText || ''
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error((data && data.error) || '코치 응답을 불러오지 못했습니다.');
      }
      return data.reply;
    };

    const renderRounds = () => {
      const rounds = getCoachRounds(q.id);
      trigger.textContent =
        rounds.length === 0 ? '💬 AI 묵상 코치와 나누기' : '＋ 새 코칭 대화 시작';
      trigger.disabled = busy;

      roundsList.innerHTML = '';
      rounds.forEach((round, idx) => {
        const isOpen = activeOpenId === round.id;
        const cardEl = document.createElement('div');
        cardEl.className = 'coach-round';

        const summaryBtn = document.createElement('button');
        summaryBtn.type = 'button';
        summaryBtn.className = 'coach-round-summary';
        summaryBtn.setAttribute('aria-expanded', String(isOpen));

        const left = document.createElement('span');
        left.className = 'coach-round-summary-left';

        const badge = document.createElement('span');
        badge.className = 'coach-round-badge';
        const turns = Math.max(1, Math.ceil((round.messages || []).length / 2));
        badge.textContent = `코치 대화 ${idx + 1} (${turns}턴)`;

        const firstReply = (round.messages || []).find((m) => m.role === 'model');
        const preview = document.createElement('span');
        preview.className = 'coach-round-preview';
        preview.textContent = firstReply
          ? clip(firstReply.text, 34)
          : '코치가 말씀을 함께 살피고 있어요...';

        left.append(badge, preview);

        const chev = document.createElement('span');
        chev.className = 'toggle-chevron';
        chev.setAttribute('aria-hidden', 'true');
        chev.textContent = '▾';

        summaryBtn.append(left, chev);
        summaryBtn.addEventListener('click', () => {
          activeOpenId = activeOpenId === round.id ? null : round.id;
          renderRounds();
        });

        const bodyEl = document.createElement('div');
        bodyEl.className = 'coach-round-body';
        bodyEl.hidden = !isOpen;

        if (round.answerSnapshot) {
          const snap = document.createElement('p');
          snap.className = 'coach-answer-snap';
          snap.textContent = `내 답변: ${clip(round.answerSnapshot, 120)}`;
          bodyEl.appendChild(snap);
        }

        const thread = document.createElement('div');
        thread.className = 'coach-thread';
        (round.messages || []).forEach((m) => {
          const div = document.createElement('div');
          div.className = m.role === 'model' ? 'coach-msg coach-msg-model' : 'coach-msg coach-msg-user';
          div.textContent = m.text;
          thread.appendChild(div);
        });
        bodyEl.appendChild(thread);

        if (round._loading) {
          const loadP = document.createElement('p');
          loadP.className = 'coach-loading';
          loadP.textContent = '코치가 본문과 답변을 함께 묵상하며 응답을 준비하고 있어요...';
          bodyEl.appendChild(loadP);
        } else if ((round.messages || []).length < 10) {
          const form = document.createElement('form');
          form.className = 'coach-followup-form';

          const followInput = document.createElement('input');
          followInput.type = 'text';
          followInput.className = 'coach-followup-input';
          followInput.placeholder = '코치의 질문에 답하거나 궁금한 점을 이어 물어보세요';
          followInput.maxLength = 450;

          const followBtn = document.createElement('button');
          followBtn.type = 'submit';
          followBtn.className = 'coach-followup-btn';
          followBtn.textContent = '전송';
          followBtn.disabled = busy;

          form.append(followInput, followBtn);
          form.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (busy) return;
            const txt = followInput.value.trim();
            if (!txt) return;
            followInput.value = '';

            busy = true;
            round._loading = true;
            const prevMsgs = [...(round.messages || [])];
            round.messages = [...prevMsgs, { role: 'user', text: txt }];
            renderRounds();

            try {
              const reply = await requestCoachApi({ ...round, messages: prevMsgs }, txt);
              round.messages.push({ role: 'model', text: reply });
              delete round._loading;
              persistEntry();
            } catch (err) {
              round.messages = prevMsgs;
              delete round._loading;
              showToast(err.message || '잠시 후 다시 시도해 주세요.');
            } finally {
              busy = false;
              renderRounds();
            }
          });
          bodyEl.appendChild(form);
        }

        const foot = document.createElement('div');
        foot.className = 'coach-round-foot';

        const foldBtn = document.createElement('button');
        foldBtn.type = 'button';
        foldBtn.className = 'btn-text-sage btn-xs';
        foldBtn.textContent = '접어두기 ▴';
        foldBtn.addEventListener('click', () => {
          activeOpenId = null;
          renderRounds();
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-text-muted btn-xs';
        delBtn.textContent = '이 대화 삭제';
        delBtn.addEventListener('click', () => {
          const list = getCoachRounds(q.id).filter((r) => r.id !== round.id);
          state.entry.coachThreads[q.id] = list;
          if (activeOpenId === round.id) activeOpenId = null;
          persistEntry();
          renderRounds();
        });

        foot.append(foldBtn, delBtn);
        bodyEl.appendChild(foot);

        cardEl.append(summaryBtn, bodyEl);
        roundsList.appendChild(cardEl);
      });
    };

    trigger.addEventListener('click', async () => {
      if (busy) return;
      const userAnswer = formatAnswerForCoach(q);
      if (!userAnswer) {
        showToast('먼저 위 빈칸에 내 생각을 한 줄이라도 적어 주세요!');
        return;
      }

      const list = getCoachRounds(q.id);
      const newRound = {
        id: `r-${Date.now().toString(36)}`,
        createdAt: new Date().toISOString(),
        answerSnapshot: userAnswer,
        messages: [],
        _loading: true
      };
      state.entry.coachThreads[q.id] = [...list, newRound];
      activeOpenId = newRound.id;
      busy = true;
      renderRounds();

      try {
        const reply = await requestCoachApi(newRound, '');
        newRound.messages = [{ role: 'model', text: reply }];
        delete newRound._loading;
        persistEntry();
      } catch (err) {
        state.entry.coachThreads[q.id] = list;
        activeOpenId = null;
        showToast(err.message || '잠시 후 다시 시도해 주세요.');
      } finally {
        busy = false;
        renderRounds();
      }
    });

    renderRounds();
    return wrap;
  }

  // ───── 익명 피드백 보내기 ─────
  function setFeedbackCategory(cat) {
    state.feedbackCategory = cat;
    const map = {
      suggestion: $('fbCatSuggestion'),
      issue: $('fbCatIssue'),
      thanks: $('fbCatThanks')
    };
    Object.entries(map).forEach(([k, btn]) => {
      if (!btn) return;
      const active = k === cat;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function openFeedbackModal() {
    setFeedbackCategory(state.feedbackCategory || 'suggestion');
    $('feedbackModal').hidden = false;
    const ta = $('feedbackMessage');
    if (ta) setTimeout(() => ta.focus(), 80);
  }

  async function submitFeedback() {
    const ta = $('feedbackMessage');
    const btn = $('feedbackSubmitBtn');
    const msg = String((ta && ta.value) || '').trim();
    if (!msg) {
      showToast('전달하실 내용을 한 줄 이상 적어 주세요.');
      if (ta) ta.focus();
      return;
    }

    const cfg = getPushConfig();
    if (!cfg.api) {
      showToast('피드백 서버가 아직 연결되지 않았습니다.');
      return;
    }

    btn.disabled = true;
    btn.textContent = '보내는 중...';
    try {
      const res = await fetch(`${cfg.api}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: state.feedbackCategory || 'suggestion',
          message: msg,
          date: (state.day && state.day.date) || '',
          lang: state.prefs.lang,
          level: state.prefs.level
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error((data && data.error) || '전송에 실패했습니다.');
      ta.value = '';
      $('feedbackModal').hidden = true;
      showToast('소중한 피드백이 익명으로 전달되었습니다. 감사합니다!');
    } catch (err) {
      showToast(err.message || '잠시 후 다시 시도해 주세요.');
    } finally {
      btn.disabled = false;
      btn.textContent = '익명으로 보내기';
    }
  }

  // ───── 친구에게 추천·공유하기 (초대 링크 · 순수 JS QR 코드 · 오늘의 말씀 엽서) ─────
  function getAppInviteUrl() {
    const loc = window.location;
    if (loc.protocol === 'https:') {
      let base = `${loc.origin}${loc.pathname.replace(/index\.html$/, '')}`;
      if (!base.endsWith('/')) base += '/';
      return base;
    }
    return (
      (state.schedule && state.schedule.siteUrl) ||
      'https://joonimbc.github.io/newsong-qt/'
    );
  }

  function buildAppInviteMessage() {
    const url = getAppInviteUrl();
    const refLine =
      state.day && state.day.reference
        ? `오늘 말씀: ${state.day.reference} (${state.day.title})`
        : '매일 아침 말씀과 만나는 시간';
    return [
      '🌱 요즘 「New Song 오늘의 발견」 큐티 앱으로 하루를 열고 있어요.',
      '로그인·설치 부담 없이 3분 스토리 · 10분 발견 묵상 · 직접 연구까지 무료로 함께할 수 있어서 추천합니다!',
      '',
      refLine,
      `👉 ${url}`
    ].join('\n');
  }

  // ISO/IEC 18004 QR Code (Version 3-L / 4-L, single RS block, byte mode, mask 0)
  function buildQrMatrix(text) {
    const bytes = Array.from(new TextEncoder().encode(String(text || '')));
    const ver = bytes.length <= 53 ? 3 : 4;
    const size = ver === 3 ? 29 : 33;
    const dataCap = ver === 3 ? 55 : 80;
    const ecCount = ver === 3 ? 15 : 20;
    const alignPos = ver === 3 ? 22 : 26;

    // 1. Data bitstream (Byte mode 0100 + 8-bit length + bytes + terminator + pad)
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(bytes.length, 8);
    bytes.forEach((b) => pushBits(b, 8));
    for (let i = 0; i < 4 && bits.length < dataCap * 8; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      data.push(b);
    }
    const pads = [0xec, 0x11];
    let pIdx = 0;
    while (data.length < dataCap) {
      data.push(pads[pIdx % 2]);
      pIdx += 1;
    }

    // 2. GF(256) Reed-Solomon ECC
    const exp = new Uint8Array(512);
    const log = new Uint8Array(256);
    let x = 1;
    for (let i = 0; i < 255; i++) {
      exp[i] = x;
      log[x] = i;
      x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
    }
    for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
    const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : exp[log[a] + log[b]]);

    let gen = [1];
    for (let i = 0; i < ecCount; i++) {
      const next = new Array(gen.length + 1).fill(0);
      for (let j = 0; j < gen.length; j++) {
        next[j] ^= gen[j];
        next[j + 1] ^= gfMul(gen[j], exp[i]);
      }
      gen = next;
    }
    const ec = new Array(ecCount).fill(0);
    data.forEach((d) => {
      const factor = d ^ ec.shift();
      ec.push(0);
      if (factor !== 0) {
        for (let j = 0; j < ecCount; j++) ec[j] ^= gfMul(gen[j + 1], factor);
      }
    });

    const allBytes = [...data, ...ec];
    const allBits = [];
    allBytes.forEach((b) => {
      for (let i = 7; i >= 0; i--) allBits.push((b >> i) & 1);
    });

    // 3. Matrix & Function Patterns
    const grid = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
    const setMod = (r, c, val) => {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        grid[r][c] = val ? 1 : 0;
        isFunc[r][c] = 1;
      }
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr;
          const c = c0 + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const dark =
            inBox &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setMod(r, c, dark);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment pattern
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        setMod(alignPos + dr, alignPos + dc, dark);
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setMod(6, i, i % 2 === 0);
      setMod(i, 6, i % 2 === 0);
    }

    // Reserve format info + dark module
    for (let i = 0; i <= 8; i++) {
      if (!isFunc[8][i]) setMod(8, i, 0);
      if (!isFunc[i][8]) setMod(i, 8, 0);
    }
    for (let i = size - 8; i < size; i++) {
      if (!isFunc[8][i]) setMod(8, i, 0);
      if (!isFunc[i][8]) setMod(i, 8, 0);
    }
    setMod(size - 8, 8, 1);

    // 4. Zigzag data placement with Mask 0 ((r + c) % 2 === 0)
    let bitIdx = 0;
    let upward = true;
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col = 5;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (isFunc[r][c]) continue;
          const bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
          const masked = (r + c) % 2 === 0 ? bit ^ 1 : bit;
          grid[r][c] = masked;
        }
      }
      upward = !upward;
    }

    // 5. Format Info (ECC L = 01, Mask 0 = 000)
    const fmtData = (0b01 << 3) | 0b000;
    let rem = fmtData << 10;
    for (let i = 4; i >= 0; i--) {
      if ((rem >> (i + 10)) & 1) rem ^= 0x537 << i;
    }
    const fmt = ((fmtData << 10) | rem) ^ 0x5412;
    const fmtBit = (i) => (fmt >> i) & 1;

    // Copy 1 (around top-left)
    for (let i = 0; i <= 5; i++) grid[8][i] = fmtBit(14 - i);
    grid[8][7] = fmtBit(8);
    grid[8][8] = fmtBit(7);
    grid[7][8] = fmtBit(6);
    for (let i = 0; i <= 5; i++) grid[5 - i][8] = fmtBit(5 - i);

    // Copy 2 (bottom-left & top-right)
    for (let i = 0; i <= 6; i++) grid[size - 1 - i][8] = fmtBit(14 - i);
    for (let i = 0; i <= 7; i++) grid[8][size - 8 + i] = fmtBit(7 - i);

    return grid;
  }

  function drawQrToCanvas(canvas, text) {
    if (!canvas) return;
    const matrix = buildQrMatrix(text);
    const n = matrix.length;
    const quiet = 4;
    const total = n + quiet * 2;
    const scale = Math.max(4, Math.floor(canvas.width / total));
    const drawSize = total * scale;
    const offset = Math.floor((canvas.width - drawSize) / 2);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#221E1A';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (matrix[r][c]) {
          ctx.fillRect(offset + (c + quiet) * scale, offset + (r + quiet) * scale, scale, scale);
        }
      }
    }
  }

  function wrapCanvasText(ctx, text, maxWidth) {
    const words = String(text || '').trim().split(/\s+/);
    const lines = [];
    let current = '';
    words.forEach((word) => {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    });
    if (current) lines.push(current);
    return lines;
  }

  function renderVersePostcard() {
    const canvas = $('verseCardCanvas');
    const sel = $('postcardVerseSelect');
    if (!canvas || !state.day) return;
    const verses = state.day.verses || [];
    const selectedNum = sel && sel.value ? String(sel.value) : '';
    const v =
      verses.find((item) => String(item.num) === selectedNum) ||
      verses.find((item) => state.entry && state.entry.highlightedVerses && state.entry.highlightedVerses.includes(item.num)) ||
      verses.find((item) => String(item.num) === String(state.day.application && state.day.application.defaultVerseNum)) ||
      verses[0];
    if (!v) return;

    const W = canvas.width;
    const H = canvas.height;
    const ctx = canvas.getContext('2d');

    // Warm editorial ivory background
    ctx.fillStyle = '#F9F5EC';
    ctx.fillRect(0, 0, W, H);

    // Soft botanical ambient glows
    ctx.fillStyle = 'rgba(212, 155, 68, 0.10)';
    ctx.beginPath();
    ctx.arc(170, 180, 290, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(62, 88, 69, 0.08)';
    ctx.beginPath();
    ctx.arc(W - 150, H - 170, 310, 0, Math.PI * 2);
    ctx.fill();

    // Inner framed paper card
    const pad = 64;
    ctx.fillStyle = '#FFFDF9';
    ctx.fillRect(pad, pad, W - pad * 2, H - pad * 2);
    ctx.strokeStyle = 'rgba(62, 88, 69, 0.24)';
    ctx.lineWidth = 2;
    ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
    ctx.strokeStyle = 'rgba(138, 101, 71, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(pad + 14, pad + 14, W - (pad + 14) * 2, H - (pad + 14) * 2);

    // Top kicker
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3E5845';
    ctx.font = '700 24px -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", sans-serif';
    ctx.fillText('NEW SONG CHURCH · 오늘의 발견', W / 2, 152);

    // Thin divider
    ctx.fillStyle = 'rgba(138, 101, 71, 0.42)';
    ctx.fillRect(W / 2 - 44, 190, 88, 3);

    // Opening quotation mark
    ctx.fillStyle = 'rgba(138, 101, 71, 0.28)';
    ctx.font = '700 108px "Gowun Batang", "AppleMyungjo", Georgia, serif';
    ctx.fillText('“', W / 2, 296);

    // Verse text (auto-fit font size)
    const verseText = String(v.text || '').trim();
    let fontSize = verseText.length > 90 ? 38 : verseText.length > 55 ? 44 : 50;
    const maxTextW = W - 240;
    let lines = [];
    while (fontSize >= 30) {
      ctx.font = `600 ${fontSize}px "Gowun Batang", "AppleMyungjo", Georgia, serif`;
      lines = wrapCanvasText(ctx, verseText, maxTextW);
      if (lines.length <= 7) break;
      fontSize -= 3;
    }

    const lineH = Math.round(fontSize * 1.62);
    const totalH = lines.length * lineH;
    const startY = 540 - totalH / 2 + lineH / 2;
    ctx.fillStyle = '#221E1A';
    lines.forEach((line, i) => {
      ctx.fillText(line, W / 2, startY + i * lineH);
    });

    // Reference badge (handles both single-chapter "21" and cross-chapter "44:21")
    const numStr = String(v.num || '').trim();
    let verseRef = '';
    if (numStr.includes(':')) {
      const bookName = String(state.day.reference || '').replace(/\s*\d+[:：].*$/, '').trim();
      verseRef = bookName ? `${bookName} ${numStr}` : numStr;
    } else {
      const bookChapter = String(state.day.reference || '').replace(/[:：].*$/, '').trim();
      verseRef = bookChapter ? `${bookChapter}:${numStr}` : `${state.day.reference} (${numStr}절)`;
    }
    ctx.fillStyle = '#8A6547';
    ctx.font = '700 30px -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", sans-serif';
    ctx.fillText(`— ${verseRef} —`, W / 2, Math.min(820, startY + totalH + 54));

    // Subtle invite footer
    const urlDisplay = getAppInviteUrl().replace(/^https?:\/\//, '').replace(/\/$/, '');
    ctx.fillStyle = '#7E7468';
    ctx.font = '500 22px -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", sans-serif';
    ctx.fillText(`매일 말씀 앞에서 주님과 만나는 시간 · ${urlDisplay}`, W / 2, H - 122);
  }

  function setInviteTab(tab) {
    const isCard = tab === 'card';
    const linkBtn = $('inviteTabLinkBtn');
    const cardBtn = $('inviteTabCardBtn');
    const linkPanel = $('invitePanelLink');
    const cardPanel = $('invitePanelCard');
    if (linkBtn) {
      linkBtn.classList.toggle('is-active', !isCard);
      linkBtn.setAttribute('aria-selected', String(!isCard));
    }
    if (cardBtn) {
      cardBtn.classList.toggle('is-active', isCard);
      cardBtn.setAttribute('aria-selected', String(isCard));
    }
    if (linkPanel) linkPanel.hidden = isCard;
    if (cardPanel) cardPanel.hidden = !isCard;
    if (isCard) renderVersePostcard();
  }

  function openInviteModal() {
    const url = getAppInviteUrl();
    const preview = $('invitePreviewText');
    if (preview) preview.textContent = buildAppInviteMessage();
    const qrLabel = $('inviteQrUrlText');
    if (qrLabel) {
      qrLabel.textContent = `카메라로 비추면 바로 열려요 · ${url.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
    }
    drawQrToCanvas($('inviteQrCanvas'), url);

    const sel = $('postcardVerseSelect');
    if (sel && state.day && Array.isArray(state.day.verses)) {
      sel.innerHTML = '';
      const defaultNum =
        (state.entry && state.entry.highlightedVerses && state.entry.highlightedVerses[0]) ||
        (state.day.application && state.day.application.defaultVerseNum) ||
        (state.day.verses[0] && state.day.verses[0].num);
      state.day.verses.forEach((v) => {
        const opt = document.createElement('option');
        const nStr = String(v.num);
        opt.value = nStr;
        const numLabel = nStr.includes(':') ? nStr : `${nStr}절`;
        opt.textContent = `${numLabel} · ${clip(v.text, 24)}`;
        if (nStr === String(defaultNum)) opt.selected = true;
        sel.appendChild(opt);
      });
    }

    setInviteTab('link');
    $('inviteModal').hidden = false;
  }

  async function shareAppInvite() {
    const text = buildAppInviteMessage();
    const url = getAppInviteUrl();
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'New Song 오늘의 발견 — 매일 큐티',
          text,
          url
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    await copyTextWithFallback(text, '친구 초대 문구와 링크가 복사되었습니다.');
  }

  async function copyTextWithFallback(text, toastMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast(toastMsg);
        return;
      }
    } catch (_err) {}
    const tmp = document.createElement('textarea');
    tmp.value = text;
    tmp.style.position = 'fixed';
    tmp.style.opacity = '0';
    document.body.appendChild(tmp);
    tmp.select();
    document.execCommand('copy');
    tmp.remove();
    showToast(toastMsg);
  }

  function getPostcardBlob() {
    return new Promise((resolve) => {
      const canvas = $('verseCardCanvas');
      if (!canvas) return resolve(null);
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    });
  }

  async function downloadVersePostcard() {
    renderVersePostcard();
    const blob = await getPostcardBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateTag = (state.day && state.day.date) || 'today';
    a.href = url;
    a.download = `newsong-qt-${dateTag}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('오늘의 말씀 엽서 이미지가 저장되었습니다.');
  }

  async function shareVersePostcard() {
    renderVersePostcard();
    const blob = await getPostcardBlob();
    if (!blob) return;
    const dateTag = (state.day && state.day.date) || 'today';
    const file = new File([blob], `newsong-qt-${dateTag}.png`, { type: 'image/png' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          title: 'New Song 오늘의 발견 — 오늘의 말씀 엽서',
          text: `오늘의 말씀과 함께 평안한 하루 보내세요 🌱\n${getAppInviteUrl()}`,
          files: [file]
        });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    await downloadVersePostcard();
  }

  function registerServiceWorker() { /* disabled in preview */ }

  function refreshOpenVersePeeks() {
    document.querySelectorAll('.question-card').forEach((card) => {
      if (typeof card._refreshPeek === 'function') card._refreshPeek();
      if (typeof card._refreshCrossRef === 'function') card._refreshCrossRef();
    });
  }

  function setLanguageMode(lang) {
    if (!LANG_MODES.includes(lang)) return;
    const prevEnOnly = isEnglishOnlyMode(state.prefs.lang);
    const nextEnOnly = isEnglishOnlyMode(lang);
    if (state.speaking && (prevEnOnly || nextEnOnly)) {
      stopListening();
    }
    state.prefs.lang = lang;
    if (lang === 'fbv') state.prefs.enVer = 'fbv';
    if (lang === 'en') state.prefs.enVer = 'bsb';
    updateLangButtons();
    updateAudioControlsUi();
    savePrefs();
    renderHeaderTranslationMeta();
    renderVerses();
    refreshOpenVersePeeks();
    renderPickedVerse();
    renderSummaryCard();
    renderStoryMode();
    renderStudyMode();
    if (isSheetOpen()) renderScriptureSheet([], false);
  }

  function setBothEnVersion(ver) {
    if (!EN_VERSIONS.includes(ver)) return;
    state.prefs.enVer = ver;
    updateLangButtons();
    savePrefs();
    renderHeaderTranslationMeta();
    renderVerses();
    refreshOpenVersePeeks();
    renderPickedVerse();
    renderSummaryCard();
    renderStoryMode();
    renderStudyMode();
    if (isSheetOpen()) renderScriptureSheet([], false);
  }

  function bindEvents() {
    $('fontSizeBtn').addEventListener('click', () => {
      const idx = FONT_STEPS.indexOf(state.prefs.font);
      state.prefs.font = FONT_STEPS[(idx + 1) % FONT_STEPS.length];
      applyPrefs();
      savePrefs();
      autoResizeAllTextareas();
    });

    const displayBtn = $('displayToggleBtn');
    const displayPop = $('displayPopover');
    const displayClose = $('displayCloseBtn');
    const setDisplayPopOpen = (open) => {
      if (!displayPop || !displayBtn) return;
      displayPop.hidden = !open;
      displayBtn.setAttribute('aria-expanded', String(open));
      if (open) {
        const bgmPop = $('bgmPopover');
        const bgmBtn = $('bgmToggleBtn');
        if (bgmPop && !bgmPop.hidden) {
          bgmPop.hidden = true;
          if (bgmBtn) bgmBtn.setAttribute('aria-expanded', 'false');
        }
      }
    };
    if (displayBtn) {
      displayBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setDisplayPopOpen(displayPop ? displayPop.hidden : false);
      });
    }
    if (displayClose) displayClose.addEventListener('click', () => setDisplayPopOpen(false));
    document.addEventListener('click', (e) => {
      if (!displayPop || displayPop.hidden) return;
      if (displayPop.contains(e.target) || (displayBtn && displayBtn.contains(e.target))) return;
      setDisplayPopOpen(false);
    });

    $('navTabQt').addEventListener('click', () => setActiveNavTab('qt'));
    $('navTabLibrary').addEventListener('click', () => setActiveNavTab('library'));
    $('navTabMy').addEventListener('click', () => setActiveNavTab('my'));
    const rjBtn = $('libReadingJesusBtn');
    if (rjBtn) {
      rjBtn.addEventListener('click', () => {
        showToast('담임목사님의 리딩지저스 링크를 주시면 바로 연결됩니다!');
      });
    }

    $('themeToggleBtn').addEventListener('click', () => {
      state.prefs.theme = state.prefs.theme === 'dark' ? 'light' : 'dark';
      applyPrefs();
      savePrefs();
      scheduleFeaturePing();
    });

    $('dateSelect').addEventListener('change', async (e) => {
      await loadDay(e.target.value);
    });

    $('breathToggleBtn').addEventListener('click', toggleBreathPause);

    $('langKoBtn').addEventListener('click', () => setLanguageMode('ko'));
    $('langEasyEnBtn').addEventListener('click', () => setLanguageMode('fbv'));
    $('langEnBtn').addEventListener('click', () => setLanguageMode('en'));
    $('langBothBtn').addEventListener('click', () => setLanguageMode('both'));
    $('bothEasyEnBtn').addEventListener('click', () => setBothEnVersion('fbv'));
    $('bothBsbBtn').addEventListener('click', () => setBothEnVersion('bsb'));
    $('levelEasyBtn').addEventListener('click', () => setLevel('easy'));
    $('levelMediumBtn').addEventListener('click', () => setLevel('medium'));
    $('levelAdvancedBtn').addEventListener('click', () => setLevel('advanced'));

    // 3가지 묵상 모드 전환 & 스토리/직접연구 이벤트
    $('modeStoryBtn').addEventListener('click', () => setQtMode('story'));
    $('modeDiscoveryBtn').addEventListener('click', () => setQtMode('discovery'));
    $('modeStudyBtn').addEventListener('click', () => setQtMode('study'));

    $('storyListenBtn').addEventListener('click', toggleStoryListening);
    $('storyVoiceMaleBtn').addEventListener('click', () => setAudioVoice('male'));
    $('storyVoiceFemaleBtn').addEventListener('click', () => setAudioVoice('female'));
    $('storyAudioSpeedBtn').addEventListener('click', cycleAudioSpeed);
    $('storyCompleteBtn').addEventListener('click', handleCompleteQtClick);
    $('storyOpenCalendarBtn').addEventListener('click', () =>
      openHistoryModal({ celebrate: false, focusDate: state.day && state.day.date })
    );
    $('storyUndoCompleteBtn').addEventListener('click', undoCompleteQt);

    $('studyLangKoBtn').addEventListener('click', () => setLanguageMode('ko'));
    $('studyLangFbvBtn').addEventListener('click', () => setLanguageMode('fbv'));
    $('studyLangEnBtn').addEventListener('click', () => setLanguageMode('en'));
    $('studyLangBothBtn').addEventListener('click', () => setLanguageMode('both'));

    $('studyPenGod').addEventListener('click', () => setStudyActiveMark('god'));
    $('studyPenKey').addEventListener('click', () => setStudyActiveMark('key'));
    $('studyPenPromise').addEventListener('click', () => setStudyActiveMark('promise'));
    $('studyPenContrast').addEventListener('click', () => setStudyActiveMark('contrast'));
    $('studyScopeVerseBtn').addEventListener('click', () => setStudyMarkScope('verse'));
    $('studyScopeWordBtn').addEventListener('click', () => setStudyMarkScope('word'));
    $('studySplitToggleBtn').addEventListener('click', toggleStudySplitMode);
    $('studyGoSplitBtn').addEventListener('click', () => {
      if (!state.studySplitMode) {
        state.studySplitMode = true;
        renderStudyMode();
      }
      const target = $('studyVersesContainer');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('studyOutlineGuideBtn').addEventListener('click', () => {
      const box = $('studyOutlineGuideBox');
      const btn = $('studyOutlineGuideBtn');
      if (!box || !btn) return;
      const open = box.hidden;
      box.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? '길라잡이 접기' : '✨ 길라잡이';
    });
    $('studyGospelGuideBtn').addEventListener('click', () => {
      const box = $('studyGospelGuideBox');
      const btn = $('studyGospelGuideBtn');
      if (!box || !btn) return;
      const open = box.hidden;
      box.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? '길라잡이 접기' : '✨ 복음 길라잡이';
    });
    $('studyClearMarksBtn').addEventListener('click', () => {
      if (!state.entry || !state.entry.study) return;
      state.entry.study.marks = {};
      state.entry.study.wordMarks = {};
      state.entry.study.splits = [];
      state.entry.study.headings = {};
      renderStudyMode();
      scheduleSave();
      showToast('본문 색 표시와 문단 나누기를 초기화했습니다.');
    });

    $('studyObsInput').addEventListener('input', (e) => {
      if (!state.entry.study) state.entry.study = createEmptyStudy();
      state.entry.study.obs = e.target.value;
      autoResizeTextarea(e.target);
      updateStudyPhaseDots();
      scheduleSave();
    });
    $('studyQuestionsInput').addEventListener('input', (e) => {
      if (!state.entry.study) state.entry.study = createEmptyStudy();
      state.entry.study.questions = e.target.value;
      autoResizeTextarea(e.target);
      updateStudyPhaseDots();
      scheduleSave();
    });
    $('studyBigIdeaInput').addEventListener('input', (e) => {
      if (!state.entry.study) state.entry.study = createEmptyStudy();
      state.entry.study.bigIdea = e.target.value;
      renderStudyFlowRecaps();
      updateStudyPhaseDots();
      scheduleSave();
    });
    $('studyInterpInput').addEventListener('input', (e) => {
      if (!state.entry.study) state.entry.study = createEmptyStudy();
      state.entry.study.interp = e.target.value;
      autoResizeTextarea(e.target);
      updateStudyPhaseDots();
      scheduleSave();
    });
    $('studyGospelInput').addEventListener('input', (e) => {
      if (!state.entry.study) state.entry.study = createEmptyStudy();
      state.entry.study.gospel = e.target.value;
      autoResizeTextarea(e.target);
      updateStudyPhaseDots();
      scheduleSave();
    });
    $('studyApplyInput').addEventListener('input', (e) => {
      if (!state.entry.study) state.entry.study = createEmptyStudy();
      state.entry.study.apply = e.target.value;
      autoResizeTextarea(e.target);
      updateStudyPhaseDots();
      scheduleSave();
    });

    $('studyTabObs').addEventListener('click', () => setStudyPhase('obs'));
    $('studyTabInterp').addEventListener('click', () => setStudyPhase('interp'));
    $('studyTabGospel').addEventListener('click', () => setStudyPhase('gospel'));
    $('studyTabApply').addEventListener('click', () => setStudyPhase('apply'));
    $('studyPrevPhaseBtn').addEventListener('click', () => {
      const idx = STUDY_PHASES.indexOf(state.studyPhase || 'obs');
      if (idx > 0) setStudyPhase(STUDY_PHASES[idx - 1]);
    });
    $('studyNextPhaseBtn').addEventListener('click', () => {
      const idx = STUDY_PHASES.indexOf(state.studyPhase || 'obs');
      if (idx < STUDY_PHASES.length - 1) setStudyPhase(STUDY_PHASES[idx + 1]);
    });
    $('studyCopyNoteBtn').addEventListener('click', copyStudyNotes);

    document.querySelectorAll('.study-cue-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ta = $('studyObsInput');
        if (!ta) return;
        const cue = btn.dataset.cue || '';
        const prefix = ta.value.trim() ? `${ta.value.trimEnd()}\n` : '';
        ta.value = `${prefix}${cue}`;
        if (!state.entry.study) state.entry.study = createEmptyStudy();
        state.entry.study.obs = ta.value;
        autoResizeTextarea(ta);
        ta.focus();
        updateStudyPhaseDots();
        scheduleSave();
      });
    });

    document.querySelectorAll('.study-lens-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!state.entry.study) state.entry.study = createEmptyStudy();
        const lens = btn.dataset.lens || '';
        state.entry.study.gospelLens = state.entry.study.gospelLens === lens ? '' : lens;
        document.querySelectorAll('.study-lens-btn').forEach((b) => {
          const active = state.entry.study.gospelLens === b.dataset.lens;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        updateStudyPhaseDots();
        scheduleSave();
      });
    });

    $('studyCompleteBtn').addEventListener('click', handleCompleteQtClick);
    $('studyOpenCalendarBtn').addEventListener('click', () =>
      openHistoryModal({ celebrate: false, focusDate: state.day && state.day.date })
    );
    $('studyUndoCompleteBtn').addEventListener('click', undoCompleteQt);

    $('clearHighlightBtn').addEventListener('click', () => {
      state.entry.highlightedVerses = [];
      renderVerses();
      renderPickedVerse();
      syncPrayBackIfAuto();
      scheduleSave();
    });

    $('contextToggleBtn').addEventListener('click', () => {
      const drawer = $('contextDrawer');
      const btn = $('contextToggleBtn');
      const open = drawer.hidden;
      drawer.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
    });

    $('applyMoreToggleBtn').addEventListener('click', () => {
      const drawer = $('applyMoreDrawer');
      const btn = $('applyMoreToggleBtn');
      const open = drawer.hidden;
      drawer.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open) autoResizeAllTextareas();
    });

    $('shareToggleBtn').addEventListener('click', () => {
      const drawer = $('shareDrawer');
      const btn = $('shareToggleBtn');
      const open = drawer.hidden;
      drawer.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
    });

    $('icebreakerInput').addEventListener('input', (e) => {
      state.entry.icebreaker = e.target.value;
      autoResizeTextarea(e.target);
      scheduleSave();
    });

    $('graceInput').addEventListener('input', (e) => {
      state.entry.grace = e.target.value;
      autoResizeTextarea(e.target);
      scheduleSave();
    });

    $('applyWhenInput').addEventListener('input', (e) => {
      state.entry.applyWhen = e.target.value;
      scheduleSave();
    });

    $('applyActionInput').addEventListener('input', (e) => {
      state.entry.applyAction = e.target.value;
      autoResizeTextarea(e.target);
      syncPrayBackIfAuto();
      scheduleSave();
    });

    $('obstacleInput').addEventListener('input', (e) => {
      state.entry.obstacle = e.target.value;
      autoResizeTextarea(e.target);
      scheduleSave();
    });

    $('prayBackInput').addEventListener('input', (e) => {
      state.entry.prayBack = e.target.value;
      state.entry.prayBackCustomized = true;
      autoResizeTextarea(e.target);
      scheduleSave();
    });

    $('prayBackResetBtn').addEventListener('click', () => {
      state.entry.prayBackCustomized = false;
      const draft = buildPrayBackDraft();
      state.entry.prayBack = draft;
      const el = $('prayBackInput');
      el.value = draft;
      autoResizeTextarea(el);
      scheduleSave();
      showToast('붙잡은 말씀으로 기도문 초안을 채웠습니다.');
    });

    $('copyShareBtn').addEventListener('click', copyShareText);
    $('webShareBtn').addEventListener('click', shareNative);
    $('icsAfternoonBtn').addEventListener('click', () => downloadReminderIcs(13));
    $('icsEveningBtn').addEventListener('click', () => downloadReminderIcs(20));

    $('completeQtBtn').addEventListener('click', handleCompleteQtClick);

    $('scriptureFab').addEventListener('click', () => openScriptureSheet([]));
    $('sheetCloseBtn').addEventListener('click', closeScriptureSheet);
    // 휴대폰 키보드가 올라오면 본문 창을 낮춰 입력 칸이 가려지지 않게
    document.addEventListener('focusin', (e) => {
      if (!isSheetOpen()) return;
      const isField = e.target && e.target.matches && e.target.matches('textarea, input[type="text"]');
      $('scriptureSheet').classList.toggle('is-compact', Boolean(isField));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isSheetOpen()) closeScriptureSheet();
    });
    $('openCalendarFromStepBtn').addEventListener('click', () =>
      openHistoryModal({ celebrate: false, focusDate: state.day && state.day.date })
    );
    $('undoCompleteQtBtn').addEventListener('click', undoCompleteQt);

    $('pastMemoryDismissBtn').addEventListener('click', () => {
      state.memoryDismissed = true;
      $('pastMemoryCard').hidden = true;
    });

    $('prevMonthBtn').addEventListener('click', () => {
      $('calendarCelebrationBanner').hidden = true;
      state.calendarMonth = shiftYearMonth(state.calendarMonth || getKstTodayDate().slice(0, 7), -1);
      state.selectedCalendarDate = '';
      renderCalendarModal();
    });
    $('nextMonthBtn').addEventListener('click', () => {
      $('calendarCelebrationBanner').hidden = true;
      state.calendarMonth = shiftYearMonth(state.calendarMonth || getKstTodayDate().slice(0, 7), 1);
      state.selectedCalendarDate = '';
      renderCalendarModal();
    });

    $('inviteOpenBtn').addEventListener('click', openInviteModal);
    $('inviteCloseBtn').addEventListener('click', () => {
      $('inviteModal').hidden = true;
    });
    $('inviteModal').addEventListener('click', (e) => {
      if (e.target === $('inviteModal')) $('inviteModal').hidden = true;
    });
    $('inviteTabLinkBtn').addEventListener('click', () => setInviteTab('link'));
    $('inviteTabCardBtn').addEventListener('click', () => setInviteTab('card'));
    $('inviteShareBtn').addEventListener('click', shareAppInvite);
    $('inviteCopyLinkBtn').addEventListener('click', () =>
      copyTextWithFallback(getAppInviteUrl(), '앱 주소가 복사되었습니다.')
    );
    $('postcardVerseSelect').addEventListener('change', renderVersePostcard);
    $('postcardShareBtn').addEventListener('click', shareVersePostcard);
    $('postcardDownloadBtn').addEventListener('click', downloadVersePostcard);

    $('feedbackOpenBtn').addEventListener('click', openFeedbackModal);
    $('feedbackCloseBtn').addEventListener('click', () => {
      $('feedbackModal').hidden = true;
    });
    $('feedbackModal').addEventListener('click', (e) => {
      if (e.target === $('feedbackModal')) $('feedbackModal').hidden = true;
    });
    $('fbCatSuggestion').addEventListener('click', () => setFeedbackCategory('suggestion'));
    $('fbCatIssue').addEventListener('click', () => setFeedbackCategory('issue'));
    $('fbCatThanks').addEventListener('click', () => setFeedbackCategory('thanks'));
    $('feedbackSubmitBtn').addEventListener('click', submitFeedback);

    const coachOffBtn = $('coachBetaDisableBtn');
    if (coachOffBtn) {
      coachOffBtn.addEventListener('click', () => {
        try {
          localStorage.removeItem(COACH_KEY_STORAGE);
        } catch (_err) {}
        updateCoachBetaFooter();
        if (state.day) renderQuestions();
        showToast('AI 묵상 코치 베타를 껐습니다.');
      });
    }

    // 홈 화면 앱(PWA)에서 주소창 없이 베타 키를 입력할 수 있는 숨은 5연속 터치 트리거
    const domainTrigger = $('footerDomainTrigger');
    if (domainTrigger) {
      let tapCount = 0;
      let tapTimer = null;
      domainTrigger.addEventListener('click', () => {
        tapCount += 1;
        clearTimeout(tapTimer);
        if (tapCount >= 5) {
          tapCount = 0;
          const current = getCoachKey();
          const entered = window.prompt(
            '1:1 AI 묵상 코치 베타 키를 입력하세요. (비우고 확인하면 해제됩니다)',
            current
          );
          if (entered === null) return;
          const clean = String(entered).trim();
          try {
            if (clean) {
              localStorage.setItem(COACH_KEY_STORAGE, clean);
              showToast('1:1 AI 묵상 코치 베타가 활성화되었습니다!');
            } else {
              localStorage.removeItem(COACH_KEY_STORAGE);
              showToast('AI 묵상 코치 베타를 껐습니다.');
            }
          } catch (_err) {}
          updateCoachBetaFooter();
          if (state.day) renderQuestions();
        } else {
          tapTimer = setTimeout(() => {
            tapCount = 0;
          }, 2500);
        }
      });
    }

    $('notifyOpenBtn').addEventListener('click', openNotifyModal);
    $('notifyCloseBtn').addEventListener('click', () => {
      $('notifyModal').hidden = true;
    });
    $('notifyModal').addEventListener('click', (e) => {
      if (e.target === $('notifyModal')) $('notifyModal').hidden = true;
    });
    $('previewMorningBtn').addEventListener('click', () => renderNotifyPreview('morning'));
    $('previewEveningBtn').addEventListener('click', () => renderNotifyPreview('evening'));
    $('notifyMorningTime').addEventListener('change', () => {
      if (state.notifyPreviewKind === 'morning') renderNotifyPreview('morning');
    });
    $('notifyEveningTime').addEventListener('change', () => {
      if (state.notifyPreviewKind === 'evening') renderNotifyPreview('evening');
    });
    $('notifySaveBtn').addEventListener('click', saveNotificationSettings);
    $('notifyTestBtn').addEventListener('click', sendTestNotification);
    $('notifyDisableBtn').addEventListener('click', disableNotifications);

    $('historyOpenBtn').addEventListener('click', () => openHistoryModal({ celebrate: false }));
    $('historyCloseBtn').addEventListener('click', () => {
      $('historyModal').hidden = true;
    });
    $('historyModal').addEventListener('click', (e) => {
      if (e.target === $('historyModal')) $('historyModal').hidden = true;
    });
    $('exportAllBtn').addEventListener('click', exportAllHistoryJson);
    $('importAllBtn').addEventListener('click', () => {
      const inp = $('importFileInput');
      inp.value = '';
      inp.click();
    });
    $('importFileInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) importAllHistoryJson(file);
    });
  }

  async function init() {
    loadPrefs();
    loadNotifyPrefs();
    initCoachBetaFromUrl();
    bindEvents();
    setupStepFolding();
    setupListening();
    setupBgmControls();
    setupScrollProgress();
    setupKakaoAndPwaBanners();
    registerServiceWorker();

    try {
      await loadSchedule();
      const params = new URLSearchParams(window.location.search);
      const requested = params.get('d');
      const visible = getVisibleDates();
      const releaseDate = getLatestVisibleDate();

      let targetDate = releaseDate;
      if (requested && visible.includes(requested)) {
        targetDate = requested;
      }

      await loadDay(targetDate);
      startReleaseWatcher();
    } catch (err) {
      showToast(err.message || '말씀 데이터를 불러오는 중 문제가 발생했습니다.');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
