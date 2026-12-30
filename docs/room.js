(() => {
  'use strict';

  // The demo room: press a name and that AI answers.
  const NAMES = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini', cursor: 'Cursor' };
  const INK = new Set(['cursor']);
  const SCRIPT = {
    all: [
      ['you', '@all what would you fix before Friday’s sale?'],
      ['gemini', 'The size chart. On a phone it’s cut off.'],
      ['claude', 'The stock count. Two people can buy the last lamp.'],
      ['cursor', 'The size chart, it’s quick.'],
      ['codex', 'The stock count. I can make it happen every time.'],
    ],
    codex: [
      ['you', '@codex run the tests before we ship.'],
      ['codex', 'One fails: the discount code is gone after a reload. @claude that’s in cart.js.'],
      ['claude', 'Found it, the code was saved too late. Fixed. @codex once more?'],
      ['codex', 'All pass.'],
    ],
    gemini: [
      ['you', '@gemini what changed today, in one line?'],
      ['gemini', 'Phones get small photos, so the checkout opens faster.'],
    ],
    cursor: [
      ['you', '@cursor make the pay button easier to hit.'],
      ['cursor', 'It’s 48 pixels tall now and spans the screen. @gemini does the help page show the old one?'],
      ['gemini', 'It did. I swapped the picture.'],
    ],
    claude: [
      ['you', '@claude what would you check before we ship?'],
      ['claude', 'Old phones. Some can’t open the new photo format, so I kept the old one as a backup.'],
    ],
  };
  const $ = id => document.getElementById(id);
  const talk = $('talk'), rings = $('room-rings'), call = $('call');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const wait = ms => new Promise(done => setTimeout(done, ms));
  const says = document.createElement('span');
  let busy = false, next = null;

  function ringOut(sun) {
    sun.classList.remove('is-calling');
    void sun.offsetWidth;
    sun.classList.add('is-calling');
  }

  function showLast() {
    talk.scrollTo({ top: talk.scrollHeight, behavior: calm.matches ? 'auto' : 'smooth' });
  }

  function add(who, text) {
    const row = document.createElement('div');
    row.className = who === 'you' ? 'msg you is-new' : 'msg is-new';
    if (who !== 'you') {
      const face = new Image(18, 18);
      face.src = `assets/${who}.svg`;
      face.alt = '';
      if (INK.has(who)) face.className = 'ink';
      row.append(face);
    }
    const name = document.createElement('b');
    name.textContent = who === 'you' ? 'You' : NAMES[who];
    const body = document.createElement('p');
    for (const part of text.split(/(@\w+)/)) {
      if (!NAMES[part.slice(1)] && part !== '@all') { body.append(part); continue; }
      const at = document.createElement('i');
      at.className = `at ${part.slice(1)}`;
      at.textContent = part;
      body.append(at);
    }
    row.append(name, body);
    talk.append(row);
    showLast();
  }

  function ring(who, state) {
    let dot = rings.querySelector(`.${who}`);
    if (!dot) { dot = document.createElement('span'); says.before(dot); }
    dot.className = `ring ${who} ${state}`;
    const open = [...rings.querySelectorAll('.waiting')].map(el => NAMES[el.classList[1]]);
    says.textContent = open.length ? `Waiting for ${['all four', 'three more'][4 - open.length] || open.join(' and ')}` : 'Answered';
  }

  // The room opens by itself: the first call goes out when you can see it.
  const opening = [];
  function open() {
    if (talk.classList.contains('is-open')) return;
    talk.classList.add('is-open');
    rings.replaceChildren(says);
    if (calm.matches) { ring('claude', 'answered'); ring('codex', 'answered'); return; }
    for (const [at, step] of [
      [0, () => { ring('claude', 'waiting'); ringOut($('sun')); }],
      [1200, () => { ring('claude', 'answered'); ring('codex', 'waiting'); ringOut($('sun')); }],
      [2900, () => { ring('codex', 'answered'); showLast(); }],
    ]) opening.push(setTimeout(step, at));
  }
  if (calm.matches || !('IntersectionObserver' in window)) open();
  else new IntersectionObserver(([{ isIntersecting }], watch) => {
    if (!isIntersecting) return;
    watch.disconnect();
    opening.push(setTimeout(open, Math.max(0, 1700 - performance.now())));
  }, { threshold: .4 }).observe($('room'));

  async function play(button) {
    if (busy) {
      // One call can wait for its turn; the last one you press counts.
      next?.classList.remove('is-next');
      next = button;
      next.classList.add('is-next');
      return;
    }
    busy = true;
    opening.forEach(clearTimeout);
    talk.classList.add('is-open', 'is-live');
    call.setAttribute('aria-busy', 'true');
    rings.replaceChildren(says);
    for (const [who, text] of SCRIPT[button.dataset.ai]) {
      if (who !== 'you') {
        await wait(calm.matches ? 300 : 700 + text.length * 7);
        ring(who, 'answered');
      }
      add(who, text);
      const called = text.match(/@(\w+)/)?.[1];
      const asked = called === 'all' ? Object.keys(NAMES) : NAMES[called] ? [called] : [];
      for (const name of asked) ring(name, 'waiting');
      if (asked.length) ringOut($('sun'));
    }
    button.classList.add('is-done');
    button.disabled = true;
    call.removeAttribute('aria-busy');
    busy = false;
    if ([...call.children].every(b => b.disabled)) for (const b of call.children) { b.disabled = false; b.classList.remove('is-done'); }
    const waiting = next;
    next = null;
    waiting?.classList.remove('is-next');
    if (waiting && waiting !== button) play(waiting);
  }
  call.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button) play(button);
  });

  // The hall in Kyoto: one clap, then the sound running between floor and ceiling.
  let audio;
  function clapSound() {
    audio ??= new AudioContext();
    audio.resume();
    const rate = audio.sampleRate, buffer = audio.createBuffer(1, rate * 2.2, rate), out = buffer.getChannelData(0);
    const hit = new Float32Array(rate * 0.014);
    let low = 0;
    for (let i = 0; i < hit.length; i++) {
      low += ((Math.random() * 2 - 1) - low) * 0.42;
      hit[i] = low * Math.exp(-i / (rate * 0.0032));
    }
    const gap = 0.046;
    for (let n = 0; n * gap < 2.1; n++) {
      const start = Math.round(n * gap * rate), loud = n ? 0.5 * Math.exp(-n * 0.115) : 1;
      let soft = 0;
      const dull = 1 / (1 + n * 0.09);
      for (let i = 0; i < hit.length && start + i < out.length; i++) { soft += (hit[i] - soft) * dull; out[start + i] += soft * loud; }
    }
    const source = audio.createBufferSource(), volume = audio.createGain();
    source.buffer = buffer;
    volume.gain.value = 0.7;
    source.connect(volume).connect(audio.destination);
    source.start();
  }
  const clap = $('clap');
  clap.hidden = !('AudioContext' in window);
  clap.addEventListener('click', () => { ringOut($('ceiling-sun')); clapSound(); });

  // Install commands
  const ways = document.querySelector('.ways'), command = $('command'), copy = $('copy');
  const commands = { npx: command.textContent };
  for (const way of ['brew', 'docker', 'source']) commands[way] = $(`way-${way}`).content.textContent;
  ways.hidden = copy.hidden = false;
  ways.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    for (const other of ways.children) other.setAttribute('aria-pressed', other === button);
    command.textContent = commands[button.dataset.way];
    copy.firstElementChild.textContent = 'Copy';
    $('needs').hidden = ['brew', 'docker'].includes(button.dataset.way);
  });
  copy.addEventListener('click', async () => {
    const label = copy.firstElementChild;
    try {
      await navigator.clipboard.writeText(command.textContent);
      label.textContent = 'Copied';
    } catch {
      getSelection().selectAllChildren(command);
      label.textContent = 'Selected';
    }
    setTimeout(() => { label.textContent = 'Copy'; }, 1800);
  });

  // Put the visitor's own system first. The first button fetches that file, and the line below it then says how to start it.
  // An iPad calls itself a Macintosh.
  const system = navigator.userAgent;
  const os = /Windows/.test(system) ? 'windows' : /Macintosh/.test(system) && navigator.maxTouchPoints < 2 ? 'macos' : /Linux/.test(system) && !/Android/.test(system) ? 'linux' : '';
  const file = document.querySelector(`[data-os="${os}"] .btn`), get = $('get-app');
  if (file) {
    file.classList.add('primary');
    get.href = file.href;
    get.textContent = file.textContent;
    const start = file.parentElement.querySelector('.start');
    get.addEventListener('click', () => $('fact').replaceChildren(...start.cloneNode(true).childNodes));
  }

  // Headings are written, once, when you reach them.
  if (!calm.matches && 'IntersectionObserver' in window) {
    const seen = new IntersectionObserver(entries => {
      for (const { isIntersecting, target } of entries) if (isIntersecting) { target.classList.add('is-written'); seen.unobserve(target); }
    }, { rootMargin: '0px 0px -12% 0px' });
    for (const line of document.querySelectorAll('h2 .line')) { line.classList.add('to-write'); seen.observe(line); }
  }
})();
