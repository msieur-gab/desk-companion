// The desk over Bluetooth (desk-bluetooth on the board): where it is, a WiFi given to it, and the link the Remote and
// Slides share, each step in its time. Out of app.js on 13 Dec 2026 (the review of the remote, desk TODO.md).
import * as trust from "./trust.js";

// ---- where the desk is: ask it over Bluetooth, it says on any WiFi (desk-bluetooth) ----
const BT_SERVICE = "d35c0001-5e5a-4d3e-9b1f-6c0de5c0de01", BT_WHERE = "d35c0002-5e5a-4d3e-9b1f-6c0de5c0de01";
const BT_SESSION = "d35c0006-5e5a-4d3e-9b1f-6c0de5c0de01";
// a step of the Bluetooth link that gets no answer in time fails with its name, instead of waiting for ever (Gab,
// 4 Dec 2026: the Remote stayed on "connecting to symbios" while the desk showed the phone connected; "We need a time
// limit for that, so they won't, like, when there's an error that is not showing it")
export const within = (promise, ms, step) => Promise.race([promise, new Promise((_, no) =>
  setTimeout(() => no(Object.assign(new Error(step + ": no answer after " + ms / 1000 + " s"), { step })), ms))]);
// once this phone owns a desk, what it writes over Bluetooth is sealed in a session opened on connecting (the desk's
// SECURE-LINK.md, step 4); a phone that owns no desk writes plain, which only a desk with no owner yet takes. A session
// that can't be opened is an error the screen says: until 4 Dec it fell back to plain writes, which an owned desk
// refuses ("BT steer refused: no such session"), and the Remote showed "Connected" while nothing moved
async function bleSealer(service) {
  if (!await trust.owned()) return null;
  const value = await within(service.getCharacteristic(BT_SESSION), 10000, "finding the desk's session");
  return within(trust.overBluetooth(value), 10000, "opening the secure session");
}
export const bleWrite = async (value, seal, text) => value.writeValueWithoutResponse(seal ? await seal.steer(text) : new TextEncoder().encode(text));
export async function askBluetooth(step) {
  const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [BT_SERVICE] }] });
  step("connecting to " + (device.name || "the desk"));
  try {
    const server = await device.gatt.connect();
    const value = await (await (await server.getPrimaryService(BT_SERVICE)).getCharacteristic(BT_WHERE)).readValue();
    return JSON.parse(new TextDecoder().decode(value)); // {name, address, wifi}
  } finally { device.gatt.disconnect(); }
}

// give the desk a WiFi over Bluetooth: it joins while the phone stays connected, then says how it went.
// Once the desk has an owner, it takes this only from the owner's phone, sealed.
const BT_JOIN = "d35c0003-5e5a-4d3e-9b1f-6c0de5c0de01";
export async function joinBluetooth(ssid, password, step) {
  const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [BT_SERVICE] }] });
  step("connecting to " + (device.name || "the desk"));
  try {
    const service = await (await device.gatt.connect()).getPrimaryService(BT_SERVICE), join = await service.getCharacteristic(BT_JOIN);
    const read = async () => JSON.parse(new TextDecoder().decode(await join.readValue())), seal = await bleSealer(service);
    await join.writeValueWithResponse(seal ? await seal.join({ ssid, password }) : new TextEncoder().encode(JSON.stringify({ ssid, password })));
    step("sent; the desk is trying “" + ssid + "”");
    for (let s = 0; s < 180; s += 2) { // desk-wifi waits up to a minute per try, and may try twice
      await new Promise(r => setTimeout(r, 2000));
      const it = await read();
      if (it.state === "done") return it; // {ssid, ip, joined, error}
      step(`the desk is trying “${ssid}” (${s + 2} s)`);
    }
    throw new Error("the desk did not say how it went");
  } finally { device.gatt.disconnect(); }
}

// ---- the link the Remote and Slides share: the trackpad's value (desk-bluetooth's "steer": the pad's lines, the
// slides' words, what is typed), the slide on show, the keyboard's value. Once the desk has an owner it takes them only
// from the owner's phone, sealed in a session (bleSealer, above) ----
const BT_STEER = "d35c0004-5e5a-4d3e-9b1f-6c0de5c0de01";
const BT_SLIDE = "d35c0005-5e5a-4d3e-9b1f-6c0de5c0de01"; // the slide on show, told at each change
const BT_KEYBOARD = "d35c0007-5e5a-4d3e-9b1f-6c0de5c0de01"; // {"o": true} while a field on the screen has the cursor
const BT_SOUND = "d35c0008-5e5a-4d3e-9b1f-6c0de5c0de01"; // the desk's sound and what its Player plays, {"l": 40, "m": false, "p": {"t", "a", "d", "p", "g"} or null}, told at each change
// the desk picked stays picked while the companion runs (bt.device): back on the Remote, the phone joins it again by
// itself, with no Bluetooth list (Android drops the link when the companion is left). bt.steer and bt.seal: the
// trackpad's value and the session's seal, while the link is up
export const bt = { device: null, steer: null, seal: null };
// The link to the picked desk, for the Remote and Slides alike: connected, its values found, a session opened, each
// step in its time; one at a time, so two screens never open two sessions at once (the desk has one session value:
// the second's answer could be read by the first). Every call opens a new session, also on a link still up: when the
// desk's Bluetooth service restarted (an install, 4 Dec at 14:29), the radio link stays and the old session is gone,
// and the phone, writing without answers, can't tell. Nothing is sent meanwhile (bt.steer is null). say(text): the step.
let linking = null;
export function bleLink(say) {
  if (linking) return linking;
  bt.steer = bt.seal = null;
  const device = bt.device, name = device.name || "the desk";
  linking = (async () => {
    try {
      say("connecting to " + name);
      const server = await within(device.gatt.connect(), 15000, "connecting to " + name);
      say("finding " + name + "'s trackpad (this can take 20 s)");
      const service = await within(server.getPrimaryService(BT_SERVICE), 30000, "finding " + name + "'s trackpad");
      const [s, slide] = await within(Promise.all([service.getCharacteristic(BT_STEER), service.getCharacteristic(BT_SLIDE)]), 10000, "finding the trackpad's values");
      say("opening the secure session");
      const seal = await bleSealer(service); // after the values: Android's Bluetooth takes one write or read at a time
      // the keyboard's value, after the session (one operation at a time); a board from before it has none
      const keyboard = await within(service.getCharacteristic(BT_KEYBOARD), 10000, "finding the keyboard's value").catch(() => null);
      const sound = await within(service.getCharacteristic(BT_SOUND), 10000, "finding the sound's value").catch(() => null); // the same
      bt.steer = s; bt.seal = seal;
      return { steer: s, slide, seal, keyboard, sound };
    } catch (e) {
      if (device) { // a step that hung may still be holding Android's one operation at a time; the screen says why,
        device.ongattserverdisconnected = null; // not a "Disconnected" that would arrive just after
        device.gatt.disconnect();
      }
      throw e;
    } finally { linking = null; }
  })();
  return linking;
}
// what a failed link says: the step that failed, and what to do
export const linkFailed = e => e.name === "NotFoundError" ? "No desk picked."
  : "Not connected: " + (e.message || e) + ". Tap Connect again; if it fails twice, turn the phone's Bluetooth off and on.";
// the desk picked from the phone's Bluetooth list; another desk picked lets the one before go
export async function pickDesk() {
  const picked = await navigator.bluetooth.requestDevice({ filters: [{ services: [BT_SERVICE] }] });
  if (picked !== bt.device) { bt.device?.gatt.disconnect(); bt.steer = null; bt.device = picked; }
  return picked;
}
