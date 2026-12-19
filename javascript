// --- TAMBAHAN REAL-TIME (TANPA UBAH UI/KONTEN YANG ADA) ---
const roomChannel = ('BroadcastChannel' in window)
  ? new BroadcastChannel('kapten-kecil-realtime')
  : null;

const roomId = new URLSearchParams(location.search).get('room') || 'default-room';
let isApplyingRemote = false;

function getRealtimeSnapshot() {
  return {
    roomId,
    p1,
    p2,
    current,
    score,
    stats,
    updatedAt: new Date().toISOString()
  };
}

function broadcastRealtimeState() {
  if (isApplyingRemote || !roomChannel) return;
  roomChannel.postMessage(getRealtimeSnapshot());
}

if (roomChannel) {
  roomChannel.onmessage = (event) => {
    const data = event.data;
    if (!data || data.roomId !== roomId) return;

    isApplyingRemote = true;
    p1 = data.p1 ?? p1;
    p2 = data.p2 ?? p2;
    current = data.current ?? current;
    score = data.score ?? score;
    stats = data.stats ?? stats;

    if (current < missions.length) {
      showScreen('screen-game');
      renderMission();
    } else {
      showReport();
    }
    isApplyingRemote = false;
  };
}

// Kaitkan ke fungsi yang sudah ada tanpa mengubah isinya
const _startGame = startGame;
startGame = function () {
  _startGame();
  broadcastRealtimeState();
};

const _selectOption = selectOption;
selectOption = function (btn, opt, category) {
  const wasAnswered = answered;
  _selectOption(btn, opt, category);
  if (!wasAnswered) broadcastRealtimeState();
};

const _nextMission = nextMission;
nextMission = function () {
  _nextMission();
  broadcastRealtimeState();
};

const _copyReport = copyReport;
copyReport = function () {
  const waktuRealTime = new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'full',
    timeStyle: 'short'
  }).format(new Date());

  const originalWriteText = navigator.clipboard.writeText.bind(navigator.clipboard);
  navigator.clipboard.writeText = (text) =>
    originalWriteText(`${text}\n🕒 Waktu Sesi: ${waktuRealTime}`);

  Promise.resolve(_copyReport()).finally(() => {
    navigator.clipboard.writeText = originalWriteText;
  });
};
