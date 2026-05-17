// ===============================
// Claude Helper — Popup Script
// ===============================

const CIRCUMFERENCE = 326.73; // 2π × 52 (gauge radius)

// ── DOM refs ──
const input       = document.getElementById("claudeUsageThreshold");
const saveBtn     = document.getElementById("saveClaudeUsageThreshold");
const statusEl    = document.getElementById("claudeUsageThresholdStatus");
const gaugeFill   = document.getElementById("gaugeFill");
const gaugeGlow   = document.getElementById("gaugeGlow");
const gaugeValue  = document.getElementById("gaugeValue");
const footerThreshold = document.getElementById("footerThreshold");
const presetPills = document.querySelectorAll(".hint-pill[data-val]");

// ── Gauge helper ──
function setGauge(value) {
    const clamped = Math.min(100, Math.max(0, value));
    const offset  = CIRCUMFERENCE * (1 - clamped / 100);

    if (gaugeFill)  gaugeFill.style.strokeDashoffset  = offset;
    if (gaugeGlow)  gaugeGlow.style.strokeDashoffset  = offset;
    if (gaugeValue) gaugeValue.textContent             = clamped;
    if (footerThreshold) footerThreshold.textContent  = clamped;
}

// ── Status message helper ──
let statusTimer = null;

function showStatus(message, isError = false) {
    if (!statusEl) return;

    statusEl.textContent = message;
    statusEl.style.color = isError ? "var(--error)" : "var(--success)";
    statusEl.classList.add("show");

    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
        statusEl.classList.remove("show");
    }, 2800);
}

// ── Load saved threshold ──
chrome.storage.sync.get(["claudeUsageThreshold"], (result) => {
    const saved = Number(result.claudeUsageThreshold);
    const value = (!Number.isNaN(saved) && saved >= 1 && saved <= 100) ? saved : 80;

    if (input) input.value = value;
    setGauge(value);
});

// ── Live gauge preview while typing ──
if (input) {
    input.addEventListener("input", () => {
        const val = Number(input.value);
        if (!Number.isNaN(val) && val >= 1 && val <= 100) {
            setGauge(val);
        }
    });
}

// ── Save button ──
if (saveBtn) {
    saveBtn.addEventListener("click", () => {
        const value = Number(input?.value);

        if (Number.isNaN(value) || value < 1 || value > 100) {
            showStatus("⚠ اكتب رقمًا بين 1 و 100", true);
            return;
        }

        chrome.storage.sync.set({ claudeUsageThreshold: value }, () => {
            setGauge(value);
            showStatus(`✓ تم الحفظ عند ${value}%`);
        });
    });
}

// ── Preset pills ──
presetPills.forEach((pill) => {
    pill.addEventListener("click", () => {
        const val = Number(pill.dataset.val);
        if (input) input.value = val;
        setGauge(val);
    });
});
