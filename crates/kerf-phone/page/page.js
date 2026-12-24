'use strict';
// The page on the phone: a photo and words for Kerf, nothing else. It has no way to the machine.
// Plain JavaScript without modules or anything that asks for HTTPS: it comes over HTTP in the own network.

const T = {
  de: {
    title: 'An Kerf senden',
    camera: 'Foto machen',
    cameraAgain: 'Neues Foto',
    gallery: 'Bild auswählen',
    remove: 'Ohne Foto',
    picture: 'Dein Foto',
    words: 'Was das Foto nicht sagt',
    example: 'z. B. Löcher für M8',
    wordsOnly: 'Teil beschreiben',
    exampleOnly: 'Geht auch ohne Foto, z. B. Ring 200 außen, 120 innen',
    speak: 'Diktieren: Mikrofon der Tastatur antippen',
    send: 'Senden',
    sending: 'Wird gesendet …',
    looking: 'Verbinde …',
    on: 'Verbunden',
    off: 'Nicht verbunden',
    arrived: 'In Kerf angekommen',
    goOn: 'Am Rechner findest du es unter „Zeichnen“ bei „Teil beschreiben“.',
    again: 'Noch eins senden',
    tip: 'Leg diese Seite auf den Startbildschirm, dann brauchst du den QR-Code nicht mehr.',
    unreachable: 'Kerf ist nicht erreichbar. Läuft es, und ist das Handy im selben WLAN?',
    unpaired: 'Dieses Handy ist nicht mehr gekoppelt. Tippe in Kerf bei „Teil beschreiben“ auf „Vom Handy“ und scanne den Code.',
    unreadable: 'Dieses Bild lässt sich nicht öffnen. Nimm ein anderes.',
    failed: 'Das hat nicht geklappt. Versuch es noch einmal.',
  },
  en: {
    title: 'Send to Kerf',
    camera: 'Take a photo',
    cameraAgain: 'New photo',
    gallery: 'Choose a picture',
    remove: 'Without photo',
    picture: 'Your photo',
    words: 'What the photo does not say',
    example: 'e.g. holes for M8',
    wordsOnly: 'Describe the part',
    exampleOnly: 'Works without a photo too, e.g. ring 200 outside, 120 inside',
    speak: 'To dictate, tap the microphone on the keyboard',
    send: 'Send',
    sending: 'Sending …',
    looking: 'Connecting …',
    on: 'Connected',
    off: 'Not connected',
    arrived: 'It is in Kerf',
    goOn: 'On the computer it is under “Draw”, in “Describe the part”.',
    again: 'Send another one',
    tip: 'Add this page to the home screen, then you no longer need the QR code.',
    unreachable: 'Kerf cannot be reached. Is it running, and is the phone on the same Wi-Fi?',
    unpaired: 'This phone is no longer paired. In Kerf tap “From phone” in “Describe the part” and scan the code.',
    unreadable: 'This picture cannot be opened. Take another one.',
    failed: 'That did not work. Try again.',
  },
};
// A text a language does not have yet shows in English.
const t = { ...T.en, ...T[document.documentElement.lang] };
const $ = (id) => document.getElementById(id);
for (const e of document.querySelectorAll('[data-t]')) e.textContent = t[e.dataset.t];
$('picture').alt = t.picture;
$('remove').setAttribute('aria-label', t.remove);

/** The key from the QR code. It stands behind the #, which no browser sends or puts into a referrer. */
const key = location.hash.slice(1);

/** Longest side sent (px), as Kerf itself takes it. */
const LONGEST = 2000;
/** The photo as JPEG data URL. */
let photo = null;
let busy = false;
/** Whether Kerf answers: '' not known yet, 'on', 'away', 'unpaired'. */
let link = '';
/** What went wrong with the photo or with sending. The link has its own words, neither wipes the other. */
let fault = '';

/** Only what changed: a screen reader says it once. */
function put(id, text) {
  if ($(id).textContent !== text) $(id).textContent = text;
  $(id).hidden = !text;
}
function show() {
  const ready = !!photo || !!$('words').value.trim();
  document.body.className = [photo && 'has', ready && 'ready', link === 'unpaired' && 'unpaired'].filter(Boolean).join(' ');
  $('state').className = link === 'on' ? 'on' : link ? 'off' : '';
  put('state', link === 'on' ? t.on : link ? t.off : t.looking);
  put('unpaired', link === 'unpaired' ? t.unpaired : '');
  put('trouble', fault || (link === 'away' ? t.unreachable : ''));
  put('label', photo ? t.words : t.wordsOnly);
  $('words').placeholder = photo ? t.example : t.exampleOnly;
  $('shown').hidden = !photo;
  if (photo) $('picture').src = photo;
  else $('picture').removeAttribute('src');
  $('camera').querySelector('span').textContent = photo ? t.cameraAgain : t.camera;
  $('send').disabled = busy || !ready;
  $('send').textContent = busy ? t.sending : t.send;
}

/** One request with a time limit; null if nobody answers. */
async function ask(path, body, ms) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  try {
    return await fetch(path, { method: body ? 'POST' : 'GET', headers: { 'X-Kerf-Key': key }, body, signal: stop.signal, cache: 'no-store' });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** What an answer says about the link. */
function heard(res) {
  const was = link;
  link = !res ? 'away' : res.status === 403 ? 'unpaired' : 'on';
  if (link === 'unpaired' && was !== link) scrollTo(0, 0);
}
async function hello() {
  heard(await ask('hello', undefined, 4000));
  show();
}
/** Kerf may be started, or the Wi-Fi back, while the page is open. */
setInterval(() => link === 'away' && !busy && document.visibilityState === 'visible' && hello(), 5000);

/** Smaller and drawn anew: quicker to send, and the place and time in the file stay on the phone. */
async function read(file) {
  const url = URL.createObjectURL(file);
  try {
    // An <img> turns the picture upright by itself, in every browser.
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, LONGEST / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    const out = c.toDataURL('image/jpeg', 0.85);
    if (!out.startsWith('data:image/jpeg')) throw new Error('no JPEG');
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function picked(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    photo = await read(file);
    fault = '';
  } catch {
    fault = t.unreadable;
  }
  show();
}

async function send() {
  if (busy) return;
  busy = true;
  fault = '';
  show();
  const res = await ask('send', JSON.stringify({ photo: photo && photo.slice(photo.indexOf(',') + 1), text: $('words').value.trim() }), 60000);
  busy = false;
  heard(res);
  if (res && res.ok) {
    photo = null;
    $('words').value = '';
    at('done');
    $('done').querySelector('h2').focus();
  } else {
    if (link === 'on') fault = t.failed;
  }
  show();
}

function at(where) {
  $('write').hidden = $('foot').hidden = where !== 'write';
  $('done').hidden = where !== 'done';
}

$('camera').onclick = () => $('from-camera').click();
$('gallery').onclick = () => $('from-gallery').click();
$('from-camera').onchange = $('from-gallery').onchange = picked;
$('remove').onclick = () => {
  photo = null;
  show();
};
$('words').oninput = show;
// Tapped, it opens the keyboard it speaks of.
$('speak').onclick = () => $('words').focus();
$('send').onclick = send;
$('again').onclick = () => at('write');
// The phone was in a pocket meanwhile, or the code was scanned again.
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && !busy && hello());
addEventListener('hashchange', () => location.reload());

show();
hello();
