// 应用设置面板：读取当前项目信息并保存到项目表
(function () {
  const DEFAULT_THEME_COLOR = '#4f46e5';

  function normalizeThemeColor(value, fallback = DEFAULT_THEME_COLOR) {
    const color = String(value || '').trim();
    return /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : fallback;
  }

  function hexToRgb(color) {
    const value = normalizeThemeColor(color).slice(1);
    return [0, 2, 4].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16));
  }

  function rgbToHex(rgb) {
    return `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
  }

  function relativeLuminance(rgb) {
    const channels = rgb.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return (0.2126 * channels[0]) + (0.7152 * channels[1]) + (0.0722 * channels[2]);
  }

  function contrastRatio(first, second) {
    const lighter = Math.max(relativeLuminance(first), relativeLuminance(second));
    const darker = Math.min(relativeLuminance(first), relativeLuminance(second));
    return (lighter + 0.05) / (darker + 0.05);
  }

  function mixRgb(source, target, amount) {
    return source.map((channel, index) => channel + ((target[index] - channel) * amount));
  }

  function createContrastingAccent(color, isDark) {
    const source = hexToRgb(color);
    const surface = hexToRgb(isDark ? '#202023' : '#ffffff');
    const target = isDark ? [255, 255, 255] : [0, 0, 0];
    let adjusted = source;
    for (let amount = 0; amount <= 1 && contrastRatio(adjusted, surface) < 4.5; amount += 0.025) {
      adjusted = mixRgb(source, target, amount);
    }
    return rgbToHex(adjusted);
  }

  function getAccentTextColor(accent) {
    const rgb = hexToRgb(accent);
    return contrastRatio(rgb, [255, 255, 255]) >= contrastRatio(rgb, [15, 23, 42])
      ? '#ffffff'
      : '#0f172a';
  }

  function applyAppThemeColor(color) {
    const normalized = normalizeThemeColor(color);
    const isDark = document.documentElement.dataset.theme === 'dark';
    const accent = createContrastingAccent(normalized, isDark);
    document.documentElement.style.setProperty('--accent-base', normalized);
    document.documentElement.style.setProperty('--accent', accent);
    document.documentElement.style.setProperty('--accent-contrast', getAccentTextColor(accent));
    document.documentElement.dataset.appThemeColor = normalized;
    window.dispatchEvent(new CustomEvent('kb-app-theme-change', {
      detail: { color: accent, baseColor: normalized, theme: isDark ? 'dark' : 'light' },
    }));
    return normalized;
  }

  function cacheAppThemeColor(color) {
    const normalized = normalizeThemeColor(color);
    const light = createContrastingAccent(normalized, false);
    const dark = createContrastingAccent(normalized, true);
    const scope = getCurrentDbSlug() || 'default';
    try {
      localStorage.setItem(`kb-app-theme:${scope}`, JSON.stringify({
        base: normalized,
        light,
        dark,
        lightContrast: getAccentTextColor(light),
        darkContrast: getAccentTextColor(dark),
      }));
    } catch {}
    return normalized;
  }

  function restoreSavedThemeColor(modal) {
    applyAppThemeColor(modal?.dataset.initialThemeColor || DEFAULT_THEME_COLOR);
  }

  function getCurrentDbSlug() {
    return String(window.getCurrentDbParam?.() || '').trim();
  }

  async function fetchCurrentProjectInfo() {
    const currentDb = getCurrentDbSlug();
    if (!currentDb) return null;
    try {
      const resp = await fetch('/api/kb/list_projects');
      if (!resp.ok) return null;
      const data = await resp.json();
      const projects = Array.isArray(data.projects) ? data.projects : [];
      return projects.find((project) => project.slug === currentDb || project.name === currentDb) || null;
    } catch (e) {
      return null;
    }
  }

  function createModal() {
    const modal = document.createElement('div');
    modal.id = 'appSettingsModal';
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-content">
        <form id="appSettingsForm">
          <div class="form-group">
            <label for="appName">应用名称</label>
            <input type="text" id="appName" name="appName" maxlength="64" required />
          </div>
          <div class="form-group">
            <label for="appDesc">应用描述</label>
            <textarea id="appDesc" name="appDesc" maxlength="200"></textarea>
          </div>
          <div class="form-group" style="display:flex;flex-direction:column;gap:6px;">
            <label for="appThemeColor">应用主题色</label>
            <div style="display:flex;align-items:center;gap:10px;">
              <input type="color" id="appThemeColor" name="appThemeColor" value="#4f46e5" style="width:42px;height:32px;padding:2px;cursor:pointer;" />
              <output id="appThemeColorValue" style="font:500 13px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;color:var(--muted, #64748b);">#4F46E5</output>
            </div>
          </div>
          <div class="form-group" style="display:flex;flex-direction:column;gap:4px;">
            <label for="appLink" style="font-weight:500;">外部链接</label>
            <input type="url" id="appLink" name="appLink" maxlength="300" placeholder="https://example.com"
              style="padding:7px 12px;border:1px solid #d1d5db;border-radius:6px;font-size:15px;outline:none;transition:border-color .2s;width:100%;box-sizing:border-box;"
              onfocus="this.style.borderColor='#6366f1'" onblur="this.style.borderColor='#d1d5db'"
            />
            <small style="color:#888;font-size:12px;">请填写以 http(s) 开头的完整链接</small>
          </div>
          <div class="form-group">
            <label for="appLogo">Logo 上传</label>
            <input type="file" id="appLogo" name="appLogo" accept="image/*" />
            <div id="appLogoPreview" class="logo-preview"></div>
          </div>
          <div class="form-group">
            <label for="appBannerImage">首页 Banner 背景</label>
            <input id="appBannerImage" maxlength="2000" placeholder="粘贴图片上传，或填写图片地址" />
            <img id="appBannerPreview" alt="Banner 背景预览" hidden style="width:100%;height:120px;object-fit:cover;border-radius:8px" />
          </div>
          <div class="form-actions">
            <button type="button" class="btn" onclick="window.openKnowledgeBackup()">\u77e5\u8bc6\u5907\u4efd</button><button type="button" class="btn" onclick="window.openKnowledgeImport()">知识导入</button><button type="button" class="btn" id="openKnowledgeSync">知识同步</button>
            <button type="submit" class="btn primary">保存</button>
            <button type="button" class="btn" id="closeAppSettingsModal">取消</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector('#openKnowledgeSync').onclick = () => openKnowledgeSync();
    // Logo 是应用最直观的标识，置于设置表单顶部方便先预览和替换。
    const settingsForm = modal.querySelector('#appSettingsForm');
    const logoGroup = modal.querySelector('#appLogo')?.closest('.form-group');
    if (settingsForm && logoGroup) {
      settingsForm.insertBefore(logoGroup, settingsForm.firstElementChild);
    }
    const fields = document.createElement('div');
    fields.className = 'app-settings-fields';
    settingsForm.querySelectorAll(':scope > .form-group').forEach((group) => fields.append(group));
    settingsForm.prepend(fields);
    modal.bannerUpload = window.bindBannerUpload(modal.querySelector('#appBannerImage'), modal.querySelector('#appBannerPreview'));
    const closeBtn = modal.querySelector('#closeAppSettingsModal');
    if (closeBtn) closeBtn.onclick = () => {
      modal.bannerUpload?.reset();
      restoreSavedThemeColor(modal);
      modal.style.display = 'none';
    };
    const themeColorInput = modal.querySelector('#appThemeColor');
    const themeColorValue = modal.querySelector('#appThemeColorValue');
    if (themeColorInput) {
      themeColorInput.oninput = () => {
        const color = applyAppThemeColor(themeColorInput.value);
        if (themeColorValue) themeColorValue.textContent = color.toUpperCase();
      };
    }
    const logoInput = modal.querySelector('#appLogo');
    const preview = modal.querySelector('#appLogoPreview');
    if (logoInput && preview) {
      logoInput.onchange = (e) => {
        const file = e.target.files ? e.target.files[0] : null;
        preview.innerHTML = '';
        if (file) {
          const reader = new FileReader();
          reader.onload = (ev) => {
            preview.innerHTML = `<img src="${ev.target.result}" />`;
          };
          reader.readAsDataURL(file);
        }
      };
    }
    // Add paste event to the entire modal for logo upload
    modal.addEventListener('paste', function(e) {
      const items = e.clipboardData.items;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const file = items[i].getAsFile();
          if (logoInput) {
            const dt = new DataTransfer();
            dt.items.add(file);
            logoInput.files = dt.files;
            logoInput.dispatchEvent(new Event('change'));
          }
          e.preventDefault(); // Prevent default paste behavior
          break;
        }
      }
    });
    const form = modal.querySelector('#appSettingsForm');
    if (form) {
      form.onsubmit = async function (e) {
        e.preventDefault();
        if (await submitSettings()) modal.style.display = 'none';
      };
    }
    return modal;
  }

  window.openKnowledgeBackup = function (importMode = false) {
    const database = getCurrentDbSlug(); if (!database) return;
    document.getElementById('knowledgeBackupDialog')?.remove();
    const panel = document.createElement('dialog'); panel.id = 'knowledgeBackupDialog'; panel.className = 'modal-content';
    panel.innerHTML = `<h3>${importMode ? '知识导入' : '知识备份'}</h3><p>当前应用的 ArangoDB 文档与引用的本地文件资源，导出为 GZIP 压缩包。不包含 ES 和 SQLite 数据。</p><p>导入仅支持恢复到原应用，同 ID 文档会被覆盖，其他文档保留。导入后搜索索引需要重新同步。</p><input type="file" accept=".gz" data-archive-file ${importMode ? '' : 'hidden'}><p role="status" data-archive-status></p><div class="form-actions"><button type="button" class="btn primary" data-archive-start>${importMode ? '导入备份' : '导出压缩包'}</button><button type="button" class="btn" data-archive-close>关闭</button></div>`;
    document.body.append(panel); panel.showModal();
    const button = panel.querySelector('[data-archive-start]'), status = panel.querySelector('[data-archive-status]');
    panel.querySelector('[data-archive-close]').onclick = () => panel.close();
    panel.addEventListener('close',()=>panel.remove());
    button.onclick = async () => {
      const file = panel.querySelector('[data-archive-file]').files?.[0];
      if (importMode && !file) { status.textContent = '请选择备份压缩包'; return; }
      if (importMode && !confirm('将覆盖当前应用中相同 ID 的知识和分类，是否导入？')) return;
      button.disabled = true; status.textContent = importMode ? '正在上传并恢复…' : '正在打包数据库与文件资源…';
      try {
        const response = await fetch(`/api/kb/knowledge-archive/${importMode ? 'import' : 'export'}?db=${encodeURIComponent(database)}`, importMode ? {method:'POST',body:file} : {});
        if (!response.ok) { const text = await response.text(); let message=text; try { message=JSON.parse(text).error || text; } catch {} throw new Error(message); }
        if (importMode) {
          const data = await response.json(); status.textContent = `导入完成：${data.documents} 条文档，${data.resources} 个文件。${data.missing?.length ? '原备份包含缺失资源。' : ''}`;
          await window.loadClasses?.();
        } else {
          const blob = await response.blob(), url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href=url; link.download=`knowledge-${database}-${new Date().toISOString().slice(0,10)}.json.gz`; document.body.append(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(url),60000); status.textContent = '备份已导出';
        }
      } catch (error) { status.textContent = error.message || '操作失败，请重试'; }
      finally { button.disabled = false; }
    };
  };
  window.openKnowledgeImport = () => window.openKnowledgeBackup(true);
  async function openKnowledgeSync() {
    const database = getCurrentDbSlug();
    if (!database) return;
    let panel = document.getElementById('knowledgeSyncModal');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'knowledgeSyncModal';
      panel.className = 'modal-overlay';
      panel.style.zIndex = '10001';
      panel.innerHTML = `<div class="modal-content" style="padding:24px;max-width:560px">
        <h3>知识同步</h3>
        <p>将当前应用的 SQLite 实体、分类、维护权限、属性和关系导入 ArangoDB，再同步到 Elasticsearch。</p>
        <p>相同 ID 的实体及其出向关系将以 SQLite 内容覆盖。仅存在于 ArangoDB 的其他实体会保留。失败后可重新执行；已完成的批次会保留。</p>
        <p data-sync-status role="status" aria-live="polite"></p>
        <div class="form-actions"><button type="button" class="btn primary" data-sync-start>开始同步</button><button type="button" class="btn" data-sync-close>关闭</button></div>
      </div>`;
      document.body.appendChild(panel);
    }
    panel.style.display = 'flex';
    const status = panel.querySelector('[data-sync-status]');
    const start = panel.querySelector('[data-sync-start]');
    let timer;
    panel.querySelector('[data-sync-close]').onclick = () => { clearTimeout(timer); panel.style.display = 'none'; };
    const endpoint = '/api/kb/knowledge-sync/sqlite/';
    const request = async (action, method = 'GET') => {
      const response = await fetch(`${endpoint}${action}?db=${encodeURIComponent(database)}`, { method });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '同步请求失败');
      return data;
    };
    const refresh = async () => {
      clearTimeout(timer);
      try {
        const data = await request('status');
        start.disabled = data.state === 'running' || !data.configured;
        const phases = { sqlite: '读取 SQLite', arangodb: '写入 ArangoDB', elasticsearch: '同步 Elasticsearch' };
        status.textContent = !data.configured ? '尚未配置 ArangoDB / Elasticsearch 连接。' : data.state === 'idle' ? '需要系统管理员权限。尚未开始同步。' :
          `${data.state === 'completed' ? '同步完成' : data.state === 'failed' ? '同步失败' : phases[data.phase] || '同步中'}：实体 ${data.entities}/${data.total}，属性及关系边 ${data.links}。${data.error || ''}`;
        if (data.state === 'running' && panel.style.display !== 'none') timer = setTimeout(refresh, 1500);
      } catch (error) { status.textContent = error.message; start.disabled = true; }
    };
    start.onclick = async () => {
      start.disabled = true;
      try { await request('start', 'POST'); await refresh(); }
      catch (error) { status.textContent = error.message; start.disabled = false; }
    };
    await refresh();
  }

  async function submitSettings() {
    const currentDb = getCurrentDbSlug();
    if (document.getElementById('appBannerImage')?.dataset.uploading === 'true') return false;
    if (!currentDb) {
      alert('当前未选择应用，请先在页面顶部选择一个应用。');
      return false;
    }
    const nameInput = document.getElementById('appName');
    const descInput = document.getElementById('appDesc');
    const logoInput = document.getElementById('appLogo');
    const linkInput = document.getElementById('appLink');
    const themeColorInput = document.getElementById('appThemeColor');
    if (!nameInput || !descInput || !logoInput || !linkInput || !themeColorInput) return false;
    const name = nameInput.value.trim();
    const desc = descInput.value.trim();
    const link = linkInput.value.trim();
    const themeColor = normalizeThemeColor(themeColorInput.value);
    let image = '';
    const currentProject = await fetchCurrentProjectInfo();
    if (logoInput.files && logoInput.files[0]) {
      image = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = (ev) => resolve(ev.target.result);
        reader.readAsDataURL(logoInput.files[0]);
      });
    } else {
      image = currentProject?.image || '';
    }
    try {
      const resp = await fetch('/api/kb/update_project', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: currentDb,
          title: name,
          description: desc,
          image,
          banner_image: document.getElementById('appBannerImage').value.trim(),
          link,
          theme_color: themeColor,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        alert(data.message || '保存失败，请稍后重试。');
        return false;
      }
      const project = data.project || {};
      window.dispatchEvent(new CustomEvent('kb-application-updated', { detail: project }));
      if (window.updateHeaderProjectInfo) {
        window.updateHeaderProjectInfo(
          currentDb,
          project.title || name,
          project.image || image,
          project.description || desc,
        );
      }
      if (window.updateProjectEntryInUI) {
        window.updateProjectEntryInUI(currentDb, project.title || name, project.description || desc, project.image || image, project.link || link);
      }
      const savedThemeColor = cacheAppThemeColor(project.theme_color || themeColor);
      applyAppThemeColor(savedThemeColor);
      const modal = document.getElementById('appSettingsModal');
      if (modal) modal.dataset.initialThemeColor = savedThemeColor;
      return true;
    } catch (err) {
      console.error(err);
      alert('保存失败，请检查网络或服务器状态。');
    }
  }

  async function openAppSettingsModal() {
    const currentDb = getCurrentDbSlug();
    if (!currentDb) {
      alert('当前未选择应用，请先在页面顶部选择一个应用。');
      return;
    }
    let modal = document.getElementById('appSettingsModal');
    if (!modal) modal = createModal();
    const project = await fetchCurrentProjectInfo();
    if (!project?.editSettings) { alert('仅创建者或获授权的维护成员可以修改应用设置'); return; }
    const nameInput = document.getElementById('appName');
    const descInput = document.getElementById('appDesc');
    const linkInput = document.getElementById('appLink');
    const themeColorInput = document.getElementById('appThemeColor');
    const themeColorValue = document.getElementById('appThemeColorValue');
    const preview = document.getElementById('appLogoPreview');
    if (nameInput) {
      nameInput.value = project?.title || currentDb;
    }
    if (descInput) {
      descInput.value = project?.description || '';
    }
    if (linkInput) {
      linkInput.value = project?.link || '';
    }
    const themeColor = applyAppThemeColor(project?.theme_color || DEFAULT_THEME_COLOR);
    if (themeColorInput) themeColorInput.value = themeColor;
    if (themeColorValue) themeColorValue.textContent = themeColor.toUpperCase();
    modal.dataset.initialThemeColor = themeColor;
    if (preview) {
      preview.innerHTML = project?.image
        ? `<img src="${project.image}" />`
        : '';
    }
    document.getElementById('appBannerImage').value = project?.banner_image || '';
    modal.bannerUpload?.reset();
    modal.style.display = 'flex';
  }

  window.openAppSettingsModal = openAppSettingsModal;
  window.applyAppThemeColor = applyAppThemeColor;

  new MutationObserver((mutations) => {
    if (!mutations.some((mutation) => mutation.attributeName === 'data-theme')) return;
    applyAppThemeColor(document.documentElement.dataset.appThemeColor || DEFAULT_THEME_COLOR);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  function initCurrentProjectTheme() {
    fetchCurrentProjectInfo().then((project) => {
      const color = cacheAppThemeColor(project?.theme_color || DEFAULT_THEME_COLOR);
      applyAppThemeColor(color);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCurrentProjectTheme, { once: true });
  } else {
    initCurrentProjectTheme();
  }
})();
