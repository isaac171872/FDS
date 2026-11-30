(() => {
  'use strict';

  /* ===================== Configuração ===================== */
  const ITEMS = [
    { id: 'key',    emoji: '🔑', label: 'Chave' },
    { id: 'coffee', emoji: '☕', label: 'Café' },
    { id: 'bag',    emoji: '🧳', label: 'Bagagem' },
    { id: 'map',    emoji: '🗺️', label: 'Mapa' },
    { id: 'towel',  emoji: '🧺', label: 'Toalhas' },
    { id: 'cake',   emoji: '🍰', label: 'Bolo' },
  ];

  const SHIRTS = ['#ef476f', '#ffd166', '#06d6a0', '#118ab2', '#9b5de5', '#f78c6b', '#43aa8b', '#f15bb5'];
  const HAIRS  = ['#4a3426', '#1f1a17', '#c98b3c', '#8a4b2a', '#d9d2c5'];
  const SKINS  = ['#ffdcbc', '#f1c27d', '#c68642', '#8d5524'];

  const BEST_KEY = 'hotelRapido.best';
  const SERVED_PER_LEVEL = 5;   // clientes atendidos para subir de nível
  const MAX_LIVES = 3;
  const QUEUE_SIZE = 2;         // clientes esperando atrás do atual

  /* ===================== Elementos ===================== */
  const $ = (id) => document.getElementById(id);
  const el = {
    scene: $('scene'),
    customer: $('customer'),
    queue: $('queue'),
    items: $('items'),
    coins: $('coins'),
    level: $('level'),
    lives: $('lives'),
    toast: $('toast'),
    soundBtn: $('soundBtn'),
    startScreen: $('startScreen'),
    gameOverScreen: $('gameOverScreen'),
    startBtn: $('startBtn'),
    restartBtn: $('restartBtn'),
    bestStart: $('bestStart'),
    bestEnd: $('bestEnd'),
    finalCoins: $('finalCoins'),
    finalServed: $('finalServed'),
    finalLevel: $('finalLevel'),
    newRecord: $('newRecord'),
  };

  /* ===================== Estado ===================== */
  let state = null;
  let best = loadBest();
  let lastTime = 0;
  let toastTimer = null;

  /* ===================== Som (WebAudio) ===================== */
  let audioCtx = null;
  let soundOn = true;

  function initAudio() {
    if (audioCtx) return;
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) {
      audioCtx = null;
    }
  }

  function beep(freq, dur = 0.12, type = 'sine', vol = 0.12, delay = 0) {
    if (!soundOn || !audioCtx) return;
    const t = audioCtx.currentTime + delay;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + dur);
  }

  const sfx = {
    ok:    () => beep(700, 0.08, 'triangle'),
    serve: () => { beep(660, 0.1, 'triangle'); beep(880, 0.12, 'triangle', 0.12, 0.09); beep(1100, 0.16, 'triangle', 0.12, 0.18); },
    bad:   () => beep(150, 0.25, 'sawtooth', 0.1),
    angry: () => { beep(220, 0.2, 'sawtooth', 0.1); beep(140, 0.3, 'sawtooth', 0.1, 0.15); },
    level: () => { beep(523, 0.12, 'square', 0.08); beep(659, 0.12, 'square', 0.08, 0.12); beep(784, 0.2, 'square', 0.08, 0.24); },
  };

  /* ===================== Utilidades ===================== */
  const rand = (arr) => arr[Math.floor(Math.random() * arr.length)];

  function loadBest() {
    try { return parseInt(localStorage.getItem(BEST_KEY), 10) || 0; }
    catch (e) { return 0; }
  }

  function saveBest(v) {
    try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) { /* ignora */ }
  }

  // Quantos itens estão liberados em cada nível (nível 1 = 3 itens)
  const unlockedCount = (level) => Math.min(ITEMS.length, 2 + level);

  function itemById(id) {
    return ITEMS.find((i) => i.id === id);
  }

  /* ===================== Clientes ===================== */
  function createCustomer() {
    const pool = ITEMS.slice(0, unlockedCount(state.level));
    const wantsTwo = state.level >= 3 && Math.random() < Math.min(0.6, 0.2 + (state.level - 3) * 0.1);
    const count = wantsTwo ? 2 : 1;

    const need = [];
    const options = pool.slice();
    for (let i = 0; i < count; i++) {
      const idx = Math.floor(Math.random() * options.length);
      need.push(options.splice(idx, 1)[0].id);
    }

    const patienceMax = Math.max(3.5, 9 - state.level * 0.6) + (count - 1) * 2.5;

    return {
      need,
      patienceMax,
      patience: patienceMax,
      shirt: rand(SHIRTS),
      hair: rand(HAIRS),
      skin: rand(SKINS),
    };
  }

  function figureHTML(c) {
    return `<div class="figure" style="--c:${c.shirt};--hair:${c.hair};--skin:${c.skin}">
              <div class="head"></div><div class="body"></div>
            </div>`;
  }

  /* ===================== Renderização ===================== */
  function updateHud() {
    el.coins.textContent = state.coins;
    el.level.textContent = state.level;
    el.lives.textContent = '❤️'.repeat(state.lives) + '🖤'.repeat(MAX_LIVES - state.lives);
  }

  function buildItems() {
    el.items.innerHTML = '';
    ITEMS.forEach((item, i) => {
      const btn = document.createElement('button');
      btn.className = 'item';
      btn.dataset.id = item.id;
      btn.innerHTML = `<span class="key">${i + 1}</span>
                       <span class="emoji">${item.emoji}</span>
                       <span class="label">${item.label}</span>`;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        handleItem(item.id);
      });
      el.items.appendChild(btn);
    });
  }

  function updateItems() {
    const n = unlockedCount(state ? state.level : 1);
    [...el.items.children].forEach((btn, i) => {
      btn.classList.toggle('locked', i >= n);
    });
  }

  function renderQueue() {
    el.queue.innerHTML = state.queue.map(figureHTML).join('');
  }

  function renderNeeds() {
    const box = el.customer.querySelector('.needs');
    if (!box) return;
    box.innerHTML = state.current.need
      .map((id) => `<span>${itemById(id).emoji}</span>`)
      .join('');
  }

  function renderCustomer() {
    const c = state.current;
    el.customer.className = 'customer';
    el.customer.innerHTML = `
      <div class="bubble">
        <div class="needs"></div>
        <div class="patience"><i></i></div>
      </div>
      ${figureHTML(c)}`;
    renderNeeds();
    updatePatienceBar();
    void el.customer.offsetWidth; // reinicia a animação
    el.customer.classList.add('enter');
  }

  function updatePatienceBar() {
    const bar = el.customer.querySelector('.patience i');
    if (!bar || !state.current) return;
    const pct = Math.max(0, state.current.patience / state.current.patienceMax);
    bar.style.width = (pct * 100) + '%';
    bar.style.background = pct > 0.5 ? 'var(--green)' : pct > 0.25 ? 'var(--yellow)' : 'var(--red)';
  }

  function floatText(text) {
    const span = document.createElement('span');
    span.className = 'float';
    span.textContent = text;
    span.style.left = (el.customer.offsetLeft + 6) + 'px';
    el.scene.appendChild(span);
    setTimeout(() => span.remove(), 950);
  }

  function toast(text) {
    el.toast.textContent = text;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 1600);
  }

  /* ===================== Fluxo do jogo ===================== */
  function startGame() {
    initAudio();
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();

    state = {
      coins: 0,
      level: 1,
      lives: MAX_LIVES,
      served: 0,
      combo: 0,
      queue: [],
      current: null,
      busy: false,
      running: true,
    };

    state.current = createCustomer();
    for (let i = 0; i < QUEUE_SIZE; i++) state.queue.push(createCustomer());

    el.startScreen.classList.add('hidden');
    el.gameOverScreen.classList.add('hidden');
    el.customer.classList.remove('hidden');

    updateHud();
    updateItems();
    renderQueue();
    renderCustomer();

    lastTime = performance.now();
    requestAnimationFrame(loop);
  }

  function nextCustomer() {
    if (!state.running) return;
    state.current = state.queue.shift();
    state.queue.push(createCustomer());
    state.busy = false;
    renderQueue();
    renderCustomer();
  }

  function handleItem(id) {
    if (!state || !state.running || state.busy) return;

    const idx = state.current.need.indexOf(id);

    if (idx >= 0) {
      state.current.need.splice(idx, 1);
      if (state.current.need.length === 0) {
        serveCustomer();
      } else {
        sfx.ok();
        renderNeeds();
      }
    } else {
      // item errado: perde combo e um pouco de paciência do cliente
      state.combo = 0;
      state.current.patience -= 1;
      sfx.bad();
      el.customer.classList.remove('shake', 'enter');
      void el.customer.offsetWidth;
      el.customer.classList.add('shake');
      updatePatienceBar();
    }
  }

  function serveCustomer() {
    state.busy = true;

    const ratio = Math.max(0, state.current.patience / state.current.patienceMax);
    const bonusSpeed = Math.round(ratio * 10);
    const bonusCombo = Math.min(state.combo, 10) * 2;
    const gain = 10 + bonusSpeed + bonusCombo;

    state.combo++;
    state.coins += gain;
    state.served++;

    floatText('+' + gain + (state.combo > 1 ? ' 🔥x' + state.combo : ''));
    sfx.serve();

    el.customer.classList.remove('enter', 'shake');
    void el.customer.offsetWidth;
    el.customer.classList.add('happy');

    if (state.served % SERVED_PER_LEVEL === 0) {
      const before = unlockedCount(state.level);
      state.level++;
      const after = unlockedCount(state.level);
      let msg = 'Nível ' + state.level + '!';
      if (after > before) msg += ' Novo item: ' + ITEMS[after - 1].emoji;
      toast(msg);
      sfx.level();
      updateItems();
    }

    updateHud();
    setTimeout(nextCustomer, 450);
  }

  function customerLeavesAngry() {
    state.busy = true;
    state.lives--;
    state.combo = 0;

    floatText('😡');
    sfx.angry();

    el.customer.classList.remove('enter', 'shake');
    void el.customer.offsetWidth;
    el.customer.classList.add('angry');

    updateHud();

    if (state.lives <= 0) {
      state.running = false;
      setTimeout(gameOver, 700);
    } else {
      setTimeout(nextCustomer, 550);
    }
  }

  function gameOver() {
    let record = false;
    if (state.coins > best) {
      best = state.coins;
      saveBest(best);
      record = true;
    }

    el.finalCoins.textContent = state.coins;
    el.finalServed.textContent = state.served;
    el.finalLevel.textContent = state.level;
    el.bestEnd.textContent = best;
    el.newRecord.textContent = record ? '🏆 Novo recorde!' : '';
    el.gameOverScreen.classList.remove('hidden');
  }

  /* ===================== Loop principal ===================== */
  function loop(now) {
    if (!state || !state.running) return;

    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    if (!state.busy) {
      state.current.patience -= dt;
      updatePatienceBar();
      if (state.current.patience <= 0) customerLeavesAngry();
    }

    requestAnimationFrame(loop);
  }

  /* ===================== Eventos ===================== */
  el.startBtn.addEventListener('click', startGame);
  el.restartBtn.addEventListener('click', startGame);

  el.soundBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    el.soundBtn.textContent = soundOn ? '🔊' : '🔇';
  });

  document.addEventListener('keydown', (e) => {
    const n = parseInt(e.key, 10);
    if (!state || !state.running || isNaN(n) || n < 1 || n > ITEMS.length) return;
    if (n <= unlockedCount(state.level)) handleItem(ITEMS[n - 1].id);
  });

  /* ===================== Inicialização ===================== */
  buildItems();
  updateItems();
  el.bestStart.textContent = best;
})();
