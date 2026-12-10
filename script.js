const AUTH_DOMAIN = '@jhs.edu.iwate-u.ac.jp';
const AUTH_EMAIL_KEY = 'science_club_auth_email';
const AUTH_PASS_KEY = 'science_club_auth_pass';

function getAuthSession() {
  const email = (localStorage.getItem(AUTH_EMAIL_KEY) || '').trim();
  const password = localStorage.getItem(AUTH_PASS_KEY) || '';
  if (!email || !password) return null;
  return { email, password };
}

function setAuthSession(email, password) {
  localStorage.setItem(AUTH_EMAIL_KEY, email);
  localStorage.setItem(AUTH_PASS_KEY, password);
}

function clearAuthSession() {
  localStorage.removeItem(AUTH_EMAIL_KEY);
  localStorage.removeItem(AUTH_PASS_KEY);
}

const VAPID_PUBLIC_KEY = 'BI1i052G5oa0vkOIyKBk0OMuTiaF7DSascM_n6IHFcp8L5lsijU8LvvuRE1OkfzI6KRrpIB6YtPKjSPI48WilzQ';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function registerPushSubscription(askPermission = true) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    if (askPermission) {
      alert('このブラウザはプッシュ通知に対応していません。\niPadの場合はSafariの「共有」→「ホーム画面に追加」から開いてください。');
    }
    return false;
  }

  if (!VAPID_PUBLIC_KEY || VAPID_PUBLIC_KEY === 'YOUR_VAPID_PUBLIC_KEY') {
    if (askPermission) {
      alert('script.js に VAPID_PUBLIC_KEY を設定してください。');
    }
    return false;
  }

  try {
    if (askPermission) {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        alert('通知が許可されませんでした。端末の設定から通知をオンにしてください。');
        return false;
      }
    } else if (Notification.permission !== 'granted') {
      return false;
    }

    await navigator.serviceWorker.register('./sw.js');
    const registration = await navigator.serviceWorker.ready;

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
      });
    }

    const subJson = subscription.toJSON();
    const userName = (localStorage.getItem('science_club_chat_name') || '').trim();

    await fetchGasApi({
      method: 'POST',
      body: {
        action: 'saveSubscription',
        endpoint: subJson.endpoint,
        p256dh: subJson.keys.p256dh,
        auth: subJson.keys.auth,
        user_name: userName
      }
    });

    const btn = document.getElementById('enablePushBtn');
    if (btn) {
      btn.textContent = '🔔 通知設定済み';
      btn.style.backgroundColor = '#28a745';
    }
    return true;
  } catch (err) {
    console.warn('Push登録エラー:', err);
    if (askPermission) {
      alert('通知の登録に失敗しました:\n' + err.message);
    }
    return false;
  }
}

const loadingOverlay = document.getElementById('loadingOverlay');
const loadingText = document.getElementById('loadingText');
const CACHE_KEY = 'science_club_events_cache_v3'; 
const CHAT_CACHE_KEY = 'science_club_chat_cache_v1';

localStorage.removeItem('science_club_events_cache');

function showLoading(msg = '処理中…') {
  if (loadingText) loadingText.textContent = msg;
  if (loadingOverlay) loadingOverlay.style.display = 'flex';
}

function hideLoading() {
  if (loadingOverlay) loadingOverlay.style.display = 'none';
}

const GAS_WEB_APP_URL = "https://script.google.com/macros/s/AKfycbwmvwOkfs9GroAvvfT3Zbb8bFrQgHfXpJhz5scJ-8CDR0XNCemSEeQtVhrF2wZcVhRHIQ/exec";

async function fetchGasApi(options = {}, maxRetries = 2) {
  let attempt = 0;
  
  while (attempt < maxRetries) {
    try {
      attempt++;
      const url = options.url || GAS_WEB_APP_URL;
      const method = options.method || 'GET';
      
      let fetchOptions = {
        method: method,
        redirect: 'follow'
      };

      if (method === 'POST') {
        fetchOptions.body = JSON.stringify(options.body || {});
        fetchOptions.headers = { 'Content-Type': 'text/plain;charset=utf-8' };
      }

      const response = await fetch(url, fetchOptions);
      if (!response.ok) throw new Error(`HTTP Error: ${response.status}`);
      
      const json = await response.json();
      
      if (json && json.error) {
        alert("エラーが発生しました:\n" + json.error);
        throw new Error(json.error);
      }

      return json;

    } catch (err) {
      console.warn(`通信試行 (${attempt}/${maxRetries}):`, err.message);

      if (attempt < maxRetries) {
        await new Promise(res => setTimeout(res, 1000));
      } else {
        hideLoading();
        throw err;
      }
    }
  }
}

function formatEvents(data) {
  if (!Array.isArray(data)) return [];
  return data.map(event => {
    let isAllDay = true;
    if (event.all_day !== undefined) {
      isAllDay = event.all_day;
    } else if (event.allDay !== undefined) {
      isAllDay = event.allDay;
    } else {
      isAllDay = !event.start || !event.start.includes('T');
    }

    let safeEnd = event.end || null;
    if (!isAllDay && event.start && safeEnd) {
      const startMs = new Date(event.start).getTime();
      const endMs = new Date(safeEnd).getTime();
      if (!isNaN(startMs) && !isNaN(endMs) && endMs < startMs) {
        const startDatePart = String(event.start).substring(0, 10);
        const endTimePart = String(safeEnd).includes('T') ? String(safeEnd).split('T')[1] : '23:59:00+09:00';
        safeEnd = `${startDatePart}T${endTimePart}`;
      }
    }

    return {
      id: event.id,
      title: event.title,
      start: event.start,
      end: safeEnd,
      allDay: isAllDay,
      extendedProps: {
        rawEnd: event.end || null
      }
    };
  });
}

// 📌 README.md の読み込み
async function loadReadmeVersion() {
  const versionContentEl = document.getElementById('versionContent');
  if (!versionContentEl) return;
  try {
    const readmePath = ['.', 'README.md'].join('/');
    const res = await fetch(`${readmePath}?v=${Date.now()}`);
    if (!res.ok) throw new Error("README.mdが見つかりませんでした");
    
    const markdownText = await res.text();
    const startTag = '<!-- AUTO-UPDATE:START -->';
    const endTag = '<!-- AUTO-UPDATE:END -->';
    
    const startIndex = markdownText.indexOf(startTag);
    const endIndex = markdownText.indexOf(endTag);
    
    if (startIndex !== -1 && endIndex !== -1 && endIndex > startIndex) {
      const rawContent = markdownText.substring(startIndex + startTag.length, endIndex).trim();
      const lines = rawContent.split('\n').map(line => line.trim()).filter(line => line.startsWith('-'));
      
      if (lines.length > 0) {
        let htmlList = '<ul>';
        lines.forEach(line => {
          const itemText = line.replace(/^-/, '').trim();
          htmlList += `<li>${itemText}</li>`;
        });
        htmlList += '</ul>';
        versionContentEl.innerHTML = htmlList;
      } else {
        versionContentEl.textContent = rawContent;
      }
    } else {
      versionContentEl.textContent = "更新履歴が見つかりませんでした。";
    }
  } catch (e) {
    console.warn("バージョン情報の読み込みに失敗:", e);
    versionContentEl.textContent = "バージョン情報の取得に失敗しました。";
  }
}

// ℹ️ info.md の読み込み＆ --- 区切りセクション分け描画
async function loadInfoContent() {
  const infoContainer = document.getElementById('infoContentContainer');
  if (!infoContainer) return;
  try {
    const res = await fetch(`./info.md?v=${Date.now()}`);
    if (!res.ok) throw new Error("info.mdが見つかりませんでした");
    const text = await res.text();
    
    const sections = text.split(/---+/);
    let html = '';
    
    sections.forEach(sec => {
      const trimmed = sec.trim();
      if (!trimmed) return;
      
      html += '<div class="info-section">';
      const lines = trimmed.split('\n');
      lines.forEach(line => {
        const l = line.trim();
        if (l.startsWith('# ')) {
          html += `<h3 style="margin-top:0; color:#007bff;">${l.replace('# ', '')}</h3>`;
        } else if (l.startsWith('## ')) {
          html += `<h4 style="margin-top:10px; color:#333;">${l.replace('## ', '')}</h4>`;
        } else if (l.startsWith('- ')) {
          html += `<ul style="margin: 5px 0; padding-left: 20px;"><li>${l.replace('- ', '')}</li></ul>`;
        } else if (l !== '') {
          html += `<p style="margin: 5px 0;">${l}</p>`;
        }
      });
      html += '</div>';
    });
    
    infoContainer.innerHTML = html || '<div style="color:#666;">お知らせはありません。</div>';
  } catch (err) {
    console.warn("info.md読み込みエラー:", err);
    infoContainer.innerHTML = '<div style="color:#666;">お知らせ情報を読み込めませんでした。</div>';
  }
}

// 🚨 importance.txt の読み込み＆重要なお知らせ表示処理
async function loadImportance() {
  const importanceCard = document.getElementById('importanceCard');
  if (!importanceCard) return;

  try {
    const res = await fetch(`./importance.txt?v=${Date.now()}`);
    if (!res.ok) {
      importanceCard.style.display = 'none';
      return;
    }

    const text = await res.text();
    const trimmedText = text.trim();

    if (!trimmedText) {
      importanceCard.style.display = 'none';
      return;
    }

    let message = trimmedText;
    let isRed = false;

    if (message.startsWith('!')) {
      isRed = true;
      message = message.substring(1).trim();
    }

    if (!message) {
      importanceCard.style.display = 'none';
      return;
    }

    const safeMessage = escapeHtml(message);

    importanceCard.className = 'importance-card ' + (isRed ? 'importance-red' : 'importance-yellow');
    importanceCard.innerHTML = `
      <span>⚠️</span>
      <div class="importance-scroll-wrapper">
        <div class="importance-scroll-content">
          <span class="importance-text-block">${safeMessage}</span>
        </div>
      </div>
    `;
    importanceCard.style.display = 'flex';

    requestAnimationFrame(() => {
      const wrapper = importanceCard.querySelector('.importance-scroll-wrapper');
      const content = importanceCard.querySelector('.importance-scroll-content');
      const firstBlock = importanceCard.querySelector('.importance-text-block');

      if (wrapper && content && firstBlock) {
        if (firstBlock.offsetWidth > wrapper.clientWidth + 1) {
          firstBlock.innerHTML = safeMessage + '　　';

          let span2 = document.createElement('span');
          span2.className = 'importance-text-block';
          span2.innerHTML = safeMessage + '　　';
          content.appendChild(span2);

          importanceCard.classList.add('has-overflow');
        } else {
          importanceCard.classList.remove('has-overflow');
        }
      }
    });

  } catch (err) {
    console.warn("importance.txt読み込みエラー:", err);
    importanceCard.style.display = 'none';
  }
}

function escapeHtml(str) {
  return str.replace(/[&<>'"]/g, 
    tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
  );
}

function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ☀️ 天気予報API連携処理
let jmaForecastCache = null;

async function loadWeatherData() {
  const forecastContainer = document.getElementById('weatherForecastContainer');
  const citySelect = document.getElementById('weatherCitySelect');
  if (!forecastContainer || !citySelect) return;

  try {
    if (!jmaForecastCache) {
      const res = await fetch('https://www.jma.go.jp/bosai/forecast/data/forecast/030000.json');
      if (!res.ok) throw new Error("天気予報の取得に失敗しました");
      jmaForecastCache = await res.json();
    }

    renderWeatherForecast(citySelect.value);

  } catch (err) {
    console.warn("天気予報取得失敗:", err);
    forecastContainer.innerHTML = '<div style="color: #dc3545;">天気予報データの取得に失敗しました。</div>';
  }
}

function renderWeatherForecast(selectedCityCode) {
  const forecastContainer = document.getElementById('weatherForecastContainer');
  if (!forecastContainer || !jmaForecastCache || !jmaForecastCache[0]) return;

  try {
    const timeSeries = jmaForecastCache[0].timeSeries;
    const weatherTimeSeries = timeSeries[0]; 
    const timeDefines = weatherTimeSeries.timeDefines;
    const areas = weatherTimeSeries.areas;

    let targetArea = areas.find(a => a.area.code === selectedCityCode) || areas[0];

    let html = '';
    for (let i = 0; i < timeDefines.length; i++) {
      const dateObj = new Date(timeDefines[i]);
      const dateStr = `${dateObj.getMonth() + 1}月${dateObj.getDate()}日`;
      const rawWeather = targetArea.weathers[i] || '情報なし';
      
      const formattedWeather = rawWeather.replace(/([雨晴曇雷])\s*([所由時])/g, '$1　$2').replace(/\s+/g, '　');

      html += `
        <div class="forecast-item">
          <div class="forecast-date">${dateStr}</div>
          <div class="forecast-text">${formattedWeather}</div>
        </div>
      `;
    }
    forecastContainer.innerHTML = html;
  } catch (e) {
    console.warn("天気予報レンダリングエラー:", e);
    forecastContainer.innerHTML = '<div style="color: #666;">予報データの解析に失敗しました。</div>';
  }
}

function formatTimeString(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '';
  const hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  return `${hours}:${minutes}`;
}

document.addEventListener('DOMContentLoaded', function() {
  loadReadmeVersion();
  loadInfoContent();
  loadImportance();

  const enablePushBtn = document.getElementById('enablePushBtn');
  if (enablePushBtn) {
    enablePushBtn.addEventListener('click', async () => {
      const ok = await registerPushSubscription(true);
      if (ok) {
        const currentName = (localStorage.getItem('science_club_chat_name') || '').trim();
        if (currentName) {
          alert('プッシュ通知を有効にしました！');
        } else {
          alert('プッシュ通知を有効にしました！\nチャット画面で自分の名前を入力して送信すると、自分宛てのメンション通知も届きます。');
        }
      }
    });
  }
  if ('Notification' in window && Notification.permission === 'granted') {
    registerPushSubscription(false);
  }

  // --- 🔐 認証UI・タブ状態更新 ---
  const authNavTab = document.getElementById('authNavTab');
  const authNavIcon = document.getElementById('authNavIcon');
  const authNavLabel = document.getElementById('authNavLabel');
  const authEmailLocal = document.getElementById('authEmailLocal');
  const authPassword = document.getElementById('authPassword');
  const modeLoginBtn = document.getElementById('modeLoginBtn');
  const modeRegisterBtn = document.getElementById('modeRegisterBtn');
  const authSubmitBtn = document.getElementById('authSubmitBtn');
  const authStatusMessage = document.getElementById('authStatusMessage');
  const authPaneTitle = document.getElementById('authPaneTitle');
  const authPaneHeadingText = document.getElementById('authPaneHeadingText');
  const paneAccent = document.getElementById('paneAccent');
  const emailFieldGroup = document.getElementById('emailFieldGroup');
  const modeToggleGroup = document.getElementById('modeToggleGroup');
  let authMode = 'login';
  let isDirectMode = false;
  let accentArmed = false;

  const ICON_LOGIN_SVG = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5"/>
      <polyline points="14 7 9 12 14 17"/>
      <line x1="9" y1="12" x2="21" y2="12"/>
    </svg>`;
  const ICON_LOGOUT_SVG = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5"/>
      <polyline points="16 7 21 12 16 17"/>
      <line x1="9" y1="12" x2="21" y2="12"/>
    </svg>`;

  function updateAuthNavUI() {
    const session = getAuthSession();
    if (!authNavTab || !authNavIcon || !authNavLabel) return;
    if (session) {
      authNavIcon.innerHTML = ICON_LOGOUT_SVG;
      authNavLabel.textContent = 'ログアウト';
      authNavTab.title = `ログアウト (${session.email})`;
    } else {
      authNavIcon.innerHTML = ICON_LOGIN_SVG;
      authNavLabel.textContent = 'ログイン';
      authNavTab.title = 'ログイン';
    }
  }

  function setDirectMode(enabled) {
    isDirectMode = enabled;
    if (emailFieldGroup) emailFieldGroup.style.display = enabled ? 'none' : '';
    if (modeToggleGroup) modeToggleGroup.style.display = enabled ? 'none' : '';
    if (authSubmitBtn) {
      authSubmitBtn.textContent = enabled ? 'ログインする' : (authMode === 'login' ? 'ログインする' : '新規登録する');
    }
    if (authPaneHeadingText) {
      authPaneHeadingText.textContent = enabled ? 'ログイン' : (authMode === 'login' ? 'ログイン' : '新規登録');
    }
    if (authStatusMessage) {
      authStatusMessage.textContent = '';
      authStatusMessage.className = 'auth-status-message';
    }
  }

  function setAuthMode(mode) {
    authMode = mode;
    accentArmed = false;
    setDirectMode(false);
    if (modeLoginBtn) modeLoginBtn.classList.toggle('active', mode === 'login');
    if (modeRegisterBtn) modeRegisterBtn.classList.toggle('active', mode === 'register');
    if (authSubmitBtn) authSubmitBtn.textContent = mode === 'login' ? 'ログインする' : '新規登録する';
    if (paneAccent) paneAccent.textContent = mode === 'login' ? '🔐' : '📝';
    if (authPaneHeadingText) authPaneHeadingText.textContent = mode === 'login' ? 'ログイン' : '新規登録';
    if (authStatusMessage) {
      authStatusMessage.textContent = '';
      authStatusMessage.className = 'auth-status-message';
    }
  }

  if (paneAccent) {
    paneAccent.addEventListener('click', () => {
      if (isDirectMode) {
        setDirectMode(false);
        accentArmed = false;
      } else if (authMode === 'login') {
        accentArmed = true;
      }
    });
  }

  if (modeLoginBtn) modeLoginBtn.addEventListener('click', () => setAuthMode('login'));
  if (modeRegisterBtn) modeRegisterBtn.addEventListener('click', () => setAuthMode('register'));

  // --- 🧭 タブ切り替えロジック ---
  const navTabs = document.querySelectorAll('.nav-tab');
  const tabPanes = document.querySelectorAll('.tab-pane');

  function activateTab(targetId) {
    accentArmed = false;
    document.querySelectorAll('.nav-tab').forEach(t => {
      t.classList.toggle('active', t.getAttribute('data-target') === targetId);
    });
    document.querySelectorAll('.tab-pane').forEach(pane => {
      pane.classList.toggle('active', pane.id === targetId);
    });
    if (targetId === 'weather-pane') {
      loadWeatherData();
    }
    if (targetId === 'absent-pane') {
      loadAbsentList();
    }
    if (targetId === 'admin-pane' && typeof loadAdminDashboard === 'function') {
      loadAdminDashboard();
    }
    if (targetId === 'home-pane' && window.calendar) {
      setTimeout(() => window.calendar.updateSize(), 50);
    }
  }

  navTabs.forEach(tab => {
    tab.addEventListener('click', (e) => {
      if (tab.id === 'authNavTab' && getAuthSession()) {
        if (confirm('ログアウトしますか？')) {
          clearAuthSession();
          updateAuthNavUI();
          if (typeof syncAdminTab === 'function') {
            syncAdminTab();
          }
          if (typeof updateChatPermissionUI === 'function') {
            updateChatPermissionUI();
          }
          const loginPane = document.getElementById('login-pane');
          if (loginPane && loginPane.classList.contains('active')) {
            activateTab('home-pane');
          }
        }
        return;
      }

      const targetId = tab.getAttribute('data-target');
      activateTab(targetId);
    });
  });

  if (authSubmitBtn) {
    authSubmitBtn.addEventListener('click', async () => {
      if (!isDirectMode && accentArmed && authMode === 'login') {
        const localPartCheck = authEmailLocal ? authEmailLocal.value.trim() : '';
        if (!localPartCheck) {
          accentArmed = false;
          setDirectMode(true);
          return;
        }
        accentArmed = false;
      }

      const password = authPassword ? authPassword.value : '';

      if (isDirectMode) {
        if (!password) {
          if (authStatusMessage) {
            authStatusMessage.textContent = 'パスワードを入力してください。';
            authStatusMessage.className = 'auth-status-message is-error';
          }
          return;
        }

        showLoading('ログイン中…');
        try {
          const res = await fetchGasApi({
            method: 'POST',
            body: {
              action: 'altAuth',
              password: password
            }
          });

          if (res && res.success && res.user) {
            setAuthSession(res.user, password);
            updateAuthNavUI();
            if (typeof syncAdminTab === 'function') {
              syncAdminTab();
            }
            if (authPassword) authPassword.value = '';
            setDirectMode(false);
            if (typeof updateChatPermissionUI === 'function') {
              await updateChatPermissionUI();
            }
            activateTab('home-pane');
          }
        } catch (err) {
          if (authStatusMessage) {
            authStatusMessage.textContent = err.message || '処理に失敗しました。';
            authStatusMessage.className = 'auth-status-message is-error';
          }
        } finally {
          hideLoading();
        }
        return;
      }

      const localPart = authEmailLocal ? authEmailLocal.value.trim().toLowerCase() : '';

      if (!localPart || !password) {
        if (authStatusMessage) {
          authStatusMessage.textContent = 'メールアドレスとパスワードを入力してください。';
          authStatusMessage.className = 'auth-status-message is-error';
        }
        return;
      }
      if (localPart.includes('@')) {
        if (authStatusMessage) {
          authStatusMessage.textContent = '@より前の部分のみ入力してください。';
          authStatusMessage.className = 'auth-status-message is-error';
        }
        return;
      }

      const fullEmail = `${localPart}${AUTH_DOMAIN}`;
      showLoading(authMode === 'login' ? 'ログイン中…' : '登録中…');
      try {
        const res = await fetchGasApi({
          method: 'POST',
          body: {
            action: authMode === 'login' ? 'login' : 'register',
            email: fullEmail,
            password: password
          }
        });

        if (res && res.success) {
          setAuthSession(fullEmail, password);
          updateAuthNavUI();
          if (authPassword) authPassword.value = '';
          if (typeof updateChatPermissionUI === 'function') {
            await updateChatPermissionUI();
          }
          const banNote = res.is_banned === 'n'
            ? ''
            : '（現在チャット投稿は制限中: is_banned=y）';
          if (authStatusMessage) {
            authStatusMessage.textContent = `${authMode === 'login' ? 'ログイン' : '新規登録'}しました！${banNote}`;
            authStatusMessage.className = 'auth-status-message is-success';
          }
          activateTab('home-pane');
        }
      } catch (err) {
        if (authStatusMessage) {
          authStatusMessage.textContent = err.message || '処理に失敗しました。';
          authStatusMessage.className = 'auth-status-message is-error';
        }
      } finally {
        hideLoading();
      }
    });
  }

  updateAuthNavUI();

  const weatherCitySelect = document.getElementById('weatherCitySelect');
  if (weatherCitySelect) {
    weatherCitySelect.addEventListener('change', (e) => {
      renderWeatherForecast(e.target.value);
    });
  }


  // --- 🙅‍♀️ 欠席確認機能のロジック ---
  const absentClockDisplay = document.getElementById('absentClockDisplay');
  const absentTableBody = document.getElementById('absentTableBody');
  const absentNameInput = document.getElementById('absentNameInput');
  const absentPresentBtn = document.getElementById('absentPresentBtn');
  const absentAbsentBtn = document.getElementById('absentAbsentBtn');
  const absentReasonInput = document.getElementById('absentReasonInput');
  const absentSubmitBtn = document.getElementById('absentSubmitBtn');
  const refreshAbsentBtn = document.getElementById('refreshAbsentBtn');
  const absentNavTab = document.getElementById('absentNavTab');
  const absentContextMenu = document.getElementById('absentContextMenu');
  const quickPresentBtn = document.getElementById('quickPresentBtn');
  const quickAbsentBtn = document.getElementById('quickAbsentBtn');

  let selectedAbsentStatus = '出席';

  function toFullWidthChars(str) {
    return String(str).replace(/[0-9:]/g, (ch) => {
      if (ch === ':') return '：';
      return String.fromCharCode(ch.charCodeAt(0) + 0xFEE0);
    });
  }

  function updateAbsentClock() {
    if (!absentClockDisplay) return;
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    absentClockDisplay.textContent = toFullWidthChars(`${hh}:${mm}:${ss}`);
  }

  updateAbsentClock();
  setInterval(updateAbsentClock, 1000);

  if (absentNameInput) {
    const savedChatName = localStorage.getItem('science_club_chat_name');
    if (savedChatName && !absentNameInput.value) {
      absentNameInput.value = savedChatName;
    }
  }

  function setAbsentStatus(status) {
    selectedAbsentStatus = status;
    if (absentPresentBtn) absentPresentBtn.classList.toggle('active', status === '出席');
    if (absentAbsentBtn) absentAbsentBtn.classList.toggle('active', status === '欠席');
  }

  if (absentPresentBtn) absentPresentBtn.addEventListener('click', () => setAbsentStatus('出席'));
  if (absentAbsentBtn) absentAbsentBtn.addEventListener('click', () => setAbsentStatus('欠席'));

  async function loadAbsentList() {
    if (!absentTableBody) return;
    try {
      const data = await fetchGasApi({ url: `${GAS_WEB_APP_URL}?action=getAbsent` });
      if (!Array.isArray(data) || data.length === 0) {
        absentTableBody.innerHTML = '<tr><td colspan="3" style="text-align:center; color:#666;">登録された出欠情報はありません</td></tr>';
        return;
      }

      absentTableBody.innerHTML = '';
      data.forEach(row => {
        const tr = document.createElement('tr');

        const tdName = document.createElement('td');
        tdName.textContent = row.name || '名無し';

        const tdStatus = document.createElement('td');
        const badge = document.createElement('span');
        const statusText = row.status || '欠席';
        badge.className = 'absent-badge ' + (statusText === '出席' ? 'is-present' : 'is-absent');
        badge.textContent = statusText;
        tdStatus.appendChild(badge);

        const tdReason = document.createElement('td');
        tdReason.textContent = row.reason || '';

        tr.appendChild(tdName);
        tr.appendChild(tdStatus);
        tr.appendChild(tdReason);
        absentTableBody.appendChild(tr);
      });
    } catch (err) {
      console.warn('欠席一覧取得エラー:', err);
      absentTableBody.innerHTML = '<tr><td colspan="3" style="text-align:center; color:#dc3545;">読み込みに失敗しました</td></tr>';
    }
  }

  async function submitAbsentRecord(name, status, reason) {
    const cleanName = (name || '').trim();
    if (!cleanName) {
      alert('名前を入力してください');
      if (absentNameInput) absentNameInput.focus();
      return false;
    }

    localStorage.setItem('science_club_chat_name', cleanName);
    if (chatNameInput && !chatNameInput.value) {
      chatNameInput.value = cleanName;
    }

    showLoading('送信中…');
    try {
      await fetchGasApi({
        method: 'POST',
        body: {
          action: 'insertAbsent',
          name: cleanName,
          status: status,
          reason: (reason || '').trim()
        }
      });

      if (absentReasonInput) absentReasonInput.value = '';
      await loadAbsentList();
      return true;
    } catch (err) {
      alert('出欠の送信に失敗しました');
      return false;
    } finally {
      hideLoading();
    }
  }

  if (absentSubmitBtn) {
    absentSubmitBtn.addEventListener('click', () => {
      const nameVal = absentNameInput ? absentNameInput.value : '';
      const reasonVal = absentReasonInput ? absentReasonInput.value : '';
      submitAbsentRecord(nameVal, selectedAbsentStatus, reasonVal);
    });
  }

  if (refreshAbsentBtn) {
    refreshAbsentBtn.addEventListener('click', loadAbsentList);
  }

  // 右クリッククイックメニュー制御
  function hideAbsentContextMenu() {
    if (absentContextMenu) absentContextMenu.style.display = 'none';
  }

  if (absentNavTab && absentContextMenu) {
    absentNavTab.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const rect = absentNavTab.getBoundingClientRect();
      absentContextMenu.style.left = `${rect.right + 6}px`;
      absentContextMenu.style.top = `${rect.top}px`;
      absentContextMenu.style.display = 'flex';
    });
  }

  document.addEventListener('click', (e) => {
    if (absentContextMenu && !absentContextMenu.contains(e.target)) {
      hideAbsentContextMenu();
    }
  });

  if (quickPresentBtn) {
    quickPresentBtn.addEventListener('click', async () => {
      hideAbsentContextMenu();
      setAbsentStatus('出席');
      activateTab('absent-pane');
      const currentName = (absentNameInput && absentNameInput.value.trim()) || (localStorage.getItem('science_club_chat_name') || '').trim();
      if (currentName) {
        if (absentNameInput) absentNameInput.value = currentName;
        await submitAbsentRecord(currentName, '出席', '');
      } else if (absentNameInput) {
        absentNameInput.focus();
      }
    });
  }

  if (quickAbsentBtn) {
    quickAbsentBtn.addEventListener('click', () => {
      hideAbsentContextMenu();
      setAbsentStatus('欠席');
      activateTab('absent-pane');
      const currentName = (absentNameInput && absentNameInput.value.trim()) || (localStorage.getItem('science_club_chat_name') || '').trim();
      if (currentName && absentNameInput) {
        absentNameInput.value = currentName;
        if (absentReasonInput) absentReasonInput.focus();
      } else if (absentNameInput) {
        absentNameInput.focus();
      }
    });
  }

    // --- チャット機能関連のロジック ---
  const openChatBtn = document.getElementById('openChatBtn');
  const closeChatBtn = document.getElementById('closeChatBtn');
  const chatModalOverlay = document.getElementById('chatModalOverlay');
  const chatMessagesArea = document.getElementById('chatMessagesArea');
  const chatScrollBottomBtn = document.getElementById('chatScrollBottomBtn');
  const chatNameInput = document.getElementById('chatNameInput');
  const chatTextInput = document.getElementById('chatTextInput');
  const chatSendBtn = document.getElementById('chatSendBtn');

  const mentionModal = document.getElementById('mentionModal');
  const closeMentionModal = document.getElementById('closeMentionModal');
  const openChatFromMentionBtn = document.getElementById('openChatFromMentionBtn');
  const mentionPopupText = document.getElementById('mentionPopupText');

  let chatInterval = null;
  let hasCheckedMention = false;
  let chatHasUnreadMessages = false;
  let chatHasCompletedInitialLoad = false;
  const renderedChatMessageIds = new Set();
  let isChatBanned = false;

  const savedName = localStorage.getItem('science_club_chat_name');
  if (savedName && chatNameInput) {
    chatNameInput.value = savedName;
  }

  function escapeUrlForHtml(value) {
    return escapeHtml(String(value));
  }

  function normalizeChatUrlCandidate(match) {
    return match.replace(/[.,!?;:)\]}>、。！？]+$/u, '');
  }

  function parseMessageBodyWithLinks(text) {
    const sourceText = String(text || '');
    const safeText = escapeHtml(sourceText);

    const urlRegex =
      /(https?:\/\/[^\s]+|www\.[^\s]+|(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}(?::\d{1,5})?(?:\/[^\s]*)?)/g;

    const fileExtensions = new Set([
      'js', 'wav', 'mp3', 'm4a', 'ogg', 'pdf',
      'png', 'jpg', 'jpeg', 'gif', 'css', 'html',
      'htm', 'md', 'txt', 'json', 'xml', 'zip'
    ]);

    const knownTlds = new Set([
      'com', 'net', 'org', 'jp', 'co', 'ac', 'go',
      'edu', 'io', 'dev', 'app', 'info', 'biz', 'tv',
      'me', 'ne', 'or', 'gov'
    ]);

    let lastIndex = 0;
    let linkedHtml = '';
    const foundUrls = [];

    for (const matchResult of sourceText.matchAll(urlRegex)) {
      const rawMatch = matchResult[0];
      const candidate = normalizeChatUrlCandidate(rawMatch);
      const index = matchResult.index ?? 0;

      linkedHtml += escapeHtml(sourceText.slice(lastIndex, index));

      if (!candidate) {
        linkedHtml += escapeHtml(rawMatch);
        lastIndex = index + rawMatch.length;
        continue;
      }

      const fileNameMatch =
        candidate.match(/^([^\s/:]+)\.([a-zA-Z0-9]+)$/);

      if (
        /^\d+(?:\.\d+)+(?:[/:]|$)/.test(candidate) ||
        (
          fileNameMatch &&
          fileExtensions.has(fileNameMatch[2].toLowerCase())
        )
      ) {
        linkedHtml += escapeHtml(rawMatch);
        lastIndex = index + rawMatch.length;
        continue;
      }

      let href = candidate;

      if (!/^https?:\/\//i.test(href)) {
        if (!/^www\./i.test(href)) {
          const domainMatch =
            href.match(/^([a-zA-Z0-9.-]+)\.([a-zA-Z]{2,63})(?::|\/|$)/);

          if (!domainMatch) {
            linkedHtml += escapeHtml(rawMatch);
            lastIndex = index + rawMatch.length;
            continue;
          }

          const tld = domainMatch[2].toLowerCase();
          if (!knownTlds.has(tld)) {
            linkedHtml += escapeHtml(rawMatch);
            lastIndex = index + rawMatch.length;
            continue;
          }
        }

        href = 'https://' + href;
      }

      try {
        const parsedUrl = new URL(href);

        if (!/^https?:$/.test(parsedUrl.protocol)) {
          linkedHtml += escapeHtml(rawMatch);
        } else {
          foundUrls.push(href);

          linkedHtml +=
            `<a href="${escapeUrlForHtml(href)}" target="_blank" ` +
            `rel="noopener noreferrer" ` +
            `style="color:#007bff;text-decoration:underline;word-break:break-all">` +
            `${escapeHtml(rawMatch)}</a>`;
        }
      } catch (error) {
        linkedHtml += escapeHtml(rawMatch);
      }

      lastIndex = index + rawMatch.length;
    }

    linkedHtml += escapeHtml(sourceText.slice(lastIndex));

    let previewHtml = '';

    if (foundUrls.length > 0) {
      const targetUrl = foundUrls[0];

      try {
        const parsedUrl = new URL(targetUrl);
        const domain = escapeUrlForHtml(parsedUrl.hostname);
        const escapedTargetUrl = escapeUrlForHtml(targetUrl);

        previewHtml = `
          <a
            href="${escapedTargetUrl}"
            target="_blank"
            rel="noopener noreferrer"
            class="chat-link-preview"
            style="display:flex;align-items:center;gap:10px;margin-top:8px;padding:8px 10px;background:#f8f9fa;border-radius:8px;text-decoration:none;"
          >
            <img
              src="https://www.google.com/s2/favicons?domain=${domain}&sz=32"
              alt=""
              style="width:16px;height:16px;flex-shrink:0"
              onerror="this.style.display='none'"
            >
            <div style="overflow:hidden;min-width:0;">
              <div style="font-size:.8rem;color:#555;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                ${domain}
              </div>
              <div style="font-size:.85rem;font-weight:bold;color:#007bff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                ${escapedTargetUrl}
              </div>
            </div>
          </a>
        `;
      } catch (error) {
        previewHtml = '';
      }
    }

    return `<div>${linkedHtml}</div>${previewHtml}`;
  }

  function getChatMessageId(message) {
    if (!message) return '';
    return String(message.id || message.created_at || message.message || '');
  }

  function updateChatScrollButton() {
    if (!chatMessagesArea || !chatScrollBottomBtn) return;

    const distanceFromBottom =
      chatMessagesArea.scrollHeight -
      chatMessagesArea.clientHeight -
      chatMessagesArea.scrollTop;

    if (distanceFromBottom <= 40) {
      chatHasUnreadMessages = false;
    }

    chatScrollBottomBtn.hidden =
      !chatHasUnreadMessages ||
      chatMessagesArea.scrollHeight <= chatMessagesArea.clientHeight;
  }

  if (chatMessagesArea) {
    chatMessagesArea.addEventListener('scroll', updateChatScrollButton);
  }

  if (chatScrollBottomBtn && chatMessagesArea) {
    chatScrollBottomBtn.addEventListener('click', () => {
      chatMessagesArea.scrollTo({
        top: chatMessagesArea.scrollHeight,
        behavior: 'smooth'
      });

      chatHasUnreadMessages = false;
      updateChatScrollButton();
    });
  }

  function renderChatMessages(messages, scrollToBottom = false) {
    if (!chatMessagesArea || !chatNameInput) return;

    const previousScrollTop = chatMessagesArea.scrollTop;
    const currentName = chatNameInput.value.trim();

    chatMessagesArea.innerHTML = '';

    if (!Array.isArray(messages) || messages.length === 0) {
      chatMessagesArea.innerHTML =
        '<div style="text-align: center; color: #888; margin-top: 20px;">まだメッセージはありません。最初のメッセージを送ろう！</div>';
      updateChatScrollButton();
      return;
    }

    messages.forEach(msg => {
      const item = document.createElement('div');
      item.className = 'chat-message-item';

      if (currentName && msg.name === currentName) {
        item.classList.add('my-message');
      }

      const header = document.createElement('div');
      header.className = 'chat-msg-header';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'chat-msg-name';
      nameSpan.textContent = msg.name || '名無し';

      const timeSpan = document.createElement('span');
      if (msg.created_at) {
        const d = new Date(msg.created_at);
        timeSpan.textContent =
          `${d.getMonth() + 1}/${d.getDate()} ` +
          `${String(d.getHours()).padStart(2, '0')}:` +
          `${String(d.getMinutes()).padStart(2, '0')}`;
      }

      header.appendChild(nameSpan);
      header.appendChild(timeSpan);

      const body = document.createElement('div');
      body.className = 'chat-msg-body';
      body.innerHTML = parseMessageBodyWithLinks(msg.message || '');

      item.appendChild(header);
      item.appendChild(body);
      chatMessagesArea.appendChild(item);
    });

    if (scrollToBottom) {
      chatMessagesArea.scrollTop = chatMessagesArea.scrollHeight;
    } else {
      chatMessagesArea.scrollTop = previousScrollTop;
    }

    updateChatScrollButton();
  }

  async function loadChatMessages(scrollToBottom = false) {
    const cachedChat = localStorage.getItem(CHAT_CACHE_KEY);

    if (cachedChat) {
      try {
        const parsed = JSON.parse(cachedChat);
        const validMessages = parsed.filter(msg =>
          msg &&
          msg.message &&
          typeof msg.message === 'string' &&
          msg.message.trim() !== ''
        );

        renderChatMessages(validMessages, scrollToBottom);
      } catch (error) {
        console.warn('チャットキャッシュパースエラー:', error);
      }
    }

    try {
      const rawData = await fetchGasApi({
        url: `${GAS_WEB_APP_URL}?action=getChat`
      });

      if (Array.isArray(rawData)) {
        const messages = rawData.filter(msg =>
          msg &&
          msg.message &&
          typeof msg.message === 'string' &&
          msg.message.trim() !== ''
        );

        if (chatHasCompletedInitialLoad && !scrollToBottom) {
          const hasNewMessage = messages.some(msg =>
            !renderedChatMessageIds.has(getChatMessageId(msg))
          );

          if (hasNewMessage) {
            chatHasUnreadMessages = true;
          }
        }

        renderedChatMessageIds.clear();
        messages.forEach(msg => {
          renderedChatMessageIds.add(getChatMessageId(msg));
        });

        localStorage.setItem(CHAT_CACHE_KEY, JSON.stringify(messages));
        renderChatMessages(messages, scrollToBottom);

        chatHasCompletedInitialLoad = true;
      }
    } catch (error) {
      console.warn('チャット読み込み失敗:', error);
    }
  }

  async function checkNewMentionsOnStartup() {
    if (hasCheckedMention || !chatNameInput) return;

    const myName =
      (
        chatNameInput.value ||
        localStorage.getItem('science_club_chat_name') ||
        ''
      ).trim();

    if (!myName) return;

    try {
      const rawData = await fetchGasApi({
        url: `${GAS_WEB_APP_URL}?action=getChat`
      });

      if (!Array.isArray(rawData) || rawData.length === 0) return;

      const validMessages = rawData.filter(msg =>
        msg &&
        msg.message &&
        typeof msg.message === 'string' &&
        msg.message.trim() !== ''
      );

      if (validMessages.length === 0) return;

      const cachedChat = localStorage.getItem(CHAT_CACHE_KEY);
      let lastReadDate = new Date(0);

      if (cachedChat) {
        try {
          const parsedCache = JSON.parse(cachedChat);

          if (parsedCache.length > 0) {
            const lastCachedMsg = parsedCache[parsedCache.length - 1];

            if (lastCachedMsg && lastCachedMsg.created_at) {
              lastReadDate = new Date(lastCachedMsg.created_at);
            }
          }
        } catch (error) {
          console.warn('キャッシュ解析エラー:', error);
        }
      } else {
        localStorage.setItem(
          CHAT_CACHE_KEY,
          JSON.stringify(validMessages)
        );
        return;
      }

      const escapedName = escapeRegExp(myName);
      const myNameRegex = new RegExp(`@${escapedName}(\\s|$)`);
      const allMentionRegex = /@all(\s|$)/i;

      const unreadMentions = validMessages.filter(msg => {
        if (!msg.created_at) return false;

        const msgDate = new Date(msg.created_at);
        const isNew = msgDate > lastReadDate;
        const isOther = msg.name !== myName;
        const hasMyMention = myNameRegex.test(msg.message);
        const hasAllMention = allMentionRegex.test(msg.message);

        return isNew && isOther && (hasMyMention || hasAllMention);
      });

      if (
        unreadMentions.length > 0 &&
        mentionModal &&
        mentionPopupText
      ) {
        hasCheckedMention = true;

        const latest = unreadMentions[unreadMentions.length - 1];
        const isAll = allMentionRegex.test(latest.message);

        const labelText = isAll
          ? '全員からのメンション (@all)'
          : 'あなた宛てのメンション';

        mentionPopupText.innerHTML =
          `<strong>${escapeHtml(latest.name)}</strong>さんからの` +
          `${labelText}:<br>「${escapeHtml(latest.message)}」`;

        mentionModal.style.display = 'flex';
      }
    } catch (error) {
      console.warn('メンションチェック失敗:', error);
    }
  }

  setTimeout(checkNewMentionsOnStartup, 1000);

  function closeMentionPopup() {
    if (mentionModal) {
      mentionModal.style.display = 'none';
    }
    syncCacheToLatest();
  }

  async function syncCacheToLatest() {
    try {
      const rawData = await fetchGasApi({
        url: `${GAS_WEB_APP_URL}?action=getChat`
      });

      if (Array.isArray(rawData)) {
        const validMessages = rawData.filter(msg =>
          msg &&
          msg.message &&
          typeof msg.message === 'string' &&
          msg.message.trim() !== ''
        );

        localStorage.setItem(
          CHAT_CACHE_KEY,
          JSON.stringify(validMessages)
        );
      }
    } catch (error) {
      console.warn('キャッシュ同期失敗:', error);
    }
  }

  if (closeMentionModal) {
    closeMentionModal.addEventListener('click', closeMentionPopup);
  }

  if (mentionModal) {
    mentionModal.addEventListener('click', event => {
      if (event.target === mentionModal) {
        closeMentionPopup();
      }
    });
  }

  if (openChatFromMentionBtn) {
    openChatFromMentionBtn.addEventListener('click', () => {
      closeMentionPopup();
      openChatModal();
    });
  }

  async function updateChatPermissionUI() {
    const session = getAuthSession();

    if (!session) {
      isChatBanned = true;

      if (chatTextInput) {
        chatTextInput.disabled = true;
        chatTextInput.value = '';
        chatTextInput.placeholder =
          'チャットを投稿するにはログインが必要です（閲覧のみ可能）';
      }

      if (chatSendBtn) {
        chatSendBtn.disabled = true;
      }

      return;
    }

    try {
      const response = await fetchGasApi({
        url:
          `${GAS_WEB_APP_URL}?action=checkUserBanStatus&email=` +
          `${encodeURIComponent(session.email)}`
      });

      if (response && response.is_banned !== 'n') {
        isChatBanned = true;

        if (chatTextInput) {
          chatTextInput.disabled = true;
          chatTextInput.value = '';
          chatTextInput.placeholder =
            'このアカウントはチャットへの投稿が制限されています';
        }

        if (chatSendBtn) {
          chatSendBtn.disabled = true;
        }
      } else {
        isChatBanned = false;

        if (chatTextInput) {
          chatTextInput.disabled = false;
          chatTextInput.placeholder =
            'メッセージを入力... (Shift+Enterで改行)';
        }

        if (chatSendBtn) {
          chatSendBtn.disabled = false;
        }
      }
    } catch (error) {
      console.warn('BANステータス確認エラー:', error);
    }
  }

  function openChatModal() {
    if (chatModalOverlay) {
      chatModalOverlay.style.display = 'flex';
    }

    updateChatPermissionUI();
    loadChatMessages(false);

    syncCacheToLatest();

    if (!chatInterval) {
      chatInterval = setInterval(
        () => loadChatMessages(false),
        5000
      );
    }
  }

  if (openChatBtn) {
    openChatBtn.addEventListener('click', openChatModal);
  }

  function closeChatModal() {
    if (chatModalOverlay) {
      chatModalOverlay.style.display = 'none';
    }

    syncCacheToLatest();

    if (chatInterval) {
      clearInterval(chatInterval);
      chatInterval = null;
    }
  }

  if (closeChatBtn) {
    closeChatBtn.addEventListener('click', closeChatModal);
  }

  if (chatModalOverlay) {
    chatModalOverlay.addEventListener('click', event => {
      if (event.target === chatModalOverlay) {
        closeChatModal();
      }
    });
  }

  async function sendChatMessage() {
    if (!chatNameInput || !chatTextInput || !chatSendBtn) return;

    const session = getAuthSession();

    if (!session) {
      alert('チャットを投稿するにはログインが必要です。');
      return;
    }

    if (isChatBanned) {
      alert('このアカウントはチャットへの投稿が制限されています。');
      return;
    }

    const name = chatNameInput.value.trim() || '名無し';
    let message = chatTextInput.value.trim();

    if (!message) return;

    if (typeof filterChatText === 'function') {
      message = filterChatText(message);
    }

    localStorage.setItem('science_club_chat_name', name);

    if (
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      registerPushSubscription(false);
    }

    chatTextInput.disabled = true;
    chatSendBtn.disabled = true;

    try {
      await fetchGasApi({
        method: 'POST',
        body: {
          action: 'insertChat',
          name: name,
          message: message,
          email: session.email,
          password: session.password
        }
      });

      chatTextInput.value = '';
      await loadChatMessages(true);
      syncCacheToLatest();
    } catch (error) {
      if (
        error &&
        error.message &&
        (
          error.message.includes('制限') ||
          error.message.includes('ログイン')
        )
      ) {
        isChatBanned = true;
        chatTextInput.placeholder = error.message;
      } else {
        alert('メッセージの送信に失敗しました');
      }
    } finally {
      if (!isChatBanned) {
        chatTextInput.disabled = false;
        chatSendBtn.disabled = false;
        chatTextInput.focus();
      }
    }
  }

  if (chatSendBtn) {
    chatSendBtn.addEventListener('click', sendChatMessage);
  }

  if (chatTextInput) {
    chatTextInput.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        sendChatMessage();
      }
    });
  }    const res = await fetchGasApi({
        url: `${GAS_WEB_APP_URL}?action=checkUserBanStatus&email=${encodeURIComponent(session.email)}`
      });
      if (res && res.is_banned !== 'n') {
        isChatBanned = true;
        if (chatTextInput) {
          chatTextInput.disabled = true;
          chatTextInput.value = '';
          chatTextInput.placeholder = 'このアカウントはチャットへの投稿が制限されています';
        }
        if (chatSendBtn) chatSendBtn.disabled = true;
      } else {
        isChatBanned = false;
        if (chatTextInput) {
          chatTextInput.disabled = false;
          chatTextInput.placeholder = 'メッセージを入力... (Shift+Enterで改行)';
        }
        if (chatSendBtn) chatSendBtn.disabled = false;
      }
    } catch (e) {
      console.warn('BANステータス確認エラー:', e);
    }
  }

  function openChatModal() {
    if (chatModalOverlay) chatModalOverlay.style.display = 'flex';
    updateChatPermissionUI();
    loadChatMessages(false);
    syncCacheToLatest();
    if (!chatInterval) {
      chatInterval = setInterval(() => loadChatMessages(false), 5000);
    }
  }

  if (openChatBtn) openChatBtn.addEventListener('click', openChatModal);

  function closeChatModal() {
    if (chatModalOverlay) chatModalOverlay.style.display = 'none';
    syncCacheToLatest();
    if (chatInterval) {
      clearInterval(chatInterval);
      chatInterval = null;
    }
  }

  if (closeChatBtn) closeChatBtn.addEventListener('click', closeChatModal);
  if (chatModalOverlay) {
    chatModalOverlay.addEventListener('click', (e) => {
      if (e.target === chatModalOverlay) closeChatModal();
    });
  }

  async function sendChatMessage() {
    if (!chatNameInput || !chatTextInput || !chatSendBtn) return;
    const session = getAuthSession();
    if (!session) {
      alert('チャットを投稿するにはログインが必要です。');
      return;
    }
    if (isChatBanned) {
      alert('このアカウントはチャットへの投稿が制限されています。');
      return;
    }

    const name = chatNameInput.value.trim() || '名無し';
    let message = chatTextInput.value.trim();

    if (!message) return;

    if (typeof filterChatText === 'function') {
      message = filterChatText(message);
    }

    localStorage.setItem('science_club_chat_name', name);
    if ('Notification' in window && Notification.permission === 'granted') {
      registerPushSubscription(false);
    }
    chatTextInput.disabled = true;
    chatSendBtn.disabled = true;

    try {
      await fetchGasApi({
        method: 'POST',
        body: {
          action: 'insertChat',
          name: name,
          message: message,
          email: session.email,
          password: session.password
        }
      });

      chatTextInput.value = '';
      await loadChatMessages(false);
      syncCacheToLatest();
    } catch (err) {
      if (err && err.message && (err.message.includes('制限') || err.message.includes('ログイン'))) {
        isChatBanned = true;
        chatTextInput.placeholder = err.message;
      } else {
        alert('メッセージの送信に失敗しました');
      }
    } finally {
      if (!isChatBanned) {
        chatTextInput.disabled = false;
        chatSendBtn.disabled = false;
        chatTextInput.focus();
      }
    }
  }

  if (chatSendBtn) chatSendBtn.addEventListener('click', sendChatMessage);

  if (chatTextInput) {
    chatTextInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendChatMessage();
      }
    });
  }

  // --- モーダル関連の処理 ---
  const openHelpBtn = document.getElementById('openHelpBtn');
  const closeHelpBtn = document.getElementById('closeHelpBtn');
  const helpModal = document.getElementById('helpModal');

  const openWeeklyBtn = document.getElementById('openWeeklyBtn');
  const openMonthlyBtn = document.getElementById('openMonthlyBtn');
  const openAnnualBtn = document.getElementById('openAnnualBtn');
  const closeScheduleBtn = document.getElementById('closeScheduleBtn');
  const scheduleModal = document.getElementById('scheduleModal');
  const scheduleTitle = document.getElementById('scheduleTitle');
  const pdfFrame = document.getElementById('pdfFrame');
  const pdfContainer = document.getElementById('pdfContainer');

  const zoomInBtn = document.getElementById('zoomInBtn');
  const zoomOutBtn = document.getElementById('zoomOutBtn');
  const zoomResetBtn = document.getElementById('zoomResetBtn');
  const fullscreenBtn = document.getElementById('fullscreenBtn');

  let currentScale = 1.0;

  function updateZoom(newScale) {
    if (!pdfFrame || !zoomResetBtn) return;
    currentScale = Math.max(0.5, Math.min(3.0, newScale));
    pdfFrame.style.width = `${(100 / currentScale)}%`;
    pdfFrame.style.height = `${(100 / currentScale)}%`;
    pdfFrame.style.transform = `scale(${currentScale})`;
    zoomResetBtn.textContent = `${Math.round(currentScale * 100)}%`;
  }

  if (zoomInBtn) zoomInBtn.addEventListener('click', () => updateZoom(currentScale + 0.25));
  if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => updateZoom(currentScale - 0.25));
  if (zoomResetBtn) zoomResetBtn.addEventListener('click', () => updateZoom(1.0));

  if (fullscreenBtn && pdfContainer) {
    fullscreenBtn.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        if (pdfContainer.requestFullscreen) {
          pdfContainer.requestFullscreen();
        } else if (pdfContainer.webkitRequestFullscreen) {
          pdfContainer.webkitRequestFullscreen();
        }
      } else {
        if (document.exitFullscreen) {
          document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
          document.webkitExitFullscreen();
        }
      }
    });
  }

  document.addEventListener('fullscreenchange', () => {
    updateZoom(1.0);
  });

  if (openHelpBtn && helpModal) openHelpBtn.addEventListener('click', () => helpModal.style.display = 'flex');
  if (closeHelpBtn && helpModal) closeHelpBtn.addEventListener('click', () => helpModal.style.display = 'none');
  if (helpModal) {
    helpModal.addEventListener('click', (e) => {
      if (e.target === helpModal) helpModal.style.display = 'none';
    });
  }

  // 📋 週間行事予定表ボタンの処理
  if (openWeeklyBtn) {
    openWeeklyBtn.addEventListener('click', async () => {
      updateZoom(1.0);
      const pdfUrl = ['.', 'weeklySchedule', 'schedule.pdf'].join('/');
      if (scheduleTitle) scheduleTitle.textContent = "📋 週間行事予定表（読み込み中…）";
      if (pdfFrame) pdfFrame.src = pdfUrl;
      if (scheduleModal) scheduleModal.style.display = 'flex';

      try {
        const res = await fetch(pdfUrl, { method: 'HEAD' });
        const lastModified = res.headers.get('Last-Modified');
        if (lastModified && scheduleTitle) {
          const fileDate = new Date(lastModified);
          const monthNum = fileDate.getMonth() + 1;
          const dayNum = fileDate.getDate();
          scheduleTitle.textContent = `📋 週間行事予定表（${monthNum}月${dayNum}日更新）`;
        } else if (scheduleTitle) {
          scheduleTitle.textContent = "📋 週間行事予定表";
        }
      } catch (e) {
        if (scheduleTitle) scheduleTitle.textContent = "📋 週間行事予定表";
      }
    });
  }

  // 📄 月間行事予定表ボタンの処理
  if (openMonthlyBtn) {
    openMonthlyBtn.addEventListener('click', async () => {
      updateZoom(1.0);
      const pdfUrl = ['.', 'monthlySchedule', 'schedule.pdf'].join('/');
      if (scheduleTitle) scheduleTitle.textContent = "📄 月間行事予定表（読み込み中…）";
      if (pdfFrame) pdfFrame.src = pdfUrl;
      if (scheduleModal) scheduleModal.style.display = 'flex';

      try {
        const res = await fetch(pdfUrl, { method: 'HEAD' });
        const lastModified = res.headers.get('Last-Modified');
        if (lastModified && scheduleTitle) {
          const fileDate = new Date(lastModified);
          const monthNum = fileDate.getMonth() + 1;
          scheduleTitle.textContent = `📄 月間行事予定表（${monthNum}月）`;
        } else if (scheduleTitle) {
          scheduleTitle.textContent = "📄 月間行事予定表";
        }
      } catch (e) {
        if (scheduleTitle) scheduleTitle.textContent = "📄 月間行事予定表";
      }
    });
  }

  // 📅 年間行事予定表ボタンの処理
  if (openAnnualBtn) {
    openAnnualBtn.addEventListener('click', async () => {
      updateZoom(1.0);
      const pdfUrl = ['.', 'annualSchedule', 'schedule.pdf'].join('/');
      if (scheduleTitle) scheduleTitle.textContent = "📅 年間行事予定表（読み込み中…）";
      if (pdfFrame) pdfFrame.src = pdfUrl;
      if (scheduleModal) scheduleModal.style.display = 'flex';

      try {
        const res = await fetch(pdfUrl, { method: 'HEAD' });
        const lastModified = res.headers.get('Last-Modified');
        if (lastModified && scheduleTitle) {
          const fileDate = new Date(lastModified);
          const yearNum = fileDate.getFullYear();
          scheduleTitle.textContent = `📅 年間行事予定表（${yearNum}年）`;
        } else if (scheduleTitle) {
          scheduleTitle.textContent = "📅 年間行事予定表";
        }
      } catch (e) {
        if (scheduleTitle) scheduleTitle.textContent = "📅 年間行事予定表";
      }
    });
  }

  if (closeScheduleBtn && scheduleModal && pdfFrame) {
    closeScheduleBtn.addEventListener('click', () => {
      scheduleModal.style.display = 'none';
      pdfFrame.src = "";
      if (document.fullscreenElement) document.exitFullscreen();
    });
  }

  if (scheduleModal && pdfFrame) {
    scheduleModal.addEventListener('click', (e) => {
      if (e.target === scheduleModal) {
        scheduleModal.style.display = 'none';
        pdfFrame.src = "";
        if (document.fullscreenElement) document.exitFullscreen();
      }
    });
  }

  // --- フォーム関連の処理 ---
  const allDayCheck = document.getElementById('allDayCheck');
  const eventStartTime = document.getElementById('eventStartTime');
  const eventEndTime = document.getElementById('eventEndTime');
  const eventStartDate = document.getElementById('eventStartDate');
  const eventEndDate = document.getElementById('eventEndDate');

  if (allDayCheck && eventStartTime && eventEndTime) {
    allDayCheck.addEventListener('change', function() {
      const isAllDay = this.checked;
      eventStartTime.disabled = isAllDay;
      eventEndTime.disabled = isAllDay;
      if (isAllDay) {
        eventStartTime.value = '';
        eventEndTime.value = '';
      }
    });
  }

  if (eventStartDate && eventEndDate) {
    eventStartDate.addEventListener('change', function() {
      if (!eventEndDate.value || eventEndDate.value < this.value) {
        eventEndDate.value = this.value;
      }
    });
  }

  var calendarEl = document.getElementById('calendar');
  var eventTitleInput = document.getElementById('eventTitle');
  var addBtn = document.getElementById('addBtn');

  if (!calendarEl) return;

  var calendar = new FullCalendar.Calendar(calendarEl, {
    initialView: 'dayGridMonth',
    locale: 'ja',
    displayEventTime: true,
    displayEventEnd: true,
    
    headerToolbar: {
      left: 'prev,next',
      center: 'title',
      right: 'today'
    },

    eventContent: function(arg) {
      let nodes = [];

      if (!arg.event.allDay) {
        let dot = document.createElement('div');
        dot.className = 'fc-daygrid-event-dot';
        nodes.push(dot);
      }

      let rawTitle = arg.event.title || '';
      let displayTitle = rawTitle.startsWith('*') ? rawTitle.slice(1) : rawTitle;

      let timeText = '';
      if (!arg.event.allDay && arg.event.start) {
        const startStr = formatTimeString(arg.event.start);
        const endVal = arg.event.end || (arg.event.extendedProps && arg.event.extendedProps.rawEnd);
        const endStr = formatTimeString(endVal);
        if (startStr && endStr) {
          timeText = `${startStr}〜${endStr} `;
        } else if (startStr) {
          timeText = `${startStr} `;
        }
      }

      let baseText = timeText + displayTitle;

      let wrapper = document.createElement('div');
      wrapper.className = 'fc-event-scroll-wrapper';

      let content = document.createElement('div');
      content.className = 'fc-event-scroll-content';

      let span1 = document.createElement('span');
      span1.className = 'fc-event-text-block';
      span1.innerText = baseText;

      content.appendChild(span1);
      wrapper.appendChild(content);
      nodes.push(wrapper);

      return { domNodes: nodes };
    },

    eventDidMount: function(arg) {
      const el = arg.el;
      const rawTitle = arg.event.title || '';

      const now = new Date();
      now.setHours(0, 0, 0, 0);

      const eventTargetDate = arg.event.end ? new Date(arg.event.end) : new Date(arg.event.start);
      if (arg.event.allDay && arg.event.end) {
        eventTargetDate.setTime(eventTargetDate.getTime() - 1);
      }

      if (eventTargetDate < now) {
        el.classList.add('is-past');
      } else if (rawTitle.startsWith('*')) {
        el.classList.add('is-holiday');
      }

      requestAnimationFrame(() => {
        const wrapper = el.querySelector('.fc-event-scroll-wrapper');
        const content = el.querySelector('.fc-event-scroll-content');
        const firstBlock = el.querySelector('.fc-event-text-block');
        
        if (wrapper && firstBlock && content) {
          if (firstBlock.offsetWidth > wrapper.clientWidth + 1) {
            let displayTitle = rawTitle.startsWith('*') ? rawTitle.slice(1) : rawTitle;
            
            let timeText = '';
            if (!arg.event.allDay && arg.event.start) {
              const startStr = formatTimeString(arg.event.start);
              const endVal = arg.event.end || (arg.event.extendedProps && arg.event.extendedProps.rawEnd);
              const endStr = formatTimeString(endVal);
              if (startStr && endStr) {
                timeText = `${startStr}〜${endStr} `;
              } else if (startStr) {
                timeText = `${startStr} `;
              }
            }

            let baseText = timeText + displayTitle;

            firstBlock.innerText = baseText + '　　';

            const existingBlocks = content.querySelectorAll('.fc-event-text-block');
            if (existingBlocks.length > 1) {
              existingBlocks[1].remove();
            }

            let span2 = document.createElement('span');
            span2.className = 'fc-event-text-block';
            span2.innerText = baseText + '　　';
            content.appendChild(span2);

            el.classList.add('has-overflow');
          } else {
            el.classList.remove('has-overflow');
            const existingBlocks = content.querySelectorAll('.fc-event-text-block');
            if (existingBlocks.length > 1) {
              existingBlocks[1].remove();
            }
          }
        }
      });
    },

    events: async function(fetchInfo, successCallback, failureCallback) {
      const cachedData = localStorage.getItem(CACHE_KEY);
      if (cachedData) {
        try {
          const parsedCache = JSON.parse(cachedData);
          successCallback(formatEvents(parsedCache));
        } catch (e) {
          console.warn("キャッシュパースエラー:", e);
        }
      }

      try {
        const freshData = await fetchGasApi();
        if (Array.isArray(freshData)) {
          localStorage.setItem(CACHE_KEY, JSON.stringify(freshData));
          
          if (!cachedData) {
            successCallback(formatEvents(freshData));
          }
        }
      } catch (err) {
        if (!cachedData) {
          failureCallback(err);
        }
      }
    },

    eventClick: async function(info) {
      let displayTitle = info.event.title.startsWith('*') ? info.event.title.slice(1) : info.event.title;
      if (confirm('「' + displayTitle + '」を削除しますか？')) {
        showLoading('削除中…');
        try {
          await fetchGasApi({
            method: 'POST',
            body: { action: 'delete', id: info.event.id }
          });

          const cachedData = localStorage.getItem(CACHE_KEY);
          if (cachedData) {
            const parsed = JSON.parse(cachedData).filter(item => String(item.id) !== String(info.event.id));
            localStorage.setItem(CACHE_KEY, JSON.stringify(parsed));
          }

          calendar.refetchEvents();

        } catch (err) {
          alert('削除に失敗しました');
        } finally {
          hideLoading();
        }
      }
    }
  });

  calendar.render();
  window.calendar = calendar;

  if (addBtn) {
    addBtn.addEventListener('click', async function() {
      var title = eventTitleInput ? eventTitleInput.value.trim() : '';
      var startDate = eventStartDate ? eventStartDate.value : '';
      var endDate = eventEndDate ? eventEndDate.value || startDate : startDate;
      if (endDate < startDate) {
        endDate = startDate;
      }
      var isAllDay = allDayCheck ? allDayCheck.checked : true;
      var startTime = eventStartTime ? eventStartTime.value : '';
      var endTime = eventEndTime ? eventEndTime.value : '';

      if (!title || !startDate) {
        alert('予定の名前と開始日を入力してください');
        return;
      }

      let startIso = '';
      let endIso = '';

      if (isAllDay) {
        startIso = startDate;
        let endD = new Date(endDate);
        endD.setDate(endD.getDate() + 1);
        endIso = endD.toISOString().split('T')[0];
      } else {
        if (!startTime) {
          alert('開始時間を入力してください');
          return;
        }
        startIso = `${startDate}T${startTime}:00+09:00`;
        if (endTime) {
          endIso = `${endDate}T${endTime}:00+09:00`;
        } else {
          let [sh, sm] = startTime.split(':').map(Number);
          let eh = (sh + 1) % 24;
          let emStr = sm.toString().padStart(2, '0');
          let ehStr = eh.toString().padStart(2, '0');
          endIso = `${endDate}T${ehStr}:${emStr}:00+09:00`;
        }
      }

      const newEventPayload = {
        title: title, 
        start: startIso, 
        end: endIso, 
        all_day: isAllDay
      };

      showLoading('追加中…');
      try {
        const res = await fetchGasApi({
          method: 'POST',
          body: {
            action: 'insert',
            data: [newEventPayload]
          }
        });

        if (res) {
          const insertedItem = Array.isArray(res) ? res[0] : res;
          const createdEvent = {
            id: insertedItem.id || Date.now(),
            title: title,
            start: startIso,
            end: endIso,
            allDay: isAllDay
          };

          const cachedData = localStorage.getItem(CACHE_KEY);
          let currentCache = cachedData ? JSON.parse(cachedData) : [];
          currentCache.push(insertedItem.id ? insertedItem : createdEvent);
          localStorage.setItem(CACHE_KEY, JSON.stringify(currentCache));

          calendar.refetchEvents();

          if (eventTitleInput) eventTitleInput.value = '';
          if (eventStartDate) eventStartDate.value = '';
          if (eventEndDate) eventEndDate.value = '';
          if (eventStartTime) eventStartTime.value = '';
          if (eventEndTime) eventEndTime.value = '';
          if (allDayCheck) allDayCheck.checked = true;
          if (eventStartTime) eventStartTime.disabled = true;
          if (eventEndTime) eventEndTime.disabled = true;
        }

      } catch (err) {
        alert('予定の追加に失敗しました');
      } finally {
        hideLoading();
      }
    });
  }

  function escHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function loadAdminDashboard() {
    const session = getAuthSession();
    if (!session || session.email !== 'admin') return;

    const pushSelect = document.getElementById('adminPushUserSelect');
    const chatListEl = document.getElementById('adminChatList');
    const banListEl = document.getElementById('adminBanList');
    if (chatListEl) chatListEl.innerHTML = '<p style="color:#666;">読み込み中…</p>';
    if (banListEl) banListEl.innerHTML = '<p style="color:#666;">読み込み中…</p>';

    try {
      const res = await fetchGasApi({
        method: 'POST',
        body: {
          action: 'adminFetchData',
          password: session.password
        }
      });

      if (pushSelect) {
        const currentVal = pushSelect.value;
        const users = Array.isArray(res.pushUsers) ? res.pushUsers : [];
        if (users.length === 0) {
          pushSelect.innerHTML = '<option value="">登録済みユーザーなし</option>';
        } else {
          pushSelect.innerHTML = '<option value="">送信先を選択してください</option>' +
            users.map(u => `<option value="${escHtml(u)}">${escHtml(u)}</option>`).join('');
          if (currentVal && users.includes(currentVal)) {
            pushSelect.value = currentVal;
          }
        }
      }

      if (chatListEl) {
        const msgs = Array.isArray(res.messages) ? res.messages : [];
        if (msgs.length === 0) {
          chatListEl.innerHTML = '<p style="color:#666;">メッセージはありません。</p>';
        } else {
          chatListEl.innerHTML = msgs.map(m => {
            const dt = m.created_at
              ? new Date(m.created_at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
              : '';
            return `
              <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; padding:10px; border-bottom:1px solid #eee;">
                <div style="min-width:0; flex:1;">
                  <div style="font-size:12px; color:#666; margin-bottom:2px;">
                    <strong>${escHtml(m.name || '名無し')}</strong> <span style="margin-left:6px;">${escHtml(dt)}</span>
                  </div>
                  <div style="font-size:14px; color:#222; word-break:break-word; white-space:pre-wrap;">${escHtml(m.message || '')}</div>
                </div>
                <button type="button" class="admin-del-chat-btn" data-id="${escHtml(m.id)}" style="flex-shrink:0; background:#dc3545; color:#fff; border:none; border-radius:6px; padding:6px 10px; font-size:12px; cursor:pointer;">削除</button>
              </div>
            `;
          }).join('');

          chatListEl.querySelectorAll('.admin-del-chat-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
              const id = btn.getAttribute('data-id');
              if (!id || !confirm('このチャットメッセージを削除しますか？')) return;
              showLoading('削除中…');
              try {
                await fetchGasApi({
                  method: 'POST',
                  body: {
                    action: 'adminDeleteChat',
                    password: session.password,
                    id: id
                  }
                });
                await loadAdminDashboard();
                if (typeof loadChatMessages === 'function') {
                  loadChatMessages(false);
                }
              } catch (err) {
                alert(err.message || '削除に失敗しました');
              } finally {
                hideLoading();
              }
            });
          });
        }
      }

      if (banListEl) {
        const mailUsers = Array.isArray(res.users) ? res.users : [];
        if (mailUsers.length === 0) {
          banListEl.innerHTML = '<p style="color:#666;">登録ユーザーはいません。</p>';
        } else {
          banListEl.innerHTML = mailUsers.map(u => {
            const isBanned = u.is_banned !== 'n';
            const badgeStyle = isBanned
              ? 'background:#fdecea; color:#b71c1c; padding:2px 8px; border-radius:999px; font-size:12px; font-weight:600;'
              : 'background:#e8f5e9; color:#1b5e20; padding:2px 8px; border-radius:999px; font-size:12px; font-weight:600;';
            const btnStyle = isBanned
              ? 'background:#28a745; color:#fff; border:none; border-radius:6px; padding:6px 10px; font-size:12px; cursor:pointer;'
              : 'background:#dc3545; color:#fff; border:none; border-radius:6px; padding:6px 10px; font-size:12px; cursor:pointer;';
            return `
              <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px; border-bottom:1px solid #eee; flex-wrap:wrap;">
                <div style="display:flex; align-items:center; gap:8px; min-width:0;">
                  <span style="font-size:14px; color:#222; word-break:break-all;">${escHtml(u.email)}</span>
                  <span style="${badgeStyle}">${isBanned ? 'BAN中 (y)' : '許可中 (n)'}</span>
                </div>
                <button type="button" class="admin-ban-toggle-btn" data-email="${escHtml(u.email)}" data-next="${isBanned ? 'n' : 'y'}" style="${btnStyle}">
                  ${isBanned ? 'BAN解除' : 'BANする'}
                </button>
              </div>
            `;
          }).join('');

          banListEl.querySelectorAll('.admin-ban-toggle-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
              const targetEmail = btn.getAttribute('data-email');
              const nextStatus = btn.getAttribute('data-next');
              if (!targetEmail) return;
              showLoading('更新中…');
              try {
                await fetchGasApi({
                  method: 'POST',
                  body: {
                    action: 'adminSetBan',
                    password: session.password,
                    email: targetEmail,
                    is_banned: nextStatus
                  }
                });
                await loadAdminDashboard();
              } catch (err) {
                alert(err.message || '更新に失敗しました');
              } finally {
                hideLoading();
              }
            });
          });
        }
      }
    } catch (err) {
      if (chatListEl) chatListEl.innerHTML = `<p style="color:#dc3545;">取得エラー: ${escHtml(err.message)}</p>`;
      if (banListEl) banListEl.innerHTML = `<p style="color:#dc3545;">取得エラー: ${escHtml(err.message)}</p>`;
    }
  }

  function syncAdminTab() {
    const session = getAuthSession();
    const isAdmin = Boolean(session && session.email === 'admin');
    const existingTab = document.getElementById('adminNavTab');
    const existingPane = document.getElementById('admin-pane');

    if (!isAdmin) {
      const wasActive = existingPane && existingPane.classList.contains('active');
      if (existingTab) existingTab.remove();
      if (existingPane) existingPane.remove();
      if (wasActive) activateTab('home-pane');
      return;
    }

    if (!existingTab && authNavTab && authNavTab.parentNode) {
      const btn = document.createElement('button');
      btn.className = 'nav-tab';
      btn.id = 'adminNavTab';
      btn.setAttribute('data-target', 'admin-pane');
      btn.title = 'admin';
      btn.innerHTML = '<span class="nav-icon">👀</span><span class="nav-label">admin</span>';
      btn.addEventListener('click', () => activateTab('admin-pane'));
      authNavTab.parentNode.insertBefore(btn, authNavTab);
    }

    const mainContent = document.querySelector('.main-content');
    if (!existingPane && mainContent) {
      const pane = document.createElement('div');
      pane.className = 'tab-pane';
      pane.id = 'admin-pane';
      pane.innerHTML = `
        <div class="container-inner" style="max-width:860px; margin:0 auto;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px; flex-wrap:wrap; gap:10px;">
            <h1 style="margin:0;">👀 admin</h1>
            <button type="button" id="adminRefreshBtn" style="background:#007bff; color:#fff; border:none; border-radius:8px; padding:8px 14px; font-size:14px; cursor:pointer;">🔄 最新情報に更新</button>
          </div>

          <section style="background:#fff; border:1px solid #e0e0e0; border-radius:12px; padding:18px; margin-bottom:20px; box-shadow:0 2px 6px rgba(0,0,0,0.04);">
            <h2 style="margin:0 0 12px 0; font-size:17px;">📩 個人へのメッセージ（Push通知）</h2>
            <div style="display:flex; flex-direction:column; gap:10px;">
              <div>
                <label for="adminPushUserSelect" style="display:block; font-size:13px; color:#555; margin-bottom:4px;">送信先（push_subscriptions.user_name）</label>
                <select id="adminPushUserSelect" style="width:100%; padding:10px; border:1px solid #ccc; border-radius:8px; font-size:14px; background:#fff;">
                  <option value="">読み込み中…</option>
                </select>
              </div>
              <div>
                <label for="adminPushTitleInput" style="display:block; font-size:13px; color:#555; margin-bottom:4px;">通知タイトル</label>
                <input type="text" id="adminPushTitleInput" value="📩 個人メッセージ" style="width:100%; padding:10px; border:1px solid #ccc; border-radius:8px; font-size:14px; box-sizing:border-box;">
              </div>
              <div>
                <label for="adminPushBodyInput" style="display:block; font-size:13px; color:#555; margin-bottom:4px;">メッセージ内容</label>
                <textarea id="adminPushBodyInput" rows="3" placeholder="個人へ送るメッセージを入力…" style="width:100%; padding:10px; border:1px solid #ccc; border-radius:8px; font-size:14px; box-sizing:border-box; resize:vertical;"></textarea>
              </div>
              <div>
                <button type="button" id="adminPushSendBtn" style="background:#6f42c1; color:#fff; border:none; border-radius:8px; padding:10px 18px; font-size:14px; font-weight:600; cursor:pointer;">Push通知を送信</button>
                <span id="adminPushStatus" style="margin-left:10px; font-size:13px;"></span>
              </div>
            </div>
          </section>

          <section style="background:#fff; border:1px solid #e0e0e0; border-radius:12px; padding:18px; margin-bottom:20px; box-shadow:0 2px 6px rgba(0,0,0,0.04);">
            <h2 style="margin:0 0 12px 0; font-size:17px;">🚫 チャット BAN 管理（mailテーブル）</h2>
            <div id="adminBanList" style="max-height:300px; overflow-y:auto;"></div>
          </section>

          <section style="background:#fff; border:1px solid #e0e0e0; border-radius:12px; padding:18px; box-shadow:0 2px 6px rgba(0,0,0,0.04);">
            <h2 style="margin:0 0 12px 0; font-size:17px;">💬 チャット削除管理</h2>
            <div id="adminChatList" style="max-height:380px; overflow-y:auto;"></div>
          </section>
        </div>
      `;
      mainContent.appendChild(pane);

      const refreshBtn = document.getElementById('adminRefreshBtn');
      if (refreshBtn) {
        refreshBtn.addEventListener('click', () => loadAdminDashboard());
      }

      const pushSendBtn = document.getElementById('adminPushSendBtn');
      if (pushSendBtn) {
        pushSendBtn.addEventListener('click', async () => {
          const curSession = getAuthSession();
          if (!curSession || curSession.email !== 'admin') return;
          const targetUser = (document.getElementById('adminPushUserSelect')?.value || '').trim();
          const title = (document.getElementById('adminPushTitleInput')?.value || '').trim();
          const message = (document.getElementById('adminPushBodyInput')?.value || '').trim();
          const statusEl = document.getElementById('adminPushStatus');

          if (!targetUser) {
            alert('送信先のユーザーを選択してください');
            return;
          }
          if (!message) {
            alert('メッセージ内容を入力してください');
            return;
          }

          showLoading('Push通知送信中…');
          if (statusEl) statusEl.textContent = '';
          try {
            await fetchGasApi({
              method: 'POST',
              body: {
                action: 'adminSendPush',
                password: curSession.password,
                targetUser: targetUser,
                title: title,
                message: message
              }
            });
            const bodyInput = document.getElementById('adminPushBodyInput');
            if (bodyInput) bodyInput.value = '';
            if (statusEl) {
              statusEl.style.color = '#1b5e20';
              statusEl.textContent = `${targetUser} さんへ送信しました`;
            }
          } catch (err) {
            if (statusEl) {
              statusEl.style.color = '#dc3545';
              statusEl.textContent = err.message || '送信に失敗しました';
            }
          } finally {
            hideLoading();
          }
        });
      }
    }
  }

  syncAdminTab();
});
