// @bun
// public/assets/scripts/app-settings.js
(function() {
  const DEFAULT_THEME_COLOR = "#4f46e5";
  function normalizeThemeColor(value, fallback = DEFAULT_THEME_COLOR) {
    const color = String(value || "").trim();
    return /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : fallback;
  }
  function hexToRgb(color) {
    const value = normalizeThemeColor(color).slice(1);
    return [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16));
  }
  function rgbToHex(rgb) {
    return `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;
  }
  function relativeLuminance(rgb) {
    const channels = rgb.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  }
  function contrastRatio(first, second) {
    const lighter = Math.max(relativeLuminance(first), relativeLuminance(second));
    const darker = Math.min(relativeLuminance(first), relativeLuminance(second));
    return (lighter + 0.05) / (darker + 0.05);
  }
  function mixRgb(source, target, amount) {
    return source.map((channel, index) => channel + (target[index] - channel) * amount);
  }
  function createContrastingAccent(color, isDark) {
    const source = hexToRgb(color);
    const surface = hexToRgb(isDark ? "#202023" : "#ffffff");
    const target = isDark ? [255, 255, 255] : [0, 0, 0];
    let adjusted = source;
    for (let amount = 0;amount <= 1 && contrastRatio(adjusted, surface) < 4.5; amount += 0.025) {
      adjusted = mixRgb(source, target, amount);
    }
    return rgbToHex(adjusted);
  }
  function getAccentTextColor(accent) {
    const rgb = hexToRgb(accent);
    return contrastRatio(rgb, [255, 255, 255]) >= contrastRatio(rgb, [15, 23, 42]) ? "#ffffff" : "#0f172a";
  }
  function applyAppThemeColor(color) {
    const normalized = normalizeThemeColor(color);
    const isDark = document.documentElement.dataset.theme === "dark";
    const accent = createContrastingAccent(normalized, isDark);
    document.documentElement.style.setProperty("--accent-base", normalized);
    document.documentElement.style.setProperty("--accent", accent);
    document.documentElement.style.setProperty("--accent-contrast", getAccentTextColor(accent));
    document.documentElement.dataset.appThemeColor = normalized;
    window.dispatchEvent(new CustomEvent("kb-app-theme-change", {
      detail: { color: accent, baseColor: normalized, theme: isDark ? "dark" : "light" }
    }));
    return normalized;
  }
  function cacheAppThemeColor(color) {
    const normalized = normalizeThemeColor(color);
    const light = createContrastingAccent(normalized, false);
    const dark = createContrastingAccent(normalized, true);
    const scope = getCurrentDbSlug() || "default";
    try {
      localStorage.setItem(`kb-app-theme:${scope}`, JSON.stringify({
        base: normalized,
        light,
        dark,
        lightContrast: getAccentTextColor(light),
        darkContrast: getAccentTextColor(dark)
      }));
    } catch {}
    return normalized;
  }
  function restoreSavedThemeColor(modal) {
    applyAppThemeColor(modal?.dataset.initialThemeColor || DEFAULT_THEME_COLOR);
  }
  function getCurrentDbSlug() {
    return String(window.getCurrentDbParam?.() || "").trim();
  }
  async function fetchCurrentProjectInfo() {
    const currentDb = getCurrentDbSlug();
    if (!currentDb)
      return null;
    try {
      const resp = await fetch("/api/kb/list_projects");
      if (!resp.ok)
        return null;
      const data = await resp.json();
      const projects = Array.isArray(data.projects) ? data.projects : [];
      return projects.find((project) => project.slug === currentDb || project.name === currentDb) || null;
    } catch (e) {
      return null;
    }
  }
  function createModal() {
    const modal = document.createElement("div");
    modal.id = "appSettingsModal";
    modal.className = "modal-overlay";
    modal.innerHTML = `
      <div class="modal-content">
        <form id="appSettingsForm">
          <div class="form-group">
            <label for="appName">\u5E94\u7528\u540D\u79F0</label>
            <input type="text" id="appName" name="appName" maxlength="64" required />
          </div>
          <div class="form-group">
            <label for="appDesc">\u5E94\u7528\u63CF\u8FF0</label>
            <textarea id="appDesc" name="appDesc" maxlength="200"></textarea>
          </div>
          <div class="form-group" style="display:flex;flex-direction:column;gap:6px;">
            <label for="appThemeColor">\u5E94\u7528\u4E3B\u9898\u8272</label>
            <div style="display:flex;align-items:center;gap:10px;">
              <input type="color" id="appThemeColor" name="appThemeColor" value="#4f46e5" style="width:42px;height:32px;padding:2px;cursor:pointer;" />
              <output id="appThemeColorValue" style="font:500 13px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;color:var(--muted, #64748b);">#4F46E5</output>
            </div>
          </div>
          <div class="form-group" style="display:flex;flex-direction:column;gap:4px;">
            <label for="appLink" style="font-weight:500;">\u5916\u90E8\u94FE\u63A5</label>
            <input type="url" id="appLink" name="appLink" maxlength="300" placeholder="https://example.com"
              style="padding:7px 12px;border:1px solid #d1d5db;border-radius:6px;font-size:15px;outline:none;transition:border-color .2s;width:100%;box-sizing:border-box;"
              onfocus="this.style.borderColor='#6366f1'" onblur="this.style.borderColor='#d1d5db'"
            />
            <small style="color:#888;font-size:12px;">\u8BF7\u586B\u5199\u4EE5 http(s) \u5F00\u5934\u7684\u5B8C\u6574\u94FE\u63A5</small>
          </div>
          <div class="form-group">
            <label for="appLogo">Logo \u4E0A\u4F20</label>
            <input type="file" id="appLogo" name="appLogo" accept="image/*" />
            <div id="appLogoPreview" class="logo-preview"></div>
          </div>
          <div class="form-group">
            <label for="appBannerImage">\u9996\u9875 Banner \u80CC\u666F</label>
            <input id="appBannerImage" maxlength="2000" placeholder="\u7C98\u8D34\u56FE\u7247\u4E0A\u4F20\uFF0C\u6216\u586B\u5199\u56FE\u7247\u5730\u5740" />
            <img id="appBannerPreview" alt="Banner \u80CC\u666F\u9884\u89C8" hidden style="width:100%;height:120px;object-fit:cover;border-radius:8px" />
          </div>
          <div class="form-actions">
            <button type="button" class="btn" onclick="window.openKnowledgeBackup()">\u77E5\u8BC6\u5907\u4EFD</button><button type="button" class="btn" onclick="window.openKnowledgeImport()">\u77E5\u8BC6\u5BFC\u5165</button><button type="button" class="btn" id="openKnowledgeSync">\u77E5\u8BC6\u540C\u6B65</button>
            <button type="submit" class="btn primary">\u4FDD\u5B58</button>
            <button type="button" class="btn" id="closeAppSettingsModal">\u53D6\u6D88</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector("#openKnowledgeSync").onclick = () => openKnowledgeSync();
    const settingsForm = modal.querySelector("#appSettingsForm");
    const logoGroup = modal.querySelector("#appLogo")?.closest(".form-group");
    if (settingsForm && logoGroup) {
      settingsForm.insertBefore(logoGroup, settingsForm.firstElementChild);
    }
    const fields = document.createElement("div");
    fields.className = "app-settings-fields";
    settingsForm.querySelectorAll(":scope > .form-group").forEach((group) => fields.append(group));
    settingsForm.prepend(fields);
    modal.bannerUpload = window.bindBannerUpload(modal.querySelector("#appBannerImage"), modal.querySelector("#appBannerPreview"));
    const closeBtn = modal.querySelector("#closeAppSettingsModal");
    if (closeBtn)
      closeBtn.onclick = () => {
        modal.bannerUpload?.reset();
        restoreSavedThemeColor(modal);
        modal.style.display = "none";
      };
    const themeColorInput = modal.querySelector("#appThemeColor");
    const themeColorValue = modal.querySelector("#appThemeColorValue");
    if (themeColorInput) {
      themeColorInput.oninput = () => {
        const color = applyAppThemeColor(themeColorInput.value);
        if (themeColorValue)
          themeColorValue.textContent = color.toUpperCase();
      };
    }
    const logoInput = modal.querySelector("#appLogo");
    const preview = modal.querySelector("#appLogoPreview");
    if (logoInput && preview) {
      logoInput.onchange = (e) => {
        const file = e.target.files ? e.target.files[0] : null;
        preview.innerHTML = "";
        if (file) {
          const reader = new FileReader;
          reader.onload = (ev) => {
            preview.innerHTML = `<img src="${ev.target.result}" />`;
          };
          reader.readAsDataURL(file);
        }
      };
    }
    modal.addEventListener("paste", function(e) {
      const items = e.clipboardData.items;
      for (let i = 0;i < items.length; i++) {
        if (items[i].type.indexOf("image") !== -1) {
          const file = items[i].getAsFile();
          if (logoInput) {
            const dt = new DataTransfer;
            dt.items.add(file);
            logoInput.files = dt.files;
            logoInput.dispatchEvent(new Event("change"));
          }
          e.preventDefault();
          break;
        }
      }
    });
    const form = modal.querySelector("#appSettingsForm");
    if (form) {
      form.onsubmit = async function(e) {
        e.preventDefault();
        if (await submitSettings())
          modal.style.display = "none";
      };
    }
    return modal;
  }
  window.openKnowledgeBackup = function(importMode = false) {
    const database = getCurrentDbSlug();
    if (!database)
      return;
    document.getElementById("knowledgeBackupDialog")?.remove();
    const panel = document.createElement("dialog");
    panel.id = "knowledgeBackupDialog";
    panel.className = "modal-content";
    panel.innerHTML = `<h3>${importMode ? "\u77E5\u8BC6\u5BFC\u5165" : "\u77E5\u8BC6\u5907\u4EFD"}</h3><p>\u5F53\u524D\u5E94\u7528\u7684 ArangoDB \u6587\u6863\u4E0E\u5F15\u7528\u7684\u672C\u5730\u6587\u4EF6\u8D44\u6E90\uFF0C\u5BFC\u51FA\u4E3A GZIP \u538B\u7F29\u5305\u3002\u4E0D\u5305\u542B ES \u548C SQLite \u6570\u636E\u3002</p><p>\u5BFC\u5165\u4EC5\u652F\u6301\u6062\u590D\u5230\u539F\u5E94\u7528\uFF0C\u540C ID \u6587\u6863\u4F1A\u88AB\u8986\u76D6\uFF0C\u5176\u4ED6\u6587\u6863\u4FDD\u7559\u3002\u5BFC\u5165\u540E\u641C\u7D22\u7D22\u5F15\u9700\u8981\u91CD\u65B0\u540C\u6B65\u3002</p><input type="file" accept=".gz" data-archive-file ${importMode ? "" : "hidden"}><p role="status" data-archive-status></p><div class="form-actions"><button type="button" class="btn primary" data-archive-start>${importMode ? "\u5BFC\u5165\u5907\u4EFD" : "\u5BFC\u51FA\u538B\u7F29\u5305"}</button><button type="button" class="btn" data-archive-close>\u5173\u95ED</button></div>`;
    document.body.append(panel);
    panel.showModal();
    const button = panel.querySelector("[data-archive-start]"), status = panel.querySelector("[data-archive-status]");
    panel.querySelector("[data-archive-close]").onclick = () => panel.close();
    panel.addEventListener("close", () => panel.remove());
    button.onclick = async () => {
      const file = panel.querySelector("[data-archive-file]").files?.[0];
      if (importMode && !file) {
        status.textContent = "\u8BF7\u9009\u62E9\u5907\u4EFD\u538B\u7F29\u5305";
        return;
      }
      if (importMode && !confirm("\u5C06\u8986\u76D6\u5F53\u524D\u5E94\u7528\u4E2D\u76F8\u540C ID \u7684\u77E5\u8BC6\u548C\u5206\u7C7B\uFF0C\u662F\u5426\u5BFC\u5165\uFF1F"))
        return;
      button.disabled = true;
      status.textContent = importMode ? "\u6B63\u5728\u4E0A\u4F20\u5E76\u6062\u590D\u2026" : "\u6B63\u5728\u6253\u5305\u6570\u636E\u5E93\u4E0E\u6587\u4EF6\u8D44\u6E90\u2026";
      try {
        const response = await fetch(`/api/kb/knowledge-archive/${importMode ? "import" : "export"}?db=${encodeURIComponent(database)}`, importMode ? { method: "POST", body: file } : {});
        if (!response.ok) {
          const text = await response.text();
          let message = text;
          try {
            message = JSON.parse(text).error || text;
          } catch {}
          throw new Error(message);
        }
        if (importMode) {
          const data = await response.json();
          status.textContent = `\u5BFC\u5165\u5B8C\u6210\uFF1A${data.documents} \u6761\u6587\u6863\uFF0C${data.resources} \u4E2A\u6587\u4EF6\u3002${data.missing?.length ? "\u539F\u5907\u4EFD\u5305\u542B\u7F3A\u5931\u8D44\u6E90\u3002" : ""}`;
          await window.loadClasses?.();
        } else {
          const blob = await response.blob(), url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = `knowledge-${database}-${new Date().toISOString().slice(0, 10)}.json.gz`;
          document.body.append(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
          status.textContent = "\u5907\u4EFD\u5DF2\u5BFC\u51FA";
        }
      } catch (error) {
        status.textContent = error.message || "\u64CD\u4F5C\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5";
      } finally {
        button.disabled = false;
      }
    };
  };
  window.openKnowledgeImport = () => window.openKnowledgeBackup(true);
  async function openKnowledgeSync() {
    const database = getCurrentDbSlug();
    if (!database)
      return;
    let panel = document.getElementById("knowledgeSyncModal");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "knowledgeSyncModal";
      panel.className = "modal-overlay";
      panel.style.zIndex = "10001";
      panel.innerHTML = `<div class="modal-content" style="padding:24px;max-width:560px">
        <h3>\u77E5\u8BC6\u540C\u6B65</h3>
        <p>\u5C06\u5F53\u524D\u5E94\u7528\u7684 SQLite \u5B9E\u4F53\u3001\u5206\u7C7B\u3001\u7EF4\u62A4\u6743\u9650\u3001\u5C5E\u6027\u548C\u5173\u7CFB\u5BFC\u5165 ArangoDB\uFF0C\u518D\u540C\u6B65\u5230 Elasticsearch\u3002</p>
        <p>\u76F8\u540C ID \u7684\u5B9E\u4F53\u53CA\u5176\u51FA\u5411\u5173\u7CFB\u5C06\u4EE5 SQLite \u5185\u5BB9\u8986\u76D6\u3002\u4EC5\u5B58\u5728\u4E8E ArangoDB \u7684\u5176\u4ED6\u5B9E\u4F53\u4F1A\u4FDD\u7559\u3002\u5931\u8D25\u540E\u53EF\u91CD\u65B0\u6267\u884C\uFF1B\u5DF2\u5B8C\u6210\u7684\u6279\u6B21\u4F1A\u4FDD\u7559\u3002</p>
        <p data-sync-status role="status" aria-live="polite"></p>
        <div class="form-actions"><button type="button" class="btn primary" data-sync-start>\u5F00\u59CB\u540C\u6B65</button><button type="button" class="btn" data-sync-close>\u5173\u95ED</button></div>
      </div>`;
      document.body.appendChild(panel);
    }
    panel.style.display = "flex";
    const status = panel.querySelector("[data-sync-status]");
    const start = panel.querySelector("[data-sync-start]");
    let timer;
    panel.querySelector("[data-sync-close]").onclick = () => {
      clearTimeout(timer);
      panel.style.display = "none";
    };
    const endpoint = "/api/kb/knowledge-sync/sqlite/";
    const request = async (action, method = "GET") => {
      const response = await fetch(`${endpoint}${action}?db=${encodeURIComponent(database)}`, { method });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "\u540C\u6B65\u8BF7\u6C42\u5931\u8D25");
      return data;
    };
    const refresh = async () => {
      clearTimeout(timer);
      try {
        const data = await request("status");
        start.disabled = data.state === "running" || !data.configured;
        const phases = { sqlite: "\u8BFB\u53D6 SQLite", arangodb: "\u5199\u5165 ArangoDB", elasticsearch: "\u540C\u6B65 Elasticsearch" };
        status.textContent = !data.configured ? "\u5C1A\u672A\u914D\u7F6E ArangoDB / Elasticsearch \u8FDE\u63A5\u3002" : data.state === "idle" ? "\u9700\u8981\u7CFB\u7EDF\u7BA1\u7406\u5458\u6743\u9650\u3002\u5C1A\u672A\u5F00\u59CB\u540C\u6B65\u3002" : `${data.state === "completed" ? "\u540C\u6B65\u5B8C\u6210" : data.state === "failed" ? "\u540C\u6B65\u5931\u8D25" : phases[data.phase] || "\u540C\u6B65\u4E2D"}\uFF1A\u5B9E\u4F53 ${data.entities}/${data.total}\uFF0C\u5C5E\u6027\u53CA\u5173\u7CFB\u8FB9 ${data.links}\u3002${data.error || ""}`;
        if (data.state === "running" && panel.style.display !== "none")
          timer = setTimeout(refresh, 1500);
      } catch (error) {
        status.textContent = error.message;
        start.disabled = true;
      }
    };
    start.onclick = async () => {
      start.disabled = true;
      try {
        await request("start", "POST");
        await refresh();
      } catch (error) {
        status.textContent = error.message;
        start.disabled = false;
      }
    };
    await refresh();
  }
  async function submitSettings() {
    const currentDb = getCurrentDbSlug();
    if (document.getElementById("appBannerImage")?.dataset.uploading === "true")
      return false;
    if (!currentDb) {
      alert("\u5F53\u524D\u672A\u9009\u62E9\u5E94\u7528\uFF0C\u8BF7\u5148\u5728\u9875\u9762\u9876\u90E8\u9009\u62E9\u4E00\u4E2A\u5E94\u7528\u3002");
      return false;
    }
    const nameInput = document.getElementById("appName");
    const descInput = document.getElementById("appDesc");
    const logoInput = document.getElementById("appLogo");
    const linkInput = document.getElementById("appLink");
    const themeColorInput = document.getElementById("appThemeColor");
    if (!nameInput || !descInput || !logoInput || !linkInput || !themeColorInput)
      return false;
    const name = nameInput.value.trim();
    const desc = descInput.value.trim();
    const link = linkInput.value.trim();
    const themeColor = normalizeThemeColor(themeColorInput.value);
    let image = "";
    const currentProject = await fetchCurrentProjectInfo();
    if (logoInput.files && logoInput.files[0]) {
      image = await new Promise((resolve) => {
        const reader = new FileReader;
        reader.onload = (ev) => resolve(ev.target.result);
        reader.readAsDataURL(logoInput.files[0]);
      });
    } else {
      image = currentProject?.image || "";
    }
    try {
      const resp = await fetch("/api/kb/update_project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: currentDb,
          title: name,
          description: desc,
          image,
          banner_image: document.getElementById("appBannerImage").value.trim(),
          link,
          theme_color: themeColor
        })
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        alert(data.message || "\u4FDD\u5B58\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
        return false;
      }
      const project = data.project || {};
      window.dispatchEvent(new CustomEvent("kb-application-updated", { detail: project }));
      if (window.updateHeaderProjectInfo) {
        window.updateHeaderProjectInfo(currentDb, project.title || name, project.image || image, project.description || desc);
      }
      if (window.updateProjectEntryInUI) {
        window.updateProjectEntryInUI(currentDb, project.title || name, project.description || desc, project.image || image, project.link || link);
      }
      const savedThemeColor = cacheAppThemeColor(project.theme_color || themeColor);
      applyAppThemeColor(savedThemeColor);
      const modal = document.getElementById("appSettingsModal");
      if (modal)
        modal.dataset.initialThemeColor = savedThemeColor;
      return true;
    } catch (err) {
      console.error(err);
      alert("\u4FDD\u5B58\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u6216\u670D\u52A1\u5668\u72B6\u6001\u3002");
    }
  }
  async function openAppSettingsModal() {
    const currentDb = getCurrentDbSlug();
    if (!currentDb) {
      alert("\u5F53\u524D\u672A\u9009\u62E9\u5E94\u7528\uFF0C\u8BF7\u5148\u5728\u9875\u9762\u9876\u90E8\u9009\u62E9\u4E00\u4E2A\u5E94\u7528\u3002");
      return;
    }
    let modal = document.getElementById("appSettingsModal");
    if (!modal)
      modal = createModal();
    const project = await fetchCurrentProjectInfo();
    if (!project?.editSettings) {
      alert("\u4EC5\u521B\u5EFA\u8005\u6216\u83B7\u6388\u6743\u7684\u7EF4\u62A4\u6210\u5458\u53EF\u4EE5\u4FEE\u6539\u5E94\u7528\u8BBE\u7F6E");
      return;
    }
    const nameInput = document.getElementById("appName");
    const descInput = document.getElementById("appDesc");
    const linkInput = document.getElementById("appLink");
    const themeColorInput = document.getElementById("appThemeColor");
    const themeColorValue = document.getElementById("appThemeColorValue");
    const preview = document.getElementById("appLogoPreview");
    if (nameInput) {
      nameInput.value = project?.title || currentDb;
    }
    if (descInput) {
      descInput.value = project?.description || "";
    }
    if (linkInput) {
      linkInput.value = project?.link || "";
    }
    const themeColor = applyAppThemeColor(project?.theme_color || DEFAULT_THEME_COLOR);
    if (themeColorInput)
      themeColorInput.value = themeColor;
    if (themeColorValue)
      themeColorValue.textContent = themeColor.toUpperCase();
    modal.dataset.initialThemeColor = themeColor;
    if (preview) {
      preview.innerHTML = project?.image ? `<img src="${project.image}" />` : "";
    }
    document.getElementById("appBannerImage").value = project?.banner_image || "";
    modal.bannerUpload?.reset();
    modal.style.display = "flex";
  }
  window.openAppSettingsModal = openAppSettingsModal;
  window.applyAppThemeColor = applyAppThemeColor;
  new MutationObserver((mutations) => {
    if (!mutations.some((mutation) => mutation.attributeName === "data-theme"))
      return;
    applyAppThemeColor(document.documentElement.dataset.appThemeColor || DEFAULT_THEME_COLOR);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  function initCurrentProjectTheme() {
    fetchCurrentProjectInfo().then((project) => {
      const color = cacheAppThemeColor(project?.theme_color || DEFAULT_THEME_COLOR);
      applyAppThemeColor(color);
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initCurrentProjectTheme, { once: true });
  } else {
    initCurrentProjectTheme();
  }
})();
