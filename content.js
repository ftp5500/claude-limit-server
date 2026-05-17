// =====================================================
// Claude Usage Monitor - Direct API Version
// Reads Claude usage limits directly from Claude API
// Neumorphic dark panel — compact collapsible design
// =====================================================

(function initClaudeUsageMonitorDirectApi() {
    const DEFAULT_THRESHOLD = 80;
    const REFRESH_INTERVAL_MS = 30 * 1000;
    const PANEL_ENABLED = true;
    const CARD_AUTO_CLOSE_MS = 15000; // auto-close expanded card after 15s

    let currentThreshold = DEFAULT_THRESHOLD;
    let alertShownKeys = new Set();
    let started = false;
    let isFetching = false;
    let lastOrgId = null;
    let lastOrgUrl = null;
    let cardOpen = false;
    let autoCloseTimer = null;
    let lastLimits = null;

    // ===============================
    // Settings
    // ===============================

    try {
        chrome.storage.sync.get(["claudeUsageThreshold"], (result) => {
            const saved = Number(result.claudeUsageThreshold);
            if (!Number.isNaN(saved) && saved >= 1 && saved <= 100) {
                currentThreshold = saved;
            }
        });
    } catch (e) {
        console.warn("[Cup] storage read failed:", e);
    }

    try {
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area !== "sync") return;
            if (changes.claudeUsageThreshold) {
                const v = Number(changes.claudeUsageThreshold.newValue);
                if (!Number.isNaN(v) && v >= 1 && v <= 100) {
                    currentThreshold = v;
                    alertShownKeys.clear();
                    if (lastLimits) renderCard(lastLimits);
                }
            }
        });
    } catch (e) {
        console.warn("[Cup] storage listener failed:", e);
    }

    // ===============================
    // Font injection
    // ===============================

    function injectFont() {
        if (document.getElementById("cup-font")) return;
        const link = document.createElement("link");
        link.id   = "cup-font";
        link.rel  = "stylesheet";
        link.href = "https://fonts.googleapis.com/css2?family=Oxanium:wght@400;600;700;800&display=swap";
        document.head.appendChild(link);
    }

    // ===============================
    // Helpers
    // ===============================

    function escapeHtml(v) {
        return String(v)
            .replaceAll("&","&amp;").replaceAll("<","&lt;")
            .replaceAll(">","&gt;").replaceAll('"',"&quot;")
            .replaceAll("'","&#039;");
    }

    function roundPercent(v) {
        const n = Number(v);
        return Number.isNaN(n) ? null : Math.round(n);
    }

    function formatResetTime(iso) {
        if (!iso) return "";
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return "";
        return d.toLocaleString("en-US", { month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit" });
    }

    function getLimitKey(item) {
        return `${item.key}-${item.resetsAt || "none"}`;
    }

    function isClaudePage()     { return location.hostname === "claude.ai"; }

    function isClaudeChatPage() {
        return (
            Boolean(document.querySelector("[aria-label='Write your prompt to Claude']")) ||
            location.pathname.includes("/chat") ||
            location.pathname === "/new"
        );
    }

    function maxPercent(limits) {
        if (!limits || !limits.length) return null;
        return Math.max(...limits.map(l => l.percent));
    }

    // ===============================
    // Find Org ID  (FIX #6)
    // ===============================

    function findOrganizationId() {
        const currentUrl = location.href;
        if (lastOrgId && lastOrgUrl === currentUrl) return lastOrgId;
        if (lastOrgUrl !== currentUrl) { lastOrgId = null; lastOrgUrl = currentUrl; }

        const re = /\/api\/organizations\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

        try {
            for (const e of performance.getEntriesByType("resource")) {
                const m = (e.name || "").match(re);
                if (m) { lastOrgId = m[1]; return lastOrgId; }
            }
        } catch (_) {}

        try {
            for (const el of document.querySelectorAll("a[href],script[src],link[href]")) {
                const m = (el.getAttribute("href") || el.getAttribute("src") || "").match(re);
                if (m) { lastOrgId = m[1]; return lastOrgId; }
            }
        } catch (_) {}

        try {
            for (const store of [localStorage, sessionStorage]) {
                for (let i = 0; i < store.length; i++) {
                    const m = (store.getItem(store.key(i)) || "").match(re);
                    if (m) { lastOrgId = m[1]; return lastOrgId; }
                }
            }
        } catch (_) {}

        return null;
    }

    // ===============================
    // Fetch Usage
    // ===============================

    async function fetchClaudeUsage() {
        if (isFetching) return null;
        const orgId = findOrganizationId();
        if (!orgId) return null;
        isFetching = true;
        try {
            const res = await fetch(`/api/organizations/${orgId}/usage`, {
                method: "GET", credentials: "include",
                headers: { Accept: "application/json" }
            });
            if (!res.ok) return null;
            return normalizeUsageData(await res.json());
        } catch (_) { return null; }
        finally { isFetching = false; }
    }

    function normalizeUsageData(data) {
        if (!data || typeof data !== "object") return [];
        const limits = [];

        function add(key, name, item) {
            if (!item || typeof item !== "object") return;
            const percent = roundPercent(item.utilization);
            if (percent === null) return;
            limits.push({
                key, name, percent,
                resetsAt:  item.resets_at || null,
                resetInfo: item.resets_at ? `Resets: ${formatResetTime(item.resets_at)}` : "",
                raw: item
            });
        }

        add("five_hour",          "Current session",             data.five_hour);
        add("seven_day",          "All models weekly",           data.seven_day);
        add("seven_day_opus",     "Opus weekly",                 data.seven_day_opus);
        add("seven_day_sonnet",   "Sonnet weekly",               data.seven_day_sonnet);
        add("seven_day_cowork",   "Claude Code weekly",          data.seven_day_cowork);
        add("seven_day_omelette", "Claude Design",               data.seven_day_omelette);

        if (data.extra_usage?.is_enabled === true) {
            const p = roundPercent(data.extra_usage.utilization);
            if (p !== null) limits.push({
                key: "extra_usage", name: "Extra usage", percent: p,
                resetsAt: null, resetInfo: "Extra usage enabled", raw: data.extra_usage
            });
        }

        return limits;
    }

    // ===============================
    // Panel DOM — build once
    // ===============================

    function buildPanel() {
        if (document.getElementById("claude-usage-panel")) return;

        const panel = document.createElement("div");
        panel.id = "claude-usage-panel";

        // toggle button
        const toggle = document.createElement("button");
        toggle.id = "cup-toggle";
        toggle.setAttribute("aria-label", "Claude Usage");
        toggle.innerHTML = `<span class="cup-icon">⚡</span><span class="cup-badge" id="cup-badge">--</span>`;
        toggle.addEventListener("click", toggleCard);

        // card
        const card = document.createElement("div");
        card.id = "cup-card";
        card.innerHTML = `
          <div class="cup-head">
            <span class="cup-title">Claude Usage</span>
            <button class="cup-close" id="cup-close" aria-label="Close">✕</button>
          </div>
          <div id="cup-rows"><div class="cup-loading">جاري التحميل...</div></div>
          <div class="cup-foot" id="cup-foot"></div>
        `;
        card.querySelector("#cup-close").addEventListener("click", closeCard);

        // stop auto-close timer when hovering the card
        card.addEventListener("mouseenter", () => clearTimeout(autoCloseTimer));
        card.addEventListener("mouseleave", () => { if (cardOpen) scheduleAutoClose(); });

        panel.appendChild(card);
        panel.appendChild(toggle);
        document.body.appendChild(panel);
    }

    function toggleCard() {
        cardOpen ? closeCard() : openCard();
    }

    function openCard() {
        cardOpen = true;
        document.getElementById("cup-card")?.classList.add("cup-open");
        scheduleAutoClose();
    }

    function closeCard() {
        cardOpen = false;
        clearTimeout(autoCloseTimer);
        document.getElementById("cup-card")?.classList.remove("cup-open");
    }

    function scheduleAutoClose() {
        clearTimeout(autoCloseTimer);
        autoCloseTimer = setTimeout(closeCard, CARD_AUTO_CLOSE_MS);
    }

    // ===============================
    // Render card content
    // ===============================

    function renderCard(limits) {
        const rowsEl = document.getElementById("cup-rows");
        const footEl = document.getElementById("cup-foot");
        if (!rowsEl) return;

        if (!limits || !limits.length) {
            rowsEl.innerHTML = `<div class="cup-loading">جاري التحميل...</div>`;
            return;
        }

        rowsEl.innerHTML = limits.map(item => {
            const high = item.percent >= currentThreshold;
            const pct  = Math.min(item.percent, 100);
            const reset = item.resetInfo
                ? `<div class="cup-reset">${escapeHtml(item.resetInfo)}</div>` : "";

            return `
              <div class="cup-row${high ? " cup-high" : ""}">
                <div class="cup-row-top">
                  <span class="cup-name">${escapeHtml(item.name)}</span>
                  <span class="cup-pct">${pct}%${high ? " ⚠" : ""}</span>
                </div>
                <div class="cup-bar-track">
                  <div class="cup-bar-fill" style="--pct:${pct}%"></div>
                </div>
                ${reset}
              </div>`;
        }).join("");

        if (footEl) {
            const t = new Date().toLocaleTimeString("en-US", { hour:"2-digit", minute:"2-digit", second:"2-digit" });
            footEl.textContent = `Updated ${t}`;
        }
    }

    // ===============================
    // Update toggle button badge
    // ===============================

    function updateToggle(limits) {
        const toggle = document.getElementById("cup-toggle");
        const badge  = document.getElementById("cup-badge");
        if (!toggle || !badge) return;

        // Show "Current session" (five_hour) specifically — fallback to max if not found
        const currentSession = limits?.find(l => l.key === "five_hour");
        const top = currentSession ? currentSession.percent : maxPercent(limits);
        const warn = top !== null && top >= currentThreshold;

        badge.textContent = top !== null ? `${top}%` : "--";
        toggle.classList.toggle("cup-warn", warn);
    }

    // ===============================
    // Hide / remove panel
    // ===============================

    function hidePanel() {
        const p = document.getElementById("claude-usage-panel");
        if (p) p.remove();
    }

    // ===============================
    // Toast alert  (FIX #5)
    // ===============================

    function showUsageToastForLimits(limits) {
        document.getElementById("claude-usage-alert-toast")?.remove();

        const toast = document.createElement("div");
        toast.id = "claude-usage-alert-toast";

        const rows = limits.map(item => {
            const reset = item.resetInfo
                ? `<br><span style="font-size:10px;color:#4a5270;">${escapeHtml(item.resetInfo)}</span>` : "";
            return `
              <div style="margin-top:8px;padding-top:8px;border-top:1px solid #252b40;">
                <strong style="color:#f59e0b;">${escapeHtml(item.name)}</strong><br>
                Reached <strong>${item.percent}%</strong>${reset}
              </div>`;
        }).join("");

        toast.innerHTML = `
          <div style="font-size:13px;font-weight:700;margin-bottom:2px;">⚠️ Claude Usage Alert</div>
          <div style="font-size:11px;color:#6b7494;margin-bottom:4px;">Threshold: ${currentThreshold}%</div>
          ${rows}
          <button id="cup-toast-close" style="
            margin-top:12px;background:#252b40;color:#dde3f0;border:none;
            border-radius:8px;padding:5px 12px;cursor:pointer;font-size:11px;
            font-family:inherit;font-weight:600;
            box-shadow:3px 3px 6px #11131e,-3px -3px 6px #2d3448;
          ">إغلاق</button>`;

        document.body.appendChild(toast);

        const dismiss = () => toast.remove();
        document.getElementById("cup-toast-close")?.addEventListener("click", dismiss);
        setTimeout(() => toast.parentElement && dismiss(), 18000);
    }

    function checkAlerts(limits) {
        if (!limits?.length) return;

        const reached = limits.filter(l => l.percent >= currentThreshold);
        const newOnes = reached.filter(l => !alertShownKeys.has(getLimitKey(l)));

        if (newOnes.length) {
            newOnes.forEach(l => alertShownKeys.add(getLimitKey(l)));
            showUsageToastForLimits(newOnes);
        }

        if (limits.every(l => l.percent < currentThreshold - 10)) {
            alertShownKeys.clear();
        }
    }

    // ===============================
    // Main loop
    // ===============================

    async function updateUsage() {
        if (!isClaudePage()) return;

        if (!isClaudeChatPage()) {
            hidePanel();
            return;
        }

        // Build panel structure if needed
        buildPanel();

        const limits = await fetchClaudeUsage();
        lastLimits = limits;

        renderCard(limits || []);
        updateToggle(limits || []);
        if (limits) checkAlerts(limits);
    }

    function start() {
        if (!document.body) { setTimeout(start, 1000); return; }
        if (started) return;
        started = true;

        injectFont();
        setTimeout(updateUsage, 1500);
        setInterval(updateUsage, REFRESH_INTERVAL_MS);
        console.log("[Cup] Neumorphic monitor started");
    }

    start();
})();
