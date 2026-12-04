(function () {
  // Inline detail panel helper
  // ----------------------
  const SHOW_DETAIL_ATTR_SECTION = false;
  let imageTabPasteController = null;
  const shared = window.kbApp || {};
  const state = shared.state || {};
  const appendDetailDb = (url) => {
    const db = window.getCurrentDbParam();
    if (db) url.searchParams.set("db", db);
    return url;
  };
  const canEditDefaultApplication = () => window.getCurrentDbParam() === "default";
  if (typeof state.bindAlias === "function") {
    state.bindAlias("kbActiveDetailNodeId", "activeDetailNodeId", "");
    state.bindAlias("kbActiveDetailRouteId", "activeDetailRouteId", "");
    state.bindAlias("kbActiveVisNodeId", "activeVisNodeId", "");
  }
  if (
    typeof marked !== "undefined" &&
    typeof marked.setOptions === "function"
  ) {
    marked.setOptions({
      gfm: true,
      breaks: false,
    });
  }

  const detailPdfViewerState = {
    renderSeq: 0,
    doc: null,
    url: "",
    resizeObserver: null,
  };

  function resetDetailPdfViewer() {
    detailPdfViewerState.renderSeq += 1;
    detailPdfViewerState.url = "";
    detailPdfViewerState.resizeObserver?.disconnect?.();
    detailPdfViewerState.resizeObserver = null;
    if (
      detailPdfViewerState.doc &&
      typeof detailPdfViewerState.doc.destroy === "function"
    ) {
      try {
        detailPdfViewerState.doc.destroy();
      } catch {}
    }
    detailPdfViewerState.doc = null;
  }

  function hideDetailPanel() {
    if (window.kbGraphDetails?.isActive()) { window.kbGraphDetails.close(); return; }
    try {
      const dp = document.getElementById("detailPanel");
      if (dp) {
        dp.style.display = "none";
        dp.classList.remove("app-home-detail-open");
      }
      // show default table/vis area depending on current mode
      if (window.kbViewMode === "vis") {
        if (cywrap) cywrap.style.display = "";
      }
      if (window.kbViewMode === "table") {
        if (tablePanel) tablePanel.style.display = "";
      }
      // Do not alter btnViewDetail here; setViewMode handles toggle state.
    } catch {}
  }

  // Helpers (adapted from kb_detail.html)
  function setText(el, text) {
    if (el) el.textContent = text || "";
  }
  function formatPropValue(v) {
    if (v === null || typeof v === "undefined") return "";
    if (
      typeof v === "string" ||
      typeof v === "number" ||
      typeof v === "boolean"
    )
      return String(v);
    if (
      v &&
      typeof v === "object" &&
      (typeof v.date === "string" || typeof v.time === "string")
    ) {
      const t = extractDateString(v);
      if (t) return t;
    }
    if (v && typeof v === "object" && typeof v.amount !== "undefined") {
      const amt = v.amount;
      const unit = v.unit || "";
      return unit ? `${amt} ${unit}` : String(amt);
    }
    if (
      v &&
      typeof v === "object" &&
      typeof v.latitude !== "undefined" &&
      typeof v.longitude !== "undefined"
    ) {
      return `${v.latitude}, ${v.longitude}`;
    }
    try {
      if (
        v &&
        typeof v === "object" &&
        (v["entity-type"] ||
          v["entity_type"] ||
          v.id ||
          v["numeric-id"] ||
          v.numeric_id)
      ) {
        const lbl =
          v["entity_label_zh"] ??
          v.entity_label_zh ??
          v["label_zh"] ??
          v.label_zh ??
          null;
        if (lbl != null && String(lbl).trim() !== "") return String(lbl);
        const n = v["numeric-id"] ?? v.numeric_id ?? null;
        if (n != null) return String(n);
        if (v.id) return String(v.id);
      }
    } catch (e) {}
    if (v && typeof v === "object" && typeof v.url === "string") return v.url;
    try {
      return JSON.stringify(v, null, 0);
    } catch {
      return String(v);
    }
  }

  function isImageUrl(u) {
    try {
      if (!u || typeof u !== "string") return false;
      if (u.startsWith("data:image/")) return true;
      const lower = u.split("?")[0].toLowerCase();
      return /\.(png|jpg|jpeg|gif|webp|bmp|svg|heif|heic)$/.test(lower);
    } catch {
      return false;
    }
  }

  function isAnimatedImageVideoUrl(u) {
    try {
      if (!u || typeof u !== "string") return false;
      if (u.startsWith("data:video/")) return true;
      const lower = u.split("?")[0].toLowerCase();
      return /\.(mov|mp4|webm|ogg|m4v)$/.test(lower);
    } catch {
      return false;
    }
  }

  function isPdfUrl(u) {
    try {
      if (!u || typeof u !== "string") return false;
      const lower = u.split("?")[0].toLowerCase();
      return /\.pdf$/.test(lower) || /\/node-pdfs\//i.test(lower);
    } catch {
      return false;
    }
  }

  function extractImageUrls(v, allowLoose = false) {
    const out = [];
    try {
      if (!v) return out;
      if (typeof v === "string") {
        const trimmed = v.trim();
        if (!trimmed) return out;
        if (
          isImageUrl(trimmed) ||
          (allowLoose && /^https?:\/\//i.test(trimmed))
        )
          out.push(trimmed);
      } else if (Array.isArray(v)) {
        for (const it of v) out.push(...extractImageUrls(it, allowLoose));
      } else if (typeof v === "object") {
        const possibleKeys = [
          "url",
          "href",
          "link",
          "value",
          "image",
          "thumbnail",
          "thumb",
          "source",
          "src",
        ];
        for (const key of possibleKeys) {
          const val = v[key];
          if (typeof val === "string") {
            const trimmed = val.trim();
            if (!trimmed) continue;
            if (
              isImageUrl(trimmed) ||
              (allowLoose && /^https?:\/\//i.test(trimmed))
            )
              out.push(trimmed);
          }
        }
        for (const key of Object.keys(v)) {
          const val = v[key];
          if (typeof val === "string") {
            const trimmed = val.trim();
            if (!trimmed) continue;
            if (
              isImageUrl(trimmed) ||
              (allowLoose && /^https?:\/\//i.test(trimmed))
            )
              out.push(trimmed);
          } else if (typeof val === "object")
            out.push(...extractImageUrls(val, allowLoose));
          else if (Array.isArray(val))
            out.push(...extractImageUrls(val, allowLoose));
        }
      }
    } catch {}
    return out;
  }
  function normalizeImageUrl(url) {
    try {
      const trimmed = (url || "").trim();
      if (!trimmed) return "";
      return trimmed;
    } catch {
      return url;
    }
  }
  function isLocalKnowledgeMedia(value) {
    if (typeof value !== 'string' || !value.trim()) return false;
    try {
      const url = new URL(value, window.location.origin);
      return url.origin === window.location.origin && url.pathname.startsWith('/static/uploads/');
    } catch { return false; }
  }
  function addImageCandidate(list, seen, url, label, force = false) {
    try {
      if (!url || typeof url !== "string") return;
      const normalized = normalizeImageUrl(url);
      const src = (normalized || url || "").trim();
      if (!src || !isLocalKnowledgeMedia(src)) return;
      if (!force && !isImageUrl(src)) return;
      if (seen.has(src)) return;
      seen.add(src);
      const text = label ? String(label).trim() : "";
      list.push({ url: src, label: text });
    } catch {}
  }

  function addImageCandidatesFromValue(
    list,
    seen,
    value,
    label,
    allowLoose = false,
  ) {
    try {
      const urls = extractImageUrls(value, allowLoose);
      if (!urls || !urls.length) return;
      urls.forEach((u) => addImageCandidate(list, seen, u, label, true));
    } catch {}
  }

  function normalizeMediaStringList(value) {
    try {
      if (Array.isArray(value)) {
        return value
          .map((item) => String(item || "").trim())
          .filter(Boolean);
      }
      const text = String(value || "").trim();
      if (!text) return [];
      if (text.startsWith("[") && text.endsWith("]")) {
        try {
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed)) {
            return parsed
              .map((item) => String(item || "").trim())
              .filter(Boolean);
          }
        } catch {}
      }
      return [text];
    } catch {
      return [];
    }
  }

  function syncDetailTopMediaStage() {
    const stage = document.getElementById("detailTopMediaStage");
    if (!stage) return;
    const media = [
      { key: "image", panel: document.getElementById("wikiTopMedia") },
      { key: "video", panel: document.getElementById("wikiTopVideo") },
      { key: "pdf", panel: document.getElementById("wikiTopPdf") },
    ];
    const available = media.filter((item) => item.panel && item.panel.childElementCount > 0);
    const hasMedia = available.length > 0;
    let active = String(stage.dataset.activeMedia || "");
    if (!available.some((item) => item.key === active)) active = available[0]?.key || "";
    stage.dataset.activeMedia = active;
    media.forEach((item) => {
      if (item.panel) item.panel.style.display = item.key === active ? "block" : "none";
    });
    const tabs = document.getElementById("detailMediaTabs");
    if (tabs) {
      tabs.style.display = available.length > 1 ? "flex" : "none";
      tabs.querySelectorAll("[data-media-tab]").forEach((button) => {
        const key = button.dataset.mediaTab || "";
        const isAvailable = available.some((item) => item.key === key);
        const isActive = key === active;
        button.hidden = !isAvailable;
        button.classList.toggle("active", isActive);
        button.setAttribute("aria-selected", isActive ? "true" : "false");
        button.tabIndex = isActive ? 0 : -1;
        button.onclick = () => {
          stage.dataset.activeMedia = key;
          syncDetailTopMediaStage();
        };
      });
    }
    stage.style.display = hasMedia ? "" : "none";
    const hero = document.getElementById("wikiTop");
    if (hero) hero.classList.toggle("has-top-media", hasMedia);
  }

  function pickLabelValue(value) {
    if (!value) return "";
    if (typeof value === "string" || typeof value === "number")
      return String(value).trim();
    if (Array.isArray(value)) {
      for (const item of value) {
        const txt = pickLabelValue(item);
        if (txt) return txt;
      }
      return "";
    }
    if (typeof value === "object") {
      const candidateKeys = [
        "zh",
        "zh-cn",
        "zh-hans",
        "cn",
        "chs",
        "label",
        "name",
        "title",
        "text",
        "value",
      ];
      for (const key of candidateKeys) {
        const nested = value[key];
        if (typeof nested === "string" || typeof nested === "number") {
          const txt = String(nested).trim();
          if (txt) return txt;
        }
      }
      for (const key of Object.keys(value)) {
        const nested = value[key];
        const txt = pickLabelValue(nested);
        if (txt) return txt;
      }
    }
    return "";
  }

  function isMediaAttrItem(item) {
    if (!item) return false;
    const dtype = String(item.datatype || item.datavalue?.type || "").trim();
    const rawName = (
      item.property_label_zh ||
      item.property_label ||
      item.property ||
      item.label_zh ||
      item.label ||
      item.name ||
      ""
    )
      .toString()
      .trim();
    const name = rawName.toLowerCase();
    if (dtype === "commonsMedia") return true;
    if (name.includes("媒体") || name.includes("media")) return true;
    if (name.includes("图像") || name.includes("image")) return true;
    return false;
  }

  function renderWikiMediaGrid(items, extraEntries = [], options = {}) {
    const topMedia = document.getElementById("wikiTopMedia");
    const grid = document.getElementById("wikiMediaGrid");
    if (grid) {
      grid.style.display = "none";
      grid.innerHTML = "";
    }
    if (!topMedia) return;
    topMedia.innerHTML = "";
    const entries = [];
    const seedEntries = Array.isArray(extraEntries) ? extraEntries : [];
    seedEntries.forEach((entry) => {
      const url = String(entry?.url || "").trim();
      if (url) entries.push({ url, label: String(entry?.label || "媒体") });
    });

    if ((!Array.isArray(items) || !items.length) && !entries.length) {
      topMedia.style.display = "none";
      syncDetailTopMediaStage();
      return false;
    }

    for (const it of Array.isArray(items) ? items : []) {
      if (!it) continue;
      const title = (
        it.property_label_zh ||
        it.property_label ||
        it.property ||
        it.label_zh ||
        it.label ||
        it.name ||
        "媒体"
      ).toString();
      let rawVal =
        typeof it.value !== "undefined"
          ? it.value
          : it.val ||
            it.text ||
            it.description ||
            it.value_raw ||
            it.data ||
            "";
      if (typeof rawVal === "string") {
        const trimmed = rawVal.trim();
        if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
          try {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) rawVal = parsed;
          } catch {}
        }
      }

      const values = Array.isArray(rawVal) ? rawVal : [rawVal];
      for (const val of values) {
        if (val === null || typeof val === "undefined") continue;
        const stringValue = String(val).trim();
        if (!stringValue) continue;
        if (isAnimatedImageVideoUrl(stringValue) || isPdfUrl(stringValue)) continue;
        try {
          const imgs = extractImageUrls(stringValue, true);
          if (imgs && imgs.length) {
            for (const src of imgs) {
              entries.push({ url: src, label: title });
            }
          }
        } catch {}
      }
    }

    if (!entries.length) {
      topMedia.style.display = "none";
      syncDetailTopMediaStage();
      return;
    }

    // The top carousel only displays images stored in local uploads.
    for (let index = entries.length - 1; index >= 0; index--) {
      let isLocal = false;
      try {
        const url = new URL(entries[index].url, window.location.origin);
        isLocal = url.origin === window.location.origin && url.pathname.startsWith('/static/uploads/');
      } catch {}
      if (!isLocal) entries.splice(index, 1);
    }
    if (!entries.length) {
      topMedia.style.display = "none";
      syncDetailTopMediaStage();
      return false;
    }
    // Uploads append to stored media; show the newest additions first.
    entries.reverse();
    const thumbnails = document.createElement("div");
    thumbnails.className = "detail-image-thumbnails";
    const sortStatus = document.createElement('span');
    sortStatus.className = 'detail-image-sort-status';
    sortStatus.setAttribute('role', 'status');
    const clearDropHints = () => thumbnails.querySelectorAll('.drop-before,.drop-after').forEach(item => item.classList.remove('drop-before','drop-after'));
    if (entries.length > 1) {
      thumbnails.classList.add("is-draggable");
      let suppressThumbnailClick = false;
      thumbnails.addEventListener("click", (event) => {
        if (!suppressThumbnailClick) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        suppressThumbnailClick = false;
      }, true);
      thumbnails.addEventListener("pointerdown", (event) => {
        if (options.onReorder && event.target.closest('[draggable="true"]')) return;
        if (event.button !== 0 || !event.isPrimary || event.target.closest(".detail-image-thumbnail-delete")) return;
        const pointerId = event.pointerId;
        const startX = event.clientX;
        const startScrollLeft = thumbnails.scrollLeft;
        let dragged = false;
        const move = (moveEvent) => {
          if (moveEvent.pointerId !== pointerId) return;
          const delta = moveEvent.clientX - startX;
          if (!dragged && Math.abs(delta) < 5) return;
          dragged = true;
          thumbnails.classList.add("is-dragging");
          thumbnails.scrollLeft = startScrollLeft - delta;
          moveEvent.preventDefault();
        };
        const end = (endEvent) => {
          if (endEvent.pointerId !== pointerId) return;
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", end);
          window.removeEventListener("pointercancel", end);
          thumbnails.classList.remove("is-dragging");
          if (dragged) {
            suppressThumbnailClick = true;
            window.setTimeout(() => { suppressThumbnailClick = false; }, 0);
          }
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", end);
        window.addEventListener("pointercancel", end);
      });
    }
    const carousel = document.createElement("div");
    carousel.className = "detail-carousel-container";
    const slides = document.createElement("div");
    slides.className = "detail-carousel-slides";

    const captionHost=document.createElement('div');captionHost.className='detail-image-caption-host';
    const heroCopy=document.createElement('div');heroCopy.className='detail-image-hero-copy';
    const heroTitle=document.createElement('h3');heroTitle.className='detail-image-hero-title';
    const heroMeta=document.createElement('span');heroMeta.className='detail-image-hero-meta';
    heroMeta.textContent=`图片资料 · 1 / ${entries.length}`;
    const defaultTitle=document.getElementById('wikiTopTitle')?.textContent.trim() || '图片资料';
    heroTitle.textContent=options.imageMetadata?.find(item=>item.url===entries[0].url)?.title || defaultTitle;
    const captions=[];
    entries.forEach((entry, index) => {
      const slide = document.createElement("div");
      slide.className = "detail-carousel-slide";
      const img = document.createElement("img");
      img.src = entry.url;
      img.addEventListener('load', () => { if (index === currentIndex) updateTransform(); });
      img.alt = entry.label || `Image ${index + 1}`;
      img.onclick = () => window.openKnowledgeImageViewer?.(entries.map(item=>({url:item.url,label:options.imageMetadata?.find(meta=>meta.url===item.url)?.title||item.label,description:options.imageMetadata?.find(meta=>meta.url===item.url)?.description||''})),index);
      const metadata=options.imageMetadata?.find(item=>item.url===entry.url)||{};
      const description = metadata.description || '', title=metadata.title||'';
      img.alt = description || entry.label || `图片 ${index+1}`;
      slide.appendChild(img);
      const caption = document.createElement('div'); caption.className='detail-image-caption';caption.hidden=!(title||description);caption.dataset.hasDescription=String(Boolean(description));
      const captionTitle=document.createElement('h4');captionTitle.className='detail-image-caption-title';captionTitle.textContent=title;captionTitle.hidden=!title;caption.append(captionTitle);
      const captionText=document.createElement('p');captionText.textContent=description;captionText.hidden=!description;caption.append(captionText);
      if(options.canDelete?.(entry.url) && options.onDescribe){
        const edit=document.createElement('button');edit.type='button';edit.className='detail-image-caption-edit';edit.innerHTML='<i class="fa-regular fa-pen-to-square" aria-hidden="true"></i>';edit.title=description?'编辑描述':'添加图片描述';edit.setAttribute('aria-label',edit.title);edit.setAttribute('aria-expanded','false');
        edit.onclick=()=>{
          if(caption.querySelector('textarea'))return;caption.hidden=false;captionHost.hidden=false;edit.setAttribute('aria-expanded','true');
          const titleInput=document.createElement('input');titleInput.type='text';titleInput.maxLength=300;titleInput.value=captionTitle.textContent;titleInput.placeholder='图片标题';titleInput.setAttribute('aria-label','图片标题');titleInput.className='detail-image-title-input';
          const textarea=document.createElement('textarea');textarea.value=captionText.textContent;textarea.maxLength=4000;textarea.placeholder='为这张图片添加简短说明…';textarea.setAttribute('aria-label','图片描述');
          const actions=document.createElement('div'),save=document.createElement('button'),cancel=document.createElement('button'),status=document.createElement('span');save.type=cancel.type='button';save.textContent='保存';cancel.textContent='取消';status.setAttribute('role','status');actions.className='detail-image-caption-actions';save.className='detail-image-caption-save';
          const close=()=>{titleInput.remove();textarea.remove();captionTitle.hidden=!captionTitle.textContent;actions.remove();edit.hidden=false;captionText.hidden=!captionText.textContent;caption.hidden=!(captionTitle.textContent||captionText.textContent);captionHost.hidden=caption.hidden;caption.dataset.hasDescription=String(Boolean(captionText.textContent));edit.setAttribute('aria-expanded','false');edit.focus()};cancel.onclick=close;
          save.onclick=async()=>{save.disabled=cancel.disabled=true;try{await options.onDescribe(entry.url,textarea.value.trim(),titleInput.value.trim());captionTitle.textContent=titleInput.value.trim();captionText.textContent=textarea.value.trim();img.alt=captionText.textContent||entry.label||'图片';edit.title=captionText.textContent?'编辑描述':'添加图片描述';edit.setAttribute('aria-label',edit.title);close()}catch(error){status.textContent=error.message||'保存失败';save.disabled=cancel.disabled=false}};
          actions.append(save,cancel,status);caption.append(titleInput,textarea,actions);edit.hidden=captionText.hidden=captionTitle.hidden=true;titleInput.focus();
        };slide.append(edit);
      }
      captionHost.append(caption);captions.push(caption);if(index!==0)caption.hidden=true;
      slides.appendChild(slide);
      const cell = document.createElement('div'); cell.className = 'detail-image-thumbnail';
      if (options.onReorder && options.canDelete?.(entry.url)) {
        cell.draggable = true;
        cell.title = '拖拽调整图片顺序';
        cell.addEventListener('dragstart', event => {
          thumbnails.dataset.dragIndex = String(index);
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', String(index));
          cell.style.opacity = '0.5';
          cell.classList.add('is-sorting');
          sortStatus.textContent = '拖到图片之间调整顺序';
        });
        cell.addEventListener('dragend', () => { cell.style.opacity = ''; cell.classList.remove('is-sorting'); clearDropHints(); delete thumbnails.dataset.dragIndex; if (sortStatus.textContent === '拖到图片之间调整顺序') sortStatus.textContent = ''; });
        cell.addEventListener('dragover', event => {
          if (thumbnails.dataset.dragIndex === undefined) return;
          event.preventDefault(); event.dataTransfer.dropEffect = 'move';
          clearDropHints();
          const rect = cell.getBoundingClientRect();
          cell.classList.add(event.clientX < rect.left + rect.width / 2 ? 'drop-before' : 'drop-after');
          const bounds = thumbnails.getBoundingClientRect();
          if (event.clientX < bounds.left + 44) thumbnails.scrollLeft -= 24;
          else if (event.clientX > bounds.right - 44) thumbnails.scrollLeft += 24;
        });
        cell.addEventListener('drop', async event => {
          const from = Number(thumbnails.dataset.dragIndex);
          if (thumbnails.dataset.dragIndex === undefined) return;
          event.preventDefault(); event.stopPropagation();
          const rect = cell.getBoundingClientRect();
          let destination = index + (event.clientX >= rect.left + rect.width / 2 ? 1 : 0);
          if (from < destination) destination--;
          delete thumbnails.dataset.dragIndex;
          clearDropHints();
          if (from === destination) { sortStatus.textContent = ''; return; }
          const reordered = entries.slice();
          reordered.splice(destination, 0, reordered.splice(from, 1)[0]);
          thumbnails.style.pointerEvents = 'none';
          thumbnails.setAttribute('aria-busy', 'true');
          sortStatus.textContent = '正在保存顺序…';
          try { await options.onReorder(reordered.map(item => item.url)); }
          catch (error) { sortStatus.textContent = '排序保存失败，请重试：' + (error.message || error); }
          finally { thumbnails.style.pointerEvents = ''; thumbnails.removeAttribute('aria-busy'); }
        });
      }
      const button = document.createElement('button'); button.type = 'button';
      button.className = 'detail-image-thumbnail-select'; button.setAttribute('aria-label', '查看图片 ' + (index + 1));
      button.setAttribute('aria-pressed', String(index === 0));
      const thumb = document.createElement('img'); thumb.src = entry.url; thumb.alt = ''; thumb.loading = 'lazy'; thumb.draggable = false; button.append(thumb);
      button.onclick = () => goToSlide(index); cell.append(button);
      if (options.canDelete?.(entry.url)) {
        const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'detail-image-thumbnail-delete';
        remove.innerHTML = '<i class="fa-solid fa-trash-can" aria-hidden="true"></i>';
        remove.setAttribute('aria-label', '删除图片 ' + (index + 1)); remove.title = '删除图片';
        remove.onclick = async () => { if (!confirm('确定从当前知识中删除这张图片？')) return; remove.disabled = true; try { await options.onDelete(entry.url); } catch (error) { alert('删除失败：' + (error.message || error)); } finally { remove.disabled = false; } };
        cell.append(remove);
      }
      thumbnails.append(cell);
    });

    carousel.appendChild(slides);

    let currentIndex = 0;
    const slideCount = entries.length;

    function updateTransform() {
      slides.style.transform = '';
      Array.from(slides.children).forEach((slide,index)=>{
        slide.classList.toggle('is-current',index===currentIndex);
        slide.setAttribute('aria-hidden',String(index!==currentIndex));
        slide.inert=index!==currentIndex;
      });
    }

    function goToSlide(index) {
      if (index < 0) index = slideCount - 1;
      if (index >= slideCount) index = 0;
      currentIndex = index;
      heroMeta.textContent=`图片资料 · ${index+1} / ${entries.length}`;
      heroTitle.textContent=options.imageMetadata?.find(item=>item.url===entries[index].url)?.title || defaultTitle;
      captions.forEach((caption,i)=>{caption.hidden=i!==index||(!caption.textContent.trim()&&!caption.querySelector('textarea'));});captionHost.hidden=captions[index].hidden;
      updateTransform();
      thumbnails.querySelectorAll('.detail-image-thumbnail-select').forEach((button, i) => button.setAttribute('aria-pressed', String(i === currentIndex)));
      const activeThumbnail=thumbnails.children[currentIndex];
      if(activeThumbnail)thumbnails.scrollTo({left:Math.max(0,activeThumbnail.offsetLeft-thumbnails.offsetLeft-(thumbnails.clientWidth-activeThumbnail.clientWidth)/2),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
      const dots = carousel.querySelectorAll(".detail-carousel-dot");
      dots.forEach((dot, i) =>
        dot.classList.toggle("active", i === currentIndex),
      );
    }

    if (slideCount > 1) {
      const prevBtn = document.createElement("button");
      prevBtn.className = "detail-carousel-prev";
      prevBtn.innerHTML = "&#10094;";
      prevBtn.onclick = (e) => {
        e.stopPropagation();
        goToSlide(currentIndex - 1);
      };

      const nextBtn = document.createElement("button");
      nextBtn.className = "detail-carousel-next";
      nextBtn.innerHTML = "&#10095;";
      nextBtn.onclick = (e) => {
        e.stopPropagation();
        goToSlide(currentIndex + 1);
      };

      const dots = document.createElement("div");
      dots.className = "detail-carousel-dots";
      entries.forEach((_, i) => {
        const dot = document.createElement("span");
        dot.className = `detail-carousel-dot ${i === 0 ? "active" : ""}`;
        dot.onclick = (e) => {
          e.stopPropagation();
          goToSlide(i);
        };
        dots.appendChild(dot);
      });

      carousel.appendChild(prevBtn);
      carousel.appendChild(nextBtn);
      carousel.appendChild(dots);

      const imgs = slides.querySelectorAll("img");
      imgs.forEach((img) => {
        if (!img.complete) {
          img.addEventListener("load", () => updateTransform());
        }
      });
    }

    captionHost.hidden=captions[0]?.hidden!==false;
    const hero=document.createElement('div');hero.className='detail-image-hero';
    heroCopy.append(heroTitle,captionHost,thumbnails,sortStatus);
    hero.append(carousel,heroCopy);topMedia.append(hero);
    topMedia.style.display = "";
    requestAnimationFrame(() => updateTransform());
    syncDetailTopMediaStage();
    return true;
  }

  function getAttributeLabel(attr) {
    if (!attr || typeof attr !== "object") return "";
    return (
      pickLabelValue(attr.label_zh) ||
      pickLabelValue(attr.label) ||
      pickLabelValue(attr.name_zh) ||
      pickLabelValue(attr.name) ||
      pickLabelValue(attr.key) ||
      pickLabelValue(attr.property_label) ||
      pickLabelValue(attr.property) ||
      pickLabelValue(attr.alias) ||
      pickLabelValue(attr.id) ||
      pickLabelValue(attr.title) ||
      ""
    );
  }

  const IMAGE_LABEL_KEYWORDS_EN = [
    "image",
    "images",
    "picture",
    "pictures",
    "photo",
    "photos",
    "poster",
    "posters",
    "cover",
    "covers",
    "logo",
    "logos",
    "icon",
    "icons",
    "thumbnail",
    "thumbnails",
    "screenshot",
    "screenshots",
    "banner",
    "banners",
    "avatar",
    "avatars",
  ];
  const IMAGE_LABEL_KEYWORDS_ZH = [
    "图像",
    "图片",
    "照片",
    "封面",
    "海报",
    "横幅",
    "头像",
  ];
  const MAX_INFOBOX_IMAGES = 1;
  function isImagePropertyName(name) {
    if (!name) return false;
    const raw = String(name).trim();
    if (!raw) return false;
    const lower = raw.toLowerCase();
    for (const kw of IMAGE_LABEL_KEYWORDS_EN) {
      if (lower.includes(kw)) return true;
    }
    for (const kw of IMAGE_LABEL_KEYWORDS_ZH) {
      if (raw.includes(kw)) return true;
    }
    return false;
  }

  function clearDetailPanel() {
    window.kbKnowledgeInlineEditor?.reset();
    try {
      resetDetailPdfViewer();
      const tb = document.getElementById("detailAttrList");
      if (tb) tb.innerHTML = "";
      const attrSection = document.getElementById("detailAttrSection");
      if (attrSection) attrSection.style.display = "none";
      const wikiView = document.getElementById("wikiView");
      if (wikiView) wikiView.innerHTML = "";
      const relatedSection = document.getElementById("detailIncomingRelations");
      const relatedGroups = document.getElementById("detailIncomingRelationGroups");
      const relatedCount = document.getElementById("detailIncomingRelationCount");
      if (relatedSection) relatedSection.hidden = true;
      if (relatedGroups) relatedGroups.replaceChildren();
      if (relatedCount) relatedCount.textContent = "";
      resetIncomingRelationOrderState();
      const pdfView = document.getElementById("wikiTopPdf");
      if (pdfView) {
        pdfView.innerHTML = "";
        pdfView.style.display = "none";
      }
      const mediaStage = document.getElementById("detailTopMediaStage");
      if (mediaStage) delete mediaStage.dataset.activeMedia;
      const tagList = document.getElementById("detail_tagList");
      if (tagList) tagList.innerHTML = "";
      ["wikiTags", "wikiAliases"].forEach((id) => {
        const element = document.getElementById(id);
        if (!element) return;
        element.replaceChildren();
        element.style.display = "none";
      });
      // Do not modify btnViewDetail active state here; view mode
      // (setViewMode) is responsible for updating the toggle button.
      try {
        const be = document.getElementById("btnEditWiki");
        if (be) {
          be.style.display = "none";
          be.onclick = null;
        }
      } catch {}
    } catch {}
  }

  function renderIncomingRelations(relations, options = {}) {
    const heading = document.getElementById("detailRelationHeading");
    if (heading) heading.textContent = "关联信息";
    const section = document.getElementById("detailIncomingRelations");
    const host = document.getElementById("detailIncomingRelationGroups");
    const count = document.getElementById("detailIncomingRelationCount");
    if (!section || !host) return;
    if (options && typeof options === "object" && ("order" in options || "nodeId" in options || "canEdit" in options)) {
      incomingRelationOrderState.nodeId = String(options.nodeId || "").trim();
      incomingRelationOrderState.canEdit = Boolean(options.canEdit);
      incomingRelationOrderState.order = normalizeIncomingOrder(options.order);
      incomingRelationOrderState.statusText = "";
    }
    incomingRelationOrderState.relations = Array.isArray(relations) ? relations : [];
    const storedOrder = incomingRelationOrderState.order;
    host.replaceChildren();
    const candidates = [];
    const seen = new Set();
    for (const relation of Array.isArray(relations) ? relations : []) {
      const source = relation?.source || {};
      const sourceId = String(source.id || source._id || source._key || "").trim();
      if (!sourceId) continue;
      if (seen.has(sourceId)) continue;
      seen.add(sourceId);
      const typeName = String(
        source.typeLabel || source.ontology?.name || source.classLabel || source.type || "未分类",
      ).trim() || "未分类";
      const groupKey = String(
        source.classId || source.typeId || source.type || "",
      ).trim() || typeName;
      const secondLevel = [];
      const secondLevelSeen = new Set();
      for (const entry of Array.isArray(relation?.secondLevel) ? relation.secondLevel : []) {
        const related = entry?.source || {};
        const relatedId = String(related.id || related._id || related._key || "").trim().replace(/^entity\//, "");
        if (!relatedId || relatedId === sourceId.replace(/^entity\//, "") || secondLevelSeen.has(relatedId)) continue;
        secondLevelSeen.add(relatedId);
        secondLevel.push({
          source: related,
          sourceId: relatedId,
          relationName: String(entry?.propertyName || "").trim(),
        });
      }
      const childOrder = (storedOrder.children && storedOrder.children[sourceId]) || [];
      // 没有自定义顺序时保持后端返回的排序，只有拖动过的父级才重排
      if (childOrder.length) {
        secondLevel.sort((left, right) =>
          incomingOrderRank(childOrder, left.sourceId) - incomingOrderRank(childOrder, right.sourceId),
        );
      }
      candidates.push({ source, sourceId, typeName, groupKey, secondLevel });
    }
    const grouped = new Map();
    candidates.forEach((item) => {
      if (!grouped.has(item.groupKey)) {
        grouped.set(item.groupKey, { key: item.groupKey, typeName: item.typeName, items: [] });
      }
      grouped.get(item.groupKey).items.push(item);
    });
    const groupList = Array.from(grouped.values()).sort((left, right) =>
      incomingOrderRank(storedOrder.groups, left.key) - incomingOrderRank(storedOrder.groups, right.key) ||
      left.typeName.localeCompare(right.typeName, "zh-CN"),
    );
    groupList.forEach((group) => {
      const itemOrder = storedOrder.items[group.key] || [];
      group.items.sort((left, right) =>
        incomingOrderRank(itemOrder, left.sourceId) - incomingOrderRank(itemOrder, right.sourceId) ||
        incomingItemLabel(left).localeCompare(incomingItemLabel(right), "zh-CN"),
      );
    });
    // 拖拽在完整序列上移动，所以渲染后把当前顺序回写成排序基准
    incomingRelationOrderState.order = {
      groups: groupList.map((group) => group.key),
      items: Object.fromEntries(groupList.map((group) => [group.key, group.items.map((item) => item.sourceId)])),
      children: Object.fromEntries(
        groupList.flatMap((group) =>
          group.items
            .filter((item) => item.secondLevel.length)
            .map((item) => [item.sourceId, item.secondLevel.map((child) => child.sourceId)]),
        ),
      ),
    };
    const canSort = incomingRelationOrderState.canEdit && Boolean(incomingRelationOrderState.nodeId);
    const openRelatedEntity = (targetId, targetLabel) => {
      if (window.kbGraphDetails?.isActive()) {
        window.kbGraphDetails.open(targetId);
        return;
      }
      const nextView = window.kbViewMode === "knowledge_detail" ? "knowledge_detail" : "detail";
      if (typeof window.setViewMode === "function") {
        window.setViewMode(nextView, {
          targetNodeId: targetId,
          focusDetailOnly: nextView === "knowledge_detail",
          detailCrumbLabel: targetLabel,
        });
      } else {
        showNodeDetailInline(targetId);
      }
    };
    const createRelatedItem = ({ source, sourceId, relationName }, isChild) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = isChild ? "detail-related-item detail-related-item-child" : "detail-related-item";
      const marker = document.createElement("span");
      marker.className = "detail-related-marker";
      button.style.setProperty("--detail-related-color", source.ontology?.color || source.color || "var(--accent)");
      const body = document.createElement("span");
      body.className = "detail-related-item-body";
      const name = document.createElement("strong");
      name.textContent = source.name || source.label_zh || source.label || source.title || sourceId;
      body.append(name);
      if (relationName) {
        const relation = document.createElement("small");
        relation.className = "detail-related-relation";
        relation.textContent = relationName;
        body.append(relation);
      }
      const arrow = document.createElement("i");
      arrow.className = "fa-solid fa-arrow-right";
      arrow.setAttribute("aria-hidden", "true");
      button.append(marker, body, arrow);
      button.addEventListener("click", () => {
        // 拖拽结束后浏览器仍会发一次 click，这里忽略它，避免误跳转
        if (Date.now() < incomingRelationOrderState.suppressClickUntil) return;
        openRelatedEntity(sourceId, name.textContent);
      });
      return button;
    };
    let renderedCount = 0;
    let renderedSecondLevelCount = 0;
    for (const group of groupList) {
      const groupEl = document.createElement("section");
      groupEl.className = "detail-related-group";
      const heading = document.createElement("h3");
      heading.className = "detail-related-group-heading";
      const title = document.createElement("strong");
      title.textContent = group.typeName;
      const total = document.createElement("small");
      total.textContent = `${group.items.length} 条`;
      heading.append(title, total);
      if (canSort) attachIncomingGroupDrag(heading, groupEl, group.key);
      const list = document.createElement("div");
      list.className = "detail-related-list";
      group.items.forEach(({ source, sourceId, secondLevel }) => {
        const node = document.createElement("div");
        node.className = "detail-related-node";
        const item = createRelatedItem({ source, sourceId }, false);
        node.appendChild(item);
        if (canSort) attachIncomingItemDrag(item, node, sourceId, group.key);
        renderedCount += 1;
        if (secondLevel.length) {
          const children = document.createElement("div");
          children.className = "detail-related-children";
          secondLevel.forEach((child) => {
            const childItem = createRelatedItem(child, true);
            children.appendChild(childItem);
            if (canSort) attachIncomingChildDrag(childItem, sourceId, child.sourceId);
            renderedSecondLevelCount += 1;
          });
          node.appendChild(children);
        }
        list.appendChild(node);
      });
      groupEl.append(heading, list);
      host.appendChild(groupEl);
    }
    section.hidden = renderedCount === 0;
    incomingRelationOrderState.renderedCount = renderedCount;
    const orderStatus = document.getElementById("detailIncomingRelationStatus");
    if (orderStatus && orderStatus !== count) orderStatus.textContent = incomingOrderStatusText();
    if (count) {
      count.textContent = renderedCount
        ? `${renderedCount} 条指向当前知识${renderedSecondLevelCount ? ` · 二级关联 ${renderedSecondLevelCount} 条` : ""}`
        : "";
    }
  }

  /* ── 详情页「关联信息」顺序：拖拽调整并写回后端 ─────────────── */
  const incomingRelationOrderState = {
    nodeId: "",
    canEdit: false,
    order: { groups: [], items: {}, children: {} },
    previousOrder: null,
    relations: null,
    renderedCount: 0,
    saving: false,
    dragged: null,
    suppressClickUntil: 0,
    statusText: "",
  };
  const INCOMING_ORDER_KEY_LIMIT = 120;
  const INCOMING_ORDER_MAX_KEYS = 500;

  function cleanIncomingOrderKeys(value, limit = INCOMING_ORDER_MAX_KEYS) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    const keys = [];
    for (const entry of value) {
      if (typeof entry !== "string") continue;
      const key = entry.trim();
      if (!key || key.length > INCOMING_ORDER_KEY_LIMIT || seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
      if (keys.length >= limit) break;
    }
    return keys;
  }

  function normalizeIncomingOrder(raw) {
    const source = raw && typeof raw === "object" ? raw : {};
    const collect = (value) => {
      const out = {};
      const record = value && typeof value === "object" ? value : {};
      Object.keys(record).slice(0, INCOMING_ORDER_MAX_KEYS).forEach((rawKey) => {
        const key = String(rawKey).trim();
        if (!key || key.length > INCOMING_ORDER_KEY_LIMIT) return;
        const entries = cleanIncomingOrderKeys(record[rawKey]);
        if (entries.length) out[key] = entries;
      });
      return out;
    };
    return { groups: cleanIncomingOrderKeys(source.groups), items: collect(source.items), children: collect(source.children) };
  }

  function incomingOrderRank(sequence, key) {
    const index = sequence.indexOf(key);
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  }

  function incomingItemLabel(item) {
    const source = item?.source || {};
    return String(source.name || source.label_zh || source.label || source.title || item?.sourceId || "");
  }

  function incomingOrderCanSort() {
    return Boolean(incomingRelationOrderState.canEdit) && Boolean(incomingRelationOrderState.nodeId) &&
      !incomingRelationOrderState.saving;
  }

  function copyOrderRecord(record) {
    return Object.fromEntries(Object.entries(record || {}).map(([key, list]) => [key, [...list]]));
  }

  function incomingOrderStatusText() {
    if (incomingRelationOrderState.statusText) return incomingRelationOrderState.statusText;
    return incomingOrderCanSort() && incomingRelationOrderState.renderedCount
      ? "可拖拽条目、二级关联或分组标题调整顺序"
      : "";
  }

  function setIncomingOrderStatus(text) {
    incomingRelationOrderState.statusText = String(text || "");
    try {
      const status = document.getElementById("detailIncomingRelationStatus");
      if (status) status.textContent = incomingRelationOrderState.statusText || incomingOrderStatusText();
    } catch {}
  }

  function resetIncomingRelationOrderState() {
    incomingRelationOrderState.nodeId = "";
    incomingRelationOrderState.canEdit = false;
    incomingRelationOrderState.order = { groups: [], items: {}, children: {} };
    incomingRelationOrderState.previousOrder = null;
    incomingRelationOrderState.relations = null;
    incomingRelationOrderState.renderedCount = 0;
    incomingRelationOrderState.dragged = null;
    incomingRelationOrderState.statusText = "";
    setIncomingOrderStatus("");
  }

  function clearIncomingDropMarks() {
    try {
      document
        .querySelectorAll("#detailIncomingRelationGroups .relation-drop-before, #detailIncomingRelationGroups .relation-drop-after, #detailIncomingRelationGroups .is-relation-dragging")
        .forEach((element) => element.classList.remove("relation-drop-before", "relation-drop-after", "is-relation-dragging"));
    } catch {}
  }

  function markIncomingDrop(element, placement) {
    clearIncomingDropMarks();
    element.classList.add(placement === "before" ? "relation-drop-before" : "relation-drop-after");
  }

  function incomingDropPlacement(element, clientY) {
    const bounds = element.getBoundingClientRect();
    return clientY < bounds.top + bounds.height / 2 ? "before" : "after";
  }

  function incomingSequence(kind, groupKey, parentId) {
    const order = incomingRelationOrderState.order;
    if (kind === "group") return order.groups;
    if (kind === "child") return order.children[parentId];
    return order.items[groupKey];
  }

  function moveIncomingOrderEntry(move) {
    if (!incomingOrderCanSort()) return;
    const sequence = incomingSequence(move.kind, move.groupKey, move.parentId);
    if (!Array.isArray(sequence)) return;
    if (move.source === move.target) return;
    if (!sequence.includes(move.source) || !sequence.includes(move.target)) return;
    incomingRelationOrderState.previousOrder = {
      groups: [...incomingRelationOrderState.order.groups],
      items: copyOrderRecord(incomingRelationOrderState.order.items),
      children: copyOrderRecord(incomingRelationOrderState.order.children),
    };
    const previousSequence = [...sequence];
    sequence.splice(sequence.indexOf(move.source), 1);
    sequence.splice(sequence.indexOf(move.target) + (move.placement === "after" ? 1 : 0), 0, move.source);
    // 拖回原位就不必写回后端
    if (sequence.length === previousSequence.length && sequence.every((key, index) => key === previousSequence[index])) return;
    void persistIncomingOrderMove();
  }

  async function persistIncomingOrderMove() {
    incomingRelationOrderState.saving = true;
    setIncomingOrderStatus("正在保存顺序…");
    renderIncomingRelations(incomingRelationOrderState.relations || []);
    const saved = await persistIncomingRelationOrder();
    incomingRelationOrderState.saving = false;
    if (!saved && incomingRelationOrderState.previousOrder) {
      incomingRelationOrderState.order = incomingRelationOrderState.previousOrder;
    }
    incomingRelationOrderState.previousOrder = null;
    renderIncomingRelations(incomingRelationOrderState.relations || []);
  }

  async function persistIncomingRelationOrder() {
    const nodeId = incomingRelationOrderState.nodeId;
    if (!nodeId) return false;
    try {
      let url = new URL("/api/kb/node/relation-order", window.location.origin);
      if (typeof window.appendCurrentDbParam === "function") {
        const scoped = window.appendCurrentDbParam(url);
        if (scoped instanceof URL) url = scoped;
      }
      const response = await fetch(String(url), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: nodeId,
          kind: "incoming",
          incoming: incomingRelationOrderState.order,
        }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error((result && result.error) || "顺序保存失败");
      if (result && result.relation_order) {
        incomingRelationOrderState.order = normalizeIncomingOrder(result.relation_order.incoming);
      }
      setIncomingOrderStatus("顺序已保存");
      return true;
    } catch (error) {
      setIncomingOrderStatus((error && error.message) || "顺序保存失败");
      return false;
    }
  }

  function attachIncomingItemDrag(item, node, sourceId, groupKey) {
    item.draggable = true;
    item.title = "拖拽调整顺序（Alt + ↑ / ↓）";
    item.addEventListener("dragstart", (event) => {
      if (!incomingOrderCanSort()) {
        event.preventDefault();
        return;
      }
      incomingRelationOrderState.dragged = { kind: "item", key: sourceId, groupKey };
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", sourceId);
      }
      try { clearIncomingDropMarks(); node.classList.add("is-relation-dragging"); } catch {}
    });
    item.addEventListener("dragend", () => {
      incomingRelationOrderState.dragged = null;
      incomingRelationOrderState.suppressClickUntil = Date.now() + 250;
      clearIncomingDropMarks();
    });
    item.addEventListener("keydown", (event) => {
      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      if (!incomingOrderCanSort()) return;
      event.preventDefault();
      const sequence = incomingSequence("item", groupKey) || [];
      const target = sequence[sequence.indexOf(sourceId) + (event.key === "ArrowUp" ? -1 : 1)];
      if (target) {
        moveIncomingOrderEntry({
          kind: "item",
          source: sourceId,
          target,
          placement: event.key === "ArrowUp" ? "before" : "after",
          groupKey,
        });
      }
    });
    node.addEventListener("dragover", (event) => {
      const dragged = incomingRelationOrderState.dragged;
      if (!dragged || dragged.kind !== "item" || dragged.groupKey !== groupKey || !incomingOrderCanSort()) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      markIncomingDrop(node, incomingDropPlacement(node, event.clientY));
    });
    node.addEventListener("drop", (event) => {
      const dragged = incomingRelationOrderState.dragged;
      clearIncomingDropMarks();
      if (!dragged || dragged.kind !== "item" || dragged.groupKey !== groupKey || !incomingOrderCanSort()) return;
      event.preventDefault();
      event.stopPropagation();
      incomingRelationOrderState.dragged = null;
      moveIncomingOrderEntry({
        kind: "item",
        source: dragged.key,
        target: sourceId,
        placement: incomingDropPlacement(node, event.clientY),
        groupKey,
      });
    });
  }

  /** 二级关联：横向排列，落点按左/右半边判断，只在同一个父级内排序。 */
  function attachIncomingChildDrag(child, parentId, childId) {
    child.draggable = true;
    child.title = "拖拽调整顺序（Alt + ← / →）";
    child.addEventListener("dragstart", (event) => {
      if (!incomingOrderCanSort()) {
        event.preventDefault();
        return;
      }
      incomingRelationOrderState.dragged = { kind: "child", key: childId, parentId };
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", childId);
      }
      try { clearIncomingDropMarks(); child.classList.add("is-relation-dragging"); } catch {}
    });
    child.addEventListener("dragend", () => {
      incomingRelationOrderState.dragged = null;
      incomingRelationOrderState.suppressClickUntil = Date.now() + 250;
      clearIncomingDropMarks();
    });
    child.addEventListener("keydown", (event) => {
      if (!event.altKey) return;
      const back = event.key === "ArrowLeft" || event.key === "ArrowUp";
      const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
      if (!back && !forward) return;
      if (!incomingOrderCanSort()) return;
      event.preventDefault();
      const sequence = incomingSequence("child", undefined, parentId) || [];
      const target = sequence[sequence.indexOf(childId) + (back ? -1 : 1)];
      if (target) {
        moveIncomingOrderEntry({
          kind: "child",
          source: childId,
          target,
          placement: back ? "before" : "after",
          parentId,
        });
      }
    });
    const sameParentDrag = () =>
      Boolean(incomingRelationOrderState.dragged && incomingRelationOrderState.dragged.kind === "child" &&
        incomingRelationOrderState.dragged.parentId === parentId) && incomingOrderCanSort();
    const childPlacement = (event) => {
      const bounds = child.getBoundingClientRect();
      return event.clientX < bounds.left + bounds.width / 2 ? "before" : "after";
    };
    child.addEventListener("dragover", (event) => {
      if (!sameParentDrag()) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      markIncomingDrop(child, childPlacement(event));
    });
    child.addEventListener("drop", (event) => {
      if (!sameParentDrag()) return;
      event.preventDefault();
      event.stopPropagation();
      const dragged = incomingRelationOrderState.dragged;
      const placement = childPlacement(event);
      clearIncomingDropMarks();
      incomingRelationOrderState.dragged = null;
      moveIncomingOrderEntry({ kind: "child", source: dragged.key, target: childId, placement, parentId });
    });
  }

  function attachIncomingGroupDrag(heading, groupEl, groupKey) {    heading.draggable = true;
    heading.tabIndex = 0;
    heading.title = "拖拽调整分组顺序（Alt + ↑ / ↓）";
    heading.addEventListener("dragstart", (event) => {
      if (!incomingOrderCanSort()) {
        event.preventDefault();
        return;
      }
      incomingRelationOrderState.dragged = { kind: "group", key: groupKey };
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", groupKey);
      }
      try { clearIncomingDropMarks(); groupEl.classList.add("is-relation-dragging"); } catch {}
    });
    heading.addEventListener("dragend", () => {
      incomingRelationOrderState.dragged = null;
      clearIncomingDropMarks();
    });
    heading.addEventListener("keydown", (event) => {
      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      if (!incomingOrderCanSort()) return;
      event.preventDefault();
      const sequence = incomingSequence("group") || [];
      const target = sequence[sequence.indexOf(groupKey) + (event.key === "ArrowUp" ? -1 : 1)];
      if (target) {
        moveIncomingOrderEntry({
          kind: "group",
          source: groupKey,
          target,
          placement: event.key === "ArrowUp" ? "before" : "after",
        });
      }
    });
    groupEl.addEventListener("dragover", (event) => {
      const dragged = incomingRelationOrderState.dragged;
      if (!dragged || dragged.kind !== "group" || !incomingOrderCanSort()) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      markIncomingDrop(groupEl, incomingDropPlacement(groupEl, event.clientY));
    });
    groupEl.addEventListener("drop", (event) => {
      const dragged = incomingRelationOrderState.dragged;
      clearIncomingDropMarks();
      if (!dragged || dragged.kind !== "group" || !incomingOrderCanSort()) return;
      event.preventDefault();
      event.stopPropagation();
      incomingRelationOrderState.dragged = null;
      moveIncomingOrderEntry({
        kind: "group",
        source: dragged.key,
        target: groupKey,
        placement: incomingDropPlacement(groupEl, event.clientY),
      });
    });
  }

  function renderNativePdfFallback(root, resolvedUrl, message = "") {
    if (!root) return;
    root.innerHTML = "";

    const fallback = document.createElement("div");
    fallback.className = "detail-pdf-fallback";

    if (message) {
      const text = document.createElement("div");
      text.textContent = message;
      fallback.appendChild(text);
    }

    const link = document.createElement("a");
    link.href = resolvedUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "在新窗口打开 PDF";
    fallback.appendChild(link);
    root.appendChild(fallback);
  }

  function syncDetailPdfFrameHeight(frame, scopeEl, fallbackEl) {
    try {
      if (!frame) return;
      const applyHeight = () => {
        try {
          const detailPanel = document.getElementById("detailPanel");
          const viewportHeight =
            typeof window !== "undefined" ? window.innerHeight || 0 : 0;
          const isWideLayout =
            typeof window !== "undefined" ? window.innerWidth > 900 : true;
          if (!detailPanel || !isWideLayout) {
            frame.style.removeProperty("height");
            if (scopeEl) {
              scopeEl.style.removeProperty("--detail-pdf-frame-height");
              scopeEl.style.removeProperty("height");
            }
            if (fallbackEl) {
              fallbackEl.style.removeProperty("height");
            }
            return;
          }
          const panelRect = detailPanel.getBoundingClientRect();
          const scopeRect = scopeEl
            ? scopeEl.getBoundingClientRect()
            : frame.getBoundingClientRect();
          const nextHeight = viewportHeight
            ? Math.max(420, Math.floor(panelRect.bottom - scopeRect.top))
            : Math.max(420, Math.floor(panelRect.height || 0));
          if (!nextHeight || !Number.isFinite(nextHeight)) {
            frame.style.removeProperty("height");
            if (scopeEl) {
              scopeEl.style.removeProperty("--detail-pdf-frame-height");
              scopeEl.style.removeProperty("height");
            }
            if (fallbackEl) {
              fallbackEl.style.removeProperty("height");
            }
            return;
          }
          frame.style.height = `${nextHeight}px`;
          frame.style.maxHeight = `${nextHeight}px`;
          frame.style.minHeight = `${nextHeight}px`;
          if (scopeEl) {
            scopeEl.style.height = `${nextHeight}px`;
            scopeEl.style.setProperty(
              "--detail-pdf-frame-height",
              `${nextHeight}px`,
            );
          }
          if (fallbackEl) {
            fallbackEl.style.height = "100%";
          }
        } catch {}
      };

      applyHeight();
      const resizeKey = "__kbPdfResizeHandler";
      if (frame[resizeKey]) {
        window.removeEventListener("resize", frame[resizeKey]);
      }
      frame[resizeKey] = applyHeight;
      window.addEventListener("resize", applyHeight);
      requestAnimationFrame(applyHeight);
      setTimeout(applyHeight, 0);
    } catch {}
  }

  function mountPdfSpreadViewer(root, resolvedUrl, title) {
    if (!root) return;
    if (
      detailPdfViewerState.doc &&
      typeof detailPdfViewerState.doc.destroy === "function"
    ) {
      try {
        detailPdfViewerState.doc.destroy();
      } catch {}
    }
    detailPdfViewerState.doc = null;
    const renderSeq = detailPdfViewerState.renderSeq + 1;
    detailPdfViewerState.renderSeq = renderSeq;
    detailPdfViewerState.url = resolvedUrl;
    root.innerHTML = "";

    const viewer = document.createElement("div");
    viewer.className = "detail-pdf-viewer";
    viewer.setAttribute("role", "region");
    viewer.setAttribute("aria-label", `${title || "PDF"} 在线预览`);
    const status = document.createElement("div");
    status.className = "detail-pdf-status";
    status.textContent = "正在加载 PDF…";
    const toolbar = document.createElement("div");
    toolbar.className = "detail-pdf-toolbar";
    const navigation = document.createElement("div");
    navigation.className = "detail-pdf-toolbar-group";
    const prevButton = document.createElement("button");
    prevButton.type = "button";
    prevButton.className = "detail-pdf-tool-button";
    prevButton.innerHTML = '<i class="fa-solid fa-chevron-left" aria-hidden="true"></i>';
    prevButton.title = "上一页";
    prevButton.setAttribute("aria-label", "上一页");
    prevButton.disabled = true;
    const pageIndicator = document.createElement("span");
    pageIndicator.className = "detail-pdf-page-indicator";
    pageIndicator.textContent = "加载中";
    const nextButton = document.createElement("button");
    nextButton.type = "button";
    nextButton.className = "detail-pdf-tool-button";
    nextButton.innerHTML = '<i class="fa-solid fa-chevron-right" aria-hidden="true"></i>';
    nextButton.title = "下一页";
    nextButton.setAttribute("aria-label", "下一页");
    nextButton.disabled = true;
    navigation.append(prevButton, pageIndicator, nextButton);
    const zoomTools = document.createElement("div");
    zoomTools.className = "detail-pdf-toolbar-group";
    const zoomOutButton = document.createElement("button");
    zoomOutButton.type = "button";
    zoomOutButton.className = "detail-pdf-tool-button";
    zoomOutButton.innerHTML = '<i class="fa-solid fa-minus" aria-hidden="true"></i>';
    zoomOutButton.title = "缩小";
    zoomOutButton.setAttribute("aria-label", "缩小 PDF");
    const zoomResetButton = document.createElement("button");
    zoomResetButton.type = "button";
    zoomResetButton.className = "detail-pdf-zoom-value";
    zoomResetButton.textContent = "适合";
    zoomResetButton.title = "适合窗口";
    zoomResetButton.setAttribute("aria-label", "恢复适合窗口");
    const zoomInButton = document.createElement("button");
    zoomInButton.type = "button";
    zoomInButton.className = "detail-pdf-tool-button";
    zoomInButton.innerHTML = '<i class="fa-solid fa-plus" aria-hidden="true"></i>';
    zoomInButton.title = "放大";
    zoomInButton.setAttribute("aria-label", "放大 PDF");
    const openLink = document.createElement("a");
    openLink.className = "detail-pdf-tool-button";
    openLink.href = resolvedUrl;
    openLink.target = "_blank";
    openLink.rel = "noopener noreferrer";
    openLink.innerHTML = '<i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i>';
    openLink.title = "在新窗口打开";
    openLink.setAttribute("aria-label", "在新窗口打开 PDF");
    zoomTools.append(zoomOutButton, zoomResetButton, zoomInButton, openLink);
    toolbar.append(navigation, zoomTools);
    const pages = document.createElement("div");
    pages.className = "detail-pdf-pages";
    viewer.append(toolbar, pages);
    pages.appendChild(status);
    root.appendChild(viewer);
    syncDetailPdfFrameHeight(viewer, root, viewer);

    void (async () => {
      try {
        const pdfjsLib = await window.kbPdfJsReady;
        if (!pdfjsLib || typeof pdfjsLib.getDocument !== "function") {
          throw new Error("PDF.js 未就绪");
        }
        const loadingTask = pdfjsLib.getDocument({
          url: resolvedUrl,
          withCredentials: true,
          wasmUrl: "/node_modules/pdfjs-dist/wasm/",
          cMapUrl: "/node_modules/pdfjs-dist/cmaps/",
          cMapPacked: true,
          standardFontDataUrl: "/node_modules/pdfjs-dist/standard_fonts/",
        });
        const pdfDocument = await loadingTask.promise;
        if (detailPdfViewerState.renderSeq !== renderSeq) {
          pdfDocument.destroy?.();
          return;
        }
        detailPdfViewerState.doc = pdfDocument;
        let currentPage = 1;
        let zoomLevel = 1;
        let rendering = false;
        const renderPage = async (requestedPage) => {
          if (rendering || detailPdfViewerState.renderSeq !== renderSeq) return;
          rendering = true;
          currentPage = Math.max(
            1,
            Math.min(pdfDocument.numPages, Number(requestedPage) || 1),
          );
          prevButton.disabled = currentPage <= 1;
          nextButton.disabled = currentPage >= pdfDocument.numPages;
          pageIndicator.textContent = `第 ${currentPage} / ${pdfDocument.numPages} 页`;
          pages.replaceChildren(status);
          status.style.display = "block";
          status.textContent = "正在渲染当前页…";
          const page = await pdfDocument.getPage(currentPage);
          if (detailPdfViewerState.renderSeq !== renderSeq) return;
          const baseViewport = page.getViewport({ scale: 1 });
          const availableWidth = Math.max(280, pages.clientWidth - 28);
          const availableHeight = Math.max(240, pages.clientHeight - 28);
          const displayScale = Math.max(
            0.1,
            Math.min(
              4,
              availableWidth / baseViewport.width,
              availableHeight / baseViewport.height,
            ) * zoomLevel,
          );
          const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
          const renderViewport = page.getViewport({
            scale: displayScale * pixelRatio,
          });
          const pageEl = document.createElement("section");
          pageEl.className = "detail-pdf-page";
          pageEl.setAttribute("aria-label", `第 ${currentPage} 页`);
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(renderViewport.width);
          canvas.height = Math.ceil(renderViewport.height);
          canvas.style.width = `${Math.ceil(renderViewport.width / pixelRatio)}px`;
          canvas.style.height = `${Math.ceil(renderViewport.height / pixelRatio)}px`;
          pageEl.appendChild(canvas);
          pages.replaceChildren(pageEl);
          await page.render({
            canvasContext: canvas.getContext("2d", { alpha: false }),
            viewport: renderViewport,
          }).promise;
          if (detailPdfViewerState.renderSeq === renderSeq) {
            pages.scrollTop = 0;
          }
          rendering = false;
        };
        prevButton.addEventListener("click", () => void renderPage(currentPage - 1));
        nextButton.addEventListener("click", () => void renderPage(currentPage + 1));
        zoomOutButton.addEventListener("click", () => {
          zoomLevel = Math.max(0.5, Number((zoomLevel - 0.25).toFixed(2)));
          zoomResetButton.textContent = `${Math.round(zoomLevel * 100)}%`;
          void renderPage(currentPage);
        });
        zoomInButton.addEventListener("click", () => {
          zoomLevel = Math.min(3, Number((zoomLevel + 0.25).toFixed(2)));
          zoomResetButton.textContent = `${Math.round(zoomLevel * 100)}%`;
          void renderPage(currentPage);
        });
        zoomResetButton.addEventListener("click", () => {
          zoomLevel = 1;
          zoomResetButton.textContent = "适合";
          void renderPage(currentPage);
        });
        await renderPage(currentPage);
        if (typeof ResizeObserver === "function") {
          let observedWidth = pages.clientWidth;
          detailPdfViewerState.resizeObserver = new ResizeObserver(() => {
            const nextWidth = pages.clientWidth;
            if (!nextWidth || Math.abs(nextWidth - observedWidth) < 4) return;
            observedWidth = nextWidth;
            void renderPage(currentPage);
          });
          detailPdfViewerState.resizeObserver.observe(pages);
        }
      } catch (error) {
        if (detailPdfViewerState.renderSeq !== renderSeq) return;
        console.warn("PDF.js preview failed; falling back to native viewer", error);
        renderNativePdfFallback(
          root,
          resolvedUrl,
          "在线预览加载失败，请在新窗口打开 PDF。",
        );
      }
    })();
  }

  function normalizeEntityIdForApi(id) {
    const raw = (id ?? "").toString().trim();
    if (!raw) return "";
    if (raw.includes("/")) return raw;
    return "entity/" + raw;
  }

  let detailNavigationLoading = false;

  function getDetailNavigationTargets() {
    if (window.kbGraphDetails?.isActive()) return window.kbGraphDetails.targets();
    // The rendered list already reflects the active filters and sort order.
    const ids = [...new Set(Array.from(document.querySelectorAll(
      "#tblNodes .entity-list-item[data-id]",
    ), (item) => normalizeEntityIdForApi(item.getAttribute("data-id"))).filter(Boolean))];
    const active = normalizeEntityIdForApi(window.kbActiveDetailNodeId);
    const index = ids.indexOf(active);
    return {
      previous: index > 0 ? ids[index - 1] : "",
      next: index >= 0 && index < ids.length - 1 ? ids[index + 1] : "",
    };
  }

  function updateDetailNavigation() {
    const targets = getDetailNavigationTargets();
    for (const [id, target] of [["btnDetailPrevious", targets.previous], ["btnDetailNext", targets.next]]) {
      const button = document.getElementById(id);
      if (button) button.disabled = detailNavigationLoading || !target;
    }
  }

  for (const [id, direction] of [["btnDetailPrevious", "previous"], ["btnDetailNext", "next"]]) {
    document.getElementById(id)?.addEventListener("click", () => {
      if (detailNavigationLoading) return;
      const target = getDetailNavigationTargets()[direction];
      if (!target) return;
      if (window.kbGraphDetails?.isActive()) { window.kbGraphDetails.open(target); return; }
      if (typeof window.setViewMode !== "function") return;
      const view = window.kbViewMode === "knowledge_detail" ? "knowledge_detail" : "detail";
      window.setViewMode(view, {
        targetNodeId: target,
        focusDetailOnly: view === "knowledge_detail",
        skipDetailBreadcrumbPush: true,
      });
      const panel = document.getElementById("detailPanel");
      if (panel) panel.scrollTop = 0;
    });
  }
  const detailNavigationList = document.getElementById("tblNodes");
  if (detailNavigationList) {
    new MutationObserver(updateDetailNavigation).observe(detailNavigationList, { childList: true });
  }

  async function showNodeDetailInline(nodeId, options = {}) {
    detailNavigationLoading = true;
    updateDetailNavigation();
    try {
      return await loadNodeDetailInline(nodeId, options);
    } finally {
      detailNavigationLoading = false;
      updateDetailNavigation();
    }
  }

  async function loadNodeDetailInline(nodeId, options = {}) {
    wikiTextLoadSeq += 1;
    window.kbDetailEditor?.reset();
    const deleteKnowledgeButton = document.getElementById('btnDetailDeleteKnowledge');
    if (deleteKnowledgeButton) { deleteKnowledgeButton.hidden = true; deleteKnowledgeButton.onclick = null; }
    if (!nodeId) return;
    const preserveSidebarState =
      options && options.preserveSidebarState === true;
    const routeId = (nodeId ?? "").toString().trim();
    const fullId = normalizeEntityIdForApi(routeId);
    // 迟到的详情响应不能覆盖后发起的详情（否则标题、关联信息与面包屑会串实体）
    const detailLoadSeq = (window.kbDetailLoadSeq = Number(window.kbDetailLoadSeq || 0) + 1);
    const isLatestDetailLoad = () => Number(window.kbDetailLoadSeq || 0) === detailLoadSeq;
    const dp = document.getElementById("detailPanel");
    const inner = document.getElementById("detailInner");
    if (!dp || !inner) return;
    const appHomePanel = document.getElementById("applicationHomePanel");
    const embeddedGraph = options.embeddedGraph === true;
    const shouldOpenHomeDrawer = !embeddedGraph && Boolean(appHomePanel) && (window.kbViewMode === "app_home" || appHomePanel.style.display !== "none");
    try {
      if (!embeddedGraph) {
        tablePanel.style.display = "none";
        cywrap.style.display = "none";
      }
    } catch {}
    dp.style.display = "";
    dp.classList.toggle("app-home-detail-open", shouldOpenHomeDrawer);
    clearDetailPanel();
    // keep the current entity id on the panel for wiki actions
    try {
      dp.dataset.entityId = fullId;
      window.kbActiveDetailNodeId = fullId;
      const profileButton = document.getElementById('btnTargetProfile');
      if (profileButton) profileButton.onclick = () => {
        const destination = new URL('/target-profile', location.origin);
        destination.searchParams.set('id', fullId);
        const db = window.getCurrentDbParam?.();
        if (db) destination.searchParams.set('db', db);
        window.open(destination.href, '_blank', 'noopener,noreferrer');
      };
      window.kbActiveDetailRouteId = routeId || fullId;
      window.kbPinnedKnowledgeDetailRouteId = routeId || fullId;
      if (!preserveSidebarState) {
        window.kbSelectedRowId = routeId || fullId;
        window.kbSelectedRowIds = new Set([window.kbSelectedRowId]);
        window.kbSelectedNodeId = window.kbSelectedRowId;
        window.kbCurrentNodeId = window.kbSelectedRowId;
        window.kbLastAnchorRowId = window.kbSelectedRowId;
      }
      if (
        !preserveSidebarState &&
        typeof window.loadAttributes === "function"
      ) {
        try {
          window.loadAttributes(fullId);
        } catch (err) {
          console.warn("loadAttributes failed before detail fetch", err);
        }
      }
    } catch {}
    // show edit button immediately (fallback) so user can find it even if wiki content fetch fails
    try {
      const be = document.getElementById("btnEditWiki");
      if (be) {
        be.style.display = "none";
        // click behavior wired separately to open inline editor
      }
    } catch (e) {}
    inner.querySelector("#wikiView").textContent = "加载详情中…";
    try {
      const url = new URL("/api/kb/node", window.location.origin);
      if (typeof window.appendCurrentDbParam === "function") {
        const scopedUrl = window.appendCurrentDbParam(url);
        if (scopedUrl instanceof URL) {
          url.search = scopedUrl.search;
        }
      }
      url.searchParams.set("id", fullId);
      const relationUrl = new URL(url);
      relationUrl.pathname = "/api/kb/node/relation-insights";
      const relationTask = fetch(relationUrl).then(response => response.ok ? response.json() : null).catch(() => null);
      url.searchParams.set("basic", "1");
      const resp = await fetch(url.toString());
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      const data = await resp.json();
      if (!isLatestDetailLoad()) return;
      const doc = data && data.node;
      if (deleteKnowledgeButton && doc?.can_manage) {
        deleteKnowledgeButton.hidden = false;
        deleteKnowledgeButton.disabled = false;
        deleteKnowledgeButton.onclick = async () => {
          const name = doc.name || doc.label || nodeId;
          if (!confirm(`确定删除知识「${name}」及其所有关系？此操作不可恢复。`)) return;
          deleteKnowledgeButton.disabled = true;
          try {
            const url = new URL('/api/kb/nodes', location.origin);
            const db = window.getCurrentDbParam();
            if (db) url.searchParams.set('db', db);
            url.searchParams.set('id', nodeId);
            const response = await fetch(url, {method:'DELETE'});
            const result = await response.json();
            if (!response.ok || !result.ok) throw new Error(result.error || result.message || '删除失败');
            window.kbSelectedRowIds?.delete(nodeId);
            if (window.kbSelectedRowId === nodeId) window.kbSelectedRowId = '';
            const destination = window.getPageSpace(window.kbViewMode) === 'home' ? 'app_home' : 'table';
            window.setViewMode?.(destination);
            window.dispatchEvent(new CustomEvent('kb:knowledge-deleted', {detail:{id:nodeId}}));
            if (destination === 'app_home') await window.loadApplicationHome?.();
          } catch (error) {
            alert(error.message || '删除失败，请稍后重试');
            deleteKnowledgeButton.disabled = false;
          }
        };
      }
      if (doc) {
        const viewCount = document.getElementById('knowledgeViewCount');
        if (viewCount) { viewCount.dataset.knowledgeViews = String(doc.id || doc._id).replace(/^entity\//,''); viewCount.dataset.db = window.getCurrentDbParam() || 'default'; viewCount.textContent = String(Number(doc.viewCount) || 0); }
        window.recordKnowledgeView?.(doc.id || doc._id);
      }
      const neighbors = data && data.neighbors;
      if (!doc) {
        inner.querySelector("#wikiView").innerHTML =
          '<div class="muted">未找到详情</div>';
        return;
      }
      void relationTask.then(relations => {
        if (!relations || !isLatestDetailLoad()) return;
      if (!window.renderKnowledgeRelations?.(relations && relations.relationInsights, doc, showNodeDetailInline)) renderIncomingRelations(relations && relations.incomingRelations, {
        nodeId: String((doc && (doc._id || doc.id)) || fullId || "").trim(),
        canEdit: typeof window.canEditCurrentKnowledge === "function" ? Boolean(window.canEditCurrentKnowledge()) : false,
        order: doc && doc.relation_order ? doc.relation_order.incoming : null,
      });
      }).catch(error => console.warn('详情关系加载失败', error));
      // prefer authoritative id from doc if available
      try {
        const canonicalIdRaw =
          (doc && (doc._id || doc.id || doc._key)) || fullId;
        const canonicalId = (canonicalIdRaw || "").toString().trim() || fullId;
        dp.dataset.entityId = canonicalId;
        window.kbActiveDetailNodeId = canonicalId;
        if (!window.kbActiveDetailRouteId) {
          window.kbActiveDetailRouteId = routeId || canonicalId;
        }
        if (!preserveSidebarState) {
          window.kbSelectedRowId = canonicalId;
          window.kbSelectedRowIds = new Set([canonicalId]);
          window.kbSelectedNodeId = canonicalId;
          window.kbCurrentNodeId = canonicalId;
          window.kbLastAnchorRowId = canonicalId;
        }
        try {
          if (!preserveSidebarState && typeof setFormToEdit === "function") {
            setFormToEdit(doc);
          }
        } catch (err) {
          console.warn("sync left card from detail failed", err);
        }
        try {
          if (!preserveSidebarState) {
            if (typeof window.updateSelectedRowStyles === "function") {
              window.updateSelectedRowStyles();
            }
            if (typeof window.syncCheckboxStates === "function") {
              window.syncCheckboxStates();
            }
          }
        } catch (err) {
          console.warn("sync table selection from detail failed", err);
        }
        try {
          if (
            !preserveSidebarState &&
            typeof window.loadAttributes === "function"
          ) {
            window.loadAttributes(canonicalId);
          }
        } catch (err) {
          console.warn("loadAttributes failed after detail fetch", err);
        }
      } catch {}
      // tags
      const tagPanel = document.getElementById("tagPanel");
      if (tagPanel) tagPanel.style.display = "none";
      const tagList = document.getElementById("detail_tagList");
      if (tagList) tagList.innerHTML = "";
      const title =
        pickLabelValue(
          doc && (doc.label_zh || doc.label || doc.name || doc.title),
        ) ||
        (doc && doc._key) ||
        "未知实体";
      const wikiTopTitleEl = document.getElementById("wikiTopTitle");
      if (wikiTopTitleEl) {
        setText(wikiTopTitleEl, title);
        const existingLinkEl = document.getElementById("wikiTopLink");
        if (existingLinkEl) existingLinkEl.remove();
        const linkUrl =
          doc && (doc.link || doc.url || "")
            ? (doc.link || doc.url || "").toString().trim()
            : "";
        if (linkUrl) {
          const linkEl = document.createElement("a");
          linkEl.id = "wikiTopLink";
          linkEl.href = linkUrl;
          linkEl.target = "_blank";
          linkEl.rel = "noreferrer noopener";
          linkEl.title = "外部链接";
          linkEl.style.display = "inline-flex";
          linkEl.style.alignItems = "center";
          linkEl.style.justifyContent = "center";
          linkEl.style.marginLeft = "8px";
          linkEl.style.fontSize = "1rem";
          linkEl.style.color = "var(--link)";
          linkEl.innerHTML = '<i class="fa-solid fa-link"></i>';
          wikiTopTitleEl.appendChild(linkEl);
        }
      }
      if (typeof window.updateDetailBreadcrumbCurrent === "function") {
        window.updateDetailBreadcrumbCurrent(
          (doc && (doc._id || doc.id || doc._key)) || routeId || fullId,
          title,
        );
      }

      // Render classes as tags
      const wikiClasses = document.getElementById("wikiClasses");
      if (wikiClasses) {
        wikiClasses.innerHTML = "";
        const normalizeClassValues = (input) => {
          let value = input;
          if (typeof value === "string") {
            const trimmed = value.trim();
            if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
              try {
                value = JSON.parse(trimmed);
              } catch {}
            }
          }
          const flattened = Array.isArray(value) ? value.flat(Infinity) : [value];
          return flattened
            .map((item, index) => {
              if (item == null || item === "") return null;
              if (typeof item === "object") {
                const name = pickLabelValue(
                  item.name || item.label_zh || item.label || item.title || item.value,
                );
                if (!name) return null;
                return {
                  ...item,
                  id: item.id || item._id || item._key || "",
                  name,
                };
              }
              return { id: "", name: String(item).trim(), color: "", index };
            })
            .filter((item) => item && item.name);
        };
        const classes = normalizeClassValues(doc.classes);
        // Fallback to single classLabel if classes array is empty but classLabel exists
        if (classes.length === 0 && doc.classLabel) {
          normalizeClassValues(doc.classLabel).forEach((item) =>
            classes.push({
              ...item,
              id: item.id || doc.classId,
              color: item.color || doc.color,
            }),
          );
        }

        classes.forEach((cls) => {
          const tag = document.createElement("span");
          tag.className = "tag";
          tag.style.display = "inline-flex";
          tag.style.alignItems = "center";
          tag.style.gap = "4px";
          tag.style.padding = "2px 6px";
          tag.style.borderRadius = "4px";
          tag.style.fontSize = "12px";
          tag.style.backgroundColor = cls.color ? cls.color + "20" : "#f1f5f9"; // Light background
          tag.style.color = cls.color || "#475569";
          tag.style.border = `1px solid ${cls.color ? cls.color + "40" : "#e2e8f0"}`;

          const label = document.createElement("span");
          label.textContent = cls.name || "未命名分类";
          if (cls.id && doc.can_edit) label.ondblclick = async (event) => {
            event.stopPropagation();
            if (tag.querySelector('input')) return;
            const original = label.textContent;
            try {
              const url = new URL('/api/kb/classes', location.origin);
              url.searchParams.set('db', window.getCurrentDbParam() || 'default');
              const response = await fetch(url); if (!response.ok) throw new Error('分类加载失败');
              const data = await response.json();
              const rows = Array.isArray(data) ? data : data.classes || data.items || [];
              const row = rows.find(item => item.id === cls.id) || cls;
              const parseMap = value => { try { return typeof value === 'string' ? JSON.parse(value) : value || {}; } catch { return {}; } };
              const labels = parseMap(row.labels), descriptions = parseMap(row.descriptions);
              const form = document.createElement('form'); form.className = 'detail-class-language-editor';
              const inputs = {};
              for (const [field, map, fallback] of [['labels',labels,row.name],['descriptions',descriptions,row.description]]) for (const language of ['zh','en']) {
                const control = document.createElement('input'); control.value = map[language] || (language === 'zh' ? fallback || '' : '');
                control.placeholder = `${language === 'zh' ? '中文' : 'English'} ${field === 'labels' ? '名称' : '描述'}`; control.setAttribute('aria-label',control.placeholder); inputs[field + language] = control; form.append(control);
              }
              const save = document.createElement('button'); save.type = 'submit'; save.textContent = '保存';
              const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = '取消'; cancel.onclick = () => label.replaceChildren(document.createTextNode(original));
              const status = document.createElement('span'); status.setAttribute('role','status'); form.append(save,cancel,status); label.replaceChildren(form);
              form.onsubmit = async e => {
                e.preventDefault(); save.disabled = cancel.disabled = true;
                try {
                  const nextLabels = {...labels,zh:inputs.labelszh.value.trim(),en:inputs.labelsen.value.trim()};
                  if (!nextLabels.zh && !nextLabels.en) throw new Error('请填写分类名称');
                  const update = new URL('/api/kb/classes/update',location.origin); update.searchParams.set('db',window.getCurrentDbParam() || 'default');
                  const result = await fetch(update,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:cls.id,labels:nextLabels,descriptions:{...descriptions,zh:inputs.descriptionszh.value.trim(),en:inputs.descriptionsen.value.trim()}})});
                  if (!result.ok) throw new Error('保存失败');
                  label.textContent = Object.values(nextLabels).filter(Boolean).join(' / ');
                  await window.loadClasses?.();
                  window.dispatchEvent(new CustomEvent('kb:class-updated',{detail:{id:cls.id,labels:nextLabels}}));
                } catch (error) { status.textContent = error.message; }
                finally { save.disabled = cancel.disabled = false; }
              };
            } catch (error) { label.textContent = original; label.title = error.message; }
          };
          tag.appendChild(label);

          if (cls.id) {
            const delBtn = document.createElement("i");
            delBtn.className = "fa-solid fa-xmark";
            delBtn.style.cursor = "pointer";
            delBtn.style.opacity = "0.6";
            delBtn.title = "移除分类";
            delBtn.onmouseover = () => (delBtn.style.opacity = "1");
            delBtn.onmouseout = () => (delBtn.style.opacity = "0.6");
            delBtn.onclick = async (e) => {
              e.stopPropagation();
              if (confirm(`确认移除分类“${cls.name}”吗？`)) {
                await removeEntityClass(fullId, cls.id);
                showNodeDetailInline(fullId); // Refresh
              }
            };
            tag.appendChild(delBtn);
          }

          wikiClasses.appendChild(tag);
        });
      }

      const wikiHtmlPresent = Boolean((data.page?.html ? localMediaHtml(data.page.html) : "") || (doc && doc.html));
      const wikiTopDescEl = document.getElementById("wikiTopDesc");
      const topDescText =
        pickLabelValue(
          doc &&
            (doc.desc_zh || doc.description || doc.summary || doc.desc),
        ) || "";
      const wikiTopMedia = document.getElementById("wikiTopMedia");
      const hasTopMedia = Boolean(
        wikiTopMedia && wikiTopMedia.querySelector("img,video,iframe,object"),
      );
      if (wikiTopDescEl) {
        if (topDescText) {
          wikiTopDescEl.textContent = topDescText;
          wikiTopDescEl.style.display = "";
        } else {
          wikiTopDescEl.textContent = "";
          wikiTopDescEl.style.display = "none";
        }
      }
      const normalizeDetailMetaValues = (value) => {
        let source = value;
        if (typeof source === "string") {
          const trimmed = source.trim();
          if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
            try {
              source = JSON.parse(trimmed);
            } catch {}
          }
        }
        const values = (Array.isArray(source) ? source.flat(Infinity) : [source])
          .map((item) => pickLabelValue(item))
          .map((item) => String(item || "").trim())
          .filter(Boolean);
        return Array.from(new Set(values));
      };
      const tagValues = normalizeDetailMetaValues(doc && doc.tags);
      const wikiTags = document.getElementById("wikiTags");
      if (wikiTags) {
        wikiTags.replaceChildren();
        if (tagValues.length) {
          const label = document.createElement("span");
          label.className = "detail-meta-label";
          label.textContent = "标签";
          wikiTags.appendChild(label);
          tagValues.forEach((tagValue) => {
            const chip = document.createElement("span");
            chip.className = "detail-tag-chip";
            chip.textContent = tagValue;
            wikiTags.appendChild(chip);
          });
          wikiTags.style.display = "flex";
        } else {
          wikiTags.style.display = "none";
        }
      }
      const aliasValues = normalizeDetailMetaValues(
        doc && (doc.aliases_zh || doc.aliases || doc.alias),
      );
      const wikiAliases = document.getElementById("wikiAliases");
      if (wikiAliases) {
        wikiAliases.replaceChildren();
        if (aliasValues.length) {
          const label = document.createElement("span");
          label.className = "detail-meta-label";
          label.textContent = "别名：";
          const values = document.createElement("span");
          values.className = "detail-meta-values";
          values.textContent = aliasValues.join("、");
          wikiAliases.append(label, values);
          wikiAliases.style.display = "block";
        } else {
          wikiAliases.style.display = "none";
        }
      }
      window.kbDetailLanguage?.show(doc);
      window.kbKnowledgeInlineEditor?.prepare(doc);
      window.kbDetailEditor?.show(doc, () => loadNodeDetailInline(nodeId, options));
      window.kbKeyPoints?.show(doc);
      const pinButton=document.getElementById('btnPinKnowledge');
      if(pinButton){pinButton.hidden=!doc.can_manage;pinButton.textContent=doc.is_pinned?'取消置顶':'置顶';pinButton.onclick=async()=>{
        pinButton.disabled=true;
        try{const url=new URL('/api/kb/knowledge-pins',location.origin);url.searchParams.set('db',window.getCurrentDbParam()||'default');const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:doc.id||doc._id,pinned:!doc.is_pinned})});const result=await response.json();if(!response.ok)throw new Error(result.error||'置顶失败');doc.is_pinned=!doc.is_pinned;pinButton.textContent=doc.is_pinned?'取消置顶':'置顶';window.dispatchEvent(new CustomEvent('kb:knowledge-pins-updated'));}catch(error){alert(error.message);}finally{pinButton.disabled=false;}
      };}
      const wikiTopVideo = document.getElementById("wikiTopVideo");
      let detailCoverSaveQueue = Promise.resolve();
      const uploadVideoWithProgress = (url, form, progressHost) => new Promise((resolve, reject) => {
        const progress = document.createElement('progress');
        progress.className = 'detail-video-upload-progress'; progress.max = 100; progress.value = 0;
        progress.setAttribute('aria-label', '视频上传进度');
        const caption = document.createElement('span'); caption.textContent = '上传中 0%';
        progressHost.replaceChildren(progress, caption);
        const xhr = new XMLHttpRequest(); xhr.open('POST', String(url));
        xhr.upload.onprogress = event => {
          if (event.lengthComputable) {
            const percent = Math.min(100, Math.round(event.loaded / event.total * 100));
            progress.value = percent; caption.textContent = `上传中 ${percent}%`;
          } else { progress.removeAttribute('value'); caption.textContent = '正在上传视频…'; }
        };
        xhr.upload.onload = () => { progress.value = 100; caption.textContent = '上传完成，正在处理…'; };
        xhr.onerror = () => reject(new Error('网络异常，视频上传失败，请重试'));
        xhr.onabort = () => reject(new Error('视频上传已取消'));
        xhr.onload = () => {
          if (xhr.status < 200 || xhr.status >= 300) { reject(new Error(`视频上传失败 (${xhr.status})`)); return; }
          try { resolve(JSON.parse(xhr.responseText)); } catch { reject(new Error('上传结果解析失败')); }
        };
        xhr.send(form);
      });
          const captureDetailVideoCover = (videoEl) => {
            if (!(videoEl instanceof HTMLVideoElement)) return "";
            const width = Number(videoEl.videoWidth || 0);
            const height = Number(videoEl.videoHeight || 0);
            if (!width || !height || videoEl.readyState < 2) return "";
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const context = canvas.getContext("2d");
            if (!context) return "";
            context.drawImage(videoEl, 0, 0, width, height);
            return canvas.toDataURL("image/jpeg", 0.82);
          };

          const createUploadedVideoCover = (file) => new Promise((resolve) => {
            const preview = document.createElement('video');
            const objectUrl = URL.createObjectURL(file);
            let finished = false;
            const finish = (cover = '') => {
              if (finished) return;
              finished = true; clearTimeout(timeout);
              preview.onloadeddata = preview.onseeked = preview.onerror = null;
              preview.removeAttribute('src'); preview.load(); URL.revokeObjectURL(objectUrl);
              resolve(cover);
            };
            const capture = () => {
              try { finish(captureDetailVideoCover(preview)); }
              catch { finish(); }
            };
            const timeout = setTimeout(() => finish(), 15000);
            preview.muted = true; preview.playsInline = true; preview.preload = 'auto';
            preview.onloadeddata = () => {
              const time = Math.min(1, Number.isFinite(preview.duration) ? preview.duration / 4 : 0);
              if (time > 0) { preview.onseeked = capture; preview.currentTime = time; }
              else capture();
            };
            preview.onerror = () => finish();
            preview.src = objectUrl;
          });

      const uploadVideoButton = document.getElementById('btnDetailUploadVideo');
      const uploadVideoStatus = document.getElementById('detailUploadVideoStatus');
      if (uploadVideoStatus) uploadVideoStatus.textContent = '';
      if (uploadVideoButton) {
        uploadVideoButton.hidden = !(doc?.can_edit || canEditDefaultApplication());
        uploadVideoButton.disabled = false;
        uploadVideoButton.onclick = () => {
          const input = document.createElement('input'); input.type = 'file'; input.accept = 'video/*,.mkv,.avi';
          input.onchange = async () => {
            const file = input.files?.[0]; if (!file) return;
            uploadVideoButton.disabled = true;
            const status = message => { if (uploadVideoStatus) uploadVideoStatus.textContent = message; };
            const scoped = path => { const url = new URL(path,location.origin); url.searchParams.set('db',window.getCurrentDbParam() || 'default'); return url; };
            try {
              if (file.size > 5000 * 1024 * 1024) throw new Error('视频不能超过 5000MB');
              status('正在上传视频…');
              const coverPromise = createUploadedVideoCover(file).catch(() => '');
              const form = new FormData(); form.append('file',file);
              const uploaded = await uploadVideoWithProgress(scoped('/api/kb/upload-video'),form,uploadVideoStatus); if (!uploaded.url) throw new Error('上传未返回视频地址');
              status('正在保存…');
              await detailCoverSaveQueue.catch(() => null);
              const latestUrl = scoped('/api/kb/node'); latestUrl.searchParams.set('id',fullId);
              const latestResponse = await fetch(latestUrl); if (!latestResponse.ok) throw new Error('无法读取最新视频列表');
              const latestData = await latestResponse.json(); const latest = latestData.node || latestData.doc;
              if (!latest) throw new Error('目标不存在');
              const videos = [...new Set([...normalizeMediaStringList(latest.video),...normalizeMediaStringList(latest.videos)])];
              let covers = latest.covers; if (typeof covers === 'string') { try { covers = JSON.parse(covers); } catch { covers = []; } }
              covers = Array.isArray(covers) ? covers.slice(0,videos.length) : [];
              while (covers.length < videos.length) covers.push(''); covers.push(await coverPromise);
              const response = await fetch(scoped('/api/kb/nodes/update'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:String(fullId).replace(/^entity\//,''),videos:[...videos,uploaded.url],covers})});
              const result = await response.json().catch(() => ({})); if (!response.ok || result.ok === false) throw new Error(result.error || '视频保存失败');
              if (String(window.kbActiveDetailNodeId) === String(fullId)) await showNodeDetailInline(routeId || fullId,{preserveSidebarState});
            } catch (error) { status(error.message || '上传失败，请重试'); }
            finally { uploadVideoButton.disabled = false; }
          };
          input.click();
        };
      }
      if (wikiTopVideo) {
        wikiTopVideo.innerHTML = "";
        const videoUrls = [
          ...normalizeMediaStringList(doc && doc.video),
          ...normalizeMediaStringList(doc && doc.videos),
        ].filter((url, index, arr) => isLocalKnowledgeMedia(url) && arr.indexOf(url) === index);
        if (videoUrls.length) {
          const normalizeDetailCoverSlots = (value) => {
            let source = value;
            if (typeof source === "string") {
              const text = source.trim();
              if (text.startsWith("[") && text.endsWith("]")) {
                try {
                  source = JSON.parse(text);
                } catch {}
              }
            }
            return Array.isArray(source)
              ? source.map((item) => String(item || "").trim())
              : [];
          };
          const coverList = normalizeDetailCoverSlots(doc?.covers);
          if (!coverList.length) {
            coverList.push(...normalizeMediaStringList(doc?.cover));
          }
          const playlistItems = videoUrls.map((videoUrl, index) => {
            const resolvedUrl = (() => {
              try {
                return new URL(videoUrl, window.location.origin).toString();
              } catch {
                return videoUrl;
              }
            })();
            const fromCovers = String(coverList[index] || "").trim();
            const fromCover = String(doc?.cover || "").trim();
            const candidatePoster = fromCovers || (videoUrls.length === 1 ? fromCover : "");
            const poster = isLocalKnowledgeMedia(candidatePoster) ? candidatePoster : "";
            const extMatch = resolvedUrl.split("?")[0].match(/\.([a-z0-9]+)$/i);
            return {
              index,
              src: resolvedUrl,
              poster,
              type: extMatch ? `video/${extMatch[1].toLowerCase()}` : "",
              title:
                videoUrls.length > 1
                  ? `${title || String(doc?.label_zh || doc?.label || "").trim()} ${index + 1}`
                  : title || String(doc?.label_zh || doc?.label || "").trim(),
            };
          });

          const playerShell = document.createElement("div");
          playerShell.className = "detail-video-playlist-shell";
          const playerStage = document.createElement("div");
          playerStage.className = "detail-video-stage";
          const playerMount = document.createElement("div");
          playerMount.className = "detail-video-player-mount";
          playerStage.appendChild(playerMount);
          playerShell.appendChild(playerStage);

          let playlistNav = null;
          let currentPlayerEl = null;
          let activePlaylistIndex = 0;

          let detailManualCoverSaving = false, detailVideoDeleting = false;

          const updateDetailVideoCover = async (item, playerEl, { manual = false } = {}) => {
            if (!doc?.can_edit && !canEditDefaultApplication()) {
              if (manual) throw new Error('没有修改此知识的权限');
              return;
            }
            if (!item || (!manual && (item.coverValidationStarted || item.poster)) || detailVideoDeleting) return;
            item.coverValidationStarted = true;
            const revision = manual ? (item.coverRevision = (item.coverRevision || 0) + 1) : (item.coverRevision || 0);

            const updateUrl = new URL(
              "/api/kb/nodes/update",
              window.location.origin,
            );
            if (typeof window.appendCurrentDbParam === "function") {
              const scopedUrl = window.appendCurrentDbParam(updateUrl);
              if (scopedUrl instanceof URL) updateUrl.search = scopedUrl.search;
            }

            // Vidstack mounts a native <video> below media-player. Give the
            // provider a short window to finish mounting/loading after play.
            let nativeVideo = null;
            for (let attempt = 0; attempt < (manual ? 1 : 8); attempt += 1) {
              nativeVideo =
                playerEl instanceof HTMLVideoElement
                  ? playerEl
                  : playerEl.querySelector?.("video") || null;
              if (nativeVideo?.readyState >= 2 && nativeVideo.videoWidth) break;
              if (!manual) await new Promise((resolve) => setTimeout(resolve, 125));
            }

            try {
              if (revision !== (item.coverRevision || 0) || detailVideoDeleting) return;
              const coverData = captureDetailVideoCover(nativeVideo);
              if (!coverData) {
                item.coverValidationStarted = false;
                if (manual) throw new Error('视频画面尚未就绪，请播放或定位到需要的画面后重试');
                return;
              }
              const saveTask = detailCoverSaveQueue.then(async () => {
                if (revision !== (item.coverRevision || 0) || detailVideoDeleting) return null;
                const nextCovers = [...coverList];
                while (nextCovers.length < videoUrls.length) nextCovers.push("");
                nextCovers[item.index] = coverData;
                const response = await fetch(updateUrl.toString(), {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    id: String(doc?._id || doc?.id || fullId).replace(/^entity\//, ""),
                    covers: nextCovers,
                  }),
                });
                const result = await response.json().catch(() => ({}));
                if (!response.ok || result?.ok === false) {
                  throw new Error(result.error || result.detail || `封面更新失败（${response.status}）`);
                }
                return { result, nextCovers };
              });
              detailCoverSaveQueue = saveTask.catch(() => null);
              const savedResult = await saveTask;
              if (!savedResult) return;
              const { result, nextCovers } = savedResult;
              const savedCovers = normalizeDetailCoverSlots(result?.node?.covers);
              const savedCover = savedCovers[item.index] || coverData;
              coverList.splice(0, coverList.length, ...(savedCovers.length ? savedCovers : nextCovers));
              item.poster = savedCover;
              item.coverValidated = true;
              doc.covers = [...coverList]; doc.cover = coverList[0] || '';
              const nodeId = String(doc?._id || doc?.id || fullId).replace(/^entity\//, '');
              for (const list of [window.kbTableNodes, window.kbShortsNodes]) {
                const cached = Array.isArray(list) ? list.find(node => String(node._id || node.id).replace(/^entity\//, '') === nodeId) : null;
                if (cached) { cached.covers = [...coverList]; cached.cover = coverList[0] || ''; }
              }
              try {
                if (playerEl instanceof HTMLVideoElement) playerEl.poster = savedCover;
                else playerEl.setAttribute("poster", savedCover);
              } catch {}
              const thumb = playlistNav?.querySelector(
                `.detail-video-playlist-item:nth-child(${item.index + 1}) .detail-video-playlist-thumb`,
              );
              if (thumb) {
                thumb.style.backgroundImage = `url("${savedCover.replace(/"/g, "%22")}")`;
              }
            } catch (error) {
              if (revision === (item.coverRevision || 0)) item.coverValidationStarted = false;
              if (manual) throw error;
              console.warn("详情页视频封面自动校验失败", error);
            }
          };

          if (doc?.can_edit || canEditDefaultApplication()) {
            const actions = document.createElement('div'); actions.className = 'detail-video-actions';
            const coverButton = document.createElement('button'); coverButton.type = 'button'; coverButton.className = 'btn sm detail-video-set-cover';
            coverButton.textContent = '设置当前帧为封面'; coverButton.title = '将播放器当前显示的画面保存为该视频的封面';
            const coverStatus = document.createElement('span'); coverStatus.className = 'detail-video-cover-status';
            coverStatus.setAttribute('role', 'status'); coverStatus.setAttribute('aria-live', 'polite');
            coverButton.addEventListener('click', async () => {
              if (detailManualCoverSaving || detailVideoDeleting || !currentPlayerEl) return;
              const item = playlistItems[activePlaylistIndex], player = currentPlayerEl;
              detailManualCoverSaving = true; coverButton.disabled = true; coverStatus.textContent = '正在保存封面…';
              try {
                await updateDetailVideoCover(item, player, { manual: true });
                coverStatus.textContent = '已将所选画面设为封面';
              } catch (error) {
                coverStatus.textContent = error?.name === 'SecurityError' ? '无法读取该视频的画面，请检查视频的跨域访问设置。' : error?.message || '封面保存失败，请重试';
              } finally { detailManualCoverSaving = false; coverButton.disabled = false; }
            });
            actions.append(coverButton, coverStatus); playerStage.appendChild(actions);
          }

          const updatePlaylistSelection = () => {
            if (!playlistNav) return;
            Array.from(
              playlistNav.querySelectorAll(".detail-video-playlist-item"),
            ).forEach((button, buttonIndex) => {
              const isActive = buttonIndex === activePlaylistIndex;
              button.classList.toggle("is-active", isActive);
              button.setAttribute("aria-pressed", isActive ? "true" : "false");
            });
          };

          const deleteDetailVideoAt = async (index, deleteButton) => {
            const item = playlistItems[index];
            if (!item || detailManualCoverSaving || detailVideoDeleting) return;
            if (!window.confirm(`确定删除视频 ${index + 1}？`)) return;
            detailVideoDeleting = true;
            if (deleteButton) deleteButton.disabled = true;
            try {
              // Finish any cover correction first so it cannot write an old
              // video/cover array back after this deletion.
              await detailCoverSaveQueue.catch(() => null);
              const nextVideos = videoUrls.filter((_, itemIndex) => itemIndex !== index);
              const nextCovers = [...coverList];
              while (nextCovers.length < videoUrls.length) nextCovers.push("");
              nextCovers.splice(index, 1);
              if (nextCovers.length > nextVideos.length) {
                nextCovers.length = nextVideos.length;
              }
              const updateUrl = new URL(
                "/api/kb/nodes/update",
                window.location.origin,
              );
              if (typeof window.appendCurrentDbParam === "function") {
                const scopedUrl = window.appendCurrentDbParam(updateUrl);
                if (scopedUrl instanceof URL) updateUrl.search = scopedUrl.search;
              }
              const response = await fetch(updateUrl.toString(), {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  id: String(doc?._id || doc?.id || fullId).replace(/^entity\//, ""),
                  videos: nextVideos,
                  covers: nextCovers,
                }),
              });
              if (!response.ok) throw new Error(`HTTP ${response.status}`);
              const result = await response.json();
              if (result?.ok === false) {
                throw new Error(result.error || result.detail || "视频删除失败");
              }
              await showNodeDetailInline(routeId || fullId, {
                preserveSidebarState,
              });
            } catch (error) {
              if (deleteButton) deleteButton.disabled = false;
              console.warn("详情页视频删除失败", error);
              window.alert(`视频删除失败：${error?.message || error}`);
            } finally { detailVideoDeleting = false; }
          };

          const renderPlayerAt = (nextIndex) => {
            const item = playlistItems[nextIndex];
            if (!item) return;
            activePlaylistIndex = nextIndex;
            if (currentPlayerEl) {
              try {
                if (typeof window.kbDestroyVideoPlayer === "function") {
                  window.kbDestroyVideoPlayer(currentPlayerEl);
                }
              } catch {}
            }
            playerMount.innerHTML = "";
            const videoEl =
              typeof window.kbCreateVideoPlayer === "function"
                ? window.kbCreateVideoPlayer({
                    src: item.src,
                    type: item.type,
                    poster: item.poster,
                    title: item.title,
                    preload: "metadata",
                    playsInline: true,
                    controls: true,
                    streamType: "on-demand",
                    logLevel: "warn",
                    className: "kb-video-player detail-video-main-player",
                    showSliderVideoPreview: true,
                    previewVideoSrc: item.src,
                    attributes: { controlsList: "nodownload" },
                    style: {
                      display: "block",
                      width: "100%",
                      maxWidth: "100%",
                      height: "auto",
                      borderRadius: "16px",
                      background: "#000",
                    },
                  })
                : document.createElement("video");
            if (!videoEl.src && videoEl.tagName === "VIDEO") {
              videoEl.controls = true;
              videoEl.preload = "metadata";
              videoEl.playsInline = true;
              videoEl.setAttribute("playsinline", "");
              videoEl.setAttribute("webkit-playsinline", "");
              videoEl.style.display = "block";
              videoEl.style.width = "100%";
              videoEl.style.maxWidth = "100%";
              videoEl.style.height = "auto";
              videoEl.style.borderRadius = "16px";
              videoEl.style.background = "#000";
              videoEl.setAttribute("controlsList", "nodownload");
              if (item.poster) {
                videoEl.poster = item.poster;
              }
              videoEl.src = item.src;
            }
            videoEl.addEventListener("error", (event) => {
              console.warn("详情页视频播放错误", event);
              try {
                if (typeof window.kbDestroyVideoPlayer === "function") {
                  window.kbDestroyVideoPlayer(videoEl);
                }
              } catch {}
              playerMount.innerHTML = "";
              const fallback = document.createElement("div");
              fallback.className = "detail-video-fallback";
              fallback.textContent = "视频加载失败，点击打开原始文件。";
              const linkEl = document.createElement("a");
              linkEl.href = item.src;
              linkEl.target = "_blank";
              linkEl.rel = "noreferrer noopener";
              linkEl.textContent = "打开视频";
              fallback.appendChild(document.createElement("br"));
              fallback.appendChild(linkEl);
              playerMount.appendChild(fallback);
              syncDetailTopMediaStage();
            });
            videoEl.addEventListener("play", () => {
              void updateDetailVideoCover(item, videoEl);
            });
            currentPlayerEl = videoEl;
            playerMount.appendChild(videoEl);
            updatePlaylistSelection();
          };

          if (playlistItems.length) {
            playlistNav = document.createElement("div");
            playlistNav.className = "detail-video-playlist";
            playlistItems.forEach((item, index) => {
              const button = document.createElement("div");
              button.className = "detail-video-playlist-item";
              button.setAttribute("role", "button");
              button.tabIndex = 0;
              button.setAttribute("aria-label", `播放视频 ${index + 1}`);
              const thumb = document.createElement("span");
              thumb.className = "detail-video-playlist-thumb";
              if (item.poster) {
                thumb.style.backgroundImage = `url("${item.poster.replace(/"/g, "%22")}")`;
              }
              const deleteButton = document.createElement("button");
              deleteButton.type = "button";
              deleteButton.className = "detail-video-playlist-delete";
              deleteButton.setAttribute("aria-label", `删除视频 ${index + 1}`);
              deleteButton.title = "删除视频";
              deleteButton.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
              button.appendChild(thumb);
              button.appendChild(deleteButton);
              button.addEventListener("click", () => {
                renderPlayerAt(index);
              });
              button.addEventListener("keydown", (event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                renderPlayerAt(index);
              });
              deleteButton.addEventListener("click", (event) => {
                event.preventDefault();
                event.stopPropagation();
                void deleteDetailVideoAt(index, deleteButton);
              });
              playlistNav.appendChild(button);
            });
            if (doc?.can_edit || canEditDefaultApplication()) {
              const addVideo = document.createElement('button');
              addVideo.type = 'button'; addVideo.className = 'detail-video-playlist-add';
              addVideo.innerHTML = '<i class="fa-solid fa-plus" aria-hidden="true"></i><span>新增视频</span>';
              const input = document.createElement('input');
              input.type = 'file'; input.accept = '.mp4,.webm,.avi,.mkv,.ogg,.mpeg'; input.hidden = true;
              const status = document.createElement('span'); status.className = 'detail-video-add-status'; status.setAttribute('role','status');
              let adding = false;
              addVideo.onclick = () => { if (!adding) input.click(); };
              input.onchange = async () => {
                const file = input.files?.[0]; if (!file || adding) return;
                adding = true; addVideo.disabled = true; status.textContent = '正在上传视频…';
                const scoped = path => {
                  const url = new URL(path, location.origin);
                  return typeof window.appendCurrentDbParam === 'function' ? window.appendCurrentDbParam(url) || url : url;
                };
                try {
                  if (file.size > 5000 * 1024 * 1024) throw new Error('视频不能超过 5000MB');
                  const coverPromise = createUploadedVideoCover(file);
                  const data = new FormData(); data.append('file', file);
                  const uploaded = await uploadVideoWithProgress(scoped('/api/kb/upload-video'),data,status);
                  if (!uploaded.url) throw new Error('上传未返回视频地址');
                  status.textContent = '正在保存…';
                  await detailCoverSaveQueue.catch(() => null);
                  const nextCovers = [...coverList];
                  while (nextCovers.length < videoUrls.length) nextCovers.push('');
                  nextCovers.length = videoUrls.length; nextCovers.push(await coverPromise);
                  if (pasteController.signal.aborted) return;
            const response = await fetch(scoped('/api/kb/nodes/update'), {
                    method:'POST',headers:{'Content-Type':'application/json'},
                    body:JSON.stringify({id:String(doc?._id || doc?.id || fullId).replace(/^entity\//,''), videos:[...videoUrls,uploaded.url], covers:nextCovers}),
                  });
                  if (!response.ok) throw new Error(await response.text() || '保存失败');
                  const result = await response.json(); if (result?.ok === false) throw new Error(result.error || '保存失败');
                  await showNodeDetailInline(routeId || fullId, {preserveSidebarState});
                } catch (error) { status.textContent = '添加失败：' + (error.message || error); }
                finally { adding = false; addVideo.disabled = false; input.value = ''; }
              };
              playlistNav.append(addVideo, input);
              playerShell.append(status);
            }
            playlistNav.addEventListener(
              "wheel",
              (event) => {
                if (
                  playlistNav.scrollWidth <= playlistNav.clientWidth ||
                  Math.abs(event.deltaX) > Math.abs(event.deltaY)
                ) {
                  return;
                }
                event.preventDefault();
                playlistNav.scrollLeft += event.deltaY;
              },
              { passive: false },
            );
            playerShell.appendChild(playlistNav);
          }

          renderPlayerAt(0);
          wikiTopVideo.appendChild(playerShell);
          wikiTopVideo.style.display = "block";
        } else {
          wikiTopVideo.style.display = "none";
        }
        syncDetailTopMediaStage();
      }
      const wikiTopPdf = document.getElementById("wikiTopPdf");
      if (wikiTopPdf) {
        wikiTopPdf.innerHTML = "";
        const pdfUrl = String((doc && doc.pdf) || "").trim();
        if (pdfUrl && isPdfUrl(pdfUrl)) {
          const resolvedUrl = (() => {
            try {
              return new URL(pdfUrl, window.location.origin).toString();
            } catch {
              return pdfUrl;
            }
          })();
          mountPdfSpreadViewer(wikiTopPdf, resolvedUrl, title);
          wikiTopPdf.style.display = "block";
        } else {
          wikiTopPdf.style.display = "none";
        }
        syncDetailTopMediaStage();
      }
      document.getElementById("wikiTop").style.display = "";
      // collect images
      const imageEntries = [];
      const seenImageUrls = new Set();
      if (doc && typeof doc.avatar === "string")
        addImageCandidate(
          imageEntries,
          seenImageUrls,
          doc.avatar,
          "头像",
          true,
        );
      if (doc && typeof doc.image === "string")
        addImageCandidate(
          imageEntries,
          seenImageUrls,
          doc.image,
          pickLabelValue(doc.image_caption) || "",
          true,
        );
      if (doc && Array.isArray(doc.images)) {
        for (const img of doc.images) {
          const caption =
            (img && pickLabelValue(img.caption)) ||
            pickLabelValue(doc.image_caption) ||
            pickLabelValue(doc.label_zh) ||
            pickLabelValue(doc.label) ||
            "";
          const urls = extractImageUrls(img, true);
          if (urls && urls.length)
            urls.forEach((u) =>
              addImageCandidate(imageEntries, seenImageUrls, u, caption, true),
            );
          else if (typeof img === "string")
            addImageCandidate(imageEntries, seenImageUrls, img, caption, true);
        }
      }
      if (doc && typeof doc.thumbnail === "string")
        addImageCandidate(
          imageEntries,
          seenImageUrls,
          doc.thumbnail,
          "缩略图",
          true,
        );
      if (doc && typeof doc.logo === "string")
        addImageCandidate(imageEntries, seenImageUrls, doc.logo, "Logo", true);
      if (doc && typeof doc.photo === "string")
        addImageCandidate(imageEntries, seenImageUrls, doc.photo, "照片", true);
      if (doc && typeof doc.picture === "string")
        addImageCandidate(
          imageEntries,
          seenImageUrls,
          doc.picture,
          "图片",
          true,
        );
      if (doc && typeof doc.image_url === "string")
        addImageCandidate(imageEntries, seenImageUrls, doc.image_url, "", true);
      if (doc && typeof doc.imageUrl === "string")
        addImageCandidate(imageEntries, seenImageUrls, doc.imageUrl, "", true);
      if (doc && typeof doc.thumbnailUrl === "string")
        addImageCandidate(
          imageEntries,
          seenImageUrls,
          doc.thumbnailUrl,
          "缩略图",
          true,
        );
      if (doc && typeof doc.pic === "string")
        addImageCandidate(imageEntries, seenImageUrls, doc.pic, "图片", true);
      if (doc && typeof doc.img === "string")
        addImageCandidate(imageEntries, seenImageUrls, doc.img, "图片", true);
      if (doc && typeof doc.image === "object")
        addImageCandidatesFromValue(
          imageEntries,
          seenImageUrls,
          doc.image,
          pickLabelValue(doc.image_caption) || "",
          true,
        );
      let detailMediaAttrItems = [];
      // attributes -> props: prefer backend attribute list API used by attribute manager
      let propCount = 0;
      const added = new Set();
      try {
        // Prefer authoritative attribute list from attribute-manager API
        let attrItems = [];
        try {
          const aUrl = new URL(
            "/api/kb/node/attributes",
            window.location.origin,
          );
          if (typeof window.appendCurrentDbParam === "function") {
            const scopedUrl = window.appendCurrentDbParam(aUrl);
            if (scopedUrl instanceof URL) {
              aUrl.search = scopedUrl.search;
            }
          }
          aUrl.searchParams.set("id", fullId);
          const aData = typeof window.kbFetchAttributeData === 'function'
            ? await window.kbFetchAttributeData(aUrl.toString())
            : await fetch(aUrl.toString()).then((response) => { if (!response.ok) throw new Error('属性加载失败'); return response.json(); });
          if (aData) {
            attrItems = Array.isArray(aData.items) ? aData.items : [];
            attrItems.rowOrder = aData.row_order;
          } else {
            // API returned non-ok -> leave attrItems empty
            attrItems = [];
          }
        } catch (e) {
          attrItems = [];
        }
        // Use the raw attribute items for rendering so the detail panel
        // matches the editable attribute list exactly. Still scan for
        // images (do not remove image candidates), but do not dedupe or
        // skip props here — let the renderer show the same rows as the
        // attribute manager.
        try {
          // collect images from attrItems (best-effort) but don't alter list
          try {
            for (const it of attrItems) {
              if (!it) continue;
              const name = (
                it.property_label_zh ||
                it.property_label ||
                it.property ||
                getAttributeLabel(it) ||
                pickLabelValue(it.key) ||
                pickLabelValue(it.name) ||
                ""
              ).trim();
              const val =
                typeof it.value !== "undefined"
                  ? it.value
                  : it.val ||
                    it.text ||
                    it.description ||
                    it.value_raw ||
                    it.data ||
                    "";
              const imageCaption =
                pickLabelValue(it.caption) ||
                pickLabelValue(it.description) ||
                name;
              try {
                // Wikidata time values contain a calendarmodel URL such as
                // http://www.wikidata.org/entity/Q1985727. Treating every
                // HTTP value as an image turns dates into broken carousel
                // slides. Only explicit media properties may use loose URLs;
                // ordinary attributes must resolve to an actual image URL.
                const imgs = extractImageUrls(val, isMediaAttrItem(it));
                if (imgs && imgs.length)
                  imgs.forEach((u) =>
                    addImageCandidate(
                      imageEntries,
                      seenImageUrls,
                      u,
                      imageCaption,
                      true,
                    ),
                  );
              } catch {}
            }
          } catch (e) {}
          const mediaAttrItems = Array.isArray(attrItems)
            ? attrItems.filter(isMediaAttrItem)
            : [];
          detailMediaAttrItems = mediaAttrItems;
          const detailAttrItems = Array.isArray(attrItems)
            ? attrItems.filter((it) => !isMediaAttrItem(it))
            : [];
          detailAttrItems.rowOrder = attrItems.rowOrder;
          const detailAttrListEl = document.getElementById("detailAttrList");
          if (detailAttrListEl) {
            // renderAttrList checks container.id === 'detailAttrList' to enable readOnly mode
            renderAttrList(detailAttrListEl, detailAttrItems, fullId);
            if (detailAttrItems && detailAttrItems.length > 0) {
              propCount += detailAttrItems.length;
            }
          }
        } catch (e) {
          console.error("renderAttrList (detail) failed", e);
        }
      } catch (e) {
        console.error("render attributes failed", e);
      }
      // neighbors self-edges and outgoing relations
      if (Array.isArray(neighbors)) {
        const centerId = doc && doc._id;
        for (const it of neighbors) {
          const edge = it && it.edge;
          if (!edge) continue;
          const isSelf =
            centerId && edge.source === centerId && edge.target === centerId;
          const displayName =
            (edge &&
              (edge.property_label_zh ||
                edge.property_label ||
                edge.label_zh ||
                edge.label)) ||
            "属性";
          if (isSelf) {
            let rawVal = edge && (edge.value || edge.val || edge.text);
            if (typeof rawVal === "undefined")
              rawVal = edge && edge.datavalue && edge.datavalue.value;
            if (typeof rawVal === "undefined")
              rawVal =
                edge &&
                edge.mainsnak &&
                edge.mainsnak.datavalue &&
                edge.mainsnak.datavalue.value;
            const imageCaption =
              pickLabelValue(edge && edge.caption) ||
              pickLabelValue(edge && edge.description) ||
              displayName;
            const imageLike = isImagePropertyName
              ? isImagePropertyName(displayName)
              : false;
            if (imageLike) {
              const imgs = extractImageUrls(rawVal, true);
              if (imgs && imgs.length)
                imgs.forEach((u) =>
                  addImageCandidate(
                    imageEntries,
                    seenImageUrls,
                    u,
                    imageCaption,
                    true,
                  ),
                );
              continue;
            }
            let skipProp = false;
            try {
              const imgs = extractImageUrls(rawVal);
              if (imgs && imgs.length) {
                imgs.forEach((u) =>
                  addImageCandidate(
                    imageEntries,
                    seenImageUrls,
                    u,
                    imageCaption,
                  ),
                );
                skipProp = true;
              }
            } catch {}
            const val = formatPropValue(rawVal);
            const dedupKey = displayName + "::" + String(val);
            if (!skipProp && displayName && !added.has(dedupKey)) {
              // For self-edge attribute-like neighbors: do not append
              // extra rows into the detailAttrList here. We only mark as
              // seen so it doesn't affect counting/visibility elsewhere.
              try {
                added.add(dedupKey);
                propCount++;
              } catch (e) {}
            }
            continue;
          }
          const neighbor = it && it.node;
          const isOutgoing = centerId && edge.source === centerId;
          if (!isOutgoing) continue;
          const relationName = displayName;
          const neighborId =
            neighbor && (neighbor._id || neighbor.id || neighbor._key);
          const neighborLabel =
            (neighbor &&
              (neighbor.label_zh ||
                neighbor.label ||
                neighbor.name ||
                neighbor.title)) ||
            neighborId ||
            (isOutgoing ? edge.target : edge.source) ||
            "";
          const relationVal = {
            __type: "relation",
            direction: isOutgoing ? "outgoing" : "incoming",
            label: neighborLabel,
            id: neighborId,
            href: neighborId
              ? `/kb/detail?id=${encodeURIComponent(neighborId)}`
              : "",
            note: edge && edge.rank ? edge.rank : "",
          };
          const dedupKey =
            relationName + "::" + (neighborId || neighborLabel || "") + "::out";
          if (relationName && !added.has(dedupKey)) {
            // Do not append neighbor/relation rows into the attribute infobox list.
            // Just mark as added so we don't duplicate keys and count it for infobox visibility.
            added.add(dedupKey);
            propCount++;
          }
        }
      }
      // Media types use tabs. Select the first available type in priority
      // order: image, video, then PDF.
      const ownedImages = Array.isArray(doc?.images) ? doc.images : normalizeMediaStringList(doc?.images);
      let imageMetadata=Array.isArray(doc?.image_metadata)?doc.image_metadata:[];
      const hasImageMedia = renderWikiMediaGrid(detailMediaAttrItems, imageEntries, {
        imageMetadata,
        onReorder: (doc?.can_edit || canEditDefaultApplication()) ? async urls => {
          const ranked = new Map(urls.map((url, index) => [url, index]));
          const nextImages = ownedImages.slice().sort((a, b) => {
            const rank = image => Math.min(...extractImageUrls(image, true).map(url => ranked.get(url) ?? Number.MAX_SAFE_INTEGER));
            // Display reverses stored order, so persist the inverse drag order.
            return rank(b) - rank(a);
          });
          const updateUrl = appendDetailDb(new URL('/api/kb/nodes/update', location.origin));
          const response = await fetch(updateUrl, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:String(doc?._id || doc?.id || fullId).replace(/^entity\//,''),images:nextImages})});
          const result = await response.json().catch(() => ({}));
          if (!response.ok || result.ok === false) throw new Error(result.error || '保存失败');
          await showNodeDetailInline(routeId || fullId, {preserveSidebarState});
        } : null,
        onDescribe: async (url,description,title) => {
          const metadata=[...imageMetadata.filter(item=>item.url!==url),{url,title,description}];
          const updateUrl=appendDetailDb(new URL('/api/kb/nodes/update',location.origin));
          const response=await fetch(updateUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:String(doc?._id||doc?.id||fullId).replace(/^entity\//,''),image_metadata:metadata})});
          const result=await response.json().catch(()=>({}));if(!response.ok||result.ok===false)throw Error(result.error||'保存失败');imageMetadata=metadata;options.imageMetadata=metadata;
        },
        canDelete: url => (doc?.can_edit || canEditDefaultApplication()) && ownedImages.some(image => extractImageUrls(image, true).includes(url)),
        onDelete: async url => {
          const updateUrl = appendDetailDb(new URL('/api/kb/nodes/update', location.origin));
          const nextImages = ownedImages.flatMap(image => {
            const urls = extractImageUrls(image, true);
            if (!urls.includes(url)) return [image];
            return urls.filter(value => value !== url);
          });
          const response = await fetch(updateUrl, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:String(doc?._id || doc?.id || fullId).replace(/^entity\//,''),images:nextImages})});
          const result = await response.json().catch(() => ({}));
          if (!response.ok || result.ok === false) throw new Error(result.error || '保存失败');
          await showNodeDetailInline(routeId || fullId, {preserveSidebarState});
        },
      });
      const mediaStage = document.getElementById("detailTopMediaStage");
      if (mediaStage) mediaStage.dataset.activeMedia = hasImageMedia
        ? "image"
        : wikiTopVideo?.childElementCount
          ? "video"
          : wikiTopPdf?.childElementCount
            ? "pdf"
            : "";
      syncDetailTopMediaStage();
      imageTabPasteController?.abort();
      imageTabPasteController = new AbortController();
      const pasteController = imageTabPasteController;
      document.querySelectorAll('.detail-image-paste-status').forEach(element => element.remove());
      if (doc?.can_edit || canEditDefaultApplication()) {
        let uploadingImages = false;
        const pasteStatus = document.createElement('p');
        pasteStatus.className = 'detail-image-paste-status'; pasteStatus.setAttribute('role','status');
        document.getElementById('detailInner')?.prepend(pasteStatus);
        const pasteDatabase = window.getCurrentDbParam?.() || 'default';
        document.addEventListener('paste', async event => {
          const panel = document.getElementById('detailPanel');
          if (!panel || !panel.getClientRects().length || panel.closest('[inert]')) return;
          if (event.defaultPrevented || document.querySelector('dialog[open]') || event.target?.closest?.('input,textarea,[contenteditable]:not([contenteditable="false"]),.CodeMirror')) return;
          if (String(window.kbActiveDetailNodeId || '').replace(/^entity\//,'') !== String(doc?._id || doc?.id || fullId).replace(/^entity\//,'')) return;
          const files = Array.from(event.clipboardData?.items || []).filter(item => item.type.startsWith('image/')).map(item => item.getAsFile()).filter(Boolean);
          if (!files.length) files.push(...Array.from(event.clipboardData?.files || []).filter(file => file.type.startsWith('image/')));
          if (!files.length) return;
          event.preventDefault();
          if (uploadingImages) return;
          uploadingImages = true; pasteStatus.textContent = '正在添加图片…';
          const scoped = path => {
            const url = new URL(path, location.origin);
            url.searchParams.set('db', pasteDatabase);
            return url;
          };
          try {
            const urls = [];
            for (let file of files) {
              if (!file.size) throw new Error('剪贴板图片内容为空，请重新复制图片或上传原文件');
              if (file.size > 20 * 1024 * 1024) {
                if (/image\/(gif|svg\+xml)/i.test(file.type)) throw new Error('动态图片或矢量图片超过 20MB，请压缩原文件后上传');
                pasteStatus.textContent = '图片较大，正在自动压缩…';
                let bitmap;
                try {
                  bitmap = await createImageBitmap(file);
                  const canvas = document.createElement('canvas');
                  let scale = Math.min(1,4096 / Math.max(bitmap.width,bitmap.height));
                  let compressed = null;
                  for (let attempt = 0; attempt < 5; attempt++) {
                    canvas.width = Math.max(1,Math.round(bitmap.width * scale));
                    canvas.height = Math.max(1,Math.round(bitmap.height * scale));
                    const context = canvas.getContext('2d'); if (!context) throw new Error('浏览器无法压缩图片');
                    context.drawImage(bitmap,0,0,canvas.width,canvas.height);
                    compressed = await new Promise(resolve => canvas.toBlob(resolve,'image/webp',.88));
                    if (compressed && compressed.size <= 20 * 1024 * 1024) break;
                    scale *= .75;
                  }
                  if (!compressed || compressed.size > 20 * 1024 * 1024) throw new Error('图片压缩失败，请选择较小的图片');
                  const extension = compressed.type === 'image/webp' ? 'webp' : 'png';
                  file = new File([compressed],`${file.name.replace(/\.[^.]+$/,'') || 'image'}.${extension}`,{type:compressed.type});
                  pasteStatus.textContent = `已压缩至 ${(file.size / 1024 / 1024).toFixed(1)}MB，正在上传…`;
                } catch (error) { throw new Error(error.message || '图片无法自动压缩，请上传较小的图片'); }
                finally { bitmap?.close(); }
              }
              const form = new FormData();
              form.append('file', file, file.name?.includes('.') ? file.name : 'pasted-image.' + (file.type.split('/')[1]?.replace('jpeg','jpg') || 'png'));
              const response = await fetch(scoped('/api/kb/upload-image'), {method:'POST',body:form});
              const data = await response.json().catch(() => ({}));
              if (!response.ok || data.ok === false) throw new Error(data.errors?.map(item => item.error).filter(Boolean).join('；') || data.error || '图片上传失败');
              if (!data.url) throw new Error('未返回图片地址');
              urls.push(data.url);
            }
            const response = await fetch(scoped('/api/kb/nodes/update'), {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:String(doc?._id || doc?.id || fullId).replace(/^entity\//,''),images:[...(Array.isArray(doc.images) ? doc.images : normalizeMediaStringList(doc.images)),...urls],image_metadata:[...imageMetadata,...urls.map((url,index)=>({url,title:'',description:''}))]})});
            if (!response.ok) throw new Error(await response.text() || '保存失败');
            const result = await response.json(); if (result?.ok === false) throw new Error(result.error || '保存失败');
            if (!pasteController.signal.aborted && String(window.kbActiveDetailNodeId || '').replace(/^entity\//,'') === String(doc?._id || doc?.id || fullId).replace(/^entity\//,'')) {
              await showNodeDetailInline(routeId || fullId, {preserveSidebarState});
              // The newest pasted image is the first slide; reuse its inline editor.
              if (String(window.kbActiveDetailNodeId || '').replace(/^entity\//,'') === String(doc?._id || doc?.id || fullId).replace(/^entity\//,'')) {
                document.querySelector('#wikiTopMedia .detail-carousel-slide .detail-image-caption-edit')?.click();
                document.querySelector('#wikiTopMedia .detail-image-title-input')?.scrollIntoView({block:'nearest',behavior:'smooth'});
              }
            }
          } catch (error) { pasteStatus.textContent = '添加失败：' + (error.message || error); }
          finally { uploadingImages = false; }
        }, {capture:true, signal:imageTabPasteController.signal});
      }
      if (wikiTopDescEl) {
        const stage = document.getElementById("detailTopMediaStage");
        const hasMediaStage =
          stage instanceof HTMLElement && stage.style.display !== "none";
        if (topDescText) {
          wikiTopDescEl.textContent = topDescText;
          wikiTopDescEl.style.display = "";
        } else {
          wikiTopDescEl.textContent = "";
          wikiTopDescEl.style.display = "none";
        }
      }
      const attrSection = document.getElementById("detailAttrSection");
      if (attrSection) {
        attrSection.style.display =
          SHOW_DETAIL_ATTR_SECTION && propCount > 0 ? "" : "none";
      }
      // render wiki content if available and show edit button inside detail panel
      try {
        const view = document.getElementById("wikiView");
        view.innerHTML =
          (data.page?.html ? localMediaHtml(data.page.html) : "") ||
          (doc && doc.html ? localMediaHtml(doc.html) : "") ||
          '<div class="muted">暂无百科内容。</div>';
        try {
          const be = document.getElementById("btnEditWiki");
          if (be) {
            be.style.display = doc?.can_edit || canEditDefaultApplication() ? "inline-flex" : "none";
            // inline edit click is handled by wired listener
          }
        } catch (e) {}
        // Also proactively load the canonical wiki payload into the inline editor
        // This ensures TOC, heading slugs, markdown/state stash, revisions and backlinks
        try {
          const entityForWiki =
            dp && dp.dataset && dp.dataset.entityId
              ? dp.dataset.entityId
              : fullId;
          if (entityForWiki) await loadWikiInline(entityForWiki);
        } catch (e) {
          // best-effort: do not block detail rendering on wiki fetch failures
          console.error("loadWikiInline failed", e);
        }
        window.dispatchEvent(new CustomEvent("kb-detail-loaded"));
      } catch {}
    } catch (e) {
      console.error("load node detail failed", e);
      inner.querySelector("#wikiView").innerHTML =
        '<div class="muted">加载失败</div>';
    }
  }
  // Inline wiki functions adapted from kb_detail.html
  function bindWikiImagePaste() {
    const host = document.getElementById('wikiEditInline');
    if (!host || host.dataset.imagePasteBound) return;
    host.dataset.imagePasteBound = 'true';
    host.addEventListener('paste', async event => {
      const clipboard = event.clipboardData;
      const textarea = document.getElementById('wikiMdInline');
      const cm = window.easyMDE?.codemirror;
      if (event.target !== textarea && !event.target.closest?.('.CodeMirror')) return;
      const html = clipboard?.getData?.('text/html');
      if (html && window.kbClipboardMarkdown) {
        const markdown = window.kbClipboardMarkdown.fromHtml(html);
        if (markdown) {
          event.preventDefault(); event.stopImmediatePropagation();
          if (cm) cm.getDoc().replaceSelection(markdown);
          else { textarea.setRangeText(markdown, textarea.selectionStart, textarea.selectionEnd, 'end'); textarea.dispatchEvent(new Event('input', { bubbles: true })); }
          return;
        }
      }
      const files = Array.from(clipboard?.items || []).filter(item => item.type?.startsWith('image/')).map(item => item.getAsFile()).filter(Boolean);
      if (!files.length) files.push(...Array.from(clipboard?.files || []).filter(file => file.type.startsWith('image/')));
      if (!files.length) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const hints = document.getElementById('wikiHintsInline');
      if (files.some(file => file.size > 20 * 1024 * 1024)) {
        if (hints) hints.textContent = '\u56fe\u7247\u4e0d\u80fd\u8d85\u8fc7 20MB';
        return;
      }
      const doc = cm?.getDoc();
      const tokens = files.map(() => `<!-- wiki-image-${crypto.randomUUID()} -->`);
      const pendingText = tokens.join('\n');
      if (doc) doc.replaceSelection(pendingText);
      else textarea.setRangeText(pendingText, textarea.selectionStart, textarea.selectionEnd, 'end');
      const replace = (token, text) => {
        const value = doc ? doc.getValue() : textarea.value;
        const index = value.indexOf(token); if (index < 0) return;
        if (doc) doc.replaceRange(text, doc.posFromIndex(index), doc.posFromIndex(index + token.length));
        else { textarea.setRangeText(text, index, index + token.length, 'preserve'); textarea.dispatchEvent(new Event('input', { bubbles: true })); }
      };
      host.dataset.imageUploads = String(Number(host.dataset.imageUploads || 0) + files.length);
      let failed = false;
      if (hints) { hints.setAttribute('role', 'status'); hints.textContent = '\u56fe\u7247\u4e0a\u4f20\u4e2d\u2026'; }
      await Promise.all(files.map(async (file, index) => {
        try {
          const form = new FormData();
          const extension = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
          form.append('file', file, file.name?.includes('.') ? file.name : `pasted-image.${extension}`);
          const url = new URL('/api/kb/upload-image', location.origin);
          url.searchParams.set('db', window.getCurrentDbParam() || 'default');
          const response = await fetch(url, { method: 'POST', body: form });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || !data.url) throw new Error(data.error || '\u56fe\u7247\u4e0a\u4f20\u5931\u8d25\uff0c\u8bf7\u91cd\u65b0\u7c98\u8d34');
          replace(tokens[index], `![\u56fe\u7247](<${String(data.url).replaceAll('>', '%3E').replaceAll('<', '%3C')}>)`);
        } catch (error) {
          failed = true; replace(tokens[index], '');
          if (hints) hints.textContent = error.message;
        } finally {
          host.dataset.imageUploads = String(Math.max(0, Number(host.dataset.imageUploads || 0) - 1));
        }
      }));
      if (!failed && hints && Number(host.dataset.imageUploads) === 0) hints.textContent = '\u56fe\u7247\u5df2\u63d2\u5165\uff0c\u4fdd\u5b58\u540e\u751f\u6548';
    }, true);
  }
  function toggleWikiModeInline(editing) {
    const view = document.getElementById("wikiView");
    const edit = document.getElementById("wikiEditInline");
    const btnEdit = document.getElementById("btnEditWiki");
    const btnSaveTop = document.getElementById("btnSaveWikiInlineTop");
    const btnCancel = document.getElementById("btnCancelWikiInline");
    const btnSave = document.getElementById("btnSaveWikiInline");
    const attrSection = document.getElementById("detailAttrSection");
    if (editing) {
      bindWikiImagePaste();
      if (view) view.style.display = "none";
      if (edit) edit.style.display = "block";
      // hide detail attribute list while editing wiki inline
      try {
        const tagPanel = document.getElementById("tagPanel");
        if (tagPanel) tagPanel.style.display = "none";
        const tagList = document.getElementById("detail_tagList");
        if (tagList) tagList.innerHTML = "";
      } catch (e) {}
      try {
        if (attrSection) attrSection.style.display = "none";
      } catch (e) {}
      if (btnEdit) btnEdit.style.display = "none";
      if (btnSaveTop) btnSaveTop.style.display = "inline-flex";
      if (btnCancel) btnCancel.style.display = "inline-flex";
      if (btnSave) btnSave.style.display = "inline-flex";

      // Initialize EasyMDE if not already initialized
      if (typeof EasyMDE !== "undefined" && !window.easyMDE) {
        if (!window.easyMDEPasteImages) {
          window.easyMDEPasteImages = {};
          window.easyMDEPasteImageIndex = 1;
        }

        window.easyMDERenderPasteImages = (text) => {
          if (!text) return text;
          return text.replace(
            /!\[([^\]]*)\]\(((__easyMDE_paste_image_\d+__)|data:image\/[^)]+)\)/g,
            (match, alt, key) => {
              if (key.startsWith("__easyMDE_paste_image_")) {
                const dataUrl = window.easyMDEPasteImages?.[key];
                return dataUrl ? `![${alt}](${dataUrl})` : match;
              }
              return match;
            },
          );
        };

        window.applyEasyMDEPasteImageWidgets = (cm) => {
          if (!cm || !cm.getDoc) return;
          const doc = cm.getDoc();
          const text = doc.getValue();
          const regex =
            /!\[((?:\\.|[^\]])*)\]\((<[^>]+>|[^)]+)\)/g;
          const existingMarks = doc.getAllMarks ? doc.getAllMarks() : [];
          existingMarks.forEach((mark) => {
            if (mark.__easyMDEPasteImageWidget) {
              mark.clear();
            }
          });
          let match;
          while ((match = regex.exec(text)) !== null) {
            const alt = match[1];
            const key = match[2].replace(/^<|>$/g, '');
            let src = key;
            if (key.startsWith("__easyMDE_paste_image_")) {
              src = window.easyMDEPasteImages?.[key];
            }
            if (!src || !/^(https?:\/\/|\/(?!\/)|data:image\/)/i.test(src)) continue;
            const start = doc.posFromIndex(match.index);
            const end = doc.posFromIndex(match.index + match[0].length);
            const img = document.createElement("img");
            img.src = src;
            img.alt = alt || "pasted image";
            img.style.width = "100%";
            img.style.height = "auto";
            img.style.display = "block";
            const mark = cm.markText(start, end, {
              replacedWith: img,
              handleMouseEvents: true,
            });
            mark.__easyMDEPasteImageWidget = true;
          }
        };

        window.easyMDE = new EasyMDE({
          element: document.getElementById("wikiMdInline"),
          spellChecker: false,
          autosave: {
            enabled: false,
          },
          previewRender: (plainText, preview) => {
            const html = window.easyMDERenderPasteImages(plainText);
            if (typeof marked !== "undefined") {
              return marked.parse(html);
            }
            if (preview) preview.innerHTML = html;
            return html;
          },
          toolbar: [
            "bold",
            "italic",
            "heading",
            "|",
            "quote",
            "unordered-list",
            "ordered-list",
            "|",
            "link",
            "image",
            "table",
            "|",
            "preview",
            "side-by-side",
            "fullscreen",
            "|",
            "guide",
          ],
          status: false,
          minHeight: "400px",
          maxHeight: "900px",
        });

        try {
          const cm = window.easyMDE.codemirror;
          if (typeof cm.on === "function") {
            cm.on("changes", () => {
              setTimeout(() => {
                window.applyEasyMDEPasteImageWidgets(cm);
              }, 0);
            });
          }
        } catch (err) {
          console.warn("EasyMDE image paste handler init failed", err);
        }
      }
      // Refresh EasyMDE to ensure it renders correctly
      setTimeout(() => {
        if (window.easyMDE) {
          window.easyMDE.codemirror.refresh();
          window.applyEasyMDEPasteImageWidgets(window.easyMDE.codemirror);
          // Sync value from textarea if needed, though EasyMDE usually does this on init
          // But if we updated textarea while hidden, we might need to push it
          const ta = document.getElementById("wikiMdInline");
          if (ta && ta.value !== window.easyMDE.value()) {
            window.easyMDE.value(ta.value);
            window.applyEasyMDEPasteImageWidgets(window.easyMDE.codemirror);
          }
        }
      }, 100);
    } else {
      if (view) view.style.display = "";
      if (edit) edit.style.display = "none";
      try {
        if (attrSection) {
          attrSection.style.display = SHOW_DETAIL_ATTR_SECTION ? "" : "none";
        }
      } catch (e) {}
      if (btnEdit) btnEdit.style.display = "inline-flex";
      if (btnSaveTop) btnSaveTop.style.display = "none";
      if (btnCancel) btnCancel.style.display = "none";
      if (btnSave) btnSave.style.display = "none";
    }
  }
  window.addEventListener("kb-auth-change", (event) => {
    const editButton = document.getElementById("btnEditWiki");
    const detailPanel = document.getElementById("detailPanel");
    if (editButton && detailPanel?.style.display !== "none") {
      editButton.style.display = canEditDefaultApplication() ? "inline-flex" : "none";
    }
  });

  function looksLikeMarkdownTable(md) {
    try {
      const text = String(md || "")
        .replace(/｜/g, "|")
        .replace(/[－—–]/g, "-");
      return (
        /\|.+\|/.test(text) &&
        /\|\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?/.test(text)
      );
    } catch {
      return false;
    }
  }

  function normalizeMarkdownTables(md) {
    try {
      const source = String(md || "");
      if (!source) return "";
      const lines = source.split(/\r?\n/);
      const out = [];
      const normalizeTableLine = (line) =>
        String(line || "")
          .replace(/｜/g, "|")
          .replace(/[－—–]/g, "-");
      const isTableLine = (line) =>
        normalizeTableLine(line).trim().includes("|");
      const isDelimiterLine = (line) => {
        const normalized = normalizeTableLine(line).trim();
        if (!normalized.includes("|")) return false;
        const cells = normalized
          .split("|")
          .map((part) => part.trim())
          .filter(Boolean);
        if (!cells.length) return false;
        return cells.every((cell) => /^:?-{3,}:?$/.test(cell));
      };

      for (let i = 0; i < lines.length; i += 1) {
        const current = lines[i];
        const next = i + 1 < lines.length ? lines[i + 1] : "";
        const isTableStart = isTableLine(current) && isDelimiterLine(next);
        if (isTableStart) {
          if (out.length && out[out.length - 1].trim() !== "") {
            out.push("");
          }
          out.push(normalizeTableLine(current));
          out.push(normalizeTableLine(next));
          i += 2;
          while (i < lines.length && isTableLine(lines[i])) {
            out.push(normalizeTableLine(lines[i]));
            i += 1;
          }
          if (out.length && out[out.length - 1].trim() !== "") {
            out.push("");
          }
          i -= 1;
          continue;
        }
        out.push(current);
      }

      return out.join("\n");
    } catch {
      return String(md || "");
    }
  }

  function renderWikiMarkdownToHtml(md) {
    const source = normalizeMarkdownTables(md);
    if (typeof marked === "undefined") {
      return (
        '<pre style="white-space:pre-wrap">' + escapeHtml(source) + "</pre>"
      );
    }
    try {
      return marked.parse(source);
    } catch (e) {
      return (
        '<pre style="white-space:pre-wrap">' + escapeHtml(source) + "</pre>"
      );
    }
  }

  function localMediaHtml(html) {
    const template = document.createElement('template'); template.innerHTML = String(html || '');
    template.content.querySelectorAll('img,video,audio,source,iframe').forEach(element => {
      const src = element.getAttribute('src'); let local = false;
      try { const url = new URL(src || '', location.origin); local = Boolean(src) && url.origin === location.origin && url.pathname.startsWith('/static/uploads/'); } catch {}
      if (!local) { element.remove(); return; }
      element.removeAttribute('srcset'); element.removeAttribute('poster');
    });
    template.content.querySelectorAll('[style]').forEach(element => { if (/url\s*\(/i.test(element.getAttribute('style'))) element.removeAttribute('style'); });
    return template.innerHTML;
  }
  function setWikiViewHtml(view, html) {
    if (!view) return;
    if (typeof DOMPurify !== "undefined") {
      try {
        view.innerHTML = DOMPurify.sanitize(localMediaHtml(html));
        return;
      } catch {}
    }
    view.innerHTML = localMediaHtml(html);
  }

  let wikiTextLoadSeq = 0;
  let wikiTextLoading = false;
  async function loadWikiInline(entityId) {
    if (window.kbKnowledgeInlineEditor?.shouldPreserve(entityId)) return;
    const editorRevision = window.kbKnowledgeInlineEditor?.revision();
    const sequence = ++wikiTextLoadSeq;
    wikiTextLoading = true;
    const database = window.getCurrentDbParam();
    const isCurrent = () => sequence === wikiTextLoadSeq && database === window.getCurrentDbParam() && String(document.getElementById('detailPanel')?.dataset.entityId || '').replace(/^entity\//, '') === String(entityId || '').replace(/^entity\//, '');
    try {
      // normalize to entity/<id>
      if (entityId && !entityId.startsWith("entity/")) {
        entityId = entityId.startsWith("/")
          ? entityId.slice(1)
          : "entity/" + entityId;
      }
      const url = new URL("/api/wiki/page", window.location.origin);
      appendDetailDb(url);
      url.searchParams.set("entityId", entityId);
      // do not auto-create wiki page from node metadata; avoid syncing node description into markdown
      url.searchParams.set("create_if_missing", "0");
      const resp = await fetch(url);
      if (!resp.ok) throw new Error("wiki not found");
      const data = await resp.json();
      if (!isCurrent()) return;
      if (window.kbKnowledgeInlineEditor?.shouldPreserve(entityId) || editorRevision !== window.kbKnowledgeInlineEditor?.revision()) return;
      const page = data.page || {};
      const view = document.getElementById("wikiView");
      try {
        const md = page.md || "";
        const html = typeof page.html === "string" ? page.html : "";
        const shouldPreferClientMarkdown =
          looksLikeMarkdownTable(md) && !/<table[\s>]/i.test(html);
        if (html && !shouldPreferClientMarkdown) {
          setWikiViewHtml(view, html);
        } else if (typeof marked !== "undefined") {
          setWikiViewHtml(view, renderWikiMarkdownToHtml(md));
        } else {
          // fallback: escape and show plain markdown in a <pre>
          setWikiViewHtml(
            view,
            '<pre style="white-space:pre-wrap">' +
              (md ? escapeHtml(md) : "") +
              "</pre>",
          );
        }
      } catch (e) {
        try {
          setWikiViewHtml(
            view,
            '<pre style="white-space:pre-wrap">' +
              (page.md ? escapeHtml(page.md) : "") +
              "</pre>",
          );
        } catch {
          view.textContent = page.md || "";
        }
      }

      if (!page.md && !page.html) view.textContent = '暂无知识内容。';
      // Update popup TOC
      if (typeof updateToc === "function") updateToc();

      // build TOC if wikiToc exists
      try {
        const tocNav = document.getElementById("wikiToc");
        if (tocNav) {
          const toc = Array.isArray(page.toc) ? page.toc : [];
          tocNav.innerHTML = "";
          if (toc.length) {
            tocNav.style.display = "block";
            const title = document.createElement("div");
            title.className = "toc-title";
            title.textContent = "目录";
            tocNav.appendChild(title);
            const counters = [];
            const levels = toc.map((it) => Number(it.level) || 1);
            const baseLevel = levels.length ? Math.min(...levels) : 1;
            for (const item of toc) {
              const level = Math.min(6, Math.max(1, Number(item.level) || 1));
              const depth = Math.max(0, level - baseLevel);
              if (counters.length <= depth) {
                while (counters.length <= depth) counters.push(0);
              } else {
                counters.length = depth + 1;
              }
              counters[depth] = (counters[depth] || 0) + 1;
              const numberLabel = counters.slice(0, depth + 1).join(".");
              const a = document.createElement("a");
              a.href = "#" + item.slug;
              a.textContent = `${numberLabel} ${item.text}`;
              a.className = "toc-link toc-lv-" + level;
              a.dataset.tocNumber = numberLabel;
              a.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                const target = document.getElementById(item.slug);
                // prefer scrolling the detail panel container so the whole page doesn't move
                try {
                  const container =
                    document.getElementById("detailInner") ||
                    document.getElementById("wikiContent");
                  if (container && target) {
                    const containerRect = container.getBoundingClientRect();
                    const targetRect = target.getBoundingClientRect();
                    const offset =
                      targetRect.top - containerRect.top + container.scrollTop;
                    container.scrollTo({ top: offset, behavior: "smooth" });
                  } else if (target) {
                    // fallback to document scrolling
                    target.scrollIntoView({
                      behavior: "smooth",
                      block: "start",
                    });
                  }
                } catch (err) {
                  try {
                    if (target)
                      target.scrollIntoView({
                        behavior: "smooth",
                        block: "start",
                      });
                  } catch (e) {}
                }
                try {
                  // keep TOC visible after click (some UI flows may hide it)
                  tocNav.style.display = "block";
                } catch (err) {}
              });
              tocNav.appendChild(a);
            }
          } else {
            tocNav.style.display = "none";
          }
        }
      } catch (e) {}
      // If headings not id-ed, attempt simple injection for h1..h6 inside view
      try {
        const tmp = view.querySelectorAll("h1,h2,h3,h4,h5,h6");
        tmp.forEach((h) => {
          if (!h.id) {
            const txt = h.textContent || "";
            const slug = txt
              .trim()
              .toLowerCase()
              .replace(/\s+/g, "-")
              .replace(/[^\w\-\u4e00-\u9fff]/g, "");
            if (slug) h.id = slug;
          }
        });
      } catch {}
      // stash for edit
      try {
        const mdContent = page.md || "";
        document.getElementById("wikiMdInline").value = mdContent;
        if (window.easyMDE) {
          window.easyMDE.value(mdContent);
          window.applyEasyMDEPasteImageWidgets(window.easyMDE.codemirror);
        }
      } catch {}
      try {
        document.getElementById("wikiStateInline").value =
          page.state || "published";
      } catch {}
      window.kbKnowledgeInlineEditor?.mount(entityId, page.md || '', page);
      // load revisions and backlinks (use normalized id for keys)
      await loadRevisionsInline(entityId);
      await loadBacklinksInline(entityId);
    } catch (e) {
      if (!isCurrent()) return;
      const view = document.getElementById("wikiView");
      if (view)
        view.innerHTML =
          '<div class="muted">暂无百科内容，点击“编辑百科”创建。</div>';
      const be = document.getElementById("btnEditWiki");
      if (be) be.style.display = "none";
    } finally {
      if (sequence === wikiTextLoadSeq) wikiTextLoading = false;
    }
  }

  async function saveWikiInline(entityId) {
    if (wikiTextLoading) { window.alert('正文正在加载，请稍后保存'); return; }
    if (Number(document.getElementById('wikiEditInline')?.dataset.imageUploads || 0) > 0) {
      window.alert('\u8bf7\u7b49\u5f85\u56fe\u7247\u4e0a\u4f20\u5b8c\u6210\u540e\u518d\u4fdd\u5b58');
      return;
    }
    // prefer entityId stored on detailPanel
    try {
      const dp = document.getElementById("detailPanel");
      if (dp && dp.dataset && dp.dataset.entityId) {
        entityId = dp.dataset.entityId || entityId;
      }
    } catch {}
    // normalize to entity/<id> form if needed
    if (entityId && !entityId.startsWith("entity/")) {
      entityId = entityId.startsWith("/")
        ? entityId.slice(1)
        : "entity/" + entityId;
    }
    let md = "";
    if (window.easyMDE) {
      md = window.easyMDE.value();
      if (window.easyMDEPasteImages) {
        md = md.replace(
          /!\[([^\]]*)\]\((__easyMDE_paste_image_\d+__)\)/g,
          (match, alt, key) => {
            const dataUrl = window.easyMDEPasteImages[key];
            return dataUrl ? `![${alt}](${dataUrl})` : match;
          },
        );
      }
    } else {
      md = document.getElementById("wikiMdInline").value;
    }
    const summary = document.getElementById("wikiSummaryInline").value.trim();
    const state = document.getElementById("wikiStateInline").value;
    const payload = {
      entityId,
      md,
      summary,
      state,
      updatedBy: "u:anonymous",
    };
    const saveUrl = appendDetailDb(new URL("/api/wiki/page/save", window.location.origin));
    const resp = await fetch(saveUrl.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      alert("保存失败: " + resp.status);
      return;
    }
    // reload and display the saved wiki for the same entity
    toggleWikiModeInline(false);
    await loadWikiInline(entityId);
  }

  async function loadRevisionsInline(entityId, lang = "zh") {
    try {
      // compute key robustly: entity/<id> -> <id>
      const parts = String(entityId || "").split("/");
      const idPart = parts.length > 1 ? parts[1] : parts[0] || "";
      const key = idPart + ":" + lang;
      const url = new URL("/api/wiki/page/revisions", window.location.origin);
      appendDetailDb(url);
      url.searchParams.set("key", key);
      const resp = await fetch(url);
      if (!resp.ok) return;
      const data = await resp.json();
      const body = document.getElementById("wikiRevBodyInline");
      const module = await window.kbBusinessGridModuleReady;
      window.wikiRevisionGrid?.destroy?.();
      window.wikiRevisionGrid = module.getBusinessGrid(body, {
        columns: [
          { id: "revNo", header: [{ text: "Rev" }], width: 80 },
          { id: "createdAtText", header: [{ text: "时间" }], width: 180 },
          { id: "user", header: [{ text: "用户" }], width: 140 },
          { id: "summary", header: [{ text: "说明" }], minWidth: 180, gravity: 1 },
          { id: "action", header: [{ text: "操作" }], width: 90, sortable: false, htmlEnable: true },
        ],
        height: "auto",
        emptyText: "暂无历史版本",
        onCellClick: (row, _column, event) => {
          if (event.target.closest(".wiki-revision-preview")) previewRevisionInline(key, String(row.revNo));
        },
      });
      window.wikiRevisionGrid.update((data.items || []).map((revision) => ({
        id: String(revision.revNo),
        revNo: revision.revNo,
        createdAtText: new Date((revision.createdAt || 0) * 1000).toLocaleString(),
        user: revision.user || "",
        summary: revision.summary || "",
        action: '<button class="btn wiki-revision-preview" type="button">预览</button>',
      })));
    } catch (e) {
      console.error("loadRevisionsInline error", e);
    }
  }

  async function previewRevisionInline(pageKey, revNo) {
    try {
      const url = new URL("/api/wiki/page/revision", window.location.origin);
      url.searchParams.set("key", pageKey);
      url.searchParams.set("revNo", revNo);
      const resp = await fetch(url);
      if (!resp.ok) {
        alert("加载版本失败");
        return;
      }
      const data = await resp.json();
      const rev = data.revision;
      const box = document.getElementById("wikiRevPreviewInline");
      const meta = document.getElementById("wikiRevMetaInline");
      const view = document.getElementById("wikiRevViewInline");
      meta.textContent = `预览版本 rev ${revNo} (${new Date(
        (rev.createdAt || 0) * 1000,
      ).toLocaleString()})`;
      view.innerHTML =
        rev.html ||
        '<pre style="white-space:pre-wrap">' +
          (rev.md
            ? rev.md.replace(
                /[&<>]/g,
                (s) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[s],
              )
            : "") +
          "</pre>";
      box.style.display = "block";
      box.dataset.pageKey = pageKey;
      box.dataset.revNo = revNo;
      document.getElementById("btnRestoreRevInline").disabled = false;
    } catch (e) {
      console.error(e);
    }
  }

  async function restoreRevisionInline() {
    const box = document.getElementById("wikiRevPreviewInline");
    const pageKey = box.dataset.pageKey;
    const revNo = box.dataset.revNo;
    if (!pageKey || !revNo) return;
    if (!confirm("确认将当前页面内容回滚到 rev " + revNo + " 吗?")) return;
    try {
      const payload = {
        key: pageKey,
        revNo: Number(revNo),
        summary: "rollback via UI",
        updatedBy: "u:anonymous",
      };
      const resp = await fetch("/api/wiki/page/revision/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        alert("回滚失败");
        return;
      }
      const data = await resp.json();
      const entityId = "entity/" + pageKey.split(":")[0];
      await loadWikiInline(entityId);
      await loadRevisionsInline(entityId, pageKey.split(":")[1]);
      closeRevisionPreviewInline();
      alert("已回滚，新版本号: " + data.revNo);
    } catch (e) {
      alert("回滚异常");
    }
  }

  function closeRevisionPreviewInline() {
    const box = document.getElementById("wikiRevPreviewInline");
    box.style.display = "none";
    box.dataset.pageKey = "";
    box.dataset.revNo = "";
  }

  async function loadBacklinksInline(entityId) {
    try {
      const url = new URL("/api/wiki/backlinks", window.location.origin);
      url.searchParams.set("target", entityId);
      const resp = await fetch(url);
      if (!resp.ok) return;
      const data = await resp.json();
      const list = document.getElementById("wikiBacklinksListInline");
      const panel = document.getElementById("wikiBacklinksInline");
      list.innerHTML = "";
      for (const it of data.items || []) {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = it.href || "#";
        a.textContent = it.title || it.id || "";
        a.target = "_blank";
        a.rel = "noreferrer";
        li.appendChild(a);
        list.appendChild(li);
      }
      panel.style.display = list.childElementCount ? "block" : "none";
    } catch {}
  }

  // Wire up inline buttons
  (function wireWikiInlineButtons() {
    try {
      const be = document.getElementById("btnEditWiki");
      if (be)
        be.addEventListener("click", () => {
          // show inline editor for current selected id
          const id =
            document.getElementById('detailPanel')?.dataset.entityId || window.kbSelectedRowId ||
            (document.getElementById("fId") &&
              document.getElementById("fId").value) ||
            "";
          if (!id) return alert("未选择实体");
          loadWikiInline(id);
          toggleWikiModeInline(true);
        });

      const btnSave = document.getElementById("btnSaveWikiInline");
      if (btnSave)
        btnSave.addEventListener("click", async () => {
          const id =
            window.kbSelectedRowId ||
            (document.getElementById("fId") &&
              document.getElementById("fId").value) ||
            "";
          if (!id) return alert("未选择实体");
          await saveWikiInline(id);
        });
      const btnSaveTop = document.getElementById("btnSaveWikiInlineTop");
      if (btnSaveTop)
        btnSaveTop.addEventListener("click", async () => {
          const id =
            window.kbSelectedRowId ||
            (document.getElementById("fId") &&
              document.getElementById("fId").value) ||
            "";
          if (!id) return alert("未选择实体");
          await saveWikiInline(id);
        });
      const btnCancel = document.getElementById("btnCancelWikiInline");
      if (btnCancel)
        btnCancel.addEventListener("click", () => { toggleWikiModeInline(false); const id = document.getElementById('detailPanel')?.dataset.entityId; if (id) void loadWikiInline(id); });
      const btnRestore = document.getElementById("btnRestoreRevInline");
      if (btnRestore)
        btnRestore.addEventListener("click", restoreRevisionInline);
      const btnCloseRev = document.getElementById("btnCloseRevInline");
      if (btnCloseRev)
        btnCloseRev.addEventListener("click", closeRevisionPreviewInline);
    } catch (e) {}
  })();

  function resolveInitialDetailRoute() {
    try {
      if (typeof window.getRouteStateFromHash === "function") {
        const route = window.getRouteStateFromHash() || {};
        const view = String(route.view || "")
          .trim()
          .toLowerCase();
        const node = String(route.node || "").trim();
        if (["detail", "knowledge_detail"].includes(view) && node) {
          return { view, node };
        }
      }
    } catch {}

    try {
      if (typeof window.getUrlParams === "function") {
        const params = window.getUrlParams() || {};
        const view = String(params.view || "")
          .trim()
          .toLowerCase();
        const node = String(params.node || "").trim();
        if (["detail", "knowledge_detail"].includes(view) && node) {
          return { view, node };
        }
      }
    } catch {}

    try {
      const hash = String(window.location.hash || "")
        .replace(/^#/, "")
        .trim();
      if (hash) {
        const parsed = new URLSearchParams(hash);
        const explicitView = String(parsed.get("view") || "")
          .trim()
          .toLowerCase();
        const fallbackView =
          explicitView || hash.split("&")[0].split("=")[0].trim().toLowerCase();
        const node = String(parsed.get("node") || "").trim();
        if (["detail", "knowledge_detail"].includes(fallbackView) && node) {
          return { view: fallbackView, node };
        }
        if (["detail", "knowledge_detail"].includes(hash.toLowerCase())) {
          const queryNode =
            new URLSearchParams(window.location.search || "").get("node") || "";
          if (String(queryNode).trim()) {
            return { view: hash.toLowerCase(), node: String(queryNode).trim() };
          }
        }
      }
    } catch {}

    return { view: "", node: "" };
  }

  function hydrateDetailFromCurrentRoute() {
    try {
      const route = resolveInitialDetailRoute();
      if (!["detail", "knowledge_detail"].includes(route.view) || !route.node) return;
      const detailPanel = document.getElementById("detailPanel");
      if (!detailPanel) return;
      const canonicalNodeId =
        typeof normalizeEntityIdForApi === "function"
          ? normalizeEntityIdForApi(route.node)
          : route.node;
      if (!canonicalNodeId) return;
      window.kbSelectedRowId = route.node;
      try {
        window.kbSelectedRowIds = new Set([route.node]);
        window.kbLastAnchorRowId = route.node;
      } catch {}
      window.kbSelectedNodeId = route.node;
      window.kbActiveDetailRouteId = route.node;
      window.kbActiveDetailNodeId = canonicalNodeId;
      detailPanel.style.display = "";
      showNodeDetailInline(route.node, {
        preserveSidebarState: route.view === "knowledge_detail",
      });
    } catch (err) {
      if (window.console && console.warn) {
        console.warn("hydrateDetailFromCurrentRoute failed", err);
      }
    }
  }

  window.hideDetailPanel = hideDetailPanel;
  window.setText = setText;
  window.formatPropValue = formatPropValue;
  window.isImageUrl = isImageUrl;
  window.extractImageUrls = extractImageUrls;
  window.normalizeImageUrl = normalizeImageUrl;
  window.addImageCandidate = addImageCandidate;
  window.pickLabelValue = pickLabelValue;
  window.getAttributeLabel = getAttributeLabel;
  window.isImagePropertyName = isImagePropertyName;
  window.clearDetailPanel = clearDetailPanel;
  window.normalizeEntityIdForApi = normalizeEntityIdForApi;
  window.showNodeDetailInline = showNodeDetailInline;
  window.toggleWikiModeInline = toggleWikiModeInline;
  window.loadWikiInline = loadWikiInline;
  window.saveWikiInline = saveWikiInline;
  window.loadRevisionsInline = loadRevisionsInline;
  window.previewRevisionInline = previewRevisionInline;
  window.restoreRevisionInline = restoreRevisionInline;
  window.closeRevisionPreviewInline = closeRevisionPreviewInline;
  window.loadBacklinksInline = loadBacklinksInline;
  hydrateDetailFromCurrentRoute();
})();
