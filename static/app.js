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
  const box = sceneBox(w, h);
  const grd = ctx.createRadialGradient(box.x, box.y, 0, box.x, box.y, box.span * 0.72);
  grd.addColorStop(0, "#121820");
  grd.addColorStop(0.45, "#0a0d12");
  grd.addColorStop(1, "#07090d");
  ctx.fillStyle = grd;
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
    if (label) ctx.fillText(`${radius} pc`, label.sx + 8 * dpr, label.sy - 6 * dpr);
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
  drawRings(cam, w, h);

  const brightest = stars.reduce((min, star) => Math.min(min, star.g), 20);
  projected = [];
  for (let i = 0; i < stars.length; i += 1) {
    const at = place(stars[i]);
    if (!at) continue;
    const on = project(at, cam, w, h);
    if (!on) continue;
    const distance = Math.hypot(at.x, at.y, at.z) || 0.2;
    projected.push({
      i,
      sx: on.sx,
      sy: on.sy,
      z: on.z,
      r: radiusOf(stars[i].g, brightest) * Math.min(2.2, 6 / distance) * (h / 1000),
      rgb: colorOf(stars[i].bpRp),
      named: Boolean(stars[i].name),
    });
  }
  projected.sort((a, b) => b.z - a.z);

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const star of projected) {
    const [r, g, b] = star.rgb;
    const hot = selected === star.i || hover === star.i;
    const glow = Math.max(5, star.r * (hot ? 7 : 5.4));
    const alpha = hot ? 0.7 : 0.5;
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
    const [r, g, b] = star.rgb;
    const hot = selected === star.i || hover === star.i;
    ctx.beginPath();
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.arc(star.sx, star.sy, Math.max(0.7, star.r), 0, Math.PI * 2);
    ctx.fill();
    if (hot) {
      ctx.beginPath();
      ctx.strokeStyle = "rgba(243, 239, 230, 0.85)";
      ctx.lineWidth = Math.max(1, (w / canvas.clientWidth));
      ctx.arc(star.sx, star.sy, star.r + 4 * (w / canvas.clientWidth), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  drawSun(cam, w, h);
  drawLabels(w);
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

nameList.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  selected = Number(button.dataset.i);
  showDetail(selected);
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

canvas.addEventListener("pointerdown", (event) => {
  dragging = true;
  moved = 0;
  pointer = { x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener("pointermove", (event) => {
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
  dragging = false;
  if (moved < 5) {
    const rect = canvas.getBoundingClientRect();
    selected = nearest(event.clientX - rect.left, event.clientY - rect.top);
    showDetail(selected);
  }
});

canvas.addEventListener("pointercancel", () => {
  dragging = false;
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
  camera.dist = Math.max(2.2, Math.min(40, camera.dist * Math.exp(event.deltaY * 0.001)));
}, { passive: false });

function frame(now) {
  if (playing) {
    if (lastTick) setYear(year + (now - lastTick) * 2);
    lastTick = now;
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
  statusEl.textContent = "within 12.5 pc";
  statusTip.classList.add("ready");
  dotEl.className = "dot live";
  playEl.disabled = false;
  renderNames();
  setYear(0);
}

load();
requestAnimationFrame(frame);
