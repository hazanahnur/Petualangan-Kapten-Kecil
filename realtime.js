// Petualangan Kapten Kecil — mode online 2 pemain (beda perangkat), tanpa Firebase.
// Memakai pesan MQTT lewat broker publik gratis (tanpa akun). Dimuat SETELAH script game di index.html.
(function () {
  const BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081'
  ];
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  let room = (params.get('room') || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
  const myId = sessionStorage.getItem('kkId') || (() => {
    const x = Math.random().toString(36).slice(2, 10); sessionStorage.setItem('kkId', x); return x;
  })();

  let online = false, role = null, client = null;
  let v = 0, p2Id = '', phase = 'home', chosen = -1, restored = false, lastPeer = 0;
  const str = (x) => String(x == null ? '' : x).slice(0, 30);
  const num = (x, max) => Math.max(0, Math.min(max, parseInt(x, 10) || 0));
  const base = () => 'kapten-kecil-v1/' + room;
  const activeRole = () => (current % 2 === 1 ? 'guest' : 'host');
  const peerName = () => (role === 'host' ? p2 : p1) || 'Teman';
  const setNet = (t) => { const e = $('net-msg'); if (e) e.textContent = t; };

  // ---------- kirim ----------
  function publish(topic, obj, retain) {
    if (client && client.connected) client.publish(topic, JSON.stringify(obj), { qos: 1, retain: !!retain });
  }
  function publishState() {
    v++;
    publish(base() + '/state', {
      v, from: myId, phase, p1, p2, p2Id, current, score, stats, answered, chosen
    }, true);
  }

  // ---------- tampilan ----------
  function decorate() {
    if (!online) return;
    const mine = activeRole() === role;
    const turnName = activeRole() === 'host' ? p1 : p2;
    const peerOn = Date.now() - lastPeer < 12000;
    const el = $('online-status');
    if (el) el.textContent = (peerOn ? '🟢 ' + peerName() + ' online' : '🔴 ' + peerName() + ' belum terhubung') +
      ' • ' + (mine ? '👉 Giliranmu menjawab!' : '⏳ Menunggu ' + turnName + ' menjawab…');
    document.querySelectorAll('#options-container .option-btn').forEach((b) => b.classList.toggle('locked', !mine));
  }
  function showAnswer(idx) {
    const opt = missions[current].options[idx];
    const btns = document.querySelectorAll('#options-container .option-btn');
    if (!opt || !btns[idx]) return;
    btns[idx].classList.add(opt.correct ? 'correct' : 'wrong');
    $('feedback-text').textContent = opt.tip;
    $('feedback-box').style.display = 'block';
    answered = true;
  }

  // ---------- terima ----------
  function applyState(s) {
    if (!s || typeof s.v !== 'number') return;
    const first = !restored; restored = true;
    if (!first && (s.from === myId || s.v <= v)) return;
    if (role === 'host' && !first && s.from !== p2Id) return;
    if (role === 'guest' && s.p2Id && s.p2Id !== myId) {
      setNet('Maaf, ruangan ini sudah penuh (sudah ada 2 pemain).'); return;
    }
    if (role === 'guest' && s.p2Id !== myId) return; // belum bergabung
    v = Math.max(v, s.v);
    p1 = str(s.p1); p2 = str(s.p2); p2Id = str(s.p2Id);
    current = num(s.current, missions.length); score = num(s.score, 1000);
    stats = { pos: num(s.stats && s.stats.pos, 99), team: num(s.stats && s.stats.team, 99), resp: num(s.stats && s.stats.resp, 99) };
    phase = s.phase === 'lobby' ? 'lobby' : (current >= missions.length ? 'report' : 'game');
    if (phase === 'lobby') { showScreen('screen-lobby'); return; }
    if (phase === 'report') { showReport(); return; }
    showScreen('screen-game'); renderMission();
    if (s.answered && s.chosen >= 0) { chosen = s.chosen; showAnswer(chosen); }
  }
  function onEvt(d) {
    if (!d || d.from === myId) return;
    if (d.t === 'ping') { lastPeer = Date.now(); decorate(); return; }
    if (d.t === 'full' && d.to === myId) { setNet('Maaf, ruangan ini sudah penuh.'); return; }
    if (d.t === 'join' && role === 'host') {
      if (p2Id && p2Id !== d.from) { publish(base() + '/evt', { t: 'full', to: d.from, from: myId }); return; }
      p2Id = d.from; p2 = str(d.name) || 'Kapten 2';
      if (phase === 'lobby') {
        current = 0; score = 0; stats = { pos: 0, team: 0, resp: 0 }; answered = false; chosen = -1;
        phase = 'game'; showScreen('screen-game'); renderMission();
      }
      publishState();
    }
  }

  // ---------- koneksi ----------
  function connect(onReady) {
    let i = 0, first = true;
    const tryNext = () => {
      if (i >= BROKERS.length) { setNet('❌ Tidak bisa terhubung ke server. Periksa internet lalu muat ulang halaman.'); return; }
      let ok = false, dead = false;
      const c = mqtt.connect(BROKERS[i++], { clientId: 'kk_' + myId + '_' + Math.random().toString(16).slice(2, 6), connectTimeout: 6000, reconnectPeriod: 0, clean: true });
      const fail = () => { if (ok || dead) return; dead = true; try { c.end(true); } catch (e) {} tryNext(); };
      c.on('error', fail);
      c.on('close', fail);
      c.on('connect', () => {
        ok = true; client = c; c.options.reconnectPeriod = 3000;
        c.subscribe([base() + '/state', base() + '/evt'], { qos: 1 });
        if (first) { first = false; onReady(); }
      });
      c.on('message', (topic, payload) => {
        let d; try { d = JSON.parse(payload.toString()); } catch (e) { return; }
        if (topic.endsWith('/state')) applyState(d); else onEvt(d);
      });
    };
    tryNext();
  }
  function startPing() {
    setInterval(() => { publish(base() + '/evt', { t: 'ping', from: myId }); decorate(); }, 4000);
  }

  // ---------- kaitkan ke fungsi game ----------
  const _render = renderMission;
  renderMission = function () { _render(); chosen = -1; decorate(); };

  const _select = selectOption;
  selectOption = function (btn, opt, cat) {
    if (online && activeRole() !== role) return;
    const was = answered;
    _select(btn, opt, cat);
    if (online && !was && answered) { chosen = missions[current].options.indexOf(opt); publishState(); }
  };

  const _next = nextMission;
  nextMission = function () {
    _next();
    if (online) { phase = current >= missions.length ? 'report' : 'game'; publishState(); }
  };

  const _restart = restartGame;
  restartGame = function () {
    if (!online) return _restart();
    current = 0; score = 0; stats = { pos: 0, team: 0, resp: 0 }; answered = false; chosen = -1; phase = 'game';
    showScreen('screen-game'); renderMission(); publishState();
  };

  // ---------- buat ruangan / gabung ----------
  const roomLink = () => location.origin + location.pathname + '?room=' + room;

  function insertStatus() {
    if ($('online-status')) return;
    const d = document.createElement('div'); d.id = 'online-status'; d.className = 'online-status';
    document.querySelector('#screen-game .top-bar').after(d);
  }

  $('btn-create-room').onclick = () => {
    room = Math.random().toString(36).slice(2, 8);
    sessionStorage.setItem('kkHost' + room, '1');
    history.replaceState(null, '', '?room=' + room);
    role = 'host'; online = true; phase = 'lobby'; restored = true;
    p1 = $('p1-name').value.trim() || 'Kapten 1'; p2 = ''; p2Id = '';
    $('room-link').textContent = roomLink();
    showScreen('screen-lobby'); insertStatus(); startPing();
    connect(() => publishState());
  };

  $('btn-copy-link').onclick = () =>
    navigator.clipboard.writeText(roomLink()).then(() => { $('lobby-status').textContent = '✅ Link disalin! Kirim ke temanmu.'; });
  $('btn-wa').onclick = () =>
    window.open('https://wa.me/?text=' + encodeURIComponent('Ayo main Petualangan Kapten Kecil bareng aku! ' + roomLink()), '_blank');

  $('btn-join').onclick = () => {
    const name = $('join-name').value.trim() || 'Kapten 2';
    setNet('⏳ Menyambungkan ke teman…');
    publish(base() + '/evt', { t: 'join', from: myId, name });
  };

  if (room) {
    online = true; insertStatus();
    if (sessionStorage.getItem('kkHost' + room)) {           // host membuka ulang halaman
      role = 'host'; phase = 'lobby'; p1 = 'Kapten 1';
      $('room-link').textContent = roomLink();
      showScreen('screen-lobby'); startPing(); connect(() => {});
    } else {                                                  // tamu membuka link undangan
      role = 'guest';
      $('local-box').style.display = 'none';
      $('online-box').style.display = 'none';
      $('join-box').style.display = 'block';
      setNet('⏳ Menghubungkan…'); startPing();
      connect(() => setNet(''));
    }
  }
})();
