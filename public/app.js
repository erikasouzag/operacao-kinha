const $=id=>document.getElementById(id);
const KEY='operacaoKinhaDataV1';
const emptyData=()=>({
  sessions:[],
  questions:[],
  reviews:[],
  flashcards:[],
  customSubjects:[],
  questionGoal:100,
  externalQuestionLogs:[],
  subjectColors:{}
});let data;try{data=JSON.parse(localStorage.getItem(KEY))||emptyData()}catch(e){data=emptyData()}
data.sessions ||= [];data.questions ||= [];data.reviews ||= [];
data.flashcards ||= [];
data.flashcards.forEach(card => {
  if (!card.status) {
    card.status = card.known === true ? 'learned' : 'new';
  }
  card.known = card.status === 'learned';
});
data.customSubjects ||= [];
  data.questionGoal = Number(data.questionGoal) > 0 ? Number(data.questionGoal) : 100;
  data.externalQuestionLogs ||= [];
  data.subjectColors = data.subjectColors && typeof data.subjectColors === 'object' && !Array.isArray(data.subjectColors) ? data.subjectColors : {};
const WORKSPACE_KEY = `${KEY}:activeWorkspace`;
let activeWorkspace = localStorage.getItem(WORKSPACE_KEY) === 'pcto'
  ? 'pcto'
  : 'general';

const emptyWorkspaceData = () => ({
  sessions: [],
  questions: [],
  reviews: [],
  flashcards: [],
  customSubjects: [],
  questionGoal: 100,
  externalQuestionLogs: [],
  subjectColors: {},

  dailyGoal: 3,
  curriculumProgress: {}
});

function normalizeWorkspaceData(bucket) {
  bucket.sessions ||= [];
  bucket.questions ||= [];
  bucket.reviews ||= [];
  bucket.flashcards ||= [];
  bucket.customSubjects ||= [];
  bucket.externalQuestionLogs ||= [];
  bucket.subjectColors = bucket.subjectColors && typeof bucket.subjectColors === 'object' && !Array.isArray(bucket.subjectColors) ? bucket.subjectColors : {};

  bucket.curriculumProgress = bucket.curriculumProgress && typeof bucket.curriculumProgress === 'object' && !Array.isArray(bucket.curriculumProgress) ? bucket.curriculumProgress : {};
  bucket.questionGoal = Number(bucket.questionGoal) > 0
    ? Number(bucket.questionGoal)
    : 100;
  bucket.dailyGoal = Number(bucket.dailyGoal) > 0
    ? Number(bucket.dailyGoal)
    : 3;

  bucket.flashcards.forEach(card => {
    if (!card.status) {
      card.status = card.known === true ? 'learned' : 'new';
    }
    card.known = card.status === 'learned';
  });

  return bucket;
}

function ensureWorkspaceData() {
  if (!data.pcto || typeof data.pcto !== 'object' || Array.isArray(data.pcto)) {
    data.pcto = emptyWorkspaceData();
  }

  normalizeWorkspaceData(data.pcto);
}

function getActiveWorkspaceData() {
  return activeWorkspace === 'pcto' ? data.pcto : data;
}

function mergeWorkspaceData(localBucket, cloudBucket) {
  const local = normalizeWorkspaceData({
    ...emptyWorkspaceData(),
    ...(localBucket || {})
  });

  const cloud = normalizeWorkspaceData({
    ...emptyWorkspaceData(),
    ...(cloudBucket || {})
  });

  const merged = { ...cloud };

  ['sessions', 'questions', 'reviews', 'flashcards'].forEach(key => {
    const cloudItems = Array.isArray(cloud[key]) ? cloud[key] : [];
    const localItems = Array.isArray(local[key]) ? local[key] : [];
    const ids = new Set(cloudItems.filter(item => item?.id != null)
      .map(item => String(item.id)));

    merged[key] = [
      ...cloudItems,
      ...localItems.filter(item =>
        item?.id == null || !ids.has(String(item.id))
      )
    ];
  });

  merged.customSubjects = [...new Set([
    ...cloud.customSubjects,
    ...local.customSubjects
  ])];

  merged.subjectColors = {
    ...cloud.subjectColors,
    ...local.subjectColors
  };

  merged.curriculumProgress = {
    ...cloud.curriculumProgress,
    ...local.curriculumProgress
  };

  ['questionGoal', 'dailyGoal'].forEach(key => {
    if (Object.prototype.hasOwnProperty.call(localBucket || {}, key)) {
      merged[key] = local[key];
    }
  });

  return normalizeWorkspaceData(merged);
}

ensureWorkspaceData();
let timerWorkspace = null;

if ($('goal')) {
  $('goal').value = String(getActiveWorkspaceData().dailyGoal || 3);
}
let elapsed=0,startedAt=null,interval=null,reviewFilter='pending';
let flashcardIndex=0, flashcardShowingBack=false;

let timerMode = 'free';
let pomodoroPhase = 'focus';
let phaseStartedAt = null;
let phaseElapsed = 0;
let focusSeconds = 0;
let pomodoroCycle = 0;
let pomodoroRunning = false;
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
const dateOffset=(n)=>{const d=new Date();d.setDate(d.getDate()+n);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
let activeStorageKey = KEY;
let cloudReady = false;
let cloudUserId = null;
let cloudSyncTimer = null;
let cloudSyncInProgress = false;
let cloudSyncPending = false;
let cloudSyncRetryTimer = null;
let cloudLoadVersion = 0;

const save = () => {
  localStorage.setItem(activeStorageKey, JSON.stringify(data));

  if (cloudReady && cloudUserId) {
    clearTimeout(cloudSyncTimer);
    clearTimeout(cloudSyncRetryTimer);
    cloudSyncRetryTimer = null;
    cloudSyncTimer = setTimeout(() => {
      syncStudyDataToCloud();
    }, 1000);
  }
};

async function syncStudyDataToCloud(isRetry = false) {
  if (!cloudReady || !cloudUserId) return;

  if (cloudSyncInProgress) {
    cloudSyncPending = true;
    return;
  }

  cloudSyncInProgress = true;
  const userId = cloudUserId;
  let syncFailed = false;

  try {
    const snapshot = JSON.parse(JSON.stringify(data));

    const { error } = await supabaseClient
      .from('study_data')
      .upsert({
        user_id: userId,
        data: snapshot,
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_id' });

    if (error) {
      syncFailed = true;
      console.error('Erro ao salvar progresso na nuvem:', error.message);
    }
  } catch (error) {
    syncFailed = true;
    console.error('Falha na sincronizacao:', error);
  } finally {
    cloudSyncInProgress = false;

    if (cloudSyncPending) {
      cloudSyncPending = false;

      if (cloudReady && cloudUserId === userId) {
        clearTimeout(cloudSyncRetryTimer);
        cloudSyncRetryTimer = null;
        syncStudyDataToCloud();
      }
    } else if (
      syncFailed &&
      !isRetry &&
      cloudReady &&
      cloudUserId === userId
    ) {
      clearTimeout(cloudSyncRetryTimer);
      cloudSyncRetryTimer = setTimeout(() => {
        cloudSyncRetryTimer = null;

        if (cloudReady && cloudUserId === userId) {
          console.warn('Tentando novamente sincronizar o progresso...');
          syncStudyDataToCloud(true);
        }
      }, 5000);
    }
  }
}
async function loadStudyDataFromCloud(session) {
  const user = session?.user;
  if (!user) return;

  const version = ++cloudLoadVersion;
  cloudReady = false;
  cloudUserId = null;

  // Confirma a aprovação antes de carregar dados locais ou da nuvem.
  const { data: access, error: accessError } = await supabaseClient
    .from('user_access')
    .select('status')
    .eq('user_id', user.id)
    .maybeSingle();

  if (version !== cloudLoadVersion) return;

  if (accessError || access?.status !== 'approved') {
    data = emptyData();
    renderAll();

    if (accessError) {
      console.error('Não foi possível confirmar a aprovação:', accessError.message);
    }

    return;
  }
  cloudReady = false;
  cloudUserId = null;

  // Cada conta possui seu proprio armazenamento local.
  activeStorageKey = `${KEY}:${user.id}`;

  try {
    const localData = localStorage.getItem(activeStorageKey);
    data = localData ? JSON.parse(localData) : emptyData();
  } catch (error) {
    data = emptyData();
  }

  data.sessions ||= [];
  data.questions ||= [];
  data.reviews ||= [];
data.flashcards ||= [];
data.flashcards.forEach(card => {
  if (!card.status) {
    card.status = card.known === true ? 'learned' : 'new';
  }
  card.known = card.status === 'learned';
});
  data.customSubjects ||= [];
  data.questionGoal = Number(data.questionGoal) > 0 ? Number(data.questionGoal) : 100;
  data.externalQuestionLogs ||= [];
  data.subjectColors = data.subjectColors && typeof data.subjectColors === 'object' && !Array.isArray(data.subjectColors) ? data.subjectColors : {};

  try {
    const { data: record, error } = await supabaseClient
      .from('study_data')
      .select('data')
      .eq('user_id', user.id)
      .maybeSingle();

    if (version !== cloudLoadVersion) return;

    if (error) {
      console.error('Erro ao carregar progresso da nuvem:', error.message);
      renderAll();
      return;
    }

    const localGeneralData = {
      sessions: [...(data.sessions || [])],
      questions: [...(data.questions || [])],
      reviews: [...(data.reviews || [])],
      externalQuestionLogs: [...(data.externalQuestionLogs || [])],
      subjectColors: { ...(data.subjectColors || {}) }
    };
    let generalNeedSync = false;

    const localCustomSubjects = Array.isArray(data.customSubjects) ? [...data.customSubjects] : [];

    let subjectsNeedSync = false;
    let flashcardsNeedSync = false;

    const localFlashcards = Array.isArray(data.flashcards) ? [...data.flashcards] : [];
    const localPctoData = data.pcto
      ? JSON.parse(JSON.stringify(data.pcto))
      : null;

    let pctoNeedSync = false;

    if (record?.data && typeof record.data === 'object') {
      data = { ...emptyData(), ...record.data };
      data.subjectColors = data.subjectColors && typeof data.subjectColors === 'object' && !Array.isArray(data.subjectColors) ? data.subjectColors : {};

      const cloudGeneralSnapshot = {
        sessions: [...(data.sessions || [])],
        questions: [...(data.questions || [])],
        reviews: [...(data.reviews || [])],
        externalQuestionLogs: [...(data.externalQuestionLogs || [])],
        subjectColors: { ...(data.subjectColors || {}) }
      };

      ['sessions', 'questions', 'reviews'].forEach(key => {
        const cloudItems = cloudGeneralSnapshot[key];
        const localItems = localGeneralData[key];
        const cloudIds = new Set(
          cloudItems.filter(item => item?.id != null)
            .map(item => String(item.id))
        );

        data[key] = [
          ...cloudItems,
          ...localItems.filter(item =>
            item?.id == null || !cloudIds.has(String(item.id))
          )
        ];
      });

      const cloudLogs = cloudGeneralSnapshot.externalQuestionLogs;
      const localLogs = localGeneralData.externalQuestionLogs;
      const cloudLogKeys = new Set(cloudLogs.map(log => JSON.stringify(log)));

      data.externalQuestionLogs = [
        ...cloudLogs,
        ...localLogs.filter(log => !cloudLogKeys.has(JSON.stringify(log)))
      ];

      data.subjectColors = {
        ...cloudGeneralSnapshot.subjectColors,
        ...localGeneralData.subjectColors
      };

      generalNeedSync =
        data.sessions.length !== cloudGeneralSnapshot.sessions.length ||
        data.questions.length !== cloudGeneralSnapshot.questions.length ||
        data.reviews.length !== cloudGeneralSnapshot.reviews.length ||
        data.externalQuestionLogs.length !== cloudLogs.length ||
        JSON.stringify(data.subjectColors) !== JSON.stringify(cloudGeneralSnapshot.subjectColors);
      ensureWorkspaceData();

      const cloudPctoSnapshot = JSON.stringify(
        normalizeWorkspaceData({
          ...emptyWorkspaceData(),
          ...(data.pcto || {})
        })
      );

      data.pcto = mergeWorkspaceData(localPctoData, data.pcto);
      pctoNeedSync = JSON.stringify(data.pcto) !== cloudPctoSnapshot;
      data.sessions ||= [];
      data.questions ||= [];
      data.reviews ||= [];
data.flashcards ||= [];
data.flashcards.forEach(card => {
  if (!card.status) {
    card.status = card.known === true ? 'learned' : 'new';
  }
  card.known = card.status === 'learned';
});
      data.customSubjects ||= [];
      const cloudFlashcards = Array.isArray(data.flashcards) ? data.flashcards : [];
      const cloudFlashcardIds = new Set(cloudFlashcards.map(card => String(card.id)));
      const missingLocalFlashcards = localFlashcards.filter(
        card => card?.id != null && !cloudFlashcardIds.has(String(card.id))
      );

      data.flashcards = [...cloudFlashcards, ...missingLocalFlashcards];
      flashcardsNeedSync = missingLocalFlashcards.length > 0;

      const cloudSubjects = [...data.customSubjects];
      data.customSubjects = [...new Set([...cloudSubjects, ...localCustomSubjects])];
      subjectsNeedSync = data.customSubjects.length > cloudSubjects.length;
  data.questionGoal = Number(data.questionGoal) > 0 ? Number(data.questionGoal) : 100;
  data.externalQuestionLogs ||= [];
    }

    ensureWorkspaceData();
    $('goal').value = String(getActiveWorkspaceData().dailyGoal || 3);
    window.refreshCustomSubjects?.();
localStorage.setItem(activeStorageKey, JSON.stringify(data));

    cloudUserId = user.id;
    cloudReady = true;
    if (generalNeedSync || subjectsNeedSync || flashcardsNeedSync || pctoNeedSync || !record) {
      syncStudyDataToCloud();
    }
    restoreTimerState();
    renderAll();

    console.log('Progresso sincronizado para a conta:', user.email);
  } catch (error) {
    if (version !== cloudLoadVersion) return;
    console.error('Falha ao carregar dados de estudo:', error);
    renderAll();
  }
}

supabaseClient.auth.onAuthStateChange((event, session) => {
  if (session?.user) {
    // Evita chamadas de rede dentro do callback de autenticacao.
    setTimeout(() => loadStudyDataFromCloud(session), 0);
  } else {
    cloudLoadVersion++;
    cloudReady = false;
    cloudUserId = null;
    clearTimeout(cloudSyncTimer);
    clearTimeout(cloudSyncRetryTimer);
    cloudSyncRetryTimer = null;
    cloudSyncPending = false;

    if (event === 'SIGNED_OUT') {
      clearInterval(interval);
      interval = null;

      elapsed = 0;
      startedAt = null;
      phaseElapsed = 0;
      phaseStartedAt = null;
      focusSeconds = 0;
      pomodoroCycle = 0;
      pomodoroRunning = false;
      pomodoroPhase = 'focus';
      timerWorkspace = null;

      window.applyTimerMode?.('free');

      $('timerDisplay').textContent = '00:00:00';
      $('timerState').textContent = 'PRONTO';
      $('startBtn').disabled = false;
      $('startBtn').textContent = 'INICIAR ESTUDO';
      $('pauseBtn').disabled = true;
      $('finishBtn').disabled = true;
      $('subject').disabled = false;
      $('timerHint').textContent = 'Selecione uma matéria para iniciar seus estudos.';

      const focusDisplay = $('focusTimerDisplay');
      if (focusDisplay) focusDisplay.textContent = '00:00:00';

      activeStorageKey = KEY;
      data = emptyData();
      ensureWorkspaceData();
      renderAll();
    }
  }
});
const fmt=s=>{s=Math.max(0,Math.floor(s||0));return [Math.floor(s/3600),Math.floor(s%3600/60),s%60].map(x=>String(x).padStart(2,'0')).join(':')};
const hfmt=s=>{s=Math.floor((s||0)/60);let h=Math.floor(s/60),m=s%60;return h?`${h}h${m?` ${m}m`:''}`:`${m}m`};
const safe=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const current = () =>
  elapsed + (startedAt ? Math.floor((Date.now() - startedAt) / 1000) : 0);

function phaseCurrent() {
  return phaseElapsed +
    (phaseStartedAt ? Math.floor((Date.now() - phaseStartedAt) / 1000) : 0);
}

function phaseDuration() {
  const input = pomodoroPhase === 'focus'
    ? $('focusMinutes')
    : $('breakMinutes');

  return Math.max(1, Number(input.value) || 1) * 60;
}

function timerStateKey() {
  return `${activeStorageKey}:timerState`;
}

function clearTimerState() {
  localStorage.removeItem(timerStateKey());
}

function persistTimerState() {
  const running = Boolean(startedAt || pomodoroRunning);

  if (!running && elapsed <= 0 && phaseElapsed <= 0) {
    clearTimerState();
    return;
  }

  const state = {
    elapsed: elapsed,
    startedAt,
    timerMode,
    pomodoroPhase,
    phaseElapsed: phaseElapsed,
    phaseStartedAt,
    focusSeconds,
    pomodoroCycle,
    running,
    workspace: timerWorkspace || activeWorkspace,
    subject: $('subject')?.value || '',
    focusMinutes: $('focusMinutes')?.value || '25',
    breakMinutes: $('breakMinutes')?.value || '5'
  };

  localStorage.setItem(timerStateKey(), JSON.stringify(state));
}

function restoreTimerState() {
  let saved;

  try {
    saved = JSON.parse(localStorage.getItem(timerStateKey()) || 'null');
  } catch (error) {
    clearTimerState();
    return;
  }

  if (!saved || !['free', 'pomodoro', 'custom'].includes(saved.timerMode)) {
    return;
  }

  window.applyTimerMode?.(saved.timerMode);

timerMode = saved.timerMode;
pomodoroPhase = saved.pomodoroPhase === 'break' ? 'break' : 'focus';

  $('focusMinutes').value = saved.focusMinutes || 25;
  $('breakMinutes').value = saved.breakMinutes || 5;

  elapsed = Math.max(0, Number(saved.elapsed) || 0);
  phaseElapsed = Math.max(0, Number(saved.phaseElapsed) || 0);
  focusSeconds = Number(saved.focusSeconds) || 0;
  pomodoroCycle = Number(saved.pomodoroCycle) || 0;

  const running = saved.running === true;

  startedAt = running && Number(saved.startedAt) > 0
    ? Number(saved.startedAt)
    : null;

  phaseStartedAt = running && Number(saved.phaseStartedAt) > 0
    ? Number(saved.phaseStartedAt)
    : null;

  pomodoroRunning = running && timerMode !== 'free';
  timerWorkspace = saved.workspace === 'pcto' ? 'pcto' : 'general';

  const subject = $('subject');

  if (saved.subject && subject) {
    let option = [...subject.options].find(
      item => item.value === saved.subject
    );

    if (!option) {
      option = document.createElement('option');
      option.value = saved.subject;
      option.textContent = saved.subject;
      subject.appendChild(option);
    }

    subject.value = saved.subject;
  }

  subject.disabled = true;
  $('finishBtn').disabled = false;
  $('pauseBtn').disabled = !running;
  $('startBtn').disabled = running;

  $('timerState').textContent = running
    ? (timerMode === 'free' ? 'EM ANDAMENTO' :
      pomodoroPhase === 'break' ? 'PAUSA' : 'EM FOCO')
    : 'PAUSADO';

  $('startBtn').textContent = running ? 'EM ANDAMENTO' : 'CONTINUAR';

  $('timerHint').textContent = running
    ? 'Sessão recuperada. Mantenha o foco!'
    : 'Sessão recuperada. Continue quando estiver pronta.';

  clearInterval(interval);
  interval = null;

  if (running) {
    interval = setInterval(updateTimer, 250);
  }

  updateTimer();
}

function daySessions(){return getActiveWorkspaceData().sessions.filter(s=>s.date===today())}
function periodDates(period) {
  if (period === 'day') return [today()];
  if (period === 'yesterday') return [dateOffset(-1)];
  if (period === 'week') return Array.from({length:7},(_,i)=>dateOffset(i-6));
  return null;
}
function inPeriod(item,period) {
  const itemMonth = String(item.date || '').slice(0,7);
  const current = new Date();
  const currentMonth = today().slice(0,7);
  const previousDate = new Date(current.getFullYear(), current.getMonth() - 1, 1);
  const previousMonth = `${previousDate.getFullYear()}-${String(previousDate.getMonth() + 1).padStart(2, '0')}`;

  if (period === 'month') return itemMonth === currentMonth;
  if (period === 'lastMonth') return itemMonth === previousMonth;

  const dates = periodDates(period);
  return !dates || dates.includes(item.date);
}function sumSessions(list){return list.reduce((n,s)=>n+(s.seconds||0),0)}
function currentTodayTotal() {
  return sumSessions(daySessions()) +
    ((startedAt || elapsed > 0) ? current() : 0);
}
function switchPomodoroPhase() {
  if (pomodoroPhase === 'focus') {
    elapsed = current();
    startedAt = null;
    pomodoroCycle++;
    pomodoroPhase = 'break';
    $('timerState').textContent = 'PAUSA';
    $('timerHint').textContent = 'Hora de descansar! O tempo da pausa não conta como estudo.';
  } else {
    pomodoroPhase = 'focus';
    startedAt = Date.now();
    $('timerState').textContent = 'EM FOCO';
    $('timerHint').textContent = 'Pausa encerrada. Vamos voltar aos estudos!';
  }

  phaseElapsed = 0;
  phaseStartedAt = Date.now();
}
function updateTimer() {
  let displaySeconds = current();

  if (timerMode !== 'free') {
    let remaining = Math.max(
      0,
      phaseDuration() - phaseCurrent()
    );

    if (pomodoroRunning && remaining <= 0) {
      switchPomodoroPhase();

      remaining = Math.max(
        0,
        phaseDuration() - phaseCurrent()
      );
    }

    displaySeconds = remaining;
  }

  $('timerDisplay').textContent = fmt(displaySeconds);

const focusDisplay = $('focusTimerDisplay');
if (focusDisplay) focusDisplay.textContent = fmt(displaySeconds);

const focusMode = $('focusModeLabel');
if (focusMode) {
  focusMode.textContent = timerMode === 'free'
    ? 'MODO FOCO · LIVRE'
    : timerMode === 'pomodoro'
      ? `MODO FOCO · POMODORO${pomodoroPhase === 'break' ? ' · PAUSA' : ''}`
      : 'MODO FOCO · PERSONALIZADO';
}

const focusPhase = $('focusPhaseLabel');
if (focusPhase) {
  focusPhase.textContent = timerMode !== 'free' && pomodoroPhase === 'break'
    ? 'MOMENTO DE DESCANSAR'
    : 'CONCENTRE-SE NO SEU OBJETIVO';
}

  const total = currentTodayTotal();

  $('todayTotal').textContent = fmt(total);

  const pct = Math.min(
    100,
    Math.round(
      total / (Number($('goal').value) * 3600) * 100
    )
  );

  $('goalText').textContent = pct + '%';
  $('goalBar').style.width = pct + '%';

  $('todaySessions').textContent = daySessions().length;

  $('todayQuestions').textContent = getActiveWorkspaceData().questions
    .filter(q => q.date === today())
    .reduce((n, q) => n + q.total, 0);

  $('pendingReviews').textContent =
    getActiveWorkspaceData().reviews.filter(r => !r.done).length;
}

function renderRecent() {
  const arr = getActiveWorkspaceData().sessions.slice().reverse();

  $('recentSessions').innerHTML = arr.length
    ? arr.map(s => `
      <div class="session-row">
        <div>
          <strong>${safe(s.subject)}</strong>
          <small>${s.date} • ${safe(s.time || '')}</small>
        </div>
        <strong class="time">${fmt(s.seconds)}</strong>
        <button
          class="small-btn"
          data-session-delete="${s.id}"
          type="button"
        >Excluir</button>
      </div>
    `).join('')
    : '<div class="empty">Suas sessões aparecerão aqui.</div>';
}

function renderDashboard(){const period=$('dashPeriod').value;const sess=getActiveWorkspaceData().sessions.filter(s=>inPeriod(s,period));const qs=getActiveWorkspaceData().questions.filter(q=>inPeriod(q,period));const secs=sumSessions(sess);const totalQ=qs.reduce((n,q)=>n+q.total,0),correct=qs.reduce((n,q)=>n+q.correct,0);$('dashTime').textContent=fmt(secs);$('dashSessions').textContent=sess.length;$('dashQuestions').textContent=totalQ;$('dashAccuracy').textContent=totalQ?Math.round(correct/totalQ*100)+'%':'—';
const bySubject={};sess.forEach(s=>bySubject[s.subject]=(bySubject[s.subject]||0)+s.seconds);
const entries=Object.entries(bySubject).sort((a,b)=>b[1]-a[1]);
    const colors = [
  '#00E5FF',
  '#B14CFF',
  '#00E676',
  '#FFB300',
  '#FF4081',
  '#FF6D00',
  '#536DFE',
  '#F50057',
  '#C6FF00',
  '#18FFFF'];let offset=0;const all=entries.reduce((n,e)=>n+e[1],0);const parts=entries.map((e,i)=>{const start=all?offset/all*100:0;offset+=e[1];return `${colors[i%colors.length]} ${start}% ${all?offset/all*100:100}%`});$('pieChart').style.background=entries.length?`conic-gradient(${parts.join(',')})`:'conic-gradient(#444 0 100%)';$('pieTotal').textContent=all?hfmt(all):'0m';$('pieLegend').innerHTML=entries.length?entries.map((e,i)=>`<div class="legend-item"><div class="legend-name"><i class="swatch" style="background:${colors[i%colors.length]}"></i><span>${safe(e[0])}</span></div><strong>${hfmt(e[1])}</strong></div>`).join(''):'<p class="muted">Registre sessões para ver a distribuição.</p>';
 const dayNumber = Number(today().slice(8,10));
const dates = period === 'day'
  ? [today()]
  : period === 'yesterday'
    ? [dateOffset(-1)]
    : period === 'week'
      ? Array.from({length:7},(_,i)=>dateOffset(i-6))
      : period === 'month'
        ? Array.from({length:dayNumber},(_,i)=>dateOffset(i-(dayNumber-1)))
        : period === 'lastMonth'
          ? (() => {
              const now = new Date();
              const year = now.getFullYear();
              const month = now.getMonth();
              const days = new Date(year, month, 0).getDate();
              return Array.from({length:days},(_,i)=>{
                const d = new Date(year, month - 1, i + 1);
                return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
              });
            })()
          : Array.from(new Set(getActiveWorkspaceData().sessions.map(s=>s.date))).sort().slice(-7);const daily=dates.map(d=>({date:d,seconds:sumSessions(sess.filter(s=>s.date===d))}));const max=Math.max(3600,...daily.map(x=>x.seconds));$('barChart').innerHTML=daily.length?daily.map(d=>`<div class="bar-col"><span class="bar-value">${d.seconds?hfmt(d.seconds):'—'}</span><div class="bar" style="height:${Math.max(2,d.seconds/max*145)}px"></div><span class="bar-label">${d.date.slice(8,10)}/${d.date.slice(5,7)}</span></div>`).join(''):'<p class="muted">Sem dados neste período.</p>';
 $('subjectSummary').innerHTML=entries.length?entries.map(e=>`<div class="summary-item"><span>${safe(e[0])}</span><strong>${hfmt(e[1])}</strong></div>`).join(''):'<div class="empty">Seus tempos por matéria aparecerão aqui após as primeiras sessões.</div>'}
function renderQuestions(){
  const period = $("questionsPeriod").value;
  const questions = getActiveWorkspaceData().questions.filter(q => inPeriod(q, period));
  const arr = questions.slice().reverse();
  const total = questions.reduce((sum, q) => sum + (Number(q.total) || 0), 0);
  const correct = questions.reduce((sum, q) => sum + (Number(q.correct) || 0), 0);
  const errors = Math.max(0, total - correct);
  const percent = total ? Math.round(correct / total * 100) : 0;
  const chart = $("questionsPieChart");

  chart.style.background = total
    ? `conic-gradient(#22C55E 0% ${correct / total * 100}%, #EF4444 ${correct / total * 100}% 100%)`
    : "conic-gradient(#444 0% 100%)";

  $("questionsPiePercent").textContent = total ? percent + "%" : "?";
  $("questionsPieSummary").textContent = total
    ? `Total: ${total} questoes respondidas | ${correct} acertos | ${errors} erros`
    : "Seus resultados registrados aparecer\u00e3o aqui.";

  $("questionsPieLegend").innerHTML = total
    ? [
        ["#22C55E", "Acertos", correct],
        ["#EF4444", "Erros", errors]
      ].map(([color, label, value]) =>
        `<div class="legend-item"><div class="legend-name"><i class="swatch" style="background:${color}"></i><span>${label}</span></div><strong>${value} (${Math.round(value / total * 100)}%)</strong></div>`
      ).join("")
    : '<p class="muted">Registre quest\u00f5es para ver seu desempenho.</p>';

  // ===== GRAFICO DE QUESTOES POR MATERIA =====
  const subjectTotals = {};

  questions.forEach(q => {
    const subject = String(q.subject || "Sem mat\u00e9ria").trim() || "Sem mat\u00e9ria";
    const qTotal = Math.max(0, Number(q.total) || 0);
    const qCorrect = Math.min(qTotal, Math.max(0, Number(q.correct) || 0));

    if (!subjectTotals[subject]) {
      subjectTotals[subject] = { total: 0, correct: 0, errors: 0 };
    }

    subjectTotals[subject].total += qTotal;
    subjectTotals[subject].correct += qCorrect;
    subjectTotals[subject].errors += qTotal - qCorrect;
  });

  const subjectEntries = Object.entries(subjectTotals)
    .filter(([, values]) => values.total > 0)
    .sort((a, b) => b[1].total - a[1].total);

  const subjectColors = [
    "#438CEB", "#22C55E", "#E6A34B", "#A78BFA", "#EC4899",
    "#06B6D4", "#F97316", "#84CC16", "#818CF8", "#14B8A6"
  ];

  const subjectAll = subjectEntries.reduce(
    (sum, entry) => sum + entry[1].total, 0
  );

  let subjectOffset = 0;

  const subjectParts = subjectEntries.map(([name, values], i) => {
    const start = subjectOffset / subjectAll * 100;
    subjectOffset += values.total;
    const end = subjectOffset / subjectAll * 100;

    return `${subjectColors[i % subjectColors.length]} ${start}% ${end}%`;
  });

  $("questionsSubjectPieChart").style.background = subjectAll
    ? `conic-gradient(${subjectParts.join(", ")})`
    : "conic-gradient(#444 0% 100%)";

  $("questionsSubjectPieTotal").textContent = subjectAll;

  $("questionsSubjectPieLegend").innerHTML = subjectEntries.length
    ? subjectEntries.map(([name, values], i) => {
        const percent = Math.round(values.total / subjectAll * 100);
        const accuracy = Math.round(values.correct / values.total * 100);

        return `
          <div class="questions-subject-legend-item">
            <div class="legend-item">
              <div class="legend-name">
                <i class="swatch" style="background:${subjectColors[i % subjectColors.length]}"></i>
                <span>${safe(name)}</span>
              </div>
              <strong>${values.total} (${percent}%)</strong>
            </div>
            <small>
              <span class="subject-correct">${values.correct} acertos</span>
              &middot;
              <span class="subject-errors">${values.errors} erros</span>
              &middot; ${accuracy}% de aproveitamento
            </small>
          </div>
        `;
      }).join("")
    : '<p class="muted">Registre quest\u00f5es para visualizar as mat\u00e9rias.</p>';
  // ===== FIM DO GRAFICO POR MATERIA =====
  $("questionHistory").innerHTML = arr.length
    ? arr.map(q => `<div class="record-row"><div><strong>${safe(q.subject)}</strong><small>${q.date}${q.notes ? " \u2014 " + safe(q.notes) : ""}</small></div><div style="text-align:right"><strong>${q.correct}/${q.total} acertos</strong><small>${q.total ? Math.round(q.correct / q.total * 100) : 0}% de aproveitamento</small></div></div>`).join("")
    : '<div class="empty">Seus registros de quest\u00f5es aparecer\u00e3o aqui.</div>';
}
function renderQuestionGoal() {
  const target = Math.max(1, Number(getActiveWorkspaceData().questionGoal) || 100);
  const done = getActiveWorkspaceData().questions
    .filter(q => q.date === today())
    .reduce((sum, q) => sum + (Number(q.total) || 0), 0);
  const percent = Math.floor(done / target * 100);
  const remaining = Math.max(0, target - done);

  $("questionGoalText").textContent = percent + "%";
  $("questionGoalBar").style.width = Math.min(100, percent) + "%";
  $("questionGoalSummary").textContent = remaining > 0
    ? done + " feitas \u00b7 faltam " + remaining
    : done + " feitas \u00b7 meta conclu\u00edda!" +
      (done > target ? " (" + (done - target) + " acima da meta)" : "");

  const input = $("questionGoalTarget");
  if (document.activeElement !== input) input.value = target;
}

function renderReviews() {
  let arr = getActiveWorkspaceData().reviews.slice().sort((a, b) => a.date.localeCompare(b.date));

  if (reviewFilter === 'pending') {
    arr = arr.filter(r => !r.done);
  }

  $('reviewList').innerHTML = arr.length
    ? arr.map(r =>
        '<div class="review-row">' +
          '<div class="review-main">' +
            '<strong>' + safe(r.topic) + (r.done ? ' ?' : '') + '</strong>' +
            '<small>' + safe(r.subject) + ' - ' + safe(r.type) + ' - ' +
              '<span class="' + (!r.done && r.date < today() ? 'overdue' : '') + '">' +
                (!r.done && r.date < today() ? 'ATRASADA - ' : '') + r.date +
              '</span>' +
            '</small>' +
          '</div>' +
          '<div class="review-actions">' +
            '<button class="small-btn ' + (r.done ? '' : 'done') + '" data-review-toggle="' + r.id + '">' + (r.done ? 'Reabrir' : 'Concluir') + '</button>' +
            '<button class="small-btn" data-review-delete="' + r.id + '">Excluir</button>' +
          '</div>' +
        '</div>'
      ).join('')
    : '<div class="empty">' + (reviewFilter === 'pending' ? 'Nenhuma revis?o pendente. Bom trabalho!' : 'Nenhuma revis?o cadastrada ainda.') + '</div>';
}
let flashcardSubjectFilter = 'all';
let flashcardTopicFilter = 'all';
let flashcardStatusFilter = 'all';
let editingFlashcardId = null;

function getFlashcardStudyCards() {
  const allCards = getActiveWorkspaceData().flashcards || [];
  return allCards.filter(card =>
    (flashcardSubjectFilter === 'all' || card.subject === flashcardSubjectFilter) &&
    (flashcardTopicFilter === 'all' ||
      String(card.topic || 'Assunto não definido').trim() === flashcardTopicFilter) &&
    (flashcardStatusFilter === 'all' || card.status === flashcardStatusFilter)
  );
}

function normalizeFlashcardSubject(subject) {
  return String(subject || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function getFlashcardSubjectClass(subject) {
  const workspaceData = getActiveWorkspaceData();

  workspaceData.subjectColors ||= {};

  const subjects = [...new Set(
    (workspaceData.flashcards || [])
      .map(card => String(card.subject || '').trim())
      .filter(Boolean)
  )].sort((a, b) => a.localeCompare(b, 'pt-BR'));

  const used = new Set();
  let changed = false;

  subjects.forEach(name => {
    let index = Number(workspaceData.subjectColors[name]);

    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= 20 ||
      used.has(index)
    ) {
      index = Array.from({ length: 20 }, (_, i) => i)
        .find(candidate => !used.has(candidate));

      workspaceData.subjectColors[name] =
        index === undefined ? -1 : index;

      changed = true;
    }

    if (index !== undefined) used.add(index);
  });

  if (changed) {
    save();
  }

  const index = Number(workspaceData.subjectColors[String(subject || '').trim()]);

  if (!Number.isInteger(index) || index < 0 || index >= 20) {
    console.warn('Paleta de flashcards esgotada. Matéria:', subject);
    return 'subject-palette-overflow';
  }

  return 'subject-palette-' + index;
}function getFlashcardSubjectColorStyle(subject, isLabel = false) {
  return '';
}
function renderFlashcards() {
  const container = $('flashcardStudy');
  if (!container) return;

  const allCards = getActiveWorkspaceData().flashcards || [];
const subjects = [...new Set(
  allCards.map(card => String(card.subject || '').trim()).filter(Boolean)
)].sort((a, b) => a.localeCompare(b, 'pt-BR'));

  const filter = $('flashcardSubjectFilter');

  if (filter) {
    if (
      flashcardSubjectFilter !== 'all' &&
      !subjects.includes(flashcardSubjectFilter)
    ) {
      flashcardSubjectFilter = 'all';
    }

    filter.innerHTML =
      '<option value="all">Todas as matérias (' + allCards.length + ')</option>' +
      subjects.map(subject => {
        const count = allCards.filter(card => card.subject === subject).length;
        return '<option value="' + safe(subject) + '">' +
          safe(subject) + ' (' + count + ')</option>';
      }).join('');

    filter.value = flashcardSubjectFilter;
  }
  const topicCards = allCards.filter(card =>
    flashcardSubjectFilter === 'all' || card.subject === flashcardSubjectFilter
  );

  const topics = [...new Set(
    topicCards.map(card => String(card.topic || 'Assunto não definido').trim())
  )].sort((a, b) => a.localeCompare(b, 'pt-BR'));

  const topicFilter = $('flashcardTopicFilter');

  if (topicFilter) {
    if (flashcardTopicFilter !== 'all' && !topics.includes(flashcardTopicFilter)) {
      flashcardTopicFilter = 'all';
    }

    topicFilter.innerHTML =
      '<option value="all">Todos os assuntos (' + topicCards.length + ')</option>' +
      topics.map(topic => {
        const count = topicCards.filter(card =>
          String(card.topic || 'Assunto não definido').trim() === topic
        ).length;

        return '<option value="' + safe(topic) + '">' +
          safe(topic) + ' (' + count + ')</option>';
      }).join('');

    topicFilter.value = flashcardTopicFilter;
  }

  const topicSuggestions = $('flashcardTopicSuggestions');

  if (topicSuggestions) {
    const selectedSubject = $('flashcardSubject').value;

    const suggestions = [...new Set(
      allCards
        .filter(card => card.subject === selectedSubject)
        .map(card => String(card.topic || 'Assunto não definido').trim())
    )].sort((a, b) => a.localeCompare(b, 'pt-BR'));

    topicSuggestions.innerHTML = suggestions.map(topic =>
      '<option value="' + safe(topic) + '"></option>'
    ).join('');
  }

  const cards = getFlashcardStudyCards();

  if (!cards.length) {
    flashcardIndex = 0;
    flashcardShowingBack = false;

    container.innerHTML = allCards.length
      ? '<div class="empty">Nenhum cartão cadastrado nesta matéria.</div>'
      : '<div class="empty">Seus cartões aparecerão aqui depois de cadastrados.</div>';
    return;
  }

  flashcardIndex = Math.min(Math.max(0, flashcardIndex), cards.length - 1);

  const card = cards[flashcardIndex];
  const subjectClass = getFlashcardSubjectClass(card.subject);

  container.innerHTML =
    '<div class="flashcard-progress">' +
      '<span>Cartão ' + (flashcardIndex + 1) + ' de ' + cards.length + '</span>' +
      '<span class="flashcard-subject-label ' + subjectClass + '" style="' + getFlashcardSubjectColorStyle(card.subject, true) + '">' + safe(card.subject || '') + '</span>' +
      '<span class="flashcard-topic-label">' + safe(card.topic || 'Assunto não definido') + '</span>' +
      '<span class="flashcard-status ' + card.status + '">' + (card.status === 'review' ? 'PRECISA REVISAR' : card.status === 'learned' ? 'APRENDIDO' : 'NOVO') + '</span>' +
    '</div>' +
    '<button type="button" class="flashcard-card ' + subjectClass + '" style="' + getFlashcardSubjectColorStyle(card.subject) + '" data-flashcard-flip>' +
      '<small>' + (flashcardShowingBack ? 'RESPOSTA' : 'PERGUNTA') + ' · CLIQUE PARA VIRAR</small>' +
      '<strong>' + safe(flashcardShowingBack ? card.back : card.front) + '</strong>' +
    '</button>' +
    '<div class="flashcard-actions">' +
      '<button type="button" class="small-btn" data-flashcard-prev ' + (flashcardIndex === 0 ? 'disabled' : '') + '>Anterior</button>' +
      '<button type="button" class="small-btn" data-flashcard-next ' + (flashcardIndex === cards.length - 1 ? 'disabled' : '') + '>Próximo</button>' +
    '</div>' +
    '<div class="flashcard-actions">' +
      '<button type="button" class="small-btn done" data-flashcard-known>✓ Acertei</button>' +
      '<button type="button" class="small-btn" data-flashcard-missed>✕ Errei</button>' +
      '<button type="button" class="small-btn" data-flashcard-edit>Editar</button>' +
      '<button type="button" class="small-btn" data-flashcard-delete>Excluir</button>' +
    '</div>' +
    '<p class="muted">Novos: ' +
      cards.filter(c => c.status === 'new').length +
      ' · Precisa revisar: ' +
      cards.filter(c => c.status === 'review').length +
      ' · Aprendidos: ' +
      cards.filter(c => c.status === 'learned').length +
    '</p>';
}
function renderManualSessions() {
  const container = $('manualSessionsHistory');
  if (!container) return;

  const arr = getActiveWorkspaceData().sessions
    .filter(s => String(s.time || '').startsWith('Registro manual'))
    .slice()
    .reverse();

  container.innerHTML = arr.length
    ? arr.map(s => `
      <div class="session-row">
        <div>
          <strong>${safe(s.subject)}</strong>
          <small>${s.date} • ${safe(s.time || 'Registro manual')}</small>
        </div>
        <strong class="time">${fmt(s.seconds)}</strong>
        <button
          class="small-btn"
          data-session-delete="${s.id}"
          type="button"
        >Excluir</button>
      </div>
    `).join('')
    : '<div class="empty">Seus registros manuais aparecerão aqui.</div>';
}

function renderCurriculum() {
  const container = $('curriculumSubjects');
  if (!container) return;

  const subjects = Array.isArray(window.PCTO_CURRICULUM)
    ? window.PCTO_CURRICULUM
    : [];

  const progress = getActiveWorkspaceData().curriculumProgress || {};
  const statuses = [
    ['pending', 'Pendente'],
    ['studying', 'Em estudo'],
    ['studied', 'Estudado'],
    ['revised', 'Revisado'],
    ['difficulty', 'Dificuldade']
  ];

  const escapeHTML = value => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);

  const flattenTopics = topics => topics.flatMap(topic => [
    topic,
    ...flattenTopics(Array.isArray(topic.children) ? topic.children : [])
  ]);

  const allTopics = subjects.flatMap(subject =>
    flattenTopics(subject.topics || [])
  );

  const totalTopics = allTopics.length;

  const completed = allTopics.filter(topic =>
    progress[topic.id] === 'studied' || progress[topic.id] === 'revised'
  ).length;

  const overall = completed;
  const percentage = totalTopics ? Math.round(overall / totalTopics * 100) : 0;

  if ($('curriculumOverallText')) {
    $('curriculumOverallText').textContent =
      `${overall} de ${totalTopics} tópicos concluídos (${percentage}%)`;
  }

  if ($('curriculumOverallBar')) {
    $('curriculumOverallBar').style.width = `${percentage}%`;
  }

  if ($('curriculumSummary')) {
    $('curriculumSummary').innerHTML = `
      <div class="panel">
        <strong>${subjects.length}</strong>
        <span>Disciplinas</span>
      </div>
      <div class="panel">
        <strong>${totalTopics}</strong>
        <span>Tópicos e subtópicos</span>
      </div>
      <div class="panel">
        <strong>${percentage}%</strong>
        <span>Edital concluído</span>
      </div>
    `;
  }

  if (!subjects.length) {
    container.innerHTML = '<div class="panel empty">O catálogo oficial de disciplinas será carregado nesta área.</div>';
    return;
  }

  const renderTopics = topics => topics.map(topic => {
    const id = escapeHTML(topic.id);
    const label = escapeHTML(topic.label);
    const currentStatus = progress[topic.id] || 'pending';

    return `
      <div class="curriculum-topic">
        <div class="curriculum-topic-row">
          <span class="curriculum-topic-label">${label}</span>
          <select class="curriculum-status status-${currentStatus}"
            data-curriculum-id="${id}"
            aria-label="Status: ${label}">
            ${statuses.map(([value, text]) => `
              <option value="${value}" ${currentStatus === value ? 'selected' : ''}>
                ${text}
              </option>
            `).join('')}
          </select>
        </div>
        ${topic.children?.length
          ? `<div class="curriculum-topic-children">${renderTopics(topic.children)}</div>`
          : ''}
      </div>
    `;
  }).join('');

  const openSubject = container.querySelector('.curriculum-subject[open]')?.dataset.subject || '';

  container.innerHTML = subjects.map(subject => {
    const topics = flattenTopics(subject.topics || []);
    const done = topics.filter(topic =>
      progress[topic.id] === 'studied' || progress[topic.id] === 'revised'
    ).length;
    const percent = topics.length ? Math.round(done / topics.length * 100) : 0;

    return `
      <details class="panel curriculum-subject" data-subject="${escapeHTML(subject.name)}">
        <summary class="curriculum-subject-head">
          <span>${escapeHTML(subject.name)}</span>
          <span>${done}/${topics.length} • ${percent}%</span>
        </summary>
        <div class="curriculum-subject-body">
          ${renderTopics(subject.topics || [])}
        </div>
      </details>
    `;
  }).join('');

  if (openSubject) {
    const previouslyOpen = [...container.querySelectorAll('.curriculum-subject')]
      .find(item => item.dataset.subject === openSubject);

    if (previouslyOpen) previouslyOpen.open = true;
  }

  if (container.dataset.bound !== 'true') {
    container.addEventListener('change', event => {
      const select = event.target.closest('[data-curriculum-id]');
      if (!select) return;

      const workspaceData = getActiveWorkspaceData();
      workspaceData.curriculumProgress ||= {};
      workspaceData.curriculumProgress[select.dataset.curriculumId] = select.value;

      save();
      renderCurriculum();
    });

    container.dataset.bound = 'true';
  }
}
function renderAll() {
  updateTimer();
  renderRecent();
  renderManualSessions();
  renderDashboard();
  renderQuestions();
  renderQuestionGoal();
  renderReviews();
  renderFlashcards();
  renderCurriculum();
}
  const container = $('manualSessionsHistory');
 
function start() {
  if (pomodoroRunning || startedAt) return;
  if (!timerWorkspace) timerWorkspace = activeWorkspace;

  if (timerMode === 'free') {
    startedAt = Date.now();
    $('timerState').textContent = 'EM ANDAMENTO';
    $('timerHint').textContent = 'Sessão em andamento. Mantenha o foco!';
  } else {
    pomodoroRunning = true;

    if (!phaseStartedAt) {
      phaseStartedAt = Date.now();
    }

    if (pomodoroPhase === 'focus') {
      startedAt = Date.now();
      $('timerState').textContent = 'EM FOCO';
      $('timerHint').textContent = 'Hora de se concentrar. Vamos nessa!';
    } else {
      startedAt = null;
      $('timerState').textContent = 'PAUSA';
      $('timerHint').textContent = 'Descanse um pouco. A pausa não conta como estudo.';
    }
  }

  $('startBtn').disabled = true;
  $('startBtn').textContent = 'â–¶ EM ANDAMENTO';
  $('pauseBtn').disabled = false;
  $('finishBtn').disabled = false;
  $('subject').disabled = true;

  clearInterval(interval);
  interval = setInterval(updateTimer, 250);
  updateTimer();
  persistTimerState();
 }

function pause() {
  if (!startedAt && !pomodoroRunning) return;

  if (timerMode === 'free') {
    elapsed = current();
    startedAt = null;
  } else {
    if (pomodoroPhase === 'focus' && startedAt) {
      elapsed = current();
      startedAt = null;
    }

    phaseElapsed = phaseCurrent();
    phaseStartedAt = null;
    pomodoroRunning = false;
  }

  clearInterval(interval);
  interval = null;

  $('timerState').textContent = 'PAUSADO';
  $('startBtn').disabled = false;
  $('startBtn').textContent = 'â–¶ CONTINUAR';
  $('pauseBtn').disabled = true;
  $('timerHint').textContent =
    'Cronômetro pausado. Continue quando estiver pronta.';

  updateTimer();
  persistTimerState();

}
function finish() {
  if (startedAt) {
    elapsed = current();
  }

  clearInterval(interval);
  interval = null;

  startedAt = null;
  pomodoroRunning = false;
  phaseStartedAt = null;
  phaseElapsed = 0;

  if (elapsed > 0) {
    const sessionWorkspaceData = timerWorkspace === 'pcto'
      ? data.pcto
      : data;

    sessionWorkspaceData.sessions.push({
      id: Date.now(),
      subject: $('subject').value,
      seconds: elapsed,
      date: today(),
      time: new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit'
      })
    });

    save();
  }

  elapsed = 0;
  focusSeconds = 0;
  pomodoroCycle = 0;
  pomodoroPhase = 'focus';
  clearTimerState();
  timerWorkspace = null;

  $('timerDisplay').textContent = '00:00:00';
  $('timerState').textContent = 'PRONTO';
  $('startBtn').disabled = false;
  $('startBtn').textContent = 'â–¶ INICIAR ESTUDO';
  $('pauseBtn').disabled = true;
  $('finishBtn').disabled = true;
  $('subject').disabled = false;
  $('timerHint').textContent = 'Sessão salva. Cada minuto conta!';

  updateTimer();
  renderAll();
}$('startBtn').addEventListener('click',start);$('pauseBtn').addEventListener('click',pause);$('finishBtn').addEventListener('click',finish);$('goal').addEventListener('change', () => {
  getActiveWorkspaceData().dailyGoal = Number($('goal').value);
  save();
  updateTimer();
});$('dashPeriod').addEventListener('change',renderDashboard);
$('questionsPeriod').addEventListener('change',renderQuestions);

function updatePCTOTabs() {
  const showPCTO = activeWorkspace === 'pcto';

  document.querySelectorAll('[data-pcto-only]').forEach(element => {
    element.hidden = !showPCTO;
  });
}

updatePCTOTabs();
document.querySelectorAll('[data-workspace]').forEach(button => {
  button.addEventListener('click', () => {
    const nextWorkspace = button.dataset.workspace;

    if (!['general', 'pcto'].includes(nextWorkspace)) return;
    if (nextWorkspace === activeWorkspace) return;

    if (timerWorkspace !== null) {
      alert('Finalize ou interrompa a sessão antes de trocar de ambiente.');
      return;
    }

    activeWorkspace = nextWorkspace;

    updatePCTOTabs();

    if (activeWorkspace === 'general' && $('page-curriculum')?.classList.contains('active')) {
      document.querySelector('[data-tab="timer"]')?.click();
    }
    localStorage.setItem(WORKSPACE_KEY, activeWorkspace);

    ensureWorkspaceData();

    document.querySelectorAll('[data-workspace]').forEach(option => {
      option.classList.toggle(
        'active',
        option.dataset.workspace === activeWorkspace
      );
    });

    const workspaceData = getActiveWorkspaceData();
    $('goal').value = String(workspaceData.dailyGoal || 3);

    window.refreshCustomSubjects?.();

    save();
    renderAll();
  });
});

document.querySelectorAll('[data-workspace]').forEach(option => {
  option.classList.toggle(
    'active',
    option.dataset.workspace === activeWorkspace
  );
});

document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{
  if (b.dataset.tab === 'curriculum' && activeWorkspace !== 'pcto') return;
  document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x===b));
  document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id==='page-'+b.dataset.tab));

  const main = document.getElementById('mainContent');
  if (main) {
    main.classList.remove('home-view');
    main.classList.add('section-view');
  }
  window.scrollTo({
  top: 0,
  behavior: 'smooth'
});

  if(b.dataset.tab==='dashboard')renderDashboard();
}));

/* ===== NAVEGAÃƒâ€¡ÃƒÆ’O DA TELA INICIAL ===== */

const mainContent = document.getElementById('mainContent');
const homeButton = document.getElementById('homeBtn');

if (homeButton && mainContent) {
  homeButton.addEventListener('click', () => {
    mainContent.classList.remove('section-view');
    mainContent.classList.add('home-view');

    document.querySelectorAll('.tab').forEach(button => {
      button.classList.remove('active');
    });

    document.querySelectorAll('.page').forEach(page => {
      page.classList.remove('active');
    });
  });
}

document.querySelectorAll('[data-goto]').forEach(b=>b.addEventListener('click',()=>document.querySelector(`[data-tab="${b.dataset.goto}"]`).click()));

$('manualSessionForm').addEventListener('submit', e => {
  e.preventDefault();

  const subject = $('manualSubject').value;
  const date = $('manualDate').value;
  const minutes = Number($('manualMinutes').value);
  const notes = $('manualNotes').value.trim();

  if (!subject || !date || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
    alert('Confira a matéria, a data e o tempo estudado.');
    return;
  }

  if (date > today()) {
    alert('A data do estudo não pode ser futura.');
    return;
  }

  getActiveWorkspaceData().sessions.push({
    id: Date.now(),
    subject,
    seconds: minutes * 60,
    date,
    time: 'Registro manual' + (notes ? ' • ' + notes : '')
  });

  save();
  renderAll();

  $('manualMinutes').value = '';
  $('manualNotes').value = '';
  $('manualSessionMessage').textContent = 'Estudo registrado com sucesso!';
});
$('questionForm').addEventListener('submit',e=>{e.preventDefault();const total=Number($('qTotal').value),correct=Number($('qCorrect').value);if(total<1||correct<0||correct>total){alert('Confira os números: os acertos não podem superar o total de questões.');return}getActiveWorkspaceData().questions.push({id:Date.now(),subject:$('qSubject').value,total,correct,notes:$('qNotes').value.trim(),date:today()});save();$('qNotes').value='';renderAll();alert('Resultado de questões salvo!')});
$('questionGoalForm').addEventListener('submit', e => {
  e.preventDefault();
  const target = Number($('questionGoalTarget').value);
  if (!Number.isInteger(target) || target < 1 || target > 100000) {
    alert('Informe uma meta entre 1 e 100.000 quest\u00f5es.');
    return;
  }
  getActiveWorkspaceData().questionGoal = target;
  save();
  renderQuestionGoal();
  alert('Meta di\u00e1ria de quest\u00f5es salva!');
});

/* FLASHCARDS: EVENTOS */
$('flashcardForm').addEventListener('submit', e => {
  e.preventDefault();

  const front = $('flashcardFront').value.trim();
  const back = $('flashcardBack').value.trim();
  const subject = $('flashcardSubject').value;
  const topic = $('flashcardTopic').value.trim();

  if (!front || !back || !topic) return;

  let savedCard = editingFlashcardId
    ? getActiveWorkspaceData().flashcards.find(card => card.id === editingFlashcardId)
    : null;

  if (savedCard) {
    savedCard.subject = subject;
    savedCard.topic = topic;
    savedCard.front = front;
    savedCard.back = back;
  } else {
    savedCard = {
      id: String(Date.now()),
      subject,
      topic,
      front,
      back,
      status: 'new',
      known: false
    };
    getActiveWorkspaceData().flashcards.push(savedCard);
  }

  editingFlashcardId = null;
  flashcardSubjectFilter = subject;
  flashcardTopicFilter = topic;
  flashcardStatusFilter = 'all';
  flashcardIndex = getFlashcardStudyCards().findIndex(card => card.id === savedCard.id);
  if (flashcardIndex < 0) flashcardIndex = 0;
  flashcardShowingBack = false;

  const submitButton = $('flashcardForm').querySelector('button[type="submit"]');
  if (submitButton) submitButton.textContent = '+ SALVAR FLASHCARD';

  save();
  $('flashcardFront').value = '';
  $('flashcardBack').value = '';
  $('flashcardTopic').value = '';
  renderFlashcards();
});
$('flashcardStudy').addEventListener('click', e => {
  const cards = getFlashcardStudyCards();
  const card = cards[flashcardIndex];
  const subjectClass = getFlashcardSubjectClass(card.subject);
  if (!card) return;

  if (e.target.closest('[data-flashcard-flip]')) {
    flashcardShowingBack = !flashcardShowingBack;
    renderFlashcards();
    return;
  }

  if (e.target.closest('[data-flashcard-prev]')) {
    flashcardIndex = Math.max(0, flashcardIndex - 1);
    flashcardShowingBack = false;
    renderFlashcards();
    return;
  }

  if (e.target.closest('[data-flashcard-next]')) {
    flashcardIndex = Math.min(cards.length - 1, flashcardIndex + 1);
    flashcardShowingBack = false;
    renderFlashcards();
    return;
  }

  if (e.target.closest('[data-flashcard-known]')) {
    card.status = 'learned';
    card.known = true;
    save();
    renderFlashcards();
    return;
  }

  if (e.target.closest('[data-flashcard-missed]')) {
    card.status = 'review';
    card.known = false;
    save();
    renderFlashcards();
    return;
  }

  if (e.target.closest('[data-flashcard-edit]')) {
    editingFlashcardId = card.id;
    $('flashcardSubject').value = card.subject;
    $('flashcardTopic').value = card.topic || '';
    $('flashcardFront').value = card.front;
    $('flashcardBack').value = card.back;

    const submitButton = $('flashcardForm').querySelector('button[type="submit"]');
    if (submitButton) submitButton.textContent = 'SALVAR ALTERAÇÕES';

    $('flashcardFront').focus();
    return;
  }
  if (e.target.closest('[data-flashcard-delete]')) {
    if (!confirm('Deseja excluir este flashcard?')) return;

    const originalIndex = getActiveWorkspaceData().flashcards.indexOf(card);
    if (originalIndex >= 0) getActiveWorkspaceData().flashcards.splice(originalIndex, 1);

    flashcardIndex = Math.min(flashcardIndex, cards.length - 2);
    flashcardShowingBack = false;
    save();
    renderFlashcards();
  }
});

$('flashcardStatusFilter').addEventListener('change', e => {
  flashcardStatusFilter = e.target.value;
  flashcardIndex = 0;
  flashcardShowingBack = false;
  renderFlashcards();
});
$('flashcardSubjectFilter').addEventListener('change', e => {
  flashcardSubjectFilter = e.target.value;
  flashcardTopicFilter = 'all';
  flashcardIndex = 0;
  flashcardShowingBack = false;
  renderFlashcards();
});
$('flashcardTopicFilter').addEventListener('change', e => {
  flashcardTopicFilter = e.target.value;
  flashcardIndex = 0;
  flashcardShowingBack = false;
  renderFlashcards();
});

document.querySelectorAll('[data-review-view]').forEach(button => {
  button.addEventListener('click', () => {
    const view = button.dataset.reviewView;

    document.querySelectorAll('[data-review-view]').forEach(item =>
      item.classList.toggle('active', item === button)
    );

    $('reviewPlannerView').classList.toggle('active', view === 'planner');
    $('flashcardsView').classList.toggle('active', view === 'flashcards');

    if (view === 'flashcards') renderFlashcards();
  });
});
$('reviewForm').addEventListener('submit',e=>{e.preventDefault();getActiveWorkspaceData().reviews.push({id:String(Date.now()),subject:$('rSubject').value,topic:$('rTopic').value.trim(),date:$('rDate').value,type:$('rType').value,done:false});save();$('rTopic').value='';reviewFilter='pending';document.querySelectorAll('[data-filter]').forEach(b=>b.classList.toggle('active',b.dataset.filter==='pending'));renderAll()});
document.querySelectorAll('[data-filter]').forEach(b=>b.addEventListener('click',()=>{reviewFilter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x===b));renderReviews()}));
$('reviewList').addEventListener('click',e=>{const t=e.target.closest('[data-review-toggle]'),d=e.target.closest('[data-review-delete]');if(t){const r=getActiveWorkspaceData().reviews.find(x=>x.id===t.dataset.reviewToggle);if(r)r.done=!r.done;save();renderAll()}if(d){getActiveWorkspaceData().reviews=getActiveWorkspaceData().reviews.filter(x=>x.id!==d.dataset.reviewDelete);save();renderAll()}});

$('recentSessions').addEventListener('click', e => {
  const button = e.target.closest('[data-session-delete]');
  if (!button) return;

  const id = Number(button.dataset.sessionDelete);
  const session = getActiveWorkspaceData().sessions.find(s => s.id === id);

  if (!session) {
    alert('Não foi possível localizar essa sessão.');
    return;
  }

  const confirmed = confirm(
    `Deseja excluir a sessão de ${session.subject}, registrada em ${session.date} (${fmt(session.seconds)})?`
  );

  if (!confirmed) return;

  getActiveWorkspaceData().sessions = getActiveWorkspaceData().sessions.filter(s => s.id !== id);
  save();
  renderAll();

  alert('Sessão excluída com sucesso!');
}); 
$('manualSessionsHistory').addEventListener('click', e => {
  const button = e.target.closest('[data-session-delete]');
  if (!button) return;

  const id = Number(button.dataset.sessionDelete);
  const session = getActiveWorkspaceData().sessions.find(s => s.id === id);

  if (
    !session ||
    !String(session.time || '').startsWith('Registro manual')
  ) {
    alert('Registro manual não encontrado.');
    return;
  }

  const confirmed = confirm(
    `Deseja excluir o registro manual de ${session.subject}, em ${session.date} (${fmt(session.seconds)})?`
  );

  if (!confirmed) return;

  getActiveWorkspaceData().sessions = getActiveWorkspaceData().sessions.filter(s => s.id !== id);
  save();
  renderAll();

  alert('Registro manual excluído com sucesso!');
});

$('rDate').value=today();
renderAll();
// Teste do deploy automático pelo GitHub
// Teste automático 2

/* ===== TEMA CLARO E ESCURO ===== */

(() => {
  const themeButton = document.getElementById('themeToggle');
  const themeIcon = document.getElementById('themeIcon');
  const themeLabel = document.getElementById('themeLabel');

  if (!themeButton) {
    console.warn('Botão de tema não encontrado no HTML.');
    return;
  }

  const THEME_KEY = 'operacaoKinhaTheme';

  function applyTheme(theme) {
    const isLight = theme === 'light';

    document.documentElement.dataset.theme = isLight
      ? 'light'
      : 'dark';
    themeIcon.textContent = isLight ? '\u{1F319}' : '\u2600\uFE0F';
    themeLabel.textContent = isLight ? 'Modo escuro' : 'Modo claro';

    themeButton.setAttribute(
      'aria-label',
      isLight ? 'Ativar modo escuro' : 'Ativar modo claro'
    );

    themeButton.setAttribute(
      'title',
      isLight ? 'Mudar para tema escuro' : 'Mudar para tema claro'
    );
  }

  let savedTheme = 'dark';

  try {
    const storedTheme = localStorage.getItem(THEME_KEY);

    if (storedTheme === 'light' || storedTheme === 'dark') {
      savedTheme = storedTheme;
    }
  } catch (error) {
    console.warn('Não foi possível ler a preferência de tema.', error);
  }

  applyTheme(savedTheme);

  themeButton.addEventListener('click', () => {
    const nextTheme =
      document.documentElement.dataset.theme === 'light'
        ? 'dark'
        : 'light';

    applyTheme(nextTheme);

    try {
      localStorage.setItem(THEME_KEY, nextTheme);
    } catch (error) {
      console.warn('Não foi possível salvar a preferência de tema.', error);
    }
  });
})();

/* ===== SELEÃƒâ€¡ÃƒÆ’O DOS MODOS DO CRONÃƒâ€METRO ===== */
(() => {
  const modeButtons = document.querySelectorAll('[data-timer-mode]');
  const settings = document.getElementById('pomodoroSettings');
  const focusInput = document.getElementById('focusMinutes');
  const breakInput = document.getElementById('breakMinutes');
  const status = document.getElementById('pomodoroStatus');

  if (!modeButtons.length || !settings) return;

  let selectedMode = 'free';
  timerMode = selectedMode;

  function updateMode(mode) {
    selectedMode = mode;
timerMode = mode;
pomodoroPhase = 'focus';
phaseElapsed = 0;
phaseStartedAt = null;
focusSeconds = 0;
pomodoroCycle = 0;
pomodoroRunning = false;
    modeButtons.forEach(button => {
      const active = button.dataset.timerMode === mode;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });

    settings.hidden = mode === 'free';

    if (mode === 'pomodoro') {
      focusInput.value = 25;
      breakInput.value = 5;
      status.textContent = 'Pomodoro: 25 minutos de foco e 5 minutos de pausa.';
    } else if (mode === 'custom') {
      status.textContent =
        `Personalizado: ${focusInput.value} minutos de foco e ${breakInput.value} minutos de pausa.`;
    }
  }

  modeButtons.forEach(button => {
  button.addEventListener('click', () => {
    if (startedAt || pomodoroRunning) {
      alert('Pause ou finalize a sessão antes de trocar o modo.');
      return;
    }

    if (elapsed > 0) {
      alert('Finalize a sessão atual antes de trocar o modo.');
      return;
    }

    updateMode(button.dataset.timerMode);
  });
});
  function updateCustomStatus() {
    if (selectedMode === 'custom') {
      status.textContent =
        `Personalizado: ${focusInput.value} minutos de foco e ${breakInput.value} minutos de pausa.`;
    }
  }

  focusInput.addEventListener('input', updateCustomStatus);
  breakInput.addEventListener('input', updateCustomStatus);

  window.applyTimerMode = updateMode;
  updateMode('free');
})();

/* ===== CONTROLES DA TELA DE FOCO ===== */
(() => {
  const overlay = $('focusOverlay');
  const expandBtn = $('expandTimerBtn');
  const closeBtn = $('closeFocusBtn');
  const focusStartBtn = $('focusStartBtn');
  const focusPauseBtn = $('focusPauseBtn');
  const focusFinishBtn = $('focusFinishBtn');

  if (!overlay || !expandBtn || !closeBtn) return;

  expandBtn.addEventListener('click', () => {
    document.body.appendChild(overlay);
    overlay.hidden = false;
    overlay.style.cssText += ';position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;height:100dvh!important;max-width:none!important;max-height:none!important;box-sizing:border-box!important;z-index:2147483647!important;background:linear-gradient(135deg,#0D1B2D,#14263B 55%,#0B1728)!important;display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;overflow-y:auto!important';
    document.body.style.overflow = 'hidden';
    updateTimer();
  });

  closeBtn.addEventListener('click', () => {
    overlay.hidden = true;
    overlay.removeAttribute('style');
    document.body.style.overflow = '';
  });

  if (focusStartBtn) focusStartBtn.addEventListener('click', start);
  if (focusPauseBtn) focusPauseBtn.addEventListener('click', pause);
  if (focusFinishBtn) focusFinishBtn.addEventListener('click', finish);

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !overlay.hidden) {
      overlay.hidden = true;
    overlay.removeAttribute('style');
      document.body.style.overflow = '';
    }
  });
})();
/* ===== MATÃ‰RIAS PERSONALIZADAS ===== */
(() => {
  const subjectSelect = $('subject');
  const questionSubjectSelect = $('qSubject');
  const reviewSubjectSelect = $('rSubject');
  const manualSubjectSelect = $('manualSubject');
  const flashcardSubjectSelect = $('flashcardSubject');
  const newSubjectInput = $('newSubject');
  const addSubjectBtn = $('addSubjectBtn');
  const subjectMessage = $('subjectMessage');

  if (!subjectSelect || !newSubjectInput || !addSubjectBtn) return;

  
function loadCustomSubjects() {
  const selects = [
    subjectSelect,
    questionSubjectSelect,
    reviewSubjectSelect,
    manualSubjectSelect,
    flashcardSubjectSelect
  ].filter(Boolean);

  selects.forEach(select => {
    [...select.options].forEach(option => {
      if (option.dataset.customSubject === 'true') {
        option.remove();
      }
    });
  });

  getActiveWorkspaceData().customSubjects.forEach(name => {
    selects.forEach(select => {
      const exists = [...select.options].some(
        option => option.value.toLowerCase() === name.toLowerCase()
      );

      if (!exists) {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name;
        option.dataset.customSubject = 'true';
        select.appendChild(option);
      }
    });
  });
}

window.refreshCustomSubjects = loadCustomSubjects;

  function addCustomSubject() {
    const name = newSubjectInput.value.trim();

    if (!name) {
      subjectMessage.textContent = 'Digite o nome da matéria.';
      return;
    }

    const exists = [...subjectSelect.options].some(
      option => option.value.toLowerCase() === name.toLowerCase()
    );

    if (exists) {
      subjectMessage.textContent = 'Essa matéria já está cadastrada.';
      return;
    }

    getActiveWorkspaceData().customSubjects.push(name);
    save();

    [subjectSelect, questionSubjectSelect, reviewSubjectSelect, manualSubjectSelect, flashcardSubjectSelect].forEach(select => {
  if (!select) return;

  const option = document.createElement('option');
  option.value = name;
  option.textContent = name;
  option.dataset.customSubject = 'true';
  select.appendChild(option);
});

subjectSelect.value = name;
questionSubjectSelect.value = name;
if (reviewSubjectSelect) reviewSubjectSelect.value = name;

    newSubjectInput.value = '';
    subjectMessage.textContent = 'Matéria adicionada com sucesso!';
  }

  addSubjectBtn.addEventListener('click', addCustomSubject);

  newSubjectInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addCustomSubject();
    }
  });

  loadCustomSubjects();
})();

/* ===== OPERACAO KINHA - MENSAGEM DIARIA AS 6H ===== */
(() => {
  const banner = document.getElementById('dailyMotivation');
  const title = document.getElementById('dailyMotivationTitle');
  const message = document.getElementById('dailyMotivationText');
  const count = document.getElementById('dailyMotivationCount');

  if (!banner || !title || !message) return;

  const phrases = [
    ['A disciplina de hoje constr\u00f3i a aprova\u00e7\u00e3o de amanh\u00e3.', 'Um passo de cada vez. Continue firme na sua prepara\u00e7\u00e3o para o seu objetivo.'],
    ['Confie no Senhor de todo o seu cora\u00e7\u00e3o.', 'Prov\u00e9rbios 3:5-6 - Entregue seus planos a Deus e fa\u00e7a sua parte com sabedoria.'],
    ['Deus \u00e9 o nosso ref\u00fagio e a nossa for\u00e7a.', 'Salmos 46:1 - Nos dias dif\u00edceis, respire, ore e encontre for\u00e7as para continuar.'],
    ['Quem espera no Senhor renova as suas for\u00e7as.', 'Isa\u00edas 40:31 - Respeite seu ritmo e n\u00e3o desista da caminhada.'],
    ['Seja forte e corajoso na sua caminhada.', 'Inspirado em Josu\u00e9 1:9 - Enfrente cada etapa com f\u00e9, preparo e coragem.'],
    ['Entregue o seu caminho ao Senhor.', 'Salmos 37:5 - Confie em Deus e continue fazendo o que est\u00e1 ao seu alcance.'],
    ['A resposta branda desvia o furor.', 'Prov\u00e9rbios 15:1 - A sabedoria tamb\u00e9m se revela no dom\u00ednio das pr\u00f3prias atitudes.'],
    ['N\u00e3o tenha medo: Deus est\u00e1 com voc\u00ea.', 'Inspirado em Isa\u00edas 41:10 - Voc\u00ea n\u00e3o precisa enfrentar cada desafio sem esperan\u00e7a.'],
    ['Melhor \u00e9 o fim das coisas do que o princ\u00edpio delas.', 'Eclesiastes 7:8 - Persevere at\u00e9 concluir aquilo que come\u00e7ou.'],
    ['Seja forte e corajoso, voc\u00ea que espera no Senhor.', 'Salmos 31:24 - Que a f\u00e9 renove sua disposi\u00e7\u00e3o para seguir em frente.'],
    ['O cora\u00e7\u00e3o tranquilo \u00e9 vida para o corpo.', 'Prov\u00e9rbios 14:30 - Cuide da mente, mantenha a const\u00e2ncia e estude com aten\u00e7\u00e3o.'],
    ['Tudo tem o seu tempo determinado.', 'Eclesiastes 3:1 - Continue plantando hoje, mesmo que o resultado ainda n\u00e3o tenha chegado.'],
    ['Quando sentir medo, escolha confiar.', 'Inspirado em Salmos 56:3 - A inseguran\u00e7a n\u00e3o precisa decidir seu pr\u00f3ximo passo.'],
    ['A sabedoria vale mais do que muitas riquezas.', 'Inspirado em Prov\u00e9rbios 16:16 - Cada conte\u00fado aprendido fortalece sua prepara\u00e7\u00e3o.'],
    ['N\u00e3o se canse de fazer o bem.', 'G\u00e1latas 6:9 - O esfor\u00e7o constante importa, mesmo quando ningu\u00e9m v\u00ea.'],
    ['O Senhor firma os passos de quem nele se agrada.', 'Salmos 37:23 - Fa\u00e7a sua parte com responsabilidade e mantenha a esperan\u00e7a.'],
    ['A resposta certa vem de um cora\u00e7\u00e3o preparado.', 'Inspirado em Prov\u00e9rbios 16:1 - Estude, pratique quest\u00f5es e aprenda com seus erros.'],
    ['A f\u00e9 tamb\u00e9m caminha junto com a a\u00e7\u00e3o.', 'Inspirado em Tiago 2:17 - Ore pelos seus objetivos e trabalhe por eles diariamente.'],
    ['Melhor \u00e9 o paciente do que o orgulhoso.', 'Eclesiastes 7:8 - N\u00e3o tenha pressa para aprender. Construa uma base s\u00f3lida.'],
    ['O Senhor \u00e9 bom, uma fortaleza no dia da ang\u00fastia.', 'Naum 1:7 - Nos momentos dif\u00edceis, encontre descanso na f\u00e9 e retome sua caminhada.'],
    ['A perseveran\u00e7a transforma esfor\u00e7o em experi\u00eancia.', 'Cada revis\u00e3o e cada quest\u00e3o ajudam voc\u00ea a chegar mais preparado ao dia da prova.'],
    ['Voc\u00ea n\u00e3o precisa vencer tudo hoje. S\u00f3 precisa continuar.', 'Divida o edital em etapas, mantenha a disciplina e avance no seu ritmo.'],
    ['O seu futuro tamb\u00e9m \u00e9 constru\u00eddo nos dias comuns.', 'Fa\u00e7a o poss\u00edvel hoje. A const\u00e2ncia vale mais do que esperar pelo dia perfeito.'],
    ['Ore, planeje e fa\u00e7a a sua parte.', 'Confian\u00e7a em Deus e dedica\u00e7\u00e3o caminham juntas na constru\u00e7\u00e3o dos seus objetivos.'],
    ['N\u00e3o deixe um dia dif\u00edcil definir sua jornada.', 'Descanse quando precisar, reorganize o plano e recomece com serenidade.'],
    ['A prepara\u00e7\u00e3o de hoje \u00e9 a confian\u00e7a de amanh\u00e3.', 'Revise o que aprendeu, resolva quest\u00f5es e celebre cada pequena evolu\u00e7\u00e3o.'],
    ['A sabedoria come\u00e7a com a disposi\u00e7\u00e3o de aprender.', 'Prov\u00e9rbios 1:7 - Mantenha a humildade para reconhecer erros e evoluir.'],
    ['H\u00e1 for\u00e7a em continuar mesmo sem aplausos.', 'Sua dedica\u00e7\u00e3o silenciosa tamb\u00e9m conta. Fa\u00e7a hoje o que aproxima voc\u00ea da sua meta.'],
    ['Confie, persevere e n\u00e3o abandone seus princ\u00edpios.', 'Salmos 125:1 - Que a f\u00e9 seja sua fonte de firmeza durante a caminhada.'],
    ['Um dia de cada vez, com f\u00e9 e disciplina.', 'Sua miss\u00e3o hoje \u00e9 dar o pr\u00f3ximo passo. N\u00e3o precisa resolver o caminho inteiro de uma vez.']
  ];

  function getStudyDay() {
    const now = new Date();
    now.setHours(now.getHours() - 6);
    return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
  }

  function showDailyPhrase() {
    const day = getStudyDay();
    const index = ((day % phrases.length) + phrases.length) % phrases.length;
    const phrase = phrases[index];
    const content = banner.querySelector('.daily-motivation-content');

    if (content) content.classList.add('phrase-changing');

    window.setTimeout(() => {
      title.textContent = phrase[0];
      message.textContent = phrase[1];
      if (count) count.textContent = '';
      if (content) content.classList.remove('phrase-changing');
    }, 220);
  }

  function scheduleNextMorning() {
    const now = new Date();
    const next = new Date(now);
    next.setHours(6, 0, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);

    window.setTimeout(() => {
      showDailyPhrase();
      scheduleNextMorning();
    }, next.getTime() - now.getTime());
  }

  showDailyPhrase();
  scheduleNextMorning();
})();


// Rotacao das dicas estrategicas de questoes
(() => {
  const tips = [
    "Priorize a revis\u00e3o das quest\u00f5es que errou. Entender o motivo do erro ajuda a consolidar o conte\u00fado.",
    "Resolva quest\u00f5es da banca do seu concurso para se familiarizar com o estilo das cobran\u00e7as.",
    "Ao errar uma quest\u00e3o, anote o assunto e volte \u00e0 teoria para corrigir a lacuna.",
    "Estude com foco: qualidade da revis\u00e3o vale mais do que responder quest\u00f5es sem analisar os erros.",
    "Alterne teoria, quest\u00f5es e revis\u00e3o para identificar o que j\u00e1 domina e o que precisa refor\u00e7ar.",
    "Revise os assuntos em que seu percentual de acertos est\u00e1 mais baixo antes de avan\u00e7ar.",
    "Em quest\u00f5es de certo ou errado, leia cada afirma\u00e7\u00e3o com aten\u00e7\u00e3o e procure o detalhe que pode torn\u00e1-la incorreta."
  ];
  const el = document.getElementById("questionTipText");
  if (!el) return;
  const day = Math.floor(Date.now() / 86400000);
  el.textContent = tips[day % tips.length];
})();
window.addEventListener('pagehide', persistTimerState);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    persistTimerState();
  }
});
