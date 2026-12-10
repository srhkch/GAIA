const canvas = document.getElementById("sky");
const ctx = canvas.getContext("2d");
const countEl = document.getElementById("count");
const statusEl = document.getElementById("status");
const statusTip = document.getElementById("status-tip");
const pcTip = document.getElementById("pc-tip");
const dotEl = document.getElementById("dot");
const yearEl = document.getElementById("year");
const yearHint = document.getElementById("year-hint");
const whenEl = document.getElementById("when");
const playEl = document.getElementById("play");
const homeEl = document.getElementById("home");
const detailEl = document.getElementById("detail");
const nameList = document.getElementById("names");
const warnEl = document.getElementById("warn");

const camera = { yaw: 0.55, pitch: 0.5, dist: 30 };
const rings = [2, 5, 10];
let stars = [];
let fieldReveal = 1;
let labelReveal = 1;
let starReveal = null;
let year = 0;
let playing = false;
let lastTick = 0;
let sketchError = "";
let projected = [];
let hover = -1;
let selected = -1;
let dragging = false;
let moved = 0;
let pointer = { x: 0, y: 0 };

const nf = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
}
window.addEventListener("resize", resize);
resize();

function colorOf(bpRp) {
  const stops = [
    [-0.4, [158, 196, 255]],
    [0.25, [236, 242, 255]],
    [0.85, [255, 236, 214]],
    [1.5, [255, 198, 145]],
    [2.4, [255, 145, 96]],
    [3.6, [214, 78, 58]],
  ];
  if (bpRp == null || Number.isNaN(bpRp)) return [243, 239, 230];
  if (bpRp <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i += 1) {
    if (bpRp <= stops[i][0]) {
      const t = (bpRp - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
      return stops[i - 1][1].map((channel, k) => Math.round(channel + (stops[i][1][k] - channel) * t));
    }
  }
  return stops[stops.length - 1][1];
}

function starRadius(star, at, brightest, h) {
  const distance = Math.hypot(at.x, at.y, at.z) || 0.2;
  return radiusOf(star.g, brightest) * Math.min(2.2, 6 / distance) * (h / 1000);
}

function radiusOf(mag, brightest) {
  const delta = Math.max(0, mag - brightest);
  return 0.55 + 4.8 * Math.pow(10, -0.18 * delta);
}

function place(star) {
  let point;
  try {
    point = position(star, year);
  } catch (err) {
    sketchError = err && err.message ? err.message : "position() failed";
    return null;
  }
  if (!point || !Number.isFinite(+point.x) || !Number.isFinite(+point.y) || !Number.isFinite(+point.z)) {
    sketchError = "position() must return {x, y, z} in parsecs";
    return null;
  }
  return { x: +point.x, y: +point.y, z: +point.z };
}

function cameraFrame(dist = camera.dist) {
  const cp = Math.cos(camera.pitch);
  const sp = Math.sin(camera.pitch);
  const cy = Math.cos(camera.yaw);
  const sy = Math.sin(camera.yaw);
  const eye = {
    x: dist * cp * cy,
    y: dist * cp * sy,
    z: dist * sp,
  };
  const forward = { x: -eye.x, y: -eye.y, z: -eye.z };
  const fl = Math.hypot(forward.x, forward.y, forward.z) || 1;
  forward.x /= fl;
  forward.y /= fl;
  forward.z /= fl;
  let right = { x: -forward.y, y: forward.x, z: 0 };
  let rl = Math.hypot(right.x, right.y);
  if (rl < 1e-4) right = { x: 1, y: 0, z: 0 };
  else {
    right.x /= rl;
    right.y /= rl;
  }
  const up = {
    x: right.y * forward.z - right.z * forward.y,
    y: right.z * forward.x - right.x * forward.z,
    z: right.x * forward.y - right.y * forward.x,
  };
  return { eye, forward, right, up };
}

function viewOf(p, cam) {
  const dx = p.x - cam.eye.x;
  const dy = p.y - cam.eye.y;
  const dz = p.z - cam.eye.z;
  return {
    x: dx * cam.right.x + dy * cam.right.y + dz * cam.right.z,
    y: dx * cam.up.x + dy * cam.up.y + dz * cam.up.z,
    z: dx * cam.forward.x + dy * cam.forward.y + dz * cam.forward.z,
  };
}

function sceneBox(w, h) {
  const dpr = w / canvas.clientWidth;
  const bang = document.getElementById("bang");
  const guide = document.getElementById("guide");
  const intro = (bang && !bang.hidden) || (guide && !guide.hidden);
  if (intro) {
    return { x: w / 2, y: h * 0.3, span: Math.min(w, h) * 0.58 };
  }
  const panel = document.getElementById("panel").getBoundingClientRect();
  if (window.innerWidth <= 720) {
    const sky = Math.max(160, panel.top) * dpr;
    return { x: w / 2, y: sky * 0.46, span: Math.min(w, sky) };
  }
  const panelW = panel.width * dpr;
  return { x: (panelW + w) / 2, y: h * 0.47, span: Math.min(w - panelW, h) };
}

function project(p, cam, w, h) {
  const v = viewOf(p, cam);
  if (v.z < 0.08) return null;
  const box = sceneBox(w, h);
  const scale = (box.span * 0.92) / v.z;
  return {
    sx: box.x + v.x * scale,
    sy: box.y - v.y * scale,
    z: v.z,
    scale,
  };
}

function drawBackdrop(w, h) {
  ctx.fillStyle = "#070707";
  ctx.fillRect(0, 0, w, h);
}

function drawRings(cam, w, h) {
  const dpr = w / canvas.clientWidth;
  ctx.save();
  ctx.lineWidth = Math.max(1, dpr);
  ctx.font = `500 ${Math.round(12 * dpr)}px "Space Grotesk", sans-serif`;
  ctx.fillStyle = "rgba(197, 214, 232, 0.78)";
  for (const radius of rings) {
    ctx.beginPath();
    ctx.strokeStyle = radius === 10 ? "rgba(190, 214, 240, 0.28)" : "rgba(190, 214, 240, 0.16)";
    let label = null;
    let started = false;
    for (let i = 0; i <= 128; i += 1) {
      const a = (i / 128) * Math.PI * 2;
      const on = project({ x: radius * Math.cos(a), y: radius * Math.sin(a), z: 0 }, cam, w, h);
      if (!on) {
        started = false;
        continue;
      }
      if (!started) ctx.moveTo(on.sx, on.sy);
      else ctx.lineTo(on.sx, on.sy);
      started = true;
      if (!label || on.sx < label.sx) label = on;
    }
    ctx.stroke();
    const sheetOpen = window.innerWidth <= 720 && document.getElementById("panel").classList.contains("is-open");
    if (label && !sheetOpen) ctx.fillText(`${radius} pc`, label.sx + 8 * dpr, label.sy - 6 * dpr);
  }
  ctx.restore();
}

function drawSun(cam, w, h) {
  const on = project({ x: 0, y: 0, z: 0 }, cam, w, h);
  if (!on) return;
  const dpr = w / canvas.clientWidth;
  const core = Math.max(2.2 * dpr, on.scale * 0.045);
  const glow = ctx.createRadialGradient(on.sx, on.sy, 0, on.sx, on.sy, core * 7);
  glow.addColorStop(0, "rgba(240, 181, 106, 0.55)");
  glow.addColorStop(0.35, "rgba(240, 181, 106, 0.12)");
  glow.addColorStop(1, "rgba(240, 181, 106, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(on.sx, on.sy, core * 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffe3b0";
  ctx.beginPath();
  ctx.arc(on.sx, on.sy, core, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `500 ${Math.round(12 * dpr)}px "Space Grotesk", sans-serif`;
  ctx.fillStyle = "rgba(240, 196, 130, 0.92)";
  ctx.fillText("Sun", on.sx + core + 8 * dpr, on.sy - core - 14 * dpr);
}

function draw() {
  const w = canvas.width;
  const h = canvas.height;
  drawBackdrop(w, h);
  sketchError = "";
  const cam = cameraFrame();
  ctx.save();
  ctx.globalAlpha *= fieldReveal;
  drawRings(cam, w, h);
  ctx.restore();

  const brightest = stars.reduce((min, star) => Math.min(min, star.g), 20);
  projected = [];
  for (let i = 0; i < stars.length; i += 1) {
    const at = place(stars[i]);
    if (!at) continue;
    const on = project(at, cam, w, h);
    if (!on) continue;
    projected.push({
      i,
      sx: on.sx,
      sy: on.sy,
      z: on.z,
      r: starRadius(stars[i], at, brightest, h),
      rgb: colorOf(stars[i].bpRp),
      named: Boolean(stars[i].name),
    });
  }
  projected.sort((a, b) => b.z - a.z);

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const star of projected) {
    const shown = starReveal ? starReveal[star.i] || 0 : 1;
    if (shown < 0.02) continue;
    const [r, g, b] = star.rgb;
    const hot = selected === star.i || hover === star.i;
    const glow = Math.max(5, star.r * (hot ? 7 : 5.4));
    const alpha = (hot ? 0.7 : 0.5) * shown;
    const fade = ctx.createRadialGradient(star.sx, star.sy, 0, star.sx, star.sy, glow);
    fade.addColorStop(0, `rgba(${r},${g},${b},${alpha})`);
    fade.addColorStop(0.22, `rgba(${r},${g},${b},${alpha * 0.28})`);
    fade.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = fade;
    ctx.beginPath();
    ctx.arc(star.sx, star.sy, glow, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  for (const star of projected) {
    const shown = starReveal ? starReveal[star.i] || 0 : 1;
    if (shown < 0.02) continue;
    const [r, g, b] = star.rgb;
    const hot = selected === star.i || hover === star.i;
    ctx.beginPath();
    ctx.fillStyle = `rgba(${r},${g},${b},${shown})`;
    ctx.arc(star.sx, star.sy, Math.max(0.7, star.r), 0, Math.PI * 2);
    ctx.fill();
    if (hot) {
      ctx.beginPath();
      ctx.strokeStyle = `rgba(243, 239, 230, ${0.85 * shown})`;
      ctx.lineWidth = Math.max(1, (w / canvas.clientWidth));
      ctx.arc(star.sx, star.sy, star.r + 4 * (w / canvas.clientWidth), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.save();
  ctx.globalAlpha *= fieldReveal;
  drawSun(cam, w, h);
  ctx.restore();
  ctx.save();
  ctx.globalAlpha *= labelReveal;
  drawLabels(w);
  ctx.restore();
  warnEl.hidden = !sketchError;
  warnEl.textContent = sketchError;
}

function boxesOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function drawLabels(w) {
  const dpr = w / canvas.clientWidth;
  const fontPx = Math.round(12.5 * dpr);
  ctx.save();
  ctx.font = `500 ${fontPx}px "Space Grotesk", sans-serif`;
  ctx.textBaseline = "middle";
  const placed = [];
  const named = projected
    .filter((star) => star.named)
    .sort((a, b) => stars[b.i].parallax - stars[a.i].parallax)
    .slice(0, 7);
  for (const star of named) {
    const name = stars[star.i].name;
    const gap = 10 * dpr;
    const lx = star.sx + star.r + gap;
    const ly = star.sy;
    const width = ctx.measureText(name).width;
    const pad = 5 * dpr;
    const box = { x: lx - pad, y: ly - fontPx * 0.7 - pad, w: width + pad * 2, h: fontPx * 1.4 + pad * 2 };
    if (placed.some((other) => boxesOverlap(other, box))) continue;
    placed.push(box);
    ctx.strokeStyle = "rgba(243, 239, 230, 0.28)";
    ctx.lineWidth = Math.max(1, dpr * 0.75);
    ctx.beginPath();
    ctx.moveTo(star.sx + Math.max(star.r, 1.5), star.sy);
    ctx.lineTo(lx - 3 * dpr, ly);
    ctx.stroke();
    ctx.fillStyle = "rgba(226, 236, 246, 0.92)";
    ctx.fillText(name, lx, ly);
  }
  ctx.restore();
}

function nearest(x, y) {
  const dpr = canvas.width / canvas.clientWidth;
  const px = x * dpr;
  const py = y * dpr;
  let best = -1;
  let bestD = 18 * dpr;
  for (const star of projected) {
    const d = Math.hypot(star.sx - px, star.sy - py);
    const reach = Math.max(bestD, star.r * 1.8);
    if (d < reach && (best === -1 || d < bestD)) {
      best = star.i;
      bestD = d;
    }
  }
  return best;
}

function esc(value) {
  return String(value).replace(/[&<>"]/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
  }[ch]));
}

function lightYears(star) {
  return (1000 / star.parallax) * 3.26156;
}

function renderNames() {
  const rows = stars
    .map((star, index) => ({ star, index }))
    .filter((row) => row.star.name)
    .sort((a, b) => b.star.parallax - a.star.parallax);
  nameList.innerHTML = rows.map(({ star, index }) => {
    const [r, g, b] = colorOf(star.bpRp);
    const pressed = index === selected ? "true" : "false";
    return `<li><button type="button" data-i="${index}" aria-pressed="${pressed}">
      <span class="swatch" style="background:rgb(${r},${g},${b})"></span>
      <span class="nm">${esc(star.name)}</span>
      <span class="ly">${nf.format(lightYears(star))} ly</span>
    </button></li>`;
  }).join("");
}

function markSelected() {
  for (const button of nameList.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", Number(button.dataset.i) === selected ? "true" : "false");
  }
  const button = nameList.querySelector(`button[data-i="${selected}"]`);
  if (button) button.scrollIntoView({ block: "nearest" });
}

const EPOCH = 2017.5;

function formatYear(offset) {
  if (Math.abs(offset) < 0.05) {
    yearHint.textContent = "As Gaia measured them";
    return "2017";
  }
  const label = nf.format(Math.abs(offset));
  yearHint.textContent = offset > 0 ? `${label} years later` : `${label} years earlier`;
  return String(Math.round(EPOCH + offset));
}

function showDetail(index) {
  markSelected();
  if (index >= 0 && stars[index] && window.innerWidth <= 720) openSheet();
  if (index < 0 || !stars[index]) {
    detailEl.innerHTML = "";
    return;
  }
  const star = stars[index];
  const pc = 1000 / star.parallax;
  const ly = lightYears(star);
  const pm = star.pmra == null || star.pmdec == null ? null : Math.hypot(star.pmra, star.pmdec);
  const rows = [
    ["Brightness", `G ${nf2.format(star.g)}`],
    ["Color", star.bpRp == null ? "—" : `BP−RP ${nf2.format(star.bpRp)}`],
    ["Motion", pm == null ? "—" : `${nf0.format(pm)} mas/yr`],
    ["Radial", star.rv == null ? "—" : `${nf.format(star.rv)} km/s`],
  ];
  detailEl.innerHTML = `
    <h3>${esc(star.name || "Unnamed")}</h3>
    <p class="ly">${nf.format(ly)} ly · ${nf2.format(pc)} pc</p>
    <dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
    <p class="sid"><span>Gaia source</span>${esc(star.id)}</p>`;
}

nameList.addEventListener("pointerdown", (event) => {
  if (event.target.closest("button")) event.preventDefault();
});

nameList.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  selected = Number(button.dataset.i);
  showDetail(selected);
  if (window.innerWidth <= 720 && detailEl.innerHTML) {
    detailEl.scrollIntoView({ block: "nearest" });
  }
});

function setYear(next) {
  const min = Number(whenEl.min);
  const max = Number(whenEl.max);
  if (next > max) {
    year = max;
    playing = false;
  } else if (next < min) {
    year = min;
    playing = false;
  } else {
    year = next;
  }
  whenEl.value = String(year);
  yearEl.textContent = formatYear(year);
  playEl.setAttribute("aria-pressed", playing ? "true" : "false");
  playEl.textContent = playing ? "Pause" : "Play";
  homeEl.hidden = Math.abs(year) < 0.05;
}

whenEl.addEventListener("input", () => {
  playing = false;
  setYear(Number(whenEl.value));
});

homeEl.addEventListener("click", () => {
  playing = false;
  lastTick = 0;
  setYear(0);
});

playEl.addEventListener("click", () => {
  playing = !playing;
  lastTick = 0;
  if (playing && year >= Number(whenEl.max)) year = Number(whenEl.min);
  setYear(year);
});

const pointers = new Map();
let pinchDist = 0;

function pointerGap() {
  const pts = [...pointers.values()];
  if (pts.length < 2) return 0;
  return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
}

canvas.addEventListener("pointerdown", (event) => {
  takeCamera();
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  dragging = pointers.size === 1;
  moved = 0;
  pointer = { x: event.clientX, y: event.clientY };
  pinchDist = pointerGap();
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener("pointermove", (event) => {
  if (pointers.has(event.pointerId)) {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }
  if (pointers.size >= 2 && pinchDist > 0) {
    const gap = pointerGap();
    if (gap > 0) {
      camera.dist = Math.max(2.2, Math.min(40, camera.dist * (pinchDist / gap)));
      pinchDist = gap;
      moved = 20;
    }
    return;
  }
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  if (dragging) {
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    moved += Math.abs(dx) + Math.abs(dy);
    pointer = { x: event.clientX, y: event.clientY };
    camera.yaw -= dx * 0.005;
    camera.pitch = Math.max(-1.2, Math.min(1.2, camera.pitch + dy * 0.005));
  } else {
    const next = nearest(x, y);
    if (next !== hover) {
      hover = next;
      canvas.style.cursor = next >= 0 ? "pointer" : "grab";
    }
  }
});

canvas.addEventListener("pointerup", (event) => {
  pointers.delete(event.pointerId);
  dragging = pointers.size === 1;
  pinchDist = pointerGap();
  if (moved < 5 && pointers.size === 0) {
    const rect = canvas.getBoundingClientRect();
    selected = nearest(event.clientX - rect.left, event.clientY - rect.top);
    showDetail(selected);
  }
});

canvas.addEventListener("pointercancel", (event) => {
  pointers.delete(event.pointerId);
  dragging = false;
  pinchDist = 0;
});

function placeTip() {
  const rect = statusEl.getBoundingClientRect();
  const width = pcTip.offsetWidth || 264;
  const height = pcTip.offsetHeight || 72;
  let left = rect.right + 12;
  let top = rect.bottom - height;
  if (left + width > window.innerWidth - 12) {
    left = Math.max(12, rect.left);
    top = rect.bottom + 8;
  }
  if (top + height > window.innerHeight - 8) top = window.innerHeight - height - 8;
  if (top < 8) top = 8;
  pcTip.style.left = `${left}px`;
  pcTip.style.top = `${top}px`;
}

function showTip() {
  if (!statusTip.classList.contains("ready")) return;
  pcTip.classList.add("is-shown");
  placeTip();
}

function hideTip() {
  if (statusTip.classList.contains("is-open")) return;
  pcTip.classList.remove("is-shown");
  statusEl.setAttribute("aria-expanded", "false");
}

statusEl.addEventListener("mouseenter", showTip);
statusEl.addEventListener("mouseleave", hideTip);
statusEl.addEventListener("focus", showTip);
statusEl.addEventListener("blur", hideTip);
statusEl.addEventListener("click", () => {
  if (!statusTip.classList.contains("ready")) return;
  const open = statusTip.classList.toggle("is-open");
  statusEl.setAttribute("aria-expanded", open ? "true" : "false");
  if (open) showTip();
  else pcTip.classList.remove("is-shown");
});
document.addEventListener("click", (event) => {
  if (statusTip.contains(event.target)) return;
  statusTip.classList.remove("is-open");
  hideTip();
});
window.addEventListener("resize", () => {
  if (pcTip.classList.contains("is-shown")) placeTip();
});
document.getElementById("panel").addEventListener("scroll", () => {
  if (pcTip.classList.contains("is-shown")) placeTip();
});

canvas.addEventListener("wheel", (event) => {
  event.preventDefault();
  takeCamera();
  camera.dist = Math.max(2.2, Math.min(40, camera.dist * Math.exp(event.deltaY * 0.001)));
}, { passive: false });

let turn = null;

function takeCamera() {
  turn = null;
}

function turnSky() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  turn = {
    start: performance.now(),
    fromYaw: camera.yaw,
    toYaw: camera.yaw + 0.9,
    duration: 1100,
  };
}

function frame(now) {
  if (playing) {
    if (lastTick) setYear(year + (now - lastTick) * 2);
    lastTick = now;
  }
  if (turn && !dragging) {
    const u = Math.min(1, (now - turn.start) / turn.duration);
    const eased = u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2;
    camera.yaw = turn.fromYaw + (turn.toYaw - turn.fromYaw) * eased;
    if (u >= 1) turn = null;
  }
  if (stars.length) draw();
  requestAnimationFrame(frame);
}

async function load() {
  const response = await fetch("/api/stars");
  const data = await response.json();
  if (!data.ready) {
    statusEl.textContent = data.error || "Waiting on the archive…";
    dotEl.className = data.error ? "dot down" : "dot";
    if (!data.error) setTimeout(load, 800);
    return;
  }
  stars = data.stars;
  countEl.textContent = nf0.format(stars.length);
  document.getElementById("sheet-count").textContent = `${nf0.format(stars.length)} stars`;
  statusEl.textContent = "within 12.5 pc";
  statusTip.classList.add("ready");
  dotEl.className = "dot live";
  playEl.disabled = false;
  renderNames();
  setYear(0);
}

const guideEl = document.getElementById("guide");
const guideSteps = [
  {
    title: "What you're seeing",
    body: "Gaia is a space telescope. It measured where stars are, and how far away. This is the neighborhood around the Sun, out to about 41 light-years. The Sun is the point in the middle.",
  },
  {
    title: "Looking around",
    body: "Drag the sky to turn. Scroll to come closer. Click a star, or a name in the list, and you get its distance and how it is moving. The rings sit at 2, 5, and 10 parsecs. A parsec is about 3.26 light-years.",
    narrow: "Drag the sky to turn. Pinch to come closer. Tap a star, or a name in the list, and you get its distance and how it is moving. The rings sit at 2, 5, and 10 parsecs. A parsec is about 3.26 light-years.",
  },
  {
    title: "The year",
    body: "2017 is when Gaia measured these stars. Play moves time, and the stars drift the way they really do. Under the slider, Back to 2017 returns you to that measurement.",
    narrow: "2017 is when Gaia measured these stars. Open GAIA at the bottom of the screen. Play moves time, and the stars drift the way they really do. Back to 2017 returns you to that measurement.",
  },
];
let guideIndex = 0;

function showGuideStep(index) {
  guideIndex = index;
  const step = guideSteps[index];
  document.getElementById("guide-step").textContent = `${index + 1} of ${guideSteps.length}`;
  document.getElementById("guide-title").textContent = step.title;
  const narrow = window.innerWidth <= 720 && step.narrow;
  document.getElementById("guide-body").textContent = narrow ? step.narrow : step.body;
  const next = document.getElementById("guide-next");
  next.textContent = index === guideSteps.length - 1 ? "Look around" : "Next";
  const copy = document.querySelector(".guide-copy");
  copy.classList.remove("is-emerging");
  void copy.offsetWidth;
  copy.classList.add("is-emerging");
}

function openGuide() {
  showGuideStep(0);
  guideEl.hidden = false;
}

function closeGuide() {
  guideEl.hidden = true;
}

function openSheet() {
  document.getElementById("panel").classList.add("is-open");
  document.getElementById("sheet-toggle").setAttribute("aria-expanded", "true");
}

document.getElementById("sheet-toggle").addEventListener("click", () => {
  const panelEl = document.getElementById("panel");
  const open = panelEl.classList.toggle("is-open");
  document.getElementById("sheet-toggle").setAttribute("aria-expanded", open ? "true" : "false");
});

document.getElementById("guide-open").addEventListener("click", openGuide);
document.getElementById("guide-skip").addEventListener("click", closeGuide);
document.getElementById("guide-next").addEventListener("click", () => {
  if (guideIndex >= guideSteps.length - 1) closeGuide();
  else {
    showGuideStep(guideIndex + 1);
    turnSky();
  }
});
function smoothstep(edge0, edge1, value) {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function easeInOut(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
}

const bangEl = document.getElementById("bang");
const bangCanvas = document.getElementById("bang-sky");
const bangGo = document.getElementById("bang-go");
const bangDr4 = document.getElementById("bang-dr4");
const bangCtx = bangCanvas.getContext("2d");
const bangSparks = Array.from({ length: 460 }, () => ({
  angle: Math.random() * Math.PI * 2,
  speed: 0.12 + Math.random() ** 0.42 * 1.45,
  delay: 0.12 + Math.random() * 0.16,
  life: 0.55 + Math.random() * 0.4,
  size: Math.random() < 0.07 ? 2.2 + Math.random() * 3.4 : 0.45 + Math.random() * 1.35,
  tail: 8 + Math.random() * 52,
  knot: Math.random() < 0.16,
}));
let bangFrame = 0;
let bangOpened = false;
let bangReleaseAt = 0;
let bangPointer = null;
let bangResting = false;
let bangTrail = [];

function sizeBang() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  bangCanvas.width = Math.round(bangCanvas.clientWidth * dpr);
  bangCanvas.height = Math.round(bangCanvas.clientHeight * dpr);
  bangCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function revealAfterBang() {
  if (bangOpened) return;
  bangOpened = true;
  openGuide();
}

function finishBang() {
  if (bangFrame) cancelAnimationFrame(bangFrame);
  bangFrame = 0;
  fieldReveal = 1;
  labelReveal = 1;
  starReveal = null;
  bangEl.style.background = "";
  bangEl.style.opacity = "";
  bangGo.classList.remove("is-shown");
  bangGo.hidden = true;
  bangDr4.classList.remove("is-shown");
  bangDr4.hidden = true;
  bangResting = false;
  bangTrail = [];
  bangCanvas.style.cursor = "";
  bangEl.hidden = true;
  revealAfterBang();
}

function drawBang(t) {
  const w = bangCanvas.clientWidth;
  const h = bangCanvas.clientHeight;
  const cx = w / 2;
  const cy = h / 2;
  const reach = Math.hypot(cx, cy);
  const ignite = smoothstep(0, 0.1, t);
  const swell = smoothstep(0.16, 0.5, t);
  const wash = smoothstep(0.52, 0.72, t);

  bangCtx.clearRect(0, 0, w, h);
  bangCtx.fillStyle = "#07090d";
  bangCtx.fillRect(0, 0, w, h);

  [0.2, 0.32, 0.44].forEach((start, index) => {
    const shellT = smoothstep(start, start + 0.36, t);
    if (shellT <= 0 || shellT >= 1 || wash > 0.9) return;
    const radius = (0.05 + shellT * (0.78 + index * 0.14)) * reach;
    const alpha = (1 - shellT) * (0.2 - index * 0.04) * (1 - wash);
    const shell = bangCtx.createRadialGradient(cx, cy, radius * 0.78, cx, cy, radius);
    shell.addColorStop(0, "rgba(255, 255, 255, 0)");
    shell.addColorStop(0.78, `rgba(232, 242, 255, ${alpha})`);
    shell.addColorStop(1, "rgba(255, 244, 220, 0)");
    bangCtx.fillStyle = shell;
    bangCtx.beginPath();
    bangCtx.arc(cx, cy, radius, 0, Math.PI * 2);
    bangCtx.fill();
  });

  bangSparks.forEach((spark) => {
    const age = t - spark.delay;
    if (age <= 0) return;
    const fade = Math.max(0, 1 - age / spark.life) * (1 - wash);
    if (fade <= 0) return;
    const dist = spark.speed * Math.pow(age / 0.45, 0.62) * reach;
    const x = cx + Math.cos(spark.angle) * dist;
    const y = cy + Math.sin(spark.angle) * dist;
    const tail = Math.min(spark.tail * (0.4 + age * 2.2), dist);
    bangCtx.strokeStyle = `rgba(255, 255, 255, ${fade})`;
    bangCtx.lineWidth = spark.size;
    bangCtx.lineCap = "round";
    bangCtx.beginPath();
    bangCtx.moveTo(x, y);
    bangCtx.lineTo(x - Math.cos(spark.angle) * tail, y - Math.sin(spark.angle) * tail);
    bangCtx.stroke();
    if (!spark.knot) return;
    bangCtx.fillStyle = `rgba(255, 250, 240, ${fade})`;
    bangCtx.beginPath();
    bangCtx.arc(x, y, spark.size * 1.35, 0, Math.PI * 2);
    bangCtx.fill();
  });

  const coreR = (1.6 + swell * 22) * (Math.min(w, h) / 800);
  const glowR = Math.max(8, coreR * (7 + swell * 14));
  const glow = bangCtx.createRadialGradient(cx, cy, 0, cx, cy, glowR);
  glow.addColorStop(0, `rgba(255, 255, 255, ${ignite})`);
  glow.addColorStop(0.12, `rgba(226, 238, 255, ${0.9 * ignite * (1 - wash * 0.35)})`);
  glow.addColorStop(0.4, `rgba(255, 236, 206, ${0.22 * swell * (1 - wash)})`);
  glow.addColorStop(1, "rgba(255, 255, 255, 0)");
  bangCtx.fillStyle = glow;
  bangCtx.beginPath();
  bangCtx.arc(cx, cy, glowR, 0, Math.PI * 2);
  bangCtx.fill();
  bangCtx.fillStyle = `rgba(255, 255, 255, ${ignite})`;
  bangCtx.beginPath();
  bangCtx.arc(cx, cy, Math.max(0.8, coreR * 0.28), 0, Math.PI * 2);
  bangCtx.fill();

  if (wash > 0) {
    const floodR = Math.max(2, wash * reach * 1.45);
    const flood = bangCtx.createRadialGradient(cx, cy, 0, cx, cy, floodR);
    flood.addColorStop(0, `rgba(255, 255, 255, ${Math.min(1, wash * 1.35)})`);
    flood.addColorStop(0.5, `rgba(255, 255, 255, ${wash * 0.95})`);
    flood.addColorStop(1, "rgba(255, 255, 255, 0)");
    bangCtx.fillStyle = flood;
    bangCtx.beginPath();
    bangCtx.arc(cx, cy, floodR, 0, Math.PI * 2);
    bangCtx.fill();
    if (wash > 0.78) {
      bangCtx.fillStyle = `rgba(255, 255, 255, ${smoothstep(0.78, 0.94, wash)})`;
      bangCtx.fillRect(0, 0, w, h);
    }
  }
}

let motes = null;
let starsAssigned = false;

function sampleWord(text) {
  const w = Math.max(2, Math.round(bangCanvas.clientWidth));
  const h = Math.max(2, Math.round(bangCanvas.clientHeight));
  const off = document.createElement("canvas");
  off.width = w;
  off.height = h;
  const pen = off.getContext("2d", { willReadFrequently: true });
  const narrow = w <= 720;
  const fontSize = narrow
    ? Math.max(86, Math.min(w * 0.28, h * 0.22, 148))
    : Math.max(52, Math.min(w * 0.16, h * 0.26, 220));
  const draw = (family) => {
    pen.clearRect(0, 0, w, h);
    pen.fillStyle = "#fff";
    pen.font = `600 ${fontSize}px ${family}`;
    pen.textBaseline = "middle";
    const letters = text.split("");
    const widths = letters.map((letter) => pen.measureText(letter).width);
    const gap = fontSize * (narrow ? 0.2 : 0.18);
    const total = widths.reduce((sum, width) => sum + width, 0) + gap * (letters.length - 1);
    let x = (w - total) / 2;
    const y = h * 0.5;
    letters.forEach((letter, index) => {
      pen.fillText(letter, x, y);
      x += widths[index] + gap;
    });
  };
  draw('"Space Grotesk", sans-serif');
  const step = narrow ? 2 : 3;
  const cap = 880;
  const collect = () => {
    const data = pen.getImageData(0, 0, w, h).data;
    const pts = [];
    const ink = narrow ? 64 : 150;
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        if (data[(y * w + x) * 4 + 3] > ink) pts.push({ x, y });
      }
    }
    return pts;
  };
  let pts = collect();
  if (pts.length < 40) {
    draw("sans-serif");
    pts = collect();
  }
  if (narrow) return spacePoints(pts, 3.5);
  if (pts.length <= cap) return pts;
  const kept = [];
  const stride = pts.length / cap;
  for (let i = 0; i < cap; i += 1) kept.push(pts[Math.floor(i * stride)]);
  return kept;
}

function spacePoints(pts, minDist) {
  const grid = new Map();
  const kept = [];
  const min2 = minDist * minDist;
  pts.forEach((p) => {
    const cx = Math.floor(p.x / minDist);
    const cy = Math.floor(p.y / minDist);
    for (let oy = -1; oy <= 1; oy += 1) {
      for (let ox = -1; ox <= 1; ox += 1) {
        const bucket = grid.get(`${cx + ox}:${cy + oy}`);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i += 1) {
          const dx = bucket[i].x - p.x;
          const dy = bucket[i].y - p.y;
          if (dx * dx + dy * dy < min2) return;
        }
      }
    }
    kept.push(p);
    const key = `${cx}:${cy}`;
    const bucket = grid.get(key);
    if (bucket) bucket.push(p);
    else grid.set(key, [p]);
  });
  return kept;
}

function buildMotes() {
  const letters = sampleWord("GAIA");
  const w = bangCanvas.clientWidth;
  const h = bangCanvas.clientHeight;
  const cx = w / 2;
  const cy = h / 2;
  starsAssigned = false;
  motes = letters.map((letter) => {
    const fromCenter = Math.random() < 0.78;
    const angle = Math.random() * Math.PI * 2;
    const reach = Math.hypot(cx, cy) * (0.02 + Math.random() * 0.2);
    return {
      x0: fromCenter ? cx + Math.cos(angle) * reach : Math.random() * w,
      y0: fromCenter ? cy + Math.sin(angle) * reach : Math.random() * h,
      lx: letter.x,
      ly: letter.y,
      delay: Math.random() * 0.55,
      size: bangCanvas.clientWidth <= 720 ? 1.05 + Math.random() * 0.28 : 1.15 + Math.random() * 1.35,
      litAt: 0,
    };
  });
}

function assignStars() {
  if (starsAssigned || !motes || !stars.length) return;
  const order = motes.map((_, index) => index);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  order.forEach((moteIndex, nth) => {
    motes[moteIndex].starIndex = nth % stars.length;
  });
  starReveal = new Array(stars.length).fill(0);
  starsAssigned = true;
}

function starOnScreen(index, brightest) {
  const star = stars[index];
  const at = place(star);
  if (!at) return null;
  const w = canvas.width;
  const h = canvas.height;
  const on = project(at, cameraFrame(), w, h);
  if (!on) return null;
  const dpr = w / canvas.clientWidth || 1;
  return {
    x: on.sx / dpr,
    y: on.sy / dpr,
    rgb: colorOf(star.bpRp),
    r: Math.max(0.8, starRadius(star, at, brightest, h) / dpr),
  };
}

const moteRest = 0.62;

function drawMotes(phase, t) {
  const w = bangCanvas.clientWidth;
  const h = bangCanvas.clientHeight;
  bangCtx.clearRect(0, 0, w, h);
  bangEl.style.opacity = "1";

  let dotWhite = 1;
  if (phase === "release") {
    const veil = 1 - smoothstep(0.08, 0.7, t);
    fieldReveal = smoothstep(0.22, 0.78, t);
    labelReveal = smoothstep(0.62, 0.96, t);
    bangEl.style.background = "transparent";
    if (veil > 0.015) {
      bangCtx.fillStyle = `rgba(7, 7, 7, ${veil})`;
      bangCtx.fillRect(0, 0, w, h);
    }
  } else if (phase === "gather") {
    const space = smoothstep(0.08, 0.46, t);
    const tone = Math.round(255 - 248 * space);
    bangCtx.fillStyle = `rgb(${tone}, ${tone}, ${tone})`;
    bangCtx.fillRect(0, 0, w, h);
    bangEl.style.background = "#07090d";
    fieldReveal = 0;
    labelReveal = 0;
    dotWhite = smoothstep(0.22, 0.46, t);
  } else {
    bangCtx.fillStyle = "rgb(7, 7, 7)";
    bangCtx.fillRect(0, 0, w, h);
    bangEl.style.background = "#07090d";
    fieldReveal = 0;
    labelReveal = 0;
    dotWhite = 1;
  }

  const brightest = stars.reduce((min, star) => Math.min(min, star.g), 20);
  if (phase === "hold") lightMotes(performance.now());
  motes.forEach((mote) => {
    let x;
    let y;
    let alpha = 1;
    let rgb = [255, 255, 255];
    let radius = mote.size;
    if (phase === "gather") {
      const born = smoothstep(mote.delay, mote.delay + 0.18, t);
      const trip = smoothstep(mote.delay * 0.42, 0.98, t);
      const eased = easeInOut(trip);
      x = mote.x0 + (mote.lx - mote.x0) * eased;
      y = mote.y0 + (mote.ly - mote.y0) * eased;
      alpha = born * moteRest;
      const channel = Math.round(14 + 241 * dotWhite);
      rgb = [channel, channel, channel];
    } else if (phase === "hold" || phase === "subtitle") {
      const glow = moteGlow(mote);
      x = mote.lx;
      y = mote.ly;
      radius = mote.size;
      alpha = moteRest + glow * (1 - moteRest);
    } else {
      const trip = smoothstep(mote.delay * 0.18, 0.96, t);
      const eased = easeInOut(trip);
      const home = mote.starIndex == null ? null : starOnScreen(mote.starIndex, brightest);
      if (home) {
        x = mote.lx + (home.x - mote.lx) * eased;
        y = mote.ly + (home.y - mote.ly) * eased;
        rgb = home.rgb.map((channel) => Math.round(255 + (channel - 255) * eased));
        radius = mote.size + (home.r - mote.size) * eased;
        const arrived = smoothstep(0.58, 0.96, eased);
        if (starReveal) starReveal[mote.starIndex] = Math.max(starReveal[mote.starIndex] || 0, arrived);
        alpha = (moteRest + moteGlow(mote) * (1 - moteRest)) * (1 - smoothstep(0.7, 1, eased));
      } else {
        x = mote.lx;
        y = mote.ly;
        alpha = 1 - eased;
      }
    }
    if (alpha <= 0.02) return;
    bangCtx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
    bangCtx.beginPath();
    bangCtx.arc(x, y, Math.max(0.4, radius), 0, Math.PI * 2);
    bangCtx.fill();
  });
  if (phase === "hold") drawShootingStar();
}

function playBang() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    finishBang();
    return;
  }
  sizeBang();
  if (document.fonts && document.fonts.load) document.fonts.load('600 120px "Space Grotesk"');
  const novaMs = 2400;
  const gatherMs = 3800;
  const dr4Ms = 1900;
  const releaseMs = 3200;
  const started = performance.now();
  const tick = (now) => {
    if (bangEl.hidden) return;
    const elapsed = now - started;
    if (bangReleaseAt) {
      const rt = (now - bangReleaseAt) / releaseMs;
      if (!starsAssigned) assignStars();
      drawMotes("release", Math.min(1, Math.max(0, rt)));
      if (rt >= 1) {
        finishBang();
        return;
      }
    } else if (elapsed < novaMs) {
      drawBang(elapsed / novaMs);
      bangEl.style.opacity = "1";
    } else if (elapsed < novaMs + gatherMs) {
      if (!motes) buildMotes();
      drawMotes("gather", (elapsed - novaMs) / gatherMs);
    } else if (elapsed < novaMs + gatherMs + dr4Ms) {
      if (!motes) buildMotes();
      drawMotes("subtitle", 1);
      offerDr4();
    } else {
      if (!motes) buildMotes();
      bangResting = true;
      drawMotes("hold", 1);
      if (stars.length) offerStars();
    }
    bangFrame = requestAnimationFrame(tick);
  };
  bangFrame = requestAnimationFrame(tick);
}

function moteGlow(mote) {
  if (!mote.litAt) return 0;
  const age = performance.now() - mote.litAt;
  if (age >= 3000) return 0;
  return 1 - smoothstep(800, 3000, age);
}

function lightMotes(now) {
  const reach = 11;
  const reach2 = reach * reach;
  const samples = [];
  for (let i = 0; i < bangTrail.length; i += 1) {
    const point = bangTrail[i];
    if (now - point.t > 90) continue;
    samples.push(point);
    const prev = bangTrail[i - 1];
    if (!prev) continue;
    const dist = Math.hypot(point.x - prev.x, point.y - prev.y);
    const steps = Math.ceil(dist / 10);
    for (let step = 1; step < steps; step += 1) {
      const u = step / steps;
      samples.push({
        x: prev.x + (point.x - prev.x) * u,
        y: prev.y + (point.y - prev.y) * u,
      });
    }
  }
  if (!samples.length) return;
  motes.forEach((mote) => {
    for (let i = 0; i < samples.length; i += 1) {
      const dx = mote.lx - samples[i].x;
      const dy = mote.ly - samples[i].y;
      if (dx * dx + dy * dy > reach2) continue;
      mote.litAt = now;
      break;
    }
  });
}

function drawShootingStar() {
  const now = performance.now();
  bangTrail = bangTrail.filter((point) => now - point.t < 320);
  if (bangTrail.length < 1) return;
  bangCtx.save();
  bangCtx.lineCap = "round";
  for (let i = 1; i < bangTrail.length; i += 1) {
    const prev = bangTrail[i - 1];
    const point = bangTrail[i];
    const life = 1 - (now - point.t) / 320;
    if (life <= 0) continue;
    bangCtx.strokeStyle = `rgba(255, 255, 255, ${life * 0.75})`;
    bangCtx.lineWidth = 0.7 + life * 0.9;
    bangCtx.beginPath();
    bangCtx.moveTo(prev.x, prev.y);
    bangCtx.lineTo(point.x, point.y);
    bangCtx.stroke();
  }
  const head = bangTrail[bangTrail.length - 1];
  bangCtx.fillStyle = "rgba(255, 255, 255, 0.95)";
  bangCtx.beginPath();
  bangCtx.arc(head.x, head.y, 1.6, 0, Math.PI * 2);
  bangCtx.fill();
  bangCtx.restore();
}

function offerDr4() {
  if (!bangDr4.hidden) return;
  bangDr4.hidden = false;
  requestAnimationFrame(() => bangDr4.classList.add("is-shown"));
}

function offerStars() {
  if (!bangGo.hidden) return;
  bangCanvas.style.cursor = "none";
  bangGo.hidden = false;
  requestAnimationFrame(() => bangGo.classList.add("is-shown"));
}

function beginStarMove() {
  if (bangReleaseAt || bangEl.hidden || !motes) return;
  bangGo.classList.remove("is-shown");
  bangGo.hidden = true;
  bangDr4.classList.remove("is-shown");
  bangDr4.hidden = true;
  bangPointer = null;
  bangResting = false;
  bangTrail = [];
  bangCanvas.style.cursor = "";
  assignStars();
  bangReleaseAt = performance.now();
}

bangGo.addEventListener("click", (event) => {
  event.stopPropagation();
  beginStarMove();
});
bangCanvas.addEventListener("pointermove", (event) => {
  if (!bangResting || bangReleaseAt || bangEl.hidden) return;
  const rect = bangCanvas.getBoundingClientRect();
  const point = {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
    t: performance.now(),
  };
  bangPointer = point;
  bangTrail.push(point);
  if (bangTrail.length > 40) bangTrail.shift();
});
bangCanvas.addEventListener("pointerleave", () => {
  bangPointer = null;
});
window.addEventListener("resize", () => {
  if (!bangEl.hidden) sizeBang();
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!bangEl.hidden) {
    finishBang();
    return;
  }
  if (!guideEl.hidden) closeGuide();
});

playBang();
load();
requestAnimationFrame(frame);
