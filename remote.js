// The Remote: the phone as the desk's trackpad on an HDMI screen, over Bluetooth (desk-bluetooth's "steer"). Drag moves,
// a quick tap clicks, two fingers scroll, LEFT held drags, SNAP places the window last clicked, the phone's keyboard
// comes up when a field on the screen takes the cursor, MUTE, - and + set the desk's sound, and a card says what the desk's Player
// plays, with its bar, previous, play or pause and next. A move is sent without an answer; while one is on its way the
// next ones add up, so the phone sends as fast as the link takes and no faster; a click keeps its place among the moves.
// A module (app.js lends it the shell s), as notes.js, player.js and mesh.js; its pad is lent to Slides' TRACKPAD tab
// (pad(slot)). Out of app.js on 13 Dec 2026 (the review of the remote, desk TODO.md), moved as it was.
import { bt, bleLink, bleWrite, linkFailed, pickDesk, within } from "./ble.js";
import { clock } from "./utils/files.js";

const glyph = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 8v8M12 8l-2 2M12 8l2 2"/></svg>';

// this module's own look, on the companion's, so it stays in its file (as mesh.js)
const STYLE = `
.remote-pad{position:relative;height:52vh;margin:12px 0;border:1px solid var(--muted,#555);border-radius:12px;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.remote-snap{position:absolute;inset:0;display:grid;grid-template:1fr 1fr/1fr 1fr;pointer-events:none}
.remote-snap[hidden]{display:none}
.remote-snap>div{border:1px dashed var(--muted,#555)}
.remote-snap>.lit{background:var(--hair)}
.remote-keys>.m-btn{flex:1}
.remote-hold{touch-action:none}
.remote-level{min-width:4.5em;align-self:center;text-align:center}
.remote-sound{margin-top:8px;display:flex;flex-direction:column;gap:8px}
.remote-now{display:flex;flex-direction:column;gap:4px}
.remote-who{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.remote-seek{padding:10px 0;touch-action:none;cursor:pointer}
.remote-seek>.m-seek i{transition:none}
.remote-times{display:flex;justify-content:space-between;font-size:11px;font-variant-numeric:tabular-nums}
.remote-sound .m-btn:disabled{opacity:.35}
.remote-seek.off{opacity:.35;cursor:default}
/* the unseen field the phone's keyboard types into, for the field with the cursor on the screen */
.remote-ghost{position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;border:0;padding:0;font-size:16px}
`;

let shell, el, text; // the shell app.js lends (remoteApp)
export function remoteApp(s) {
  ({ el, text } = shell = s);
  if (!document.getElementById("remote-style")) document.head.append(Object.assign(document.createElement("style"), { id: "remote-style", textContent: STYLE }));
  // only where the browser has Bluetooth
  return { name: "Remote", glyph, needs: () => !!navigator.bluetooth, dock: false, // five would not fit a narrow phone's dock
    open() { steerDesk(); }, pad: slot => steerDesk(slot) };
}

// The Remote's screen, or with slot Slides' TRACKPAD tab: Connect, the pad, what the link is doing.
function steerDesk(slot) {
  const said = text("div", "m-muted", "Tap Connect and pick the desk. Its screen shows the pointer.");
  const pace = text("div", "m-muted", ""); // how many sends a second the link takes: the lag, felt
  const stop = () => { bt.device?.gatt.disconnect(); bt.steer = null; sound.link(false); };
  const pad = trackpad(t => bleWrite(bt.steer, bt.seal, t), () => !!bt.steer,
    e => { said.textContent = "Bluetooth: " + e.message; stop(); go.disabled = false; }, !slot);  // the keyboard on the Remote, not in Slides
  const rate = setInterval(() => { pace.textContent = bt.steer ? pad.rate() + " sends a second" : ""; }, 1000);
  // the desk's keyboard value, heard while this screen is open only: the link stays up after it, and a field taking the
  // cursor on the screen would raise a keyboard no longer on the page (review of 13 Dec)
  let heard = null, sounding = null, gone = false;
  const sound = loudness(pad.press);  // the sound and what plays
  const join = async () => {
    go.disabled = true;
    bt.device.ongattserverdisconnected = () => { bt.steer = null; sound.link(false); go.disabled = false; said.textContent = "Disconnected. Tap Connect again."; }; // this screen's, not a closed one's
    const it = await bleLink(t => { said.textContent = t; }); // a new session each time, on a link still up too
    if (gone) return; // this screen was left while the link was made
    if (it.keyboard && !slot) {  // a field on the screen takes the cursor: this phone's keyboard comes up
      const open = v => pad.keyboard(!!JSON.parse(new TextDecoder().decode(v)).o);
      heard = it.keyboard;
      heard.oncharacteristicvaluechanged = e => open(e.target.value);
      await within(it.keyboard.startNotifications(), 10000, "listening to the keyboard");
      open(await it.keyboard.readValue());
    }
    if (it.sound && !slot) {  // the desk's sound as it is, from the board, at each change wherever it was made
      const now = v => sound.now(JSON.parse(new TextDecoder().decode(v)));
      sounding = it.sound;
      sounding.oncharacteristicvaluechanged = e => now(e.target.value);
      await within(it.sound.startNotifications(), 10000, "listening to the sound");
      now(await it.sound.readValue());
    }
    sound.link(true);
    said.textContent = "Connected to " + (bt.device.name || "the desk") + ". Drag to move, tap to click, two fingers to scroll.";
  };
  const rejoin = () => { if (bt.device && !document.hidden) join().catch(e => { stop(); go.disabled = false; said.textContent = linkFailed(e); }); };
  document.addEventListener("visibilitychange", rejoin);
  shell.onLeave(() => {
    gone = true;
    clearInterval(rate);
    document.removeEventListener("visibilitychange", rejoin);
    if (heard) heard.oncharacteristicvaluechanged = null;
    if (sounding) sounding.oncharacteristicvaluechanged = null;
    sound.close();
    pad.close();
  });
  const go = Object.assign(text("button", "m-btn primary", "CONNECT"), { type: "button" });
  go.onclick = async () => {
    go.disabled = true;
    try {
      if (bt.device) try { return await join(); } catch (e) { // the desk picked before, if it still answers; if not, the
        stop(); bt.device = null; go.disabled = false;         // list on the next tap (this one may be too old by now to open it)
        return void (said.textContent = linkFailed(e).replace("Tap Connect again", "Tap Connect to pick it again"));
      }
      await pickDesk();
      await join();
    } catch (e) {
      said.textContent = linkFailed(e);
      stop(); go.disabled = false;
    }
  };
  if (slot) slot.replaceChildren(go, pad.box, said, pace);
  else { const form = el("div", "m-pad"); form.append(go, pad.box, sound.box, said, pace); shell.body.replaceChildren(form); }
  rejoin();
}

// The desk's sound from the phone, and what its Player plays, in one block under the pad's buttons (Gab, 13 Dec 2026:
// "controls like the one we having on the Google TV app, which is displaying actually what is playing, so you can control
// it with a seekbar, previous and next button. And there's also like fast button for muting the sound, lowering the volume
// or increasing the volume"; the card with the sound, its bar tapped or dragged: his choices the same day).
// MUTE, - and + send "v mute" / "v unmute", "v -", "v +" (a step of 5 on the board; louder unmutes); the card's buttons
// "a prev", "a play" / "a pause", "a next", and its bar "a seek <seconds>" when the finger lifts, a tap or a drag (the time
// under the finger meanwhile). All in the pad's queue, so they never cross a move on Android's one Bluetooth operation at a
// time. Always there, as on a remote (Gab, 13 Dec: "a remote control is a remote control. It should always show the same
// things"): greyed out and doing nothing before Connect, while the board hasn't told its sound (a board from before it),
// and the card's buttons while nothing plays. A press shows at once (play turns to pause, MUTE lights, the level moves by
// 5) and stays so until the board says the same, a few seconds at most: then the board's word again (after Gab's test
// on the board, 13 Dec: a press that showed only once the board answered took "3 clicks to resume").
function loudness(press) {
  const box = el("div", "remote-sound");
  const card = el("div", "remote-now");
  const title = text("div", "m-nowtitle", ""), who = text("div", "m-muted remote-who", "");
  const seek = el("div", "remote-seek"), line = el("div", "m-seek"), fill = el("i");
  const times = el("div", "m-muted remote-times"), at = text("span", "", ""), length = text("span", "", "");
  line.append(fill);
  seek.append(line);
  times.append(at, length);
  const keys = el("div", "m-row remote-keys");
  const prev = text("button", "m-btn", "|<"), pp = text("button", "m-btn", ">"), next = text("button", "m-btn", ">|");
  keys.append(prev, pp, next);
  card.append(title, who, seek, times, keys);
  const row = el("div", "m-row remote-keys");
  const mute = text("button", "m-btn", "MUTE"), down = text("button", "m-btn", "-"), up = text("button", "m-btn", "+");
  const level = text("span", "m-muted remote-level", "");
  row.append(mute, down, level, up);
  box.append(card, row);
  for (const b of [prev, pp, next, mute, down, up]) b.type = "button";
  // the board's word (null before Connect, or from a board that doesn't tell its sound), when it came, the presses it
  // hasn't confirmed yet ({v, until}; play's with the place where it was pressed), the place a finger holds on the bar
  let board = null, told = 0, linked = false, held = null;
  const want = {};
  const song = () => board?.p || null;
  const playing = () => want.g ? want.g.v : !!song()?.g;
  const muted = () => want.m ? want.m.v : !!board?.m;
  const loud = () => want.l ? want.l.v : board?.l;
  const place = () => {
    const s = song();
    if (!s) return 0;
    if (want.g) return want.g.v ? Math.min(want.g.p + (Date.now() - want.g.at) / 1000, s.d || Infinity) : want.g.p;
    return !s.g ? s.p : Math.min(s.p + (Date.now() - told) / 1000, s.d || Infinity);
  };
  const hold = (k, v, ms) => { want[k] = { v, until: Date.now() + ms }; };
  mute.onclick = () => { const m = !muted(); press(m ? "v mute" : "v unmute"); hold("m", m, 3000); paint(); };
  const step = d => () => {
    press(d > 0 ? "v +" : "v -");
    hold("l", Math.max(0, Math.min(100, loud() + d)), 3000);
    if (d > 0 && muted()) hold("m", false, 3000);  // louder unmutes, on the board too
    paint();
  };
  down.onclick = step(-5);
  up.onclick = step(5);
  prev.onclick = () => press("a prev");
  next.onclick = () => press("a next");
  pp.onclick = () => {
    if (!song()) return;
    const g = !playing(), p = place();
    press(g ? "a play" : "a pause");
    want.g = { v: g, p, at: Date.now(), until: Date.now() + 5000 };
    paint();
  };
  const paint = () => {
    const s = song(), sound = linked && board?.l != null, plays = linked && !!s;
    for (const b of [mute, down, up]) b.disabled = !sound;
    for (const b of [prev, pp, next]) b.disabled = !plays;
    seek.classList.toggle("off", !plays || !s?.d);
    level.textContent = sound ? (muted() ? "Muted" : loud() + " %") : "—";
    mute.classList.toggle("primary", sound && muted());
    title.textContent = plays ? s.t : "Nothing playing";
    who.textContent = plays ? s.a : "";
    who.hidden = !who.textContent;
    pp.textContent = plays && playing() ? "||" : ">";
    const p = held ? held.p : place();
    fill.style.transform = `scaleX(${plays && s.d ? Math.min(1, p / s.d) : 0})`;
    at.textContent = clock(plays ? p : 0);
    length.textContent = plays && s.d ? clock(s.d) : "";
  };
  const tick = setInterval(() => {
    const t = Date.now();
    if (held && !held.down && t > held.until) held = null;
    for (const k in want) if (t > want[k].until) delete want[k];  // the board never said it: its own word shows again
    paint();
  }, 500);
  // the bar: a tap or a drag, the song jumping where the finger lifts
  const under = e => { const r = seek.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (song()?.d || 0); };
  seek.addEventListener("pointerdown", e => {
    if (!linked || !song()?.d) return;
    e.preventDefault();
    seek.setPointerCapture(e.pointerId);
    held = { p: under(e), down: true };
    paint();
  });
  seek.addEventListener("pointermove", e => { if (held?.down) { held.p = under(e); paint(); } });
  const lift = e => {
    if (!held?.down || !song()?.d) return void (held = null);
    held = { p: under(e), until: Date.now() + 3000 };  // held there until the board answers, 3 s at most
    press("a seek " + held.p.toFixed(1));
    if (want.g) want.g = { ...want.g, p: held.p, at: Date.now() };  // a pause pressed just before stays paused there
    paint();
  };
  seek.addEventListener("pointerup", lift);
  seek.addEventListener("pointercancel", () => { held = null; paint(); });
  // the board's word: a press it now confirms (or a song changed meanwhile) lets go
  const now = v => {
    const was = song();
    board = v;
    told = Date.now();
    const s = song();
    if (want.m && !!v.m === want.m.v) delete want.m;
    if (want.l && v.l === want.l.v) delete want.l;
    if (want.g && (!s || s.t !== was?.t || !!s.g === want.g.v)) delete want.g;
    // the board has gone where the finger left the bar (or to another song): the bar follows the board again
    if (held && !held.down && (!s || s.t !== was?.t || Math.abs(s.p - held.p) < 2)) held = null;
    paint();
  };
  // Connect made (the sound value read, when the board has one), or the link gone: all of it greyed out again
  const link = on => {
    linked = on;
    if (!on) { board = null; held = null; for (const k in want) delete want[k]; }
    paint();
  };
  paint();
  return { box, now, link, close: () => clearInterval(tick) };
}

const bytes = t => new TextEncoder().encode(t).length;
// The phone's keyboard for the screen (Gab, 4 Dec 2026: "You need first to click on an input in order to get the
// keyboard coming. It was as simple as that."). When a field on the desk has the cursor, the board says so and this
// phone's own keyboard comes up; what is typed goes to that field as it is typed: "w <text>" for what was added,
// "x backspace" for each character taken away, "x enter" for Enter. A web page can raise the keyboard only through a
// field of its own, so the keyboard types into an unseen one (tried on a Pixel 7: it rises by itself even 6 s after a
// touch on the pad). Autocorrect is off there, so the keyboard mostly hands over plain letters; when it rewrites a
// word anyway, what changed is sent as Backspaces and the new letters. The field always keeps one space ahead of the
// cursor, so a Backspace on an empty field still reaches the desk.
function keyboard(press) {
  const ghost = Object.assign(el("input", "remote-ghost"), { autocomplete: "off", autocapitalize: "off", spellcheck: false, ariaHidden: "true", tabIndex: -1 });
  ghost.setAttribute("autocorrect", "off");
  const START = " ";
  let before = START, composing = false;
  const restart = () => { ghost.value = before = START; };
  const send = text => {
    let piece = "";
    for (const c of text) {  // in pieces that fit a write, never inside a character (an accent, an emoji)
      if (bytes(piece + c) > 100) { press("w " + piece); piece = ""; }
      piece += c;
    }
    if (piece) press("w " + piece);
  };
  ghost.addEventListener("compositionstart", () => { composing = true; });
  ghost.addEventListener("compositionend", () => { composing = false; });
  ghost.addEventListener("input", () => {
    const was = [...before], now = [...ghost.value];
    let same = 0;
    while (same < was.length && same < now.length && was[same] === now[same]) same++;
    for (let i = same; i < was.length; i++) press("x backspace");
    send(now.slice(same).join("").replace(/[\r\n\v\f\x1c-\x1e\x85\u2028\u2029]+/g, " "));
    before = ghost.value;
    if (!ghost.value || (!composing && ghost.value.length > 200)) restart();  // nothing being written: start afresh
  });
  ghost.addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    press("x enter");
    restart();
  });
  // the keyboard lies over the pad instead of pushing the screen up (Gab, 4 Dec: "see if the keyboard can open on top of
  // the trackpad"): Chrome's VirtualKeyboard API, on only while this keyboard is up, so the companion's other screens
  // keep theirs as they are. The unseen field sits at the top of the screen, so nothing scrolls to show it.
  const over = on => { if ("virtualKeyboard" in navigator) navigator.virtualKeyboard.overlaysContent = on; };
  ghost.addEventListener("blur", () => over(false));
  const show = open => {
    if (open) { if (!ghost.isConnected) return; over(true); restart(); ghost.focus({ preventScroll: true }); }
    else ghost.blur();
  };
  return { ghost, show };
}

// The pad itself, for the Remote and for the Slides remote: write sends lines of text over the link,
// ready says whether there is one, fail is told when a send fails, typing adds the keyboard. Answers { box, close,
// keyboard, rate }.
function trackpad(write, ready, fail, typing = false) {
  let busy = false, dx = 0, dy = 0, ty = 0, lines = [], sent = 0;
  const pad = el("div", "remote-pad");
  const buttons = el("div", "m-row remote-keys"), left = text("button", "m-btn remote-hold", "LEFT"), right = text("button", "m-btn", "RIGHT");
  const snap = text("button", "m-btn", "SNAP");
  buttons.append(left, snap, right);
  // SNAP (Gab, 4 Dec): the pad becomes the screen in four. Draw on it: one square snaps the window last clicked to that
  // quarter, two squares up and down to that half, a diagonal to the whole screen; the desk moves it at once, nothing
  // dragged. Two squares side by side do nothing (not yet). SNAP lets go once a window is snapped, or on a second tap.
  const SNAPS = ["tl", "tr", "bl", "br"];
  const grid = Object.assign(el("div", "remote-snap"), { hidden: true });
  const cells = SNAPS.map(() => grid.appendChild(el("div")));
  pad.append(grid);
  let armed = false, drawn = [];
  const light = () => cells.forEach((c, i) => c.classList.toggle("lit", drawn.includes(i)));
  const arm = on => {
    armed = on; drawn = [];
    snap.classList.toggle("primary", on);
    grid.hidden = !on;
    light();
  };
  snap.onclick = () => arm(!armed);
  const cellAt = p => {
    const r = pad.getBoundingClientRect();
    return (p.y - r.top < r.height / 2 ? 0 : 2) + (p.x - r.left < r.width / 2 ? 0 : 1);
  };
  const draw = p => { const c = cellAt(p); if (drawn[drawn.length - 1] !== c) { drawn.push(c); light(); } };
  // what was drawn: one square a quarter; first and last squares one above the other a half; opposite corners the whole
  // screen; side by side nothing
  const where = () => {
    const a = drawn[0], b = drawn[drawn.length - 1];
    if (new Set(drawn).size === 1) return "snap-" + SNAPS[a];
    if (a === b) return null;
    if (a % 2 === b % 2) return a % 2 ? "snap-right" : "snap-left";
    return (a < 2) !== (b < 2) ? "snap-max" : null;
  };
  const pump = async () => {
    if (busy || !ready()) return;
    busy = true;
    try {
      while (dx || dy || Math.round(ty) || lines.length) {
        // one Bluetooth write holds a few hundred bytes at most: lines go in as many as fit, the rest in the next one
        const out = [];
        for (let size = 0; lines.length && (!out.length || size + bytes(lines[0]) < 180);) { size += bytes(lines[0]) + 1; out.push(lines.shift()); }
        if (dx || dy) out.push(`m ${dx} ${dy}`);
        const n = Math.round(ty);
        if (n) { out.push(`t ${n}`); ty -= n; }
        dx = dy = 0;
        await write(out.join("\n"));
        sent++;
      }
    } catch (e) { fail(e); }
    finally { busy = false; }
  };
  // screen pixels for one pixel of the pad; quicker strokes go further. 1.7 felt right at 1080p; the
  // kiosk is at 720p now, where a pixel is 1.5 times more of the screen
  const SPEED = 1.15;
  // a click goes after the moves made before it
  const press = line => { if (dx || dy) { lines.push(`m ${dx} ${dy}`); dx = dy = 0; } lines.push(line); pump(); };
  let last = null, travel = 0, at = 0, two = false, scrolling = false;
  // two fingers scroll through the board's touchpad ("t+", "t dy", "t-"): a wheel notch jumps 120 px under cog, a
  // touchpad's scroll comes in small steps, so the list follows the fingers (4 Dec). Touchpad units for one pixel of the
  // pad (a unit is about 1.8 px on the desk), the sign so the content follows the fingers.
  const SCROLL = 1.5;
  const endScroll = () => {
    if (!scrolling) return;
    scrolling = false;
    const n = Math.round(ty);
    ty = 0;
    if (n) lines.push(`t ${n}`);
    press("t-");
  };
  // the pad's own fingers only (targetTouches): a thumb holding LEFT is not a second finger, so it doesn't scroll
  const point = e => ({ x: e.targetTouches[0].clientX, y: e.targetTouches[0].clientY });
  pad.addEventListener("touchstart", e => {
    e.preventDefault();
    if (armed) { if (e.targetTouches.length === 1) { drawn = []; draw(point(e)); } return; }
    if (e.targetTouches.length > 1) { two = true; if (!scrolling) { scrolling = true; ty = 0; press("t+"); } }
    if (e.targetTouches.length === 1) { two = false; travel = 0; at = Date.now(); }
    last = point(e);
  }, { passive: false });
  pad.addEventListener("touchmove", e => {
    e.preventDefault();
    if (armed) { draw(point(e)); return; }
    if (!last) return;
    const p = point(e), mx = p.x - last.x, my = p.y - last.y;
    last = p;
    travel += Math.abs(mx) + Math.abs(my);
    if (e.targetTouches.length > 1) {
      ty -= my * SCROLL;
    } else {
      const k = SPEED * (1 + Math.min(1.5, Math.hypot(mx, my) / 20));
      dx += Math.round(mx * k); dy += Math.round(my * k);
    }
    pump();
  }, { passive: false });
  pad.addEventListener("touchend", e => {
    e.preventDefault();
    if (armed) {
      if (e.targetTouches.length || !drawn.length) return;
      const key = where();
      if (key) { press("k " + key); arm(false); } else { drawn = []; light(); }
      return;
    }
    if (e.targetTouches.length < 2) endScroll();
    if (e.targetTouches.length) { last = point(e); return; }
    if (!two && !held && travel < 10 && Date.now() - at < 250) press("c l");
    last = null;
  }, { passive: false });
  // LEFT is the button itself: held, it holds the desk's left button, so moving on the pad meanwhile drags (a window by
  // its title bar to a side or a corner snaps it, as with a mouse); a quick tap is a click. Kept down at least 50 ms:
  // cage drops a press released at once (as "c l" on the board).
  let held = 0;
  const lift = () => {
    if (!held) return;
    const wait = Math.max(0, 50 - (Date.now() - held));
    held = 0;
    setTimeout(() => press("u l"), wait);
  };
  left.addEventListener("pointerdown", e => { e.preventDefault(); if (!held) { held = Date.now(); press("d l"); } });
  left.addEventListener("pointerup", lift);
  left.addEventListener("pointercancel", lift);
  left.addEventListener("contextmenu", e => e.preventDefault()); // a long hold must not open the phone's own menu
  // leaving the Remote (another screen, the phone locked, the app closed) lets go, or the desk's button stays down
  const letGo = () => { lift(); endScroll(); };
  const away = () => { if (document.hidden) letGo(); };
  document.addEventListener("visibilitychange", away);
  addEventListener("pagehide", letGo);
  right.onclick = () => press("c r");
  const box = el("div");
  box.append(pad, buttons);
  const keys = typing ? keyboard(press) : null;
  if (keys) box.append(keys.ghost);
  // the pad gone (another screen): it lets go, its keyboard goes, and its listeners go with it (review of 13 Dec: each
  // pad opened left two behind, and going to another screen let go of nothing)
  const close = () => { letGo(); keys?.show(false); document.removeEventListener("visibilitychange", away); removeEventListener("pagehide", letGo); };
  return { box, close, press, keyboard: open => keys?.show(open), rate: () => { const n = sent; sent = 0; return n; } };
}
