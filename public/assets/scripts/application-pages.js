(function () {
  const knowledgeCategoryLabel = node => {
    const labels = Array.isArray(node?.categoryLabels) ? node.categoryLabels : [];
    const names = labels.filter(Boolean);
    if (!names.length && Array.isArray(node?.classes)) names.push(...node.classes.map(item => item.name).filter(Boolean));
    return [...new Set(names)].join('、') || node?.classLabel || '未分类';
  };

  const byId = (id) => document.getElementById(id);
  const escape = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  let homeVersion = 0,
    searchVersion = 0,
    typesVersion = 0,
    page = 1,
    total = 0;
  let currentHomeApplicationId = "";
  let homeApplication = null;
  let homeHoverCategory = "",
    homeHoverTimer;
  let homePage = 1,
    homeTotal = 0,
    homeBusy = false,
    homeError = "";
  const homePageSize = 24;
  let homeRecommendationSeed = newRecommendationSeed();
  let homeFeedExhausted = false;
  let homeFeed = readHomeFeed();
  let homeQuery = "", homeMetadataVersion = 0;
  function readHomeFeed() {
    const feed = new URLSearchParams(location.search).get("home_feed") || window.getProjectPageRoute().feed;
    return ["popular", "news"].includes(feed) ? feed : "for-you";
  }
  function writeHomeFeedRoute() {
    const url = new URL(location.href);
    if (homeFeed === "for-you") url.searchParams.delete("home_feed");
    else url.searchParams.set("home_feed", homeFeed);
    window.history.pushState(window.history.state, "", window.projectViewUrl("app_home", url, homeFeed));
  }
  function homeFeedOrder() {
    return homeFeed === "popular"
      ? "popular"
      : homeFeed === "news"
        ? "modified_desc"
        : "richness";
  }
  // LAN HTTP pages may lack randomUUID. This seed only shuffles recommendations.
  function newRecommendationSeed() {
    return window.crypto?.randomUUID?.() ?? Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  }

  function homeRequestSize() {
    return homeFeed === "popular" ? 30 : homeFeed === "news" ? 200 : homePageSize;
  }
  let newsMonths = [], newsSelectedMonth = '', newsMonthVersion = 0;
  async function loadNewsMonth(month) {
    const request = ++newsMonthVersion, version = homeVersion;
    newsSelectedMonth = month;
    const collected = [];
    try {
      let total = Infinity;
      for (let offset=0; offset<total; offset+=200) {
        const data = await api('/api/kb/discover/search',{q:homeQuery,class_id:homeSelectedCategory,order:'modified_desc',date_field:'updated',limit:200,offset,...(month.length===4?{publication_year:month}:{publication_month:month}),hide_entity:'1',defined_class_only:'1'});
        if (request !== newsMonthVersion || version !== homeVersion || homeFeed !== 'news') return;
        total = Number(data.total)||0;
        collected.push(...(data.nodes||[]));
        if (!data.nodes?.length) break;
      }
      homeNodes = homeVisibleNodes = collected; homeError = ''; renderHome();
    } catch (error) {
      if(request !== newsMonthVersion || version !== homeVersion) return;
      homeError = error.message; renderHome();
    }
  }
  async function loadRemainingNews(version) {
    if(homeFeed !== 'news') return;
    try {
      const data = await api('/api/kb/discover/search',{q:homeQuery,class_id:homeSelectedCategory,publication_months:'1',date_field:'updated',limit:1,offset:0,hide_entity:'1',defined_class_only:'1'});
      if(version !== homeVersion || homeFeed !== 'news') return;
      newsMonths = data.months || [];
      if(newsMonths.length) await loadNewsMonth(newsMonths[0].month);
      else { homeNodes = homeVisibleNodes = []; renderHome(); }
    } catch(error) { if(version === homeVersion) { homeError=error.message; renderHome(); } }
  }
  function syncHomeAuthActions() {
    const signedIn = Boolean(window.authUser);
    const login = byId("homeDiscoveryLogin"),
      logout = byId("btnProfileLogout"),
      account = byId("homeDiscoveryAccountButton");
    if (login) login.hidden = signedIn;
    if (logout) logout.hidden = !signedIn;
    if (account) account.hidden = !signedIn;
  }
  function syncHomeNavigation() {
    document.body.classList.toggle(
      "home-news-active",
      window.kbViewMode === "app_home" && homeFeed === "news",
    );
    const homeSearchForm = byId("appHomeSearchForm");
    if (homeSearchForm)
      homeSearchForm.style.display = "";
    document.body.classList.toggle(
      "home-popular-active",
      window.kbViewMode === "app_home" && homeFeed === "popular",
    );
    document.querySelectorAll("[data-home-feed]").forEach((button) => {
      if (
        window.kbViewMode === "app_home" &&
        (button.hasAttribute("data-feed-menu") ? homeFeed !== "for-you" : button.dataset.homeFeed === homeFeed)
      )
        button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    document
      .querySelectorAll(
        '[data-home-action="shorts"], [data-home-action="app_explore"], [data-home-action="learning"], [data-home-action="topics"]',
      )
      .forEach((button) => {
        if (
          window.kbViewMode === button.dataset.homeAction ||
          (window.kbViewMode === "big_bang" &&
            button.dataset.homeAction === "app_explore")
        )
          button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
      });
    const brand = byId("homeDiscoveryBrand");
    const applicationName = String(
      homeApplication?.title ||
        homeApplication?.name ||
        byId("headerProjectName")?.textContent.trim() ||
        "",
    ).trim();
    window.homeTopNavigation?.sync({ title: applicationName, visible: window.kbViewMode === 'app_home', signedIn: Boolean(window.authUser) });
    if (brand && applicationName) {
      brand.textContent = applicationName;
      try {
        localStorage.setItem(
          `kb:application-name:${window.getCurrentDbParam() || "default"}`,
          applicationName,
        );
      } catch {}
    }
    const logo = byId("homeDiscoveryLogo");
    const logoScope =
      window.getCurrentDbParam() || "default";
    const headerLogoElement = byId("headerProjectAvatar");
    const background = headerLogoElement?.style?.backgroundImage || "";
    const backgroundMatch = background.match(/^url\(["']?(.*?)["']?\)$/);
    let cachedLogo = "";
    try {
      cachedLogo =
        localStorage.getItem(`kb:application-logo:${logoScope}`) || "";
    } catch {}
    const logoSource = String(
      homeApplication
        ? homeApplication.image || ""
        : headerLogoElement?.querySelector("img")?.getAttribute("src") ||
            backgroundMatch?.[1] ||
            cachedLogo,
    ).trim();
    if (homeApplication || logoSource) {
      try {
        localStorage.setItem(`kb:application-logo:${logoScope}`, logoSource);
      } catch {}
    }
    if (logo && logo.dataset.source !== logoSource) {
      logo.dataset.source = logoSource;
      logo.innerHTML =
        '<i class="fa-solid fa-layer-group" aria-hidden="true"></i>';
      if (/^(https?:\/\/|\/(?!\/)|data:image\/)/i.test(logoSource)) {
        const img = document.createElement("img");
        img.alt = "";
        img.src = logoSource;
        img.onerror = () => {
          img.remove();
        };
        logo.append(img);
      }
    }
    syncHomeAuthActions();
    const account = byId("homeDiscoveryAccount");
    if (account)
      account.textContent =
        window.authUser?.displayName || window.authUser?.username || "登录";
    const avatar = byId("homeDiscoveryAvatar");
    if (avatar) {
      const user = window.authUser,
        source = String(user?.avatar || "").trim(),
        identity = JSON.stringify([source, user?.displayName, user?.username]);
      if (avatar.dataset.identity !== identity) {
        avatar.dataset.identity = identity;
        avatar.replaceChildren();
        avatar.className = "home-sidebar-avatar";
        if (/^(https?:\/\/|\/(?!\/))/i.test(source)) {
          const img = document.createElement("img");
          img.src = source;
          img.alt = "";
          avatar.append(img);
        } else if (user)
          avatar.textContent =
            source && !/[<>]/.test(source) && Array.from(source).length <= 8
              ? source
              : Array.from(user.displayName || user.username || "我")
                  .slice(0, 1)
                  .join("");
        else avatar.classList.add("fa-regular", "fa-user");
      }
    }
  }
  let homeRetry = { page: 1, category: "" };
  let homeNodes = [],
    homeVisibleNodes = [],
    homeCategories = [],
    homeSelectedCategory = "",
    homeInspirationIndex = 0,
    homeDrawCount = 1;
  const inspirationScoreCache = new Map();
  let inspirationScoreVersion = 0;
  let activePortraitRoot = null;
  const portraitModal = () =>
    activePortraitRoot ||
    byId("appHomeContent").querySelector("[data-home-inspiration-modal]");
  const pageSize = 20;
  const fields = {
    q: "appSearchQuery",
    type: "appSearchType",
    property_id: "appSearchProperty",
    property_value: "appSearchValue",
    order: "appSearchOrder",
    match_mode: "appSearchMatchMode",
    search_scope: "appSearchScope",
    exclude_q: "appSearchExclude",
    updated_from: "appSearchFrom",
    updated_to: "appSearchTo",
  };
  const searchDefault = (key) =>
    key === "order"
      ? "relevance"
      : key === "match_mode"
        ? "fuzzy"
        : key === "search_scope"
          ? "all"
          : "";
  function highlighted(value) {
    return escape(value)
      .replaceAll("\uE000", "<mark>")
      .replaceAll("\uE001", "</mark>");
  }
  async function api(path, params = {}) {
    const url = new URL(path, location.origin);
    const db = window.getCurrentDbParam();
    if (db) url.searchParams.set("db", db);
    Object.entries(params).forEach(([key, value]) => {
      if (value !== "") url.searchParams.set(key, value);
    });
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error(`加载失败（${response.status}）`);
    return response.json();
  }
  function nodeUrl(node) {
    const url = new URL(location.href);
    url.searchParams.delete("node");
    url.searchParams.delete("view");
    url.hash = new URLSearchParams({
      view: "knowledge_detail",
      node: node.id || node._id,
    });
    return url.href;
  }
  function knowledgeCardTags(node) {
    const tags = knowledgeTags(node);
    if (!tags.length) return "";
    return `<div class="knowledge-card-tags">${tags
      .slice(0, 3)
      .map(
        (tag) =>
          `<button type="button" data-knowledge-tag="${escape(tag)}" title="${escape(tag)}">#${escape(tag)}</button>`,
      )
      .join(
        "",
      )}${tags.length > 3 ? `<span title="${escape(tags.slice(3).join(" / "))}">+${tags.length - 3}</span>` : ""}</div>`;
  }
  function knowledgeTags(node) {
    let tags = node.tags || [];
    if (typeof tags === "string") {
      try {
        tags = JSON.parse(tags);
      } catch {
        tags = tags.split(",");
      }
    }
    if (!Array.isArray(tags)) return [];
    tags = [
      ...new Set(
        tags
          .map((tag) =>
            typeof tag === "string"
              ? tag.trim()
              : String(tag?.name || tag?.label || "").trim(),
          )
          .filter(Boolean),
      ),
    ];
    return tags;
  }
  window.renderKnowledgeTags = knowledgeCardTags;
  function card(node) {
    let picture = "";
    const source = firstVideo(node) ? firstCover(node) || firstImage(node) : firstImage(node) || firstCover(node);
    if (source)
      picture = `<img src="${escape(source)}" alt="" width="92" height="72" loading="lazy">`;
    const hits = node.searchHighlights || {};
    const title = hits.name?.length
      ? highlighted(hits.name[0])
      : escape(node.name || node.label || node.id);
    const description = hits.description?.length
      ? hits.description.map(highlighted).join(" … ")
      : escape(node.description || node.desc_zh || "暂无描述");
    return `<article class="app-knowledge-item" data-knowledge-id="${escape(node.id || node._id)}">${picture}<div><a href="${escape(nodeUrl(node))}">${title}</a><p>${description}</p>${hits.aliases?.length ? `<p class="app-search-alias-match">别名匹配：${highlighted(hits.aliases[0])}</p>` : ""}<small class="muted"> · ${escape((node.updated_at || node.created_at || "").slice(0, 10))}</small>${knowledgeCardTags(node)}</div></article>`;
  }
  function imageCandidates(value) {
    if (Array.isArray(value)) return value.flatMap(imageCandidates);
    if (value && typeof value === "object")
      return imageCandidates(value.url || value.src || "");
    if (typeof value !== "string") return [];
    const source = value.trim();
    if (source.startsWith("[") || source.startsWith("{")) {
      try {
        return imageCandidates(JSON.parse(source));
      } catch {
        return [];
      }
    }
    return /^(https?:\/\/|\/(?!\/)|data:image\/)/i.test(source) ? [source] : [];
  }
  function firstImage(node) {
    return (
      imageCandidates([node.image, node.images, node._attr_images])[0] || ""
    );
  }
  function firstCover(node) {
    return (
      imageCandidates([
        node.covers,
        node.cover,
        node.poster,
        ...(Array.isArray(node.videos)
          ? node.videos.map((video) => video?.poster || video?.cover)
          : []),
      ])[0] || ""
    );
  }
  function firstVideo(node) {
    const rawVideos = Array.isArray(node.videos)
      ? node.videos
      : typeof node.videos === "string"
        ? (() => {
            try {
              const parsed = JSON.parse(node.videos);
              return Array.isArray(parsed) ? parsed : [node.videos];
            } catch {
              return [node.videos];
            }
          })()
        : [];
    const candidates = [
      ...rawVideos,
      ...(Array.isArray(node._attr_videos) ? node._attr_videos : []),
      node.video,
    ];
    return (
      candidates
        .map((value) =>
          typeof value === "string" ? value : value?.url || value?.src || "",
        )
        .find((value) => /^(https?:\/\/|\/(?!\/)|data:video\/)/i.test(value)) ||
      ""
    );
  }
  function shortDate(value) {
    const date = String(value || "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? date.replace(/-/g, ".")
      : "最近更新";
  }
  let homeDetailDrawer = null;
  let homeDetailMount = null;
  let homeDetailFlipLock = false;
  function getHomeDetailNodeList() {
    return homeVisibleNodes.length ? homeVisibleNodes : homeNodes;
  }
  function findHomeDetailIndex(id) {
    const list = getHomeDetailNodeList();
    return list.findIndex((item) => (item.id || item._id) === id);
  }
  function flipHomeDetail(direction = 1) {
    const list = getHomeDetailNodeList();
    if (!list.length) return;
    const currentId =
      byId("detailPanel")?.dataset.entityId ||
      window.kbActiveDetailNodeId ||
      "";
    const currentIndex = findHomeDetailIndex(
      currentId.replace(/^entity\//, ""),
    );
    const startIndex =
      currentIndex >= 0
        ? currentIndex
        : Math.floor(Math.random() * list.length);
    let nextIndex = startIndex;
    if (list.length > 1) {
      const candidates = list
        .map((_, index) => index)
        .filter((index) => index !== startIndex);
      nextIndex =
        candidates[Math.floor(Math.random() * candidates.length)] || startIndex;
      if (direction !== 0 && currentIndex >= 0) {
        const stepIndex =
          (currentIndex + direction + list.length) % list.length;
        if (stepIndex !== currentIndex) nextIndex = stepIndex;
      }
    }
    const node = list[nextIndex];
    if (!node) return;
    openHomeDetailDrawer(node.id || node._id);
  }
  function restoreHomeDetailPanel() {
    const saved = homeDetailMount;
    homeDetailMount = null;
    if (!saved) return;
    saved.panel
      .querySelectorAll("video,audio,media-player")
      .forEach((media) => {
        try {
          media.pause?.();
        } catch {}
      });
    if (saved.panel.parentNode === homeDetailDrawer) {
      saved.marker.replaceWith(saved.panel);
      saved.panel.style.display = saved.display;
      saved.panel.classList.remove("app-home-detail-open");
    } else saved.marker.remove();
    if (saved.focus?.isConnected) saved.focus.focus({ preventScroll: true });
  }
  function closeHomeDetailDrawer() {
    const viewer = window.homeKnowledgeMediaViewer;
    // 画布内嵌的“知识详情”由关系画布自行管理：hash 变更（切换画布节点）不应关闭它
    if (!viewer?.isEmbedded?.() && !viewer?.isPage?.()) viewer?.close();
    if (homeDetailDrawer?.open) homeDetailDrawer.close();
    restoreHomeDetailPanel();
  }
  function openHomeDetailDrawer(id) {
    if (window.setViewMode) {
      window.setViewMode("knowledge_detail", { targetNodeId: id });
      return true;
    }
    const panel = byId("detailPanel");
    if (!panel || typeof window.showNodeDetailInline !== "function")
      return false;
    if (!homeDetailDrawer) {
      homeDetailDrawer = document.createElement("dialog");
      homeDetailDrawer.id = "homeKnowledgeDrawer";
      homeDetailDrawer.className = "home-knowledge-drawer";
      homeDetailDrawer.setAttribute("aria-label", "知识详情");
      homeDetailDrawer.innerHTML =
        '<div class="home-knowledge-drawer-header"><div class="home-drawer-brand"><span class="home-drawer-mark" aria-hidden="true"><i class="fa-solid fa-bolt"></i></span><div><strong>知识 · 发现</strong><small>知识详情</small></div></div><button type="button" class="btn" data-close-home-detail aria-label="关闭知识详情"><span aria-hidden="true">×</span></button></div>';
      document.body.appendChild(homeDetailDrawer);
      homeDetailDrawer.addEventListener("close", () => {
        if (!homeDetailDrawer.open) restoreHomeDetailPanel();
        document.body.style.overflow = "";
      });
      homeDetailDrawer.addEventListener("click", (event) => {
        if (event.target === homeDetailDrawer) {
          const rect = homeDetailDrawer.getBoundingClientRect();
          if (
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
          )
            closeHomeDetailDrawer();
        }
      });
      homeDetailDrawer.addEventListener(
        "click",
        (event) => {
          if (event.target.closest("[data-close-home-detail],#btnDetailBack")) {
            event.preventDefault();
            event.stopImmediatePropagation();
            closeHomeDetailDrawer();
          }
        },
        true,
      );
      homeDetailDrawer.addEventListener(
        "wheel",
        (event) => {
          if (!homeDetailDrawer.open || homeDetailFlipLock) return;
          if (Math.abs(event.deltaY) < 12) return;
          event.preventDefault();
          homeDetailFlipLock = true;
          window.setTimeout(() => {
            homeDetailFlipLock = false;
          }, 420);
          flipHomeDetail(event.deltaY > 0 ? 1 : -1);
        },
        { passive: false },
      );
      document.addEventListener("keydown", (event) => {
        if (!homeDetailDrawer?.open) return;
        if (
          event.key === "ArrowDown" ||
          event.key === "PageDown" ||
          event.key === " "
        ) {
          event.preventDefault();
          if (!homeDetailFlipLock) {
            homeDetailFlipLock = true;
            window.setTimeout(() => {
              homeDetailFlipLock = false;
            }, 420);
            flipHomeDetail(1);
          }
        }
        if (event.key === "ArrowUp" || event.key === "PageUp") {
          event.preventDefault();
          if (!homeDetailFlipLock) {
            homeDetailFlipLock = true;
            window.setTimeout(() => {
              homeDetailFlipLock = false;
            }, 420);
            flipHomeDetail(-1);
          }
        }
        if (event.key === "Escape") {
          closeHomeDetailDrawer();
        }
      });
    }
    if (!homeDetailMount) {
      const marker = document.createComment(
        "home detail panel original position",
      );
      panel.before(marker);
      homeDetailMount = {
        panel,
        marker,
        display: panel.style.display,
        focus: document.activeElement,
      };
      homeDetailDrawer.appendChild(panel);
    }
    panel.style.display = "flex";
    panel.classList.add("app-home-detail-open");
    document.body.style.overflow = "hidden";
    if (!homeDetailDrawer.open) homeDetailDrawer.showModal();
    void window.showNodeDetailInline(id, { preserveSidebarState: true });
    return true;
  }

  function openHomeNodeDetail(node) {
    const id = node?.id || node?._id;
    if (!id) return;
    if (typeof window.setViewMode === "function") {
      window.setViewMode("knowledge_detail", { targetNodeId: id });
      return;
    }
    const url = new URL(location.href);
    url.searchParams.delete("node");
    url.searchParams.delete("view");
    url.hash = new URLSearchParams({ view: "knowledge_detail", node: id });
    location.hash = url.hash;
  }
  function homeNewsTimeline(nodes) {
    return homeNewsGallery(nodes);
  }
  function homeNewsGallery(nodes) {
    const selected = newsSelectedMonth || newsMonths[0]?.month || '';
    const years = [...new Set(newsMonths.map(bucket => bucket.month.slice(0,4)))];
    const selectedYear = selected.slice(0,4) || years[0];
    const navigation = `<nav class="home-news-months" aria-label="知识时间筛选"><div class="news-year-row" aria-label="年份">${years.map(year=>`<button type="button" data-news-month="${year}" aria-pressed="${year===selectedYear}">${year} 年</button>`).join('')}</div><div class="news-month-row" aria-label="月份">${newsMonths.filter(bucket=>bucket.month.startsWith(selectedYear)).map(bucket=>`<button type="button" data-news-month="${bucket.month}" aria-pressed="${bucket.month===selected}">${Number(bucket.month.slice(5))} 月 <small>${bucket.count}</small></button>`).join('')}</div></nav>`;
    return `${navigation}<div class="news-gallery-stage"><button type="button" class="news-gallery-prev" data-news-slide="-1" aria-label="上一组">‹</button><div class="news-gallery-track">${nodes.map(node=>{
      const id=node.id||node._id||'', title=node.name||node.label||id, image=firstImage(node)||firstCover(node), video=firstVideo(node);
      return `<article class="news-gallery-item"><button type="button" data-home-node-id="${escape(id)}" title="${escape(title)}">${image?`<img src="${escape(image)}" alt="${escape(title)}" loading="lazy">`:video?`<video src="${escape(video)}" muted playsinline preload="metadata"></video>`:`<span class="news-gallery-placeholder"><i class="fa-regular fa-lightbulb"></i><strong>${escape(title)}</strong></span>`}</button><time>${escape(shortDate(node.updated_at || node.created_at))}</time><span class="news-gallery-caption">${escape(title)}</span></article>`;
    }).join('') || '<p class="news-axis-hint">暂无知识</p>'}</div><button type="button" class="news-gallery-next" data-news-slide="1" aria-label="下一组">›</button></div>`;
  }
  function homeNewsTimelineLegacy(nodes) {
    const groups = new Map();
    for (const node of nodes) {
      let raw = String(node.created_at || "").trim();
      if (
        /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(raw) &&
        !/(Z|[+-]\d{2}:?\d{2})$/i.test(raw)
      )
        raw = raw.replace(" ", "T") + "Z";
      const date = raw ? new Date(raw) : null,
        valid = date && !Number.isNaN(date.getTime());
      const day = valid
        ? new Intl.DateTimeFormat("sv-SE", {
            timeZone: "Asia/Shanghai",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
          }).format(date)
        : "日期未记录";
      const time = valid
        ? new Intl.DateTimeFormat("zh-CN", {
            timeZone: "Asia/Shanghai",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }).format(date)
        : "—";
      if (!groups.has(day)) groups.set(day, []);
      groups
        .get(day)
        .push({ node, time, iso: valid ? date.toISOString() : "" });
    }
    const months = newsMonths.map(bucket => bucket.month);
    const monthCounts = new Map();
    for (const [day, entries] of groups) { const month = day.slice(0,7); monthCounts.set(month,(monthCounts.get(month)||0)+entries.length); }
    for (const bucket of newsMonths) monthCounts.set(bucket.month,bucket.count);
    const years = [...new Set(months.map(month=>month.slice(0,4)))];
    const selectedYear = newsSelectedMonth.slice(0,4) || years[0];
    const yearCount = newsMonths.filter(bucket=>bucket.month.startsWith(selectedYear)).reduce((sum,bucket)=>sum+bucket.count,0);
    const navigation = `<nav class="home-news-months" aria-label="知识时间筛选"><div class="news-year-row" aria-label="年份">${years.map(year=>`<button type="button" data-news-month="${year}" aria-pressed="${year===selectedYear}">${year} 年</button>`).join('')}</div><div class="news-month-row" aria-label="月份">${newsMonths.filter(bucket=>bucket.month.startsWith(selectedYear)).map(bucket=>`<button type="button" data-news-month="${bucket.month}" aria-pressed="${bucket.month===newsSelectedMonth}">${Number(bucket.month.slice(5))} 月 <small>${bucket.count}</small></button>`).join('')}</div></nav>`;
    return (
      navigation +
      [...groups]
        .map(
          ([day, entries], index) =>
            `<section class="home-news-day" ${index === 0 || [...groups.keys()][index - 1].slice(0, 7) !== day.slice(0, 7) ? `id="news-month-${escape(day.slice(0, 7))}"` : ""}><h2><span class="home-news-day-dot" aria-hidden="true"></span>${escape(day)}</h2><ol>${entries
              .map(({ node, time, iso }) => {
                const id = node.id || node._id || "",
                  title = node.name || node.label || id,
                  image = firstImage(node) || firstCover(node),
                  video = firstVideo(node);
                return `<li class="home-news-event"><time ${iso ? `datetime="${escape(iso)}"` : ""}>${escape(time)}</time><span class="home-news-event-dot" aria-hidden="true"></span><article class="home-news-card" data-home-node-id="${escape(id)}"><div class="home-news-card-copy"><button type="button" class="home-news-title" data-home-node-id="${escape(id)}">${escape(title)}</button>${node.description ? `<p>${escape(node.description)}</p>` : ""}<button type="button" class="home-news-open" data-home-node-id="${escape(id)}">阅读知识 <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button></div>${image ? `<button type="button" class="home-news-thumb" data-home-node-id="${escape(id)}" aria-label="查看 ${escape(title)}"><img src="${escape(image)}" alt="" loading="lazy">${video ? '<i class="fa-solid fa-play" aria-hidden="true"></i>' : ""}</button>` : ""}</article></li>`;
              })
              .join("")}</ol></section>`,
        )
        .join("")
    );
  }
  function homePopularRow(node, index) {
    const id = node.id || node._id || "",
      title = node.name || node.label || node.title || id;
    const image = firstImage(node) || firstCover(node),
      video = firstVideo(node),
      stats = node.engagement;
    return `<article class="home-popular-row" data-home-node-id="${escape(id)}"><span class="home-popular-rank ${index < 3 ? "is-top-" + (index + 1) : ""}">${String(index + 1).padStart(2, "0")}</span><button type="button" class="home-popular-thumb" data-home-node-id="${escape(id)}" aria-label="查看 ${escape(title)}">${image ? `<img src="${escape(image)}" alt="" loading="lazy">` : video ? `<video src="${escape(video)}" muted playsinline preload="metadata"></video>` : '<i class="fa-regular fa-lightbulb" aria-hidden="true"></i>'}${video ? '<span><i class="fa-solid fa-play" aria-hidden="true"></i> 视频</span>' : ""}</button><div class="home-popular-copy"><div class="home-popular-meta"><time>${escape(shortDate(node.updated_at || node.created_at))}</time></div><button class="home-popular-title" type="button" data-home-node-id="${escape(id)}">${escape(title)}</button>${node.description ? `<p>${escape(node.description)}</p>` : ""}<div class="home-popular-actions"><span title="浏览量"><i class="fa-regular fa-eye" aria-hidden="true"></i> <b data-knowledge-views="${escape(id)}">${Number(node.viewCount) || 0}</b></span>${stats ? `<span><i class="fa-regular fa-heart" aria-hidden="true"></i> ${Number(stats.likes) || 0}</span><span><i class="fa-regular fa-comment" aria-hidden="true"></i> ${Number(stats.comments) || 0}</span><span><i class="fa-solid fa-share" aria-hidden="true"></i> ${Number(stats.shares) || 0}</span>` : ""}<button type="button" data-home-node-id="${escape(id)}">查看详情 <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i></button></div></div></article>`;
  }
  byId('appHomeContent').addEventListener('click', event => {
    const slide=event.target.closest('[data-news-slide]');
    if(slide){const track=byId('appHomeContent').querySelector('.news-gallery-track');track?.scrollBy({left:Number(slide.dataset.newsSlide)*track.clientWidth,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});return;}
    const button=event.target.closest('[data-home-card-graph]');
    if(!button)return;
    event.preventDefault();event.stopPropagation();
    window.setViewMode('knowledge_graph',{targetNodeId:button.dataset.homeCardGraph});
  },true);
  function feedMediaItems(node) {
    const videos = imageCandidates([node.videos, node.video, node._attr_videos]);
    const images = imageCandidates([node.images, node.image, node._attr_images]);
    const seen = new Set();
    return [...videos.map(url => ({ kind: 'video', url })), ...images.map(url => ({ kind: 'image', url }))]
      .filter(item => !seen.has(item.url) && seen.add(item.url));
  }
  function feedMediaCard(node) {
    const items = feedMediaItems(node);
    const id = node.id || node._id || '';
    const title = node.name || node.label || node.title || '未命名知识';
    const poster = firstCover(node);
    const media = items.length ? `<div class="feed-carousel" role="region" aria-label="${escape(title)}的媒体" ${items.length > 1 ? 'tabindex="0"' : ""}><div class="feed-carousel-track">${items.map((item, index) => `<div class="feed-carousel-slide" role="group" aria-label="${index + 1} / ${items.length}">${item.kind === 'video' ? `<video src="${escape(item.url)}" ${poster ? `poster="${escape(poster)}"` : ''} controls playsinline preload="${index ? 'none' : 'metadata'}"></video>` : `<button type="button" class="feed-zoom" aria-label="放大查看 ${escape(title)} · ${index + 1}"><img src="${escape(item.url)}" alt="${escape(title)} · ${index + 1}" loading="lazy" decoding="async"></button>`}</div>`).join('')}</div>${items.length > 1 ? `<div class="feed-controls"><button type="button" class="feed-carousel-prev" data-feed-slide="-1" aria-label="上一项媒体"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><button type="button" class="feed-carousel-next" data-feed-slide="1" aria-label="下一项媒体"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button><span class="feed-carousel-count" aria-live="polite">1 / ${items.length}</span></div>` : ''}</div>` : "";
    return renderFeedKnowledge(node, media);
  }
  function feedPublisherAvatar(publisher, author) {
    const raw = String(publisher?.avatar || '').trim();
    const image = imageCandidates(raw)[0];
    const fallback = Array.from(author || '?').slice(0, 1).join('');
    if (image) return `<span class="feed-avatar-fallback">${escape(fallback)}</span><img src="${escape(image)}" alt="" loading="lazy" data-feed-avatar>`;
    return escape(raw && !/[<>]/.test(raw) && Array.from(raw).length <= 8 ? raw : fallback);
  }
  byId('appHomeContent').addEventListener('error', event => {
    if (event.target.matches?.('img[data-feed-avatar]')) event.target.remove();
  }, true);
  let disposeFeedRails;
  function feedReadingList(records, nodes) {
    const recent = records.filter(item => item.id != null && item.project_slug).slice(0, 6);
    if (recent.length) return { recent: true, items: recent };
    const items = nodes.filter(node => (node.id || node._id) && Number(node.viewCount) > 0)
      .sort((a, b) => Number(b.viewCount) - Number(a.viewCount)).slice(0, 6);
    return { recent: false, items };
  }

  async function renderFeedReading(host, nodes) {
    const account = window.authUser?.id;
    const data = account ? await api('/api/account/profile', { section: 'history', page: 1 }).catch(() => null) : null;
    if (!host.isConnected || account !== window.authUser?.id) return;
    const {recent, items} = feedReadingList(data?.items || [], nodes);
    const title = recent ? '最近浏览' : '本页热读';
    if (!items.length) {
      host.innerHTML = '<h3>最近浏览</h3><small>查看知识后，可在这里继续阅读。</small>';
      if (!account) host.innerHTML = '<h3>最近浏览</h3><button type="button" data-feed-signin>登录后查看浏览记录</button>';
      if (account && !data) host.innerHTML = '<h3>最近浏览</h3><button type="button" data-feed-retry>重新加载浏览记录</button>';
      return;
    }
    host.innerHTML = `<h3>${title}</h3><nav aria-label="${title}">${items.map(item => {
      const url = new URL(nodeUrl(item));
      if (recent) url.searchParams.set('db', item.project_slug);
      const name = item.name || item.label || item.title || '未命名知识';
      const note = recent ? item.project_title || item.project_slug : Number(item.viewCount).toLocaleString('zh-CN') + ' 次浏览';
      return `<a href="${escape(url.href)}" title="${escape(name)}"><span>${escape(name)}</span><small>${escape(note)}</small></a>`;
    }).join('')}</nav>`;
  }

  function feedCommunity(nodes, users, self) {
    const people = new Map(), topics = new Map();
    for (const node of nodes) {
      const id = Number(node.publisher?.id || node.publisher_user_id);
      if (id > 0 && id !== Number(self)) {
        const entry = people.get(id) || { ...node.publisher, id, count:0 };
        entry.count++;
        people.set(id, entry);
      }
      for (const tag of knowledgeTags(node)) topics.set(tag, (topics.get(tag) || 0) + 1);
    }
    for (const user of users) {
      const id = Number(user.id);
      if (id > 0 && id !== Number(self)) people.set(id, {...people.get(id), ...user, id});
    }
    return {
      people: [...people.values()].filter(u => !u.following && (u.displayName || u.username))
        .sort((a,b) => (b.count || 0) - (a.count || 0) || Number(!!b.followsYou) - Number(!!a.followsYou)),
      topics: [...topics].sort((a,b) => b[1] - a[1]).map(([tag]) => tag),
    };
  }

  function setupFeedRails(layout, nodes) {
    disposeFeedRails?.();
    const reading = layout.querySelector('.feed-reading');
    reading.onclick = event => {
      if (event.target.closest('[data-feed-signin]')) byId('homeDiscoveryLogin')?.click();
      if (event.target.closest('[data-feed-retry]')) void renderFeedReading(reading, nodes);
    };
    const readingObserver = new ResizeObserver(() => {
      if (!reading.offsetWidth) return;
      readingObserver.disconnect();
      void renderFeedReading(reading, nodes);
    });
    readingObserver.observe(reading);
    const rail = layout.querySelector('.feed-context');
    let disposed = false;
    async function populate() {
      const [social, tags] = await Promise.all([
        window.authUser ? api('/api/social/users').catch(() => null) : null,
        nodes.some(node => knowledgeTags(node).length) ? null : api('/api/kb/tags').catch(() => null),
      ]);
      if (disposed) return;
      const {people, topics} = feedCommunity(nodes, social?.items || [], window.authUser?.id);
      if (!topics.length && Array.isArray(tags?.tags)) topics.push(...tags.tags.filter(t => typeof t === 'string'));
      const profiles = rail.querySelector('.feed-people');
      const more = rail.querySelector('[data-next-people]');
      let start = 0;
      function showPeople() {
        more.hidden = people.length <= 3;
        profiles.innerHTML = people.slice(start, start + 3).map(user => {
          const name = user.displayName || user.username;
          const note = user.followsYou ? '关注了你' : user.count ? `发布了 ${user.count} 条相关动态` : '@' + user.username;
          return `<div><button type="button" data-user-profile="${user.id}"><span class="feed-author-avatar">${feedPublisherAvatar(user,name)}</span><span><strong>${escape(name)}</strong><small>${escape(note)}</small></span></button><button type="button" data-follow-user="${user.id}" data-following="false">关注</button></div>`;
        }).join('') || '<small>暂无可推荐的用户</small>';
      }
      more.onclick = () => {
        for (const btn of profiles.querySelectorAll('[data-following="true"]')) {
          const index = people.findIndex(user => user.id === Number(btn.dataset.followUser));
          if (index >= 0) people.splice(index, 1);
        }
        start = start + 3 >= people.length ? 0 : start + 3;
        showPeople();
      };
      showPeople();
      rail.querySelector('.feed-topics').innerHTML = topics.slice(0,6).map(tag =>
        `<button type="button" data-knowledge-tag="${escape(tag)}"><span>#</span>${escape(tag)}</button>`
      ).join('') || '<small>暂无话题</small>';
    }
    const observer = new ResizeObserver(() => {
      if (!rail.offsetWidth) return;
      observer.disconnect();
      void populate();
    });
    observer.observe(rail);
    disposeFeedRails = () => { disposed = true; readingObserver.disconnect(); observer.disconnect(); };
  }

  document.addEventListener("toggle", event => {
    const panel = event.target;
    if (!panel.matches?.("details[data-feed-graph]") || !panel.open) return;
    loadFeedGraph(panel);
  }, true);

  const graphRequests = new WeakMap();
  function loadFeedGraph(panel) {
    if (!graphRequests.has(panel)) graphRequests.set(panel, renderFeedGraph(panel));
    return graphRequests.get(panel);
  }
  async function renderFeedGraph(panel) {
    panel.dataset.loaded = "pending";
    const output = panel.querySelector(".feed-branches");
    output.textContent = "正在加载关联…";
    try {
      const data = await api("/api/kb/node", { id: panel.dataset.feedGraph });
      const rows = new Map();
      function add(node, arrow, label = "关联") {
        const id = node?.id || node?._id;
        if (!id) return;
        const name = node.name || node.label || node.title || id;
        rows.set(JSON.stringify([id, arrow, label]),
          `<a href="${escape(nodeUrl(node))}"><span title="${arrow === "←" ? "指向当前知识" : arrow === "→" ? "从当前知识出发" : "关联"}">${arrow} ${escape(label)}</span><strong>${escape(name)}</strong></a>`);
      }
      if (data.relationInsights?.direct?.length) {
        for (const item of data.relationInsights.direct) {
          for (const relation of item.relations) {
            add(item.node, relation.direction === "incoming" ? "←" : "→", relation.propertyName);
          }
        }
      } else {
        for (const item of data.neighbors || []) {
          add(item.node || item, item.edge ? "→" : "·", item.edge?.label || item.edge?.propertyName);
        }
        for (const item of data.incomingRelations || []) add(item.source, "←", item.propertyName);
      }
      output.innerHTML = [...rows.values()].join("") || "暂无直接关联";
      panel.dataset.loaded = "done";
    } catch {
      graphRequests.delete(panel);
      output.textContent = "加载失败，请收起后重新展开重试";
    }
  }

  function renderFeedKnowledge(node, media) {
    const id = node.id || node._id || '';
    const title = node.name || node.label || node.title || '未命名知识';
    const author = node.publisher?.displayName || node.publisher?.username || node.owner_name || node.created_by_name || node.owner_username || '';
    const date = node.updated_at || node.created_at || '';
    const description = String(node.description || node.desc_zh || '').trim();
    const stats = node.engagement || node._interaction || {};
    const safeCount = value => Math.max(0, Number(value) || 0);
    const sources = imageCandidates([node.source_url, node.sourceUrl, node.url, node.website]).filter(url => { try { return ["http:", "https:"].includes(new URL(url).protocol); } catch { return false; } });
    const source = sources[0];
    const aliases = Array.isArray(node.aliases) ? node.aliases.filter(value => typeof value === 'string').slice(0, 4) : [];
    return `<article class="for-you-card feed-knowledge-card"><header class="feed-knowledge-header"><button type="button" class="feed-author-avatar" data-user-profile="${Number(node.publisher?.id || node.publisher_user_id || 0)}" aria-label="${escape(author)}">${feedPublisherAvatar(node.publisher, author)}</button><div><strong data-user-profile="${Number(node.publisher?.id || node.publisher_user_id || 0)}">${escape(author || '\u53d1\u5e03\u8005\u672a\u8bb0\u5f55')}</strong>${node.publisher?.id && Number(node.publisher.id) !== Number(window.authUser?.id) ? `<button type="button" class="feed-publisher-follow" data-follow-user="${Number(node.publisher.id)}">\u5173\u6ce8</button>` : ''}${date ? `<time datetime="${escape(date)}">${node.updated_at ? '更新于' : '发布于'} ${escape(shortDate(date))}</time>` : ''}</div><a class="feed-knowledge-permalink" href="${escape(nodeUrl(node))}" aria-label="打开知识详情"><i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i></a></header><div class="feed-knowledge-body"><button type="button" class="for-you-card-title" data-home-node-id="${escape(id)}">${escape(title)}</button>${aliases.length ? `<p class="feed-knowledge-aliases">${aliases.map(escape).join(' · ')}</p>` : ''}${description ? `<div class="feed-knowledge-description"><p>${escape(description.slice(0, 280))}</p>${description.length > 280 ? `<details><summary>显示更多</summary><p>${escape(description.slice(280))}</p></details>` : ''}</div>` : ''}${media}${source ? `<a class="feed-source-card" href="${escape(source)}" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-link" aria-hidden="true"></i><span title="${escape(source)}">${escape(new URL(source).hostname)}</span><i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i></a>` : ''}${knowledgeCardTags(node)}<footer class="feed-knowledge-footer"><button type="button" data-home-node-id="${escape(id)}" aria-label="浏览详情" title="浏览详情"><i class="fa-regular fa-eye" aria-hidden="true"></i><span>${safeCount(node.viewCount)}</span></button><button type="button" data-home-node-id="${escape(id)}" aria-label="查看评论" title="查看评论"><i class="fa-regular fa-comment" aria-hidden="true"></i><span>${safeCount(stats.comments)}</span></button><button type="button" data-feed-like="${escape(id)}" aria-label="点赞" aria-pressed="false" title="点赞"><i class="fa-regular fa-heart" aria-hidden="true"></i><span>${safeCount(stats.likes)}</span></button><button type="button" data-feed-share="${escape(id)}" aria-label="分享" title="分享"><i class="fa-solid fa-arrow-up-from-bracket" aria-hidden="true"></i><span>\u5206\u4eab</span></button></footer><details class="feed-graph" data-feed-graph="${escape(id)}"><summary><i class="fa-solid fa-circle-nodes" aria-hidden="true"></i>知识关联<i class="fa-solid fa-chevron-down" aria-hidden="true"></i></summary><div class="feed-branches" aria-live="polite"></div></details></div></article>`;
  }
  byId('appHomeContent').addEventListener('click', async event => {
    const button = event.target.closest('[data-feed-like],[data-feed-share]');
    if (!button) return;
    event.stopPropagation();
    const id = button.dataset.feedLike || button.dataset.feedShare;
    if (button.hasAttribute('data-feed-share')) {
      const node = homeNodes.find(item => String(item.id || item._id) === id);
      if (!node) return;
      window.openFriendShare?.(node);
      return;
    }
    if (!window.authUser) { byId('homeDiscoveryLogin')?.click(); return; }
    button.disabled = true;
    try {
      const liked = button.getAttribute('aria-pressed') === 'true';
      const url = new URL(`/api/knowledge/${encodeURIComponent(id)}/like`, location.origin);
      url.searchParams.set('db', window.getCurrentDbParam() || 'default');
      const response = await fetch(url, { method: liked ? 'DELETE' : 'POST' });
      if (!response.ok) throw Error('操作失败，请重试');
      button.setAttribute('aria-pressed', String(!liked));
      const count = button.querySelector('span');
      count.textContent = String(Math.max(0, Number(count.textContent) + (liked ? -1 : 1)));
    } catch (error) { button.title = error.message; }
    finally { button.disabled = false; }
  });
  function currentFeedSlide(track) {
    const first = track.firstElementChild;
    const stride = first.nextElementSibling.offsetLeft - first.offsetLeft;
    return stride ? Math.max(0, Math.min(track.childElementCount - 1, Math.round(track.scrollLeft / stride))) : 0;
  }
  function moveFeedSlide(carousel, direction) {
    const track = carousel.querySelector('.feed-carousel-track');
    const slides = track.children;
    if (slides.length < 2) return;
    const current = currentFeedSlide(track);
    const next = (current + direction + slides.length) % slides.length;
    slides[current].querySelector('video')?.pause();
    track.scrollTo({ left: slides[next].offsetLeft - slides[0].offsetLeft });
  }
  byId('appHomeContent').addEventListener('scroll', event => {
    const track = event.target;
    if (!track.matches?.('.feed-carousel-track') || track.childElementCount < 2) return;
    const index = currentFeedSlide(track);
    if (track.dataset.index === String(index)) return;
    track.children[Number(track.dataset.index || 0)]?.querySelector('video')?.pause();
    track.dataset.index = String(index);
    track.parentElement.querySelector('.feed-carousel-count').textContent = `${index + 1} / ${track.childElementCount}`;
  }, true);
  byId('appHomeContent').addEventListener('click', event => {
    const image = event.target.closest('.feed-zoom');
    if (!image) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'feed-lightbox';
    dialog.setAttribute('aria-label', '查看大图');
    dialog.innerHTML = '<button type="button" aria-label="关闭大图">×</button>';
    const fullImage = image.querySelector('img').cloneNode();
    fullImage.loading = 'eager';
    dialog.append(fullImage);
    dialog.onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  });
  byId('appHomeContent').addEventListener('click', event => {
    const button = event.target.closest('[data-feed-slide]');
    if (!button) return;
    event.stopPropagation();
    moveFeedSlide(button.closest('.feed-carousel'), Number(button.dataset.feedSlide));
  });
  byId('appHomeContent').addEventListener('keydown', event => {
    if (!event.target.matches('.feed-carousel') || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    moveFeedSlide(event.target, event.key === 'ArrowRight' ? 1 : -1);
  });
  let recommendationLayout = 'masonry';
  try { recommendationLayout = localStorage.getItem('kb:recommendation-layout') === 'list' ? 'list' : 'masonry'; } catch {}
  function recommendationContext(node) {
    const categories = value => {
      const raw = value.categoryIds || value.categories || value.class_ids || value.classes;
      return Array.isArray(raw) ? raw.map(item => String(item && typeof item === 'object' ? item.id : item)).filter(Boolean) : [];
    };
    const ids = new Set(categories(node));
    const related = homeVisibleNodes.filter(item => String(item.id || item._id) !== String(node.id || node._id) && categories(item).some(id => ids.has(id))).slice(0, 2);
    const labels = Array.isArray(node.categoryLabels) ? node.categoryLabels : Array.isArray(node.classes) ? node.classes.map(item => item?.name) : [];
    const category = labels.filter(Boolean).join(' / ') || node.classLabel || '';
    return `${category ? `<p class="recommendation-category">${escape(category)}</p>` : ''}${related.length ? `<div class="recommendation-related"><small>同类知识</small>${related.map(item => `<button type="button" data-home-node-id="${escape(item.id || item._id)}">${escape(item.name || item.label || item.id)}</button>`).join('')}</div>` : ''}`;
  }
  function homeWaterfallCard(node, index = 0) {
    const id = node.id || node._id || "";
    const title =
      [node.name, node.label, node.title].find(
        (value) => typeof value === "string" && value.trim(),
      ) || String(id || "未命名知识");
    const image = firstImage(node),
      video = firstVideo(node),
      cover = firstCover(node);
    const author = node.publisher?.displayName || node.publisher?.username || node.owner_name || node.created_by_name || "";
    const description = String(node.description || node.desc_zh || "").trim();
    const deferredMedia = (window.getCurrentDbParam() || 'default') === 'default';
    const picture =
      image || cover
        ? `<img src="${escape(image || cover)}" alt="" fetchpriority="${index < 2 ? 'high' : 'auto'}" loading="${index < 6 ? 'eager' : 'lazy'}" decoding="${deferredMedia ? 'async' : 'auto'}">`
        : video
          ? `<video src="${escape(video)}" muted playsinline preload="metadata"></video>`
          : "";
    const likes = Math.max(0, Number(node.engagement?.likes ?? node._interaction?.likes ?? 0) || 0);
    const palette =
      Array.from(String(id || title)).reduce(
        (hash, char) => (Math.imul(hash, 31) + char.codePointAt(0)) >>> 0,
        0,
      ) % 6;
    const titleSize = Array.from(title).length > 28 ? " is-long-title" : "";
    return `<article class="for-you-card" data-home-node-id="${escape(id)}">
      ${picture ? `<button class="for-you-card-media" type="button" data-home-node-id="${escape(id)}" aria-label="查看 ${escape(title)}的媒体">${picture}${video ? '<span class="for-you-video-badge"><i class="fa-solid fa-play" aria-hidden="true"></i></span>' : ""}</button>` : `<div class="for-you-card-quote for-you-text-card palette-${palette}${titleSize}"><button type="button" class="for-you-text-title" data-home-node-id="${escape(id)}">${escape(title)}</button>${description ? `<button type="button" class="for-you-card-description" data-home-node-id="${escape(id)}" aria-label="${escape(title)}"><p>${escape(description.slice(0, 360))}</p></button>` : ''}`}

      <div class="for-you-card-content"><div class="for-you-card-heading">
        ${picture ? `<button type="button" class="for-you-card-title" title="${escape(title)}" data-home-node-id="${escape(id)}">${escape(title)}</button>` : ""}
      </div>${picture && description ? `<p class="recommendation-description">${escape(description)}</p>` : ''}${recommendationContext(node)}<div class="for-you-card-meta"><button type="button" class="for-you-avatar" data-user-profile="${Number(node.publisher?.id || node.publisher_user_id || 0)}" aria-label="${escape(author)}">${feedPublisherAvatar(node.publisher, author)}</button><span class="for-you-card-author" data-user-profile="${Number(node.publisher?.id || node.publisher_user_id || 0)}">${escape(author || '\u53d1\u5e03\u8005\u672a\u8bb0\u5f55')}</span><span class="for-you-card-stat" title="${likes} \u4eba\u70b9\u8d5e"><i class="fa-regular fa-heart" aria-hidden="true"></i> ${likes >= 1000 ? (likes / 1000).toFixed(1).replace(/\.0$/, '') + 'K' : likes}</span></div></div>
      ${picture ? '' : '</div>'}
    </article>`;
  }
  function homeKnowledgeCard(node) {
    const image = firstImage(node);
    const video = firstVideo(node);
    const cover = image || firstCover(node);
    const title =
      [node.name, node.label, node.title, node.id, node._id]
        .find((value) => typeof value === "string" && value.trim())
        ?.trim() || "未命名知识";
    const id = node.id || node._id || "";
    return `<article class="app-home-knowledge-card" data-home-node-id="${escape(id)}">
      <button type="button" class="app-home-card-media${cover || video ? "" : " is-placeholder"}" data-home-node-id="${escape(id)}" aria-label="查看 ${escape(title)}">${cover ? `<img src="${escape(cover)}" alt="" loading="lazy">` : video ? `<video src="${escape(video)}" muted playsinline preload="metadata"></video><span class="app-media-type"><i class="fa-solid fa-play" aria-hidden="true"></i> 视频</span>` : '<i class="fa-solid fa-lightbulb" aria-hidden="true"></i>'}</button>
      <div class="app-home-card-body"><div class="app-home-card-meta"><time>${escape(shortDate(node.updated_at || node.created_at))}</time></div><button type="button" class="app-home-card-title" title="${escape(title)}" data-home-node-id="${escape(id)}">${escape(title)}</button><div class="app-home-card-footer"><span title="浏览量"><i class="fa-regular fa-eye" aria-hidden="true"></i> <b data-knowledge-views="${escape(node.id || node._id || "")}">${Number(node.viewCount) || 0}</b></span><span class="app-home-card-id">${escape(id)}</span><span>查看详情 <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></span></div></div>
    </article>`;
  }
  function applicationBanner() {
    const project = homeApplication || {};
    const name = String(
      project.title ||
        project.name ||
        byId("headerProjectName")?.textContent ||
        "应用首页",
    ).trim();
    const description = String(project.description || "").trim();
    const background = String(project.banner_image || "").trim();
    const hasBackground = /^(https?:\/\/|\/(?!\/))/i.test(background);
    if (!hasBackground) return "";
    return `<section class="app-home-banner${hasBackground ? " has-background" : ""}" aria-label="当前应用">
      ${hasBackground ? `<img class="app-home-banner-background" src="${escape(background)}" alt="" />` : ""}
      <div class="app-home-banner-content"><h1>${escape(name)}</h1>${description ? `<p>${escape(description)}</p>` : ""}</div>
    </section>`;
  }
  function applicationSidebarBrand() {
    const project = homeApplication || {};
    const name = String(
      project.title ||
        project.name ||
        byId("headerProjectName")?.textContent ||
        "应用首页",
    ).trim();
    const initials = (name || "应用")
      .replace(/\s+/g, "")
      .slice(0, 2)
      .toUpperCase();
    const image =
      typeof project.image === "string" &&
      /^(https?:\/\/|\/(?!\/)|data:image\/)/i.test(project.image.trim())
        ? project.image.trim()
        : "";
    return `<div class="app-home-rail-brand" aria-label="当前应用 Logo">
      <div class="app-home-rail-brandmark"><span aria-hidden="true">${escape(initials)}</span>${image ? `<img src="${escape(image)}" alt="${escape(name)} Logo" loading="lazy" onerror="this.remove()">` : ""}</div>
    </div>`;
  }
  function homeCategoryNavigation() {
    const byId = new Map(homeCategories.map((item) => [String(item.id), item]));
    const children = (id) =>
      homeCategories.filter(
        (item) => String(item.parent_id || item.parent || "") === id,
      );
    const ancestry = [],
      seen = new Set();
    let current = byId.get(String(homeHoverCategory));
    while (current && !seen.has(String(current.id))) {
      seen.add(String(current.id));
      ancestry.unshift(current);
      current = byId.get(String(current.parent_id || current.parent || ""));
    }
    const chip = (item) => {
      const id = String(item.id),
        active = id === String(homeSelectedCategory);
      return (
        '<button type="button" class="home-category-chip' +
        (active ? " is-active" : seen.has(id) ? " is-ancestor" : "") +
        '" data-home-category="' +
        escape(id) +
        '" aria-pressed="' +
        active +
        '"><span>' +
        escape(item.name || item.label || id) +
        "</span><small>" +
        (Number(item.instance_count) || 0) +
        "</small></button>"
      );
    };
    const roots = homeCategories.filter(
      (item) => !byId.has(String(item.parent_id || item.parent || "")),
    );
    const all =
      '<button type="button" class="home-category-chip' +
      (!homeSelectedCategory ? " is-active" : "") +
      '" data-home-category="" aria-pressed="' +
      !homeSelectedCategory +
      '">全部知识</button>';
    const rows = [
      '<div class="home-category-level"><span class="home-category-level-label">分类</span><div>' +
        roots.map(chip).join("") +
        "</div></div>",
    ];
    const subRows = [];
    for (const parent of ancestry) {
      const items = children(String(parent.id));
      if (!items.length) continue;
      subRows.push(
        '<div class="home-category-level"><span class="home-category-level-label" title="' +
          escape(parent.name || parent.id) +
          '">' +
          escape(parent.name || parent.id) +
          "</span><div>" +
          items.map(chip).join("") +
          "</div></div>",
      );
    }
    return (
      '<nav class="home-category-navigation" aria-label="知识分类筛选">' +
      rows.join("") +
      '<div class="home-category-submenu"' +
      (subRows.length ? "" : " hidden") +
      ">" +
      subRows.join("") +
      "</div></nav>"
    );
  }
  function categoryTree(items) {
    const byParent = new Map();
    (items || []).forEach((item) => {
      const parent = item.parent_id || "";
      if (!byParent.has(parent)) byParent.set(parent, []);
      byParent.get(parent).push(item);
    });
    const ids = new Set((items || []).map((item) => item.id));
    const roots = (items || []).filter(
      (item) => !item.parent_id || !ids.has(item.parent_id),
    );
    const branch = (item, depth, seen) => {
      if (seen.has(item.id)) return "";
      const nextSeen = new Set(seen);
      nextSeen.add(item.id);
      const children = byParent.get(item.id) || [];
      return `<li><button type="button" class="app-category-item${homeSelectedCategory === item.id ? " is-active" : ""}" data-home-category="${escape(item.id)}" style="--tree-depth:${depth}"><i class="fa-solid ${children.length ? "fa-folder-tree" : "fa-tag"}" aria-hidden="true"></i><span>${escape(item.name || item.id)}</span><small>${Number(item.instance_count) || 0}</small></button>${children.length ? `<ul>${children.map((child) => branch(child, depth + 1, nextSeen)).join("")}</ul>` : ""}</li>`;
    };
    return roots.map((item) => branch(item, 0, new Set())).join("");
  }
  function inspirationCard(node) {
    if (!node)
      return '<div class="app-inspiration-empty"><i class="fa-regular fa-lightbulb" aria-hidden="true"></i><strong>当前筛选暂无知识</strong><span>请选择其他分类后查看知识画像。</span></div>';
    const image = firstImage(node);
    const video = image ? "" : firstVideo(node);
    const media = image
      ? `<img src="${escape(image)}" alt="" loading="eager">`
      : video
        ? `<video src="${escape(video)}" muted playsinline preload="metadata" controls></video>`
        : "";
    const showJev = Boolean(
      node?.hasJevAnalysis || window.authUser?.hasJevApiKey,
    );
    return `<article class="app-inspiration-card" data-home-inspiration-card>
      <div class="app-inspiration-card-top"><span><i class="fa-regular fa-star" aria-hidden="true"></i> 潜力知识</span><small>${escape(shortDate(node.updated_at || node.created_at))}</small></div>
      ${media ? `<div class="app-inspiration-media-stage">${media}<span><i class="fa-solid ${video ? "fa-video" : "fa-image"}" aria-hidden="true"></i> ${video ? "视频" : "图片"}</span></div>` : ""}
      <div class="app-inspiration-identity">${media ? "" : '<div class="app-inspiration-visual is-placeholder"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i></div>'}<div><h2>${escape(node.name || node.label || node.id)}</h2><span>${escape(node.id || node._id || "")}</span></div></div>
      <div class="app-inspiration-meta"><span>${escape(knowledgeCategoryLabel(node))}</span>${video ? "<span>视频</span>" : image ? "<span>图片</span>" : ""}</div>
      <p>${escape(node.description || node.desc_zh || "暂无描述")}</p>
      ${
        showJev
          ? `<section class="app-jev-rating is-loading" data-jev-rating data-node-id="${escape(node.id || node._id || "")}" aria-live="polite">
        <div class="app-jev-rating-head"><span><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> JEV 知识评分</span><small data-jev-status>正在评分…</small></div>
        <div class="app-jev-stars" data-jev-stars aria-label="JEV 正在评分">${Array.from({ length: 5 }, (_, index) => `<i class="fa-solid fa-star" style="--star-index:${index}" aria-hidden="true"></i>`).join("")}</div>
        <button type="button" class="app-jev-retry" data-jev-retry hidden>重新评分</button>
      </section>`
          : ""
      }
      <a href="${escape(nodeUrl(node))}" class="app-inspiration-link"><span>查看知识详情</span><i class="fa-solid fa-arrow-right" aria-hidden="true"></i></a>
    </article>`;
  }
  function revealJevScore(rating, result) {
    if (!rating) return;
    const score = Math.max(1, Math.min(5, Number(result.score) || 1));
    const stars = Array.from(rating.querySelectorAll("[data-jev-stars] i"));
    const starBox = rating.querySelector("[data-jev-stars]");
    const confidence = Number(result.confidence);
    rating.classList.remove("is-loading", "is-error");
    rating.querySelector("[data-jev-retry]").hidden = true;
    rating.querySelector("[data-jev-status]").textContent = Number.isFinite(
      confidence,
    )
      ? `${score}/5 · 置信度 ${Math.round(confidence * 100)}%`
      : `${score}/5 · JEV`;
    starBox.setAttribute("aria-label", `JEV 知识评分 ${score} 星，共 5 星`);
    stars.forEach((star) => star.classList.remove("is-filled", "is-revealed"));
    requestAnimationFrame(() =>
      stars.forEach((star, index) =>
        window.setTimeout(() => {
          star.classList.toggle("is-filled", index < score);
          star.classList.add("is-revealed");
        }, index * 110),
      ),
    );
    revealJevProfile(result.profiles || [], result);
  }
  function profileLoading() {
    return Array.from(
      { length: 4 },
      (_, index) =>
        `<article class="app-profile-node is-loading" style="--profile-index:${index}"><div class="app-profile-card-head"><span>ANALYSIS 0${index + 1}</span><i></i></div><strong>读取分析角度</strong><p>正在关联知识属性与证据信息…</p><div class="app-profile-skeleton"></div></article>`,
    ).join("");
  }
  function readableProfileValue(value) {
    if (value == null) return "";
    if (Array.isArray(value))
      return value.map(readableProfileValue).filter(Boolean).join("；");
    if (typeof value !== "object") return String(value);
    if (value.datavalue?.value !== undefined)
      return readableProfileValue(value.datavalue.value);
    const id = String(
      value.id || value["entity-id"] || value.entity_id || value.target || "",
    ).replace(/^entity\//, "");
    const label = String(
      value.label_zh ||
        value.entity_label_zh ||
        value.label ||
        value.name ||
        "",
    ).trim();
    if (id) return label ? `${label}（${id}）` : id;
    if (typeof value.text === "string")
      return `${value.text}${value.language ? `（${value.language}）` : ""}`;
    if (value.time)
      return String(value.time)
        .replace(/^\+/, "")
        .replace(/T00:00:00Z$/, "");
    if (value.amount != null)
      return `${value.amount}${value.unit && value.unit !== "1" ? ` ${value.unit}` : ""}`;
    if (value.latitude != null && value.longitude != null)
      return `${value.latitude}, ${value.longitude}`;
    const ignored = new Set([
      "precision",
      "calendar",
      "calendarmodel",
      "globe",
      "entity-type",
      "numeric-id",
    ]);
    return Object.entries(value)
      .filter(
        ([key, nested]) =>
          !ignored.has(key.toLowerCase()) && nested != null && nested !== "",
      )
      .map(([key, nested]) => `${key}：${readableProfileValue(nested)}`)
      .join("；");
  }
  function formatProfileEvidence(value) {
    const text = String(value || "").trim();
    if (!text) return "未提供明确证据";
    const candidates = [
      0,
      text.indexOf("：") + 1,
      text.indexOf(":") + 1,
    ].filter(
      (index, position, values) =>
        index >= 0 && values.indexOf(index) === position,
    );
    for (const start of candidates) {
      const source = text.slice(start).trim();
      if (!source || !["{", "["].includes(source[0])) continue;
      try {
        const readable = readableProfileValue(JSON.parse(source));
        if (readable) return `${text.slice(0, start)}${readable}`;
      } catch {}
    }
    if (/(?:^|：|:)\s*[{[]/.test(text))
      return text
        .replace(
          /\\?"(?:entity-type|numeric-id|precision|calendarmodel|globe)\\?"\s*:\s*[^,}\]]+,?/gi,
          "",
        )
        .replace(/[{}\[\]"]/g, "")
        .replace(/\s*,\s*/g, "；")
        .replace(/\s*:\s*/g, "：");
    return text;
  }
  function revealJevProfile(profiles, meta = {}) {
    const layer = portraitModal()?.querySelector("[data-jev-profile-layer]");
    if (!layer) return;
    layer.classList.remove("has-selection");
    layer.hidden = false;
    const profileHeader = `<div class="app-profile-actions"><button type="button" data-jev-profile-refresh title="重新调用 JEV 更新画像" aria-label="刷新目标画像"><i class="fa-solid fa-rotate" aria-hidden="true"></i><span>刷新分析</span></button></div>`;
    if (!profiles.length) {
      layer.innerHTML = `${profileHeader}<div class="app-profile-empty">请先在知识所属分类中配置分析角度</div>`;
      layer.classList.add("is-visible");
      return;
    }
    const tone = (value) =>
      value === "积极支持"
        ? "positive"
        : value === "务实合作"
          ? "cooperative"
          : value === "限制竞争"
            ? "restrictive"
            : value === "信息不足"
              ? "unknown"
              : "neutral";
    layer.innerHTML = `${profileHeader}${profiles
      .map((profile, index) => {
        const evidenceList = Array.isArray(profile.evidence)
          ? profile.evidence.map(formatProfileEvidence)
          : [];
        const evidence = evidenceList[0] || "未命中明确属性证据";
        const keywordEvidence = Array.isArray(profile.keywordEvidence)
          ? profile.keywordEvidence
          : [];
        const orderedKeywords = [...keywordEvidence].sort(
          (left, right) =>
            Number(Boolean(right.matched)) - Number(Boolean(left.matched)),
        );
        const relatedEvidence = Array.isArray(profile.relatedEvidence)
          ? profile.relatedEvidence.map((item) => ({
              ...item,
              evidence: formatProfileEvidence(item?.evidence),
            }))
          : [];
        const hitCount = keywordEvidence.filter((item) => item.matched).length;
        const hitRate = keywordEvidence.length
          ? Math.round((hitCount / keywordEvidence.length) * 100)
          : 0;
        const confidence = Number.isFinite(Number(profile.confidence))
          ? Math.round(
              Math.max(0, Math.min(1, Number(profile.confidence))) * 100,
            )
          : 0;
        const evidenceCount = evidenceList.length + relatedEvidence.length;
        const evidenceStrength = Math.min(
          5,
          Math.max(1, hitCount + relatedEvidence.length),
        );
        return `<article class="app-profile-node is-${tone(profile.classification)}" style="--profile-index:${index};--confidence:${confidence};--hit-rate:${hitRate};--evidence-strength:${evidenceStrength}" title="${escape(evidenceList.join("\n") || evidence)}" role="button" tabindex="0" aria-pressed="false" aria-label="放大查看${escape(profile.angle)}分析">
        <div class="app-profile-card-head"><span>${escape(profile.category || "分类分析")} · 0${index + 1}</span><i></i></div>
        <div class="app-profile-angle"><strong>${escape(profile.angle)}</strong></div>
        <p>${escape(profile.content || "")}</p>
        <div class="app-profile-verdict"><span>分析结论</span><strong>${escape(profile.classification)}</strong><small>${confidence ? `置信度 ${confidence}%` : "证据待补充"}</small></div>
        <div class="app-profile-viz">
          <div class="app-profile-confidence" aria-label="置信度 ${confidence}%"><span>${confidence}</span><small>%</small></div>
          <div class="app-profile-metrics"><label><span>关键词命中</span><strong>${hitCount}/${keywordEvidence.length}</strong></label><div class="app-profile-meter"><i></i></div><label><span>证据强度</span><strong>${evidenceCount}</strong></label><div class="app-profile-signal">${Array.from({ length: 5 }, (_, level) => `<i class="${level < evidenceStrength ? "is-on" : ""}" style="--signal-index:${level}"></i>`).join("")}</div></div>
        </div>
        <div class="app-profile-keywords">${orderedKeywords.map((item) => `<mark class="${item.matched ? "is-hit" : ""}">${escape(item.keyword)}</mark>`).join("")}</div>
        <div class="app-profile-evidence"><span><i class="fa-solid fa-link" aria-hidden="true"></i> 核心证据 <small>${evidenceList.length || 1} 条</small></span>${(evidenceList.length ? evidenceList : [evidence]).map((item, evidenceIndex) => `<p title="${escape(item)}"><b>${String(evidenceIndex + 1).padStart(2, "0")}</b><span>${escape(item)}</span></p>`).join("")}</div>
        ${relatedEvidence.length ? `<div class="app-profile-related"><div><i class="fa-solid fa-share-nodes" aria-hidden="true"></i> 关联知识 <small>${relatedEvidence.length} 条</small></div>${relatedEvidence.map((item) => `<span title="${escape(item.evidence)}"><i class="fa-solid fa-arrow-turn-up" aria-hidden="true"></i><strong>${escape(item.sourceName)}</strong><b>${escape(item.relation)}</b><em>${item.evidence ? escape(item.evidence) : ""}</em></span>`).join("")}</div>` : ""}
      </article>`;
      })
      .join("")}`;
    layer.classList.add("is-visible");
  }
  function toggleProfileCard(card) {
    const layer = card?.closest("[data-jev-profile-layer]");
    if (!layer || card.classList.contains("is-loading")) return;
    const selected = card.classList.contains("is-selected");
    const modal = layer.closest("[data-home-inspiration-modal]");
    const core = modal?.querySelector(".app-inspiration-modal-core");
    const cardStart = card.getBoundingClientRect();
    const coreStart = core?.getBoundingClientRect();
    const layerRect = layer.getBoundingClientRect();
    layer.querySelectorAll(".app-profile-node.is-selected").forEach((item) => {
      if (item !== card) {
        item.classList.remove("is-selected");
        item.setAttribute("aria-pressed", "false");
      }
    });
    if (!selected && core && coreStart) {
      card.style.setProperty(
        "--profile-focus-left",
        `${coreStart.left - layerRect.left}px`,
      );
      card.style.setProperty(
        "--profile-focus-top",
        `${coreStart.top - layerRect.top}px`,
      );
      card.style.setProperty("--profile-focus-width", `${coreStart.width}px`);
      card.style.setProperty("--profile-focus-height", `${coreStart.height}px`);
      core.style.setProperty(
        "--profile-swap-x",
        `${cardStart.left + cardStart.width / 2 - (coreStart.left + coreStart.width / 2)}px`,
      );
      core.style.setProperty(
        "--profile-swap-y",
        `${cardStart.top + cardStart.height / 2 - (coreStart.top + coreStart.height / 2)}px`,
      );
      core.style.setProperty(
        "--profile-swap-scale",
        String(Math.min(0.72, cardStart.width / coreStart.width)),
      );
    }
    layer.classList.toggle("has-selection", !selected);
    if (!selected) {
      card.classList.add("is-selected");
      card.setAttribute("aria-pressed", "true");
      if (core) {
        core.classList.add("is-profile-swapped");
        core.setAttribute("role", "button");
        core.setAttribute("tabindex", "0");
        core.setAttribute("aria-label", "恢复灵感卡与分析卡位置");
      }
      card.focus({ preventScroll: true });
    } else {
      card.classList.remove("is-selected");
      card.setAttribute("aria-pressed", "false");
      if (core) {
        core.classList.remove("is-profile-swapped");
        core.removeAttribute("role");
        core.removeAttribute("tabindex");
        core.removeAttribute("aria-label");
      }
    }
    if (typeof card.animate === "function") {
      const cardEnd = card.getBoundingClientRect();
      card.animate(
        [
          {
            transform: `translate(${cardStart.left - cardEnd.left}px, ${cardStart.top - cardEnd.top}px) scale(${cardStart.width / Math.max(cardEnd.width, 1)}, ${cardStart.height / Math.max(cardEnd.height, 1)})`,
            opacity: selected ? 1 : 0.72,
          },
          { transform: "none", opacity: 1 },
        ],
        { duration: 480, easing: "cubic-bezier(.16,1,.3,1)" },
      );
      if (core && coreStart) {
        const coreEnd = core.getBoundingClientRect();
        core.animate(
          [
            {
              transform: `translate(${coreStart.left - coreEnd.left}px, ${coreStart.top - coreEnd.top}px) scale(${coreStart.width / Math.max(coreEnd.width, 1)}, ${coreStart.height / Math.max(coreEnd.height, 1)})`,
              opacity: 1,
            },
            {
              transform: getComputedStyle(core).transform,
              opacity: selected ? 1 : 0.86,
            },
          ],
          { duration: 480, easing: "cubic-bezier(.16,1,.3,1)" },
        );
      }
    }
  }
  function clearProfileCardSelection(modal, animate = false) {
    const layer = modal?.querySelector("[data-jev-profile-layer]");
    if (!layer) return;
    const selected = layer.querySelector(".app-profile-node.is-selected");
    if (selected && animate) {
      toggleProfileCard(selected);
      return;
    }
    layer.classList.remove("has-selection");
    layer.querySelectorAll(".app-profile-node.is-selected").forEach((item) => {
      item.classList.remove("is-selected");
      item.setAttribute("aria-pressed", "false");
    });
    const core = modal?.querySelector(".app-inspiration-modal-core");
    core?.classList.remove("is-profile-swapped");
    core?.removeAttribute("role");
    core?.removeAttribute("tabindex");
    core?.removeAttribute("aria-label");
  }
  function groupIncomingEntities(relations, targetId) {
    const groups = new Map();
    const normalize = (id) => String(id || "").replace(/^entity\//, "");
    for (const relation of relations || []) {
      const source = relation.source,
        id = normalize(source?.id || source?._id);
      if (!id || id === normalize(targetId)) continue;
      if (!groups.has(id)) groups.set(id, { source, relations: new Map() });
      const key = String(
        relation.propertyId || relation.propertyName || "关联",
      );
      groups
        .get(id)
        .relations.set(
          key,
          relation.propertyName || relation.propertyId || "关联",
        );
    }
    return [...groups.values()].map((group) => ({
      source: group.source,
      relations: [...group.relations.values()],
    }));
  }
  async function showIncomingPortrait(node, layer, version) {
    if (!layer) return;
    layer.hidden = false;
    layer.classList.remove("has-selection");
    layer.classList.add("is-visible");
    layer.innerHTML =
      '<div class="app-profile-empty" role="status">正在读取指向该知识的关联实体…</div>';
    try {
      const data = await api("/api/kb/node", { id: node.id || node._id });
      if (version !== inspirationScoreVersion || !layer.isConnected) return;
      const groups = groupIncomingEntities(
        data.incomingRelations,
        node.id || node._id,
      );
      if (!groups.length) {
        layer.innerHTML =
          '<div class="app-profile-empty" role="status">暂无指向该知识的关联实体</div>';
        return;
      }
      const corners = Array.from({ length: 4 }, () => []);
      groups.forEach((group, index) => corners[index % 4].push(group));
      layer.innerHTML = corners
        .map(
          (items, index) =>
            `<article class="app-profile-node app-incoming-portrait" style="--profile-index:${index}" aria-label="关联实体分组 ${index + 1}"><div class="app-profile-card-head"><span>指向当前知识</span><span>${items.length} 个实体</span></div><div class="app-incoming-entities">${items.map(({ source, relations }) => `<section class="app-incoming-entity"><a href="${escape(nodeUrl(source))}">${escape(source.name || source.label || source.id || source._id)}</a><p>${escape(source.description || source.desc_zh || "暂无描述")}</p><div>${relations.map((relation) => `<span>${escape(relation)} → ${escape(node.name || node.label || node.id)}</span>`).join("")}</div></section>`).join("") || '<p class="muted">暂无更多关联实体</p>'}</div></article>`,
        )
        .join("");
    } catch (error) {
      if (version !== inspirationScoreVersion || !layer.isConnected) return;
      layer.innerHTML = `<div class="app-profile-empty" role="status">${escape(error.message || "关联实体加载失败")}<button type="button" class="btn" data-jev-retry>重试</button></div>`;
    }
  }
  async function scoreInspiration(node, force = false) {
    const version = ++inspirationScoreVersion;
    if (!node) return;
    const modal = portraitModal();
    const rating = modal?.querySelector(
      `[data-jev-rating][data-node-id="${CSS.escape(String(node.id || node._id || ""))}"]`,
    );
    const profileLayer = modal?.querySelector("[data-jev-profile-layer]");
    if (!rating) {
      return showIncomingPortrait(node, profileLayer, version);
    }
    rating.hidden = false;
    const database =
      window.getCurrentDbParam() || "default";
    const cacheKey = `${database}:${node.id || node._id}`;
    if (!force && inspirationScoreCache.has(cacheKey))
      return revealJevScore(rating, inspirationScoreCache.get(cacheKey));
    if (force) inspirationScoreCache.delete(cacheKey);
    rating.classList.add("is-loading");
    rating.classList.remove("is-error");
    if (profileLayer) {
      profileLayer.hidden = false;
      profileLayer.classList.remove("is-visible");
      profileLayer.innerHTML = profileLoading();
    }
    rating.querySelector("[data-jev-status]").textContent = force
      ? "正在刷新分析…"
      : "正在评分…";
    rating.querySelector("[data-jev-retry]").hidden = true;
    try {
      const url = new URL("/api/jev/score", location.origin);
      if (database) url.searchParams.set("db", database);
      const response = await fetch(url, {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: node.id || node._id, force }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const failure = new Error(
          result.error || `评分失败（${response.status}）`,
        );
        failure.code = result.code || "";
        throw failure;
      }
      if (version !== inspirationScoreVersion || !rating.isConnected) return;
      inspirationScoreCache.set(cacheKey, result);
      revealJevScore(rating, result);
    } catch (error) {
      if (version !== inspirationScoreVersion || !rating.isConnected) return;
      if (
        error?.code === "JEV_NOT_CONFIGURED" ||
        error?.code === "JEV_LOGIN_REQUIRED"
      ) {
        rating.hidden = true;
        return showIncomingPortrait(node, profileLayer, version);
      }
      rating.classList.remove("is-loading");
      rating.classList.add("is-error");
      rating.querySelector("[data-jev-status]").textContent =
        error.message || "评分暂不可用";
      rating.querySelector("[data-jev-retry]").hidden = false;
      if (profileLayer) {
        profileLayer.innerHTML = `<div class="app-profile-empty">${escape(error.message || "画像分析暂不可用")}</div>`;
        profileLayer.classList.add("is-visible");
      }
    }
  }
  function openPortraitViewer(node) {
    const root = document.createElement("div");
    root.dataset.portraitContent = "";
    root.dataset.homeInspirationModal = "";
    root.className = "home-viewer-portrait";
    root.innerHTML =
      '<div class="app-inspiration-profile-layer" data-jev-profile-layer></div><div data-portrait-rating hidden></div>';
    let current = node;
    root.addEventListener("click", (event) => {
      if (event.target.closest("[data-jev-profile-refresh],[data-jev-retry]")) {
        void scoreInspiration(current, true);
        return;
      }
      if (event.target.closest("a")) return;
      const card = event.target.closest(
        ".app-profile-node:not(.is-loading):not(.app-incoming-portrait)",
      );
      if (card) {
        const expanded = card.classList.toggle("is-portrait-expanded");
        card.setAttribute("aria-pressed", String(expanded));
      }
    });
    root.addEventListener("keydown", (event) => {
      const card = event.target.closest('.app-profile-node[role="button"]');
      if (card && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        card.click();
      }
    });
    window.homeKnowledgeMediaViewer.open(node.id || node._id, {
      nodes: homeVisibleNodes,
      category: "知识画像",
      portrait: {
        element: root,
        onNodeChange(loaded) {
          activePortraitRoot = root;
          current = loaded;
          homeInspirationIndex = homeVisibleNodes.findIndex(
            (item) => (item.id || item._id) === (loaded.id || loaded._id),
          );
          const template = document.createElement("template");
          template.innerHTML = inspirationCard(loaded);
          const rating = template.content.querySelector("[data-jev-rating]");
          root
            .querySelector("[data-portrait-rating]")
            .replaceChildren(...(rating ? [rating] : []));
          void scoreInspiration(loaded);
        },
        onClose() {
          inspirationScoreVersion++;
          if (activePortraitRoot === root) activePortraitRoot = null;
          root.remove();
        },
      },
    });
    activePortraitRoot = root;
  }
  function pickHomeInspiration(avoidCurrent = false) {
    const count = homeVisibleNodes.length;
    if (!count) {
      homeInspirationIndex = 0;
      return null;
    }
    const current = homeInspirationIndex;
    if (avoidCurrent && count > 1 && current >= 0 && current < count) {
      const next = Math.floor(Math.random() * (count - 1));
      homeInspirationIndex = next >= current ? next + 1 : next;
    } else homeInspirationIndex = Math.floor(Math.random() * count);
    return homeVisibleNodes[homeInspirationIndex];
  }
  function inspirationDrawContent(node) {
    const drawStep = ((homeDrawCount - 1) % 10) + 1;
    return `<div class="app-inspiration-progress"><div><span>第 <strong>${drawStep}</strong> 抽</span><small>${drawStep}/10</small></div><div class="app-inspiration-progress-track">${Array.from({ length: 10 }, (_, index) => `<i class="${index < drawStep ? "is-active" : ""}"></i>`).join("")}</div></div>${inspirationCard(node)}<button type="button" class="btn app-inspiration-draw" data-home-inspire ${homeVisibleNodes.length ? "" : "disabled"}><i class="fa-solid fa-rotate" aria-hidden="true"></i> ${homeDrawCount > 1 ? "再抽一张" : "抽取画像"}</button>`;
  }
  let feedObserver;
  function observeUnifiedFeed() {
    feedObserver?.disconnect();
    const sentinel = byId("appHomeContent")?.querySelector("[data-unified-feed-sentinel]");
    if (!sentinel || homeBusy || homeError || homeFeedExhausted || homePage * homeRequestSize() >= homeTotal) return;
    feedObserver = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { feedObserver.disconnect(); loadMoreHome(); }
    }, { root: null, rootMargin: "300px" });
    feedObserver.observe(sentinel);
  }
  function homeInfiniteStatus() {
    if (homeBusy)
      return '<span role="status"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> 正在加载知识…</span>';
    if (homeError)
      return `<span role="alert">${escape(homeError)}</span><button class="btn" data-home-infinite-retry>重新加载</button>`;
    if (homeFeedExhausted || homePage * homeRequestSize() >= homeTotal)
      return `<span role="status">${homeNodes.length ? "已经看完全部知识" : "暂无可推荐的知识"}</span>`;
    return '<button class="btn" data-home-load-more>加载更多</button>';
  }
  function updateHomeInfiniteStatus() {
    const status = byId("appHomeContent")?.querySelector(
      "[data-home-infinite-status]",
    );
    if (status) status.innerHTML = homeInfiniteStatus();
    const count = byId("appHomeContent")?.querySelector(".app-list-count");
    if (count)
      count.textContent = `共 ${homeTotal} 条 · 已加载 ${homeNodes.length} 条`;
    window.homeWaterfall?.update();
    if (homeFeed !== "for-you") observeUnifiedFeed();
  }
  function loadMoreHome() {
    if (
      window.kbViewMode !== "app_home" ||
      homeBusy ||
      homeError ||
      homeFeedExhausted ||
      homePage * homeRequestSize() >= homeTotal
    )
      return;
    void loadHomePage(homePage + 1, homeSelectedCategory, true);
  }
  function homePagination() {
    if (homeFeed === "popular")
      return homeBusy
        ? '<p class="home-popular-status" role="status">正在加载热门知识…</p>'
        : homeError
          ? `<p class="home-popular-status" role="alert">${escape(homeError)} <button class="btn" data-home-page-retry>重试</button></p>`
          : "";
    if (homeFeed === "for-you")
      return `<div class="for-you-feed-tail"><div data-home-infinite-status>${homeInfiniteStatus()}</div><div data-home-feed-sentinel aria-hidden="true"></div></div>`;
    const pages = Math.max(1, Math.ceil(homeTotal / homePageSize));
    return (
      '<nav class="app-home-pagination" aria-label="知识列表分页">' +
      '<span role="status">共 ' +
      homeTotal +
      " 条 · 第 " +
      homePage +
      " / " +
      pages +
      " 页</span>" +
      '<div><button class="btn" data-home-page="1" ' +
      (homeBusy || homePage <= 1 ? "disabled" : "") +
      ">首页</button>" +
      '<button class="btn" data-home-page="' +
      (homePage - 1) +
      '" ' +
      (homeBusy || homePage <= 1 ? "disabled" : "") +
      ">上一页</button>" +
      '<button class="btn" data-home-page="' +
      (homePage + 1) +
      '" ' +
      (homeBusy || homePage >= pages ? "disabled" : "") +
      ">下一页</button>" +
      '<button class="btn" data-home-page="' +
      pages +
      '" ' +
      (homeBusy || homePage >= pages ? "disabled" : "") +
      ">末页</button></div></nav>" +
      (homeBusy
        ? '<p role="status">正在加载知识…</p>'
        : homeError
          ? '<p role="alert">' +
            escape(homeError) +
            ' <button class="btn" data-home-page-retry>重试</button></p>'
          : "")
    );
  }
  async function loadHomePage(
    nextPage = 1,
    category = homeSelectedCategory,
    append = false,
  ) {
    if (!append && nextPage === 1 && homeFeed === "for-you")
      homeRecommendationSeed = newRecommendationSeed();
    if (
      append &&
      (homeBusy ||
        homeFeedExhausted ||
        category !== homeSelectedCategory ||
        nextPage !== homePage + 1)
    )
      return;
    const version = ++homeVersion;
    homeBusy = true;
    homeError = "";
    homeRetry = { page: nextPage, category, append };
    if (!append) {
      if (homeFeed === 'news') { newsMonths = []; newsSelectedMonth = ''; newsMonthVersion++; }
    }
    if (append) updateHomeInfiniteStatus();
    else {
      homeFeedExhausted = false;
      renderHome();
    }
    try {
      const data = await api(
        homeFeed === "for-you" && !homeQuery
          ? "/api/kb/recommendations"
          : "/api/kb/discover/search",
        {
          recommendation_seed: homeRecommendationSeed,
          order: homeFeedOrder(),
          limit: homeRequestSize(),
          offset: (nextPage - 1) * homeRequestSize(),
          class_id: category,
          q: homeQuery,
          hide_entity: "1",
          defined_class_only: "1",
        },
      );
      if (version !== homeVersion) return;
      const count = Math.max(0, Number(data.total) || 0);
      const lastPage = Math.max(1, Math.ceil(count / homeRequestSize()));
      if (append && nextPage > lastPage) {
        homeTotal = count;
        homeFeedExhausted = true;
        homeBusy = false;
        updateHomeInfiniteStatus();
        return;
      }
      if (nextPage > lastPage) return loadHomePage(lastPage, category);
      homePage = nextPage;
      homeTotal = count;
      homeSelectedCategory = category;
      if (append) {
        const seen = new Set(
          homeNodes.map((node) => String(node.id || node._id)),
        );
        const incoming = (data.nodes || []).filter((node) => {
          const id = String(node.id || node._id);
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        homeFeedExhausted = !incoming.length;
        homeNodes = homeVisibleNodes = [...homeNodes, ...incoming];
        homeBusy = false;
        if (homeFeed === "for-you") window.homeWaterfall?.append(incoming.map(homeWaterfallCard).join(""));
        else {
          const layout = byId("appHomeContent")?.querySelector(".unified-feed-layout");
          layout?.querySelector(".unified-feed-list").insertAdjacentHTML("beforeend", incoming.map(feedMediaCard).join(""));

        }
        updateHomeInfiniteStatus();
      } else {
        homeNodes = homeVisibleNodes = (data.nodes || []).slice(
          0,
          homeRequestSize(),
        );
        homeBusy = false;
        renderHome();

      }
    } catch (error) {
      if (version !== homeVersion) return;
      homeBusy = false;
      homeError = error.message || "加载失败";
      if (append) updateHomeInfiniteStatus();
      else renderHome();
    }
  }
  function renderHome(nodes = homeVisibleNodes) {
    disposeFeedRails?.();
    disposeFeedRails = null;
    feedObserver?.disconnect();
    window.homeTopNavigation?.setSelected(homeSelectedCategory);
    window.newsTimelineLayout?.destroy();
    window.homeWaterfall?.destroy();
    syncHomeNavigation();
    const content = byId("appHomeContent");
    if (!content) return;
    const scrollPanel =
      document.querySelector(".home-discovery-main") ||
      byId("applicationHomePanel");
    const scrollTop = scrollPanel?.scrollTop || 0;
    content.classList.remove("is-filtering");
    homeVisibleNodes = nodes;
    homeInspirationIndex = homeVisibleNodes.length
      ? homeInspirationIndex % homeVisibleNodes.length
      : 0;
    const inspiration = homeVisibleNodes[homeInspirationIndex] || null;
    const showJev = Boolean(
      inspiration?.hasJevAnalysis || window.authUser?.hasJevApiKey,
    );
    const activeCategory = homeCategories.find(
      (item) => item.id === homeSelectedCategory,
    );
    const feedTitle =
      homeFeed === "popular"
        ? "Popular · 热门知识"
        : homeFeed === "news"
          ? "News · 最新发布"
          : "For You · 为你推荐";
    if (homeFeed !== "for-you") {
    const feedTabs = `<nav class="unified-feed-tabs" aria-label="Feed">${[["news", "\u6700\u65b0"], ["popular", "\u6700\u70ed"]].map(([value, label]) => `<button type="button" data-home-feed="${value}" aria-current="${homeFeed === value ? 'page' : 'false'}">${label}</button>`).join('')}</nav>`;
    content.innerHTML = `<div class="unified-feed-layout"><aside class="feed-rail feed-reading"></aside><section class="unified-feed-main">${feedTabs}<div class="unified-feed-list">${nodes.map(feedMediaCard).join('') || '<p class="app-home-empty">\u6682\u65e0\u77e5\u8bc6</p>'}</div><footer class="unified-feed-tail"><div data-home-infinite-status>${homeInfiniteStatus()}</div><div data-unified-feed-sentinel aria-hidden="true"></div></footer></section><aside class="feed-rail feed-context"><h3>推荐关注<button type="button" data-next-people hidden>换一批</button></h3><div class="feed-people" aria-live="polite"></div><h3>推荐话题</h3><div class="feed-topics"></div></aside></div>`;
    setupFeedRails(content.querySelector(".unified-feed-layout"), nodes);
    if (scrollPanel) scrollPanel.scrollTop = scrollTop;
      observeUnifiedFeed();
      return;
    }
    content.innerHTML = `
      <dialog class="app-inspiration-modal" data-home-inspiration-modal aria-label="知识画像"><div class="app-inspiration-profile-layer" data-jev-profile-layer ${showJev ? "" : "hidden"}>${showJev ? profileLoading() : ""}</div><div class="app-inspiration-modal-core"><button type="button" class="app-inspiration-close" data-home-inspiration-close aria-label="关闭"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button><div class="app-inspiration-draw-shell">${inspirationDrawContent(inspiration)}</div></div></dialog>
      <div class="app-home-workspace app-home-workspace--horizontal">
      <section class="app-knowledge-panel${homeFeed === "for-you" ? " is-for-you-feed" : ""}">${homeFeed === "for-you" ? `<div class="recommendation-toolbar"><span>\u53d1\u73b0\u77e5\u8bc6 <small>${homeTotal ? homeTotal + ' \u6761' : ''}</small></span><div role="group" aria-label="\u77e5\u8bc6\u5c55\u793a\u65b9\u5f0f"><button type="button" data-recommendation-layout="masonry" aria-pressed="${recommendationLayout === 'masonry'}" title="\u56fe\u7247\u7011\u5e03\u6d41"><i class="fa-solid fa-table-cells" aria-hidden="true"></i><span>\u7011\u5e03\u6d41</span></button><button type="button" data-recommendation-layout="list" aria-pressed="${recommendationLayout === 'list'}" title="\u7d27\u51d1\u56fe\u6587\u5217\u8868"><i class="fa-solid fa-list" aria-hidden="true"></i><span>\u5217\u8868</span></button></div></div>` : `${applicationBanner()}<div class="app-home-section-heading compact app-knowledge-list-heading"><div><h2>${escape(activeCategory?.name || feedTitle)}</h2></div><div class="app-knowledge-list-actions"><span class="app-list-count">共 ${homeTotal} 条 · ${homeFeed === "for-you" ? "已加载" : "本页"} ${nodes.length} 条</span><button id="knowledgeRoamLaunch" type="button" class="btn" data-home-roam-open data-home-roam-class="${escape(homeSelectedCategory)}"><i class="fa-solid fa-route" aria-hidden="true"></i><span>知识漫游</span></button><button type="button" class="btn" data-home-inspiration-open><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i><span>知识画像</span></button></div></div>`}<div class="${homeFeed === "for-you" ? `for-you-masonry${recommendationLayout === "list" ? " is-compact-list" : ""}` : "app-home-knowledge-grid"}">${nodes.map(homeFeed === "for-you" ? homeWaterfallCard : homeKnowledgeCard).join("") || '<div class="app-home-empty"><i class="fa-solid fa-inbox" aria-hidden="true"></i><strong>该分类暂无知识</strong><span>选择其他分类，或创建一条新知识。</span></div>'}</div>${homePagination()}</section></div>`;
    window.filterHomeKnowledgePins?.(homeSelectedCategory,homeCategories);
    if (scrollPanel) scrollPanel.scrollTop = scrollTop;
    if (homeFeed === "for-you")
      window.homeWaterfall?.mount({
        container: content.querySelector(".for-you-masonry"),
        root: scrollPanel,
        sentinel: content.querySelector("[data-home-feed-sentinel]"),
        onMore: loadMoreHome,
      });
  }
  function flatten(items, depth = 0) {
    return (items || []).flatMap((item) => [
      { id: item.id, name: `${"　".repeat(depth)}${item.name || item.id}` },
      ...flatten(item.children, depth + 1),
    ]);
  }
  async function syncHomeMaintenanceAction() {
    const button = byId("appHomeMaintenance");
    if (button) button.hidden = true;
  }
  async function populateTypes(selected = "") {
    const version = ++typesVersion;
    const data = await api("/api/kb/ontology/tree");
    if (version !== typesVersion) return;
    selected = byId("appSearchType").value;
    byId("appSearchTypeHint").textContent = "包含所选本体及所有子本体";
    byId("appSearchType").innerHTML =
      '<option value="">全部本体</option>' +
      flatten(data.items)
        .map(
          (item) =>
            `<option value="${escape(item.id)}">${escape(item.name)}</option>`,
        )
        .join("");
    if (
      selected &&
      !Array.from(byId("appSearchType").options).some(
        (item) => item.value === selected,
      )
    ) {
      const option = new Option(selected, selected);
      byId("appSearchType").append(option);
    }
    byId("appSearchType").value = selected;
  }
  window.addEventListener("kb-application-updated", (event) => {
    const updated = event.detail;
    if (!homeApplication || updated?.slug !== homeApplication.slug) return;
    homeApplication = { ...homeApplication, ...updated };
    if (window.kbViewMode === "app_home") renderHome();
  });
  window.closeHomeDetailDrawer = closeHomeDetailDrawer;
  window.addEventListener("hashchange", closeHomeDetailDrawer);
  const homeInitialRequests = new Map();
  window.loadApplicationHome = async function () {
    await window.kbAuthReady;
    if(window.kbViewMode !== 'app_home')return;
    const scope=(window.getCurrentDbParam() || 'default') + ':' + readHomeFeed() + ':' + (window.authUser?.id || 'anonymous');
    if(homeInitialRequests.has(scope))return homeInitialRequests.get(scope);
    const request=loadHomeInitial().catch(error => {
      console.error('Recommendation page failed to render', error);
      if(window.kbViewMode !== 'app_home') return;
      homeBusy=false;
      homeError='知识加载失败，请重试';
      byId('appHomeContent').innerHTML=`<div class="app-home-empty" role="alert"><p>${escape(homeError)}</p><button type="button" class="btn" data-home-initial-retry>重新加载</button></div>`;
    });
    homeInitialRequests.set(scope,request);
    const finish=()=>{if(homeInitialRequests.get(scope)===request)homeInitialRequests.delete(scope);};
    request.then(finish,finish);
    return request;
  };
  async function loadHomeInitial() {
    const metadataVersion = ++homeMetadataVersion;
    homeQuery = "";
    if (byId("appHomeSearchQuery")) byId("appHomeSearchQuery").value = "";
    homeFeed = readHomeFeed();
    writeHomeFeedRoute();
    homeRecommendationSeed = newRecommendationSeed();
    window.homeWaterfall?.destroy();
    homeFeedExhausted = false;
    syncHomeNavigation();
    const version = ++homeVersion;
    byId("appHomeName").textContent =
      byId("headerProjectName")?.textContent.trim() || "应用首页";
    byId("appHomeContent").innerHTML = '<p class="muted">正在加载应用知识…</p>';
    window.homeTopNavigation?.render([], () => {}, { loading: true });
    homeHoverCategory = "";
    homeSelectedCategory = "";
    homePage = 1;
    homeTotal = 0;
    homeBusy = false;
    homeError = "";
    let renderedEarly = false;
    const results = await Promise.allSettled([
      api(
        homeFeed === "for-you" && !homeQuery
          ? "/api/kb/recommendations"
          : "/api/kb/discover/search",
        {
          recommendation_seed: homeRecommendationSeed,
          order: homeFeedOrder(),
          limit: homeRequestSize(),
          offset: 0,
          hide_entity: "1",
          defined_class_only: "1",
        },
      ).then(data => {
        if(version === homeVersion && homeFeed === 'for-you') {
          homeNodes=(data.nodes || []).slice(0,homeRequestSize());homeVisibleNodes=homeNodes;
          homeTotal=Number(data.total) || 0;homeError='';
          // Render knowledge immediately; category/application metadata can arrive later.
          renderHome(); renderedEarly = true;
        }
        return data;
      }),
      api("/api/kb/classes?counts=0"),
      api("/api/applications", { scope: "market" }),
    ]);
    if (metadataVersion !== homeMetadataVersion) return;
    if (version === homeVersion) {
      homeNodes =
        results[0].status === "fulfilled"
          ? (results[0].value.nodes || []).slice(0, homeRequestSize())
          : [];
      homeVisibleNodes = homeNodes;
      homeTotal =
        results[0].status === "fulfilled"
          ? Number(results[0].value.total) || 0
          : 0;
      homeError = results[0].status === "rejected" ? "知识加载失败" : "";
      homeRetry = { page: 1, category: "" };
    }
    homeCategories =
      results[1].status === "fulfilled" ? results[1].value || [] : [];
    window.homeTopNavigation?.render(homeCategories, category => {
      homeSelectedCategory = category;
      homeNodes = homeVisibleNodes = [];
      homePage = 1; homeTotal = 0; homeFeedExhausted = false;
      syncHomeNavigation();
      void loadHomePage(1, category);
    }, { error: results[1].status === 'rejected' });
    window.homeTopNavigation?.setSelected(homeSelectedCategory);
    const currentSlug =
      window.getCurrentDbParam() || "default";
    homeApplication =
      results[2].status === "fulfilled"
        ? (results[2].value.projects || []).find(
            (project) => project.slug === currentSlug,
          ) || null
        : null;
    syncHomeNavigation();
    homeInspirationIndex = Math.floor(
      Math.random() * Math.max(homeNodes.length, 1),
    );
    const total =
      results[0].status === "fulfilled"
        ? Number(results[0].value.total) || 0
        : 0;
    byId("appHomeCount").textContent =
      results[0].status === "fulfilled"
        ? `${total} 条知识 · ${homeCategories.length} 个分类`
        : "知识加载失败，请稍后重试";
    byId("appHomeCount").dataset.total = String(total);
    if (version === homeVersion) {
      if (!renderedEarly || homeFeed !== 'for-you') renderHome();
      void loadRemainingNews(version);
    }
    void syncHomeMaintenanceAction();
  }
  document.addEventListener(
    "click",
    (event) => {
      const button = event.target.closest("[data-knowledge-tag]");
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      const url = new URL(location.href);
      url.searchParams.set("explore_tag", button.dataset.knowledgeTag);
      url.searchParams.delete("explore_category");
      url.searchParams.delete("explore_page");
      window.history.replaceState(window.history.state, "", url);
      window.setViewMode("app_explore");
    },
    true,
  );
  byId("applicationHomePanel").addEventListener("click", (event) => {
    if(event.target.closest('[data-home-initial-retry]')) { void window.loadApplicationHome(); return; }
    const layoutButton = event.target.closest('[data-recommendation-layout]');
    if(layoutButton){
      recommendationLayout = layoutButton.dataset.recommendationLayout === 'list' ? 'list' : 'masonry';
      try { localStorage.setItem('kb:recommendation-layout',recommendationLayout); } catch {}
      renderHome(); return;
    }

    if (event.target.closest("[data-home-load-more]")) {
      loadMoreHome();
      return;
    }
    if (event.target.closest("[data-home-infinite-retry]")) {
      void loadHomePage(homeRetry.page, homeRetry.category, homeRetry.append);
      return;
    }
    const feed = event.target.closest("[data-home-feed]");
    if (feed) {
      if (
        homeFeed === feed.dataset.homeFeed &&
        window.kbViewMode === "app_home"
      ) {
        if (homeFeed === "for-you") void window.loadApplicationHome?.();
        return;
      }
      homeFeed = feed.dataset.homeFeed;
      homeQuery = "";
    if (byId("appHomeSearchQuery")) byId("appHomeSearchQuery").value = "";
      writeHomeFeedRoute();
      if (window.kbViewMode !== "app_home") {
        window.setViewMode("app_home");
        return;
      }
      homeSelectedCategory = "";
      homeNodes = homeVisibleNodes = [];
      homePage = 1;
      homeTotal = 0;
      syncHomeNavigation();
      void loadHomePage(1, "");
      return;
    }
    const workspaceLink = event.target.closest("[data-home-new-tab]");
    if (workspaceLink) {
      const url = new URL(location.href);
      url.searchParams.delete("view");
      url.searchParams.delete("node");
      url.hash = new URLSearchParams({
        view: workspaceLink.dataset.homeAction,
      });
      window.open(window.projectViewUrl(workspaceLink.dataset.homeAction, url).href, "_blank", "noopener,noreferrer");
      return;
    }
    const action =
      event.target.closest("[data-home-action]")?.dataset.homeAction;
    if (!action) return;
    if (action === "shorts" && window.kbViewMode === "shorts") {
      void window.refreshShortsPage?.();
      return;
    }
    if (action === "switch-app") {
      window.showAppLogoSwitcher?.();
      return;
    }
    if (action === "theme") {
      byId("btnTheme")?.click();
      return;
    }
    if (action === "login") {
      byId("btnAuth")?.click();
      return;
    }
    if (action === "logout") {
      void window.logout?.();
      return;
    }
    if (action === "account") {
      if (window.authUser) window.setViewMode?.("profile");
      else byId("btnAuth")?.click();
      return;
    }
    if (action === "create") {
      window.openQuickKnowledge?.();
      return;
    }
    window.setViewMode?.(action);
  });
  function writeSearchRoute() {
    if (window.kbViewMode !== "app_search") return;
    const url = new URL(location.href);
    Object.entries(fields).forEach(([key, id]) => {
      const value = byId(id).value.trim();
      if (value) url.searchParams.set(`search_${key}`, value);
      else url.searchParams.delete(`search_${key}`);
    });
    if (byId("appSearchImage").checked)
      url.searchParams.set("search_image", "1");
    else url.searchParams.delete("search_image");
    url.searchParams.set("search_page", page);
    history.replaceState(history.state, "", url);
  }
  async function search() {
    const version = ++searchVersion;
    const params = Object.fromEntries(
      Object.entries(fields).map(([key, id]) => [key, byId(id).value.trim()]),
    );
    params.limit = pageSize;
    params.offset = (page - 1) * pageSize;
    params.hide_entity = "1";
    if (byId("appSearchImage").checked) params.has_image = "1";
    if (
      params.updated_from &&
      params.updated_to &&
      params.updated_from > params.updated_to
    ) {
      byId("appSearchResults").innerHTML =
        '<p role="alert">开始日期不能晚于结束日期。</p>';
      byId("appSearchPaging").hidden = true;
      return;
    }
    writeSearchRoute();
    byId("appSearchResults").innerHTML =
      '<p class="muted" role="status">正在搜索…</p>';
    byId("appSearchPaging").hidden = true;
    try {
      const data = await api("/api/kb/discover/search", params);
      if (version !== searchVersion || window.kbViewMode !== "app_search")
        return;
      total = Number(data.total) || 0;
      const lastPage = Math.max(1, Math.ceil(total / pageSize));
      if (page > lastPage) {
        page = lastPage;
        return search();
      }
      const mode =
        {
          fuzzy: "模糊匹配",
          phrase: "完整短语匹配",
          all: "包含全部词语",
          any: "包含任意词语",
        }[params.match_mode] || "模糊匹配";
      byId("appSearchResults").innerHTML =
        `<p class="muted" role="status">${mode} · 找到 ${total} 条知识</p>${(data.nodes || []).map(card).join("") || '<p class="app-search-empty">没有找到匹配的知识，请尝试模糊匹配、缩短关键词或减少筛选条件。</p>'}`;
      byId("appSearchPaging").hidden = total === 0;
      byId("appSearchPageLabel").textContent = `第 ${page} / ${lastPage} 页`;
      byId("appSearchPrev").disabled = page <= 1;
      byId("appSearchNext").disabled = page >= lastPage;
    } catch (error) {
      if (version === searchVersion)
        byId("appSearchResults").innerHTML =
          `<p role="alert">${escape(error.message)}</p><button type="button" class="btn" data-search-retry>重试</button>`;
    }
  }
  let trendsVersion = 0;
  async function loadSearchTrends() {
    const host = byId("appSearchTrends");
    if (!host) return;
    const token = ++trendsVersion;
    const heading =
      '<div class="search-trends-heading"><div><h2>\u70ed\u641c</h2><p>\u5f53\u524d\u5e94\u7528 · \u6309\u4e92\u52a8\u70ed\u5ea6\u6392\u5e8f</p></div><button type="button" data-trends-refresh title="\u5237\u65b0\u70ed\u641c" aria-label="\u5237\u65b0\u70ed\u641c"><i class="fa-solid fa-rotate" aria-hidden="true"></i></button></div>';
    host.innerHTML =
      heading +
      '<p class="search-trends-state" role="status">\u6b63\u5728\u52a0\u8f7d\u2026</p>';
    try {
      const data = await api("/api/kb/discover/search", {
        order: "popular",
        limit: 10,
        hide_entity: "1",
      });
      if (token !== trendsVersion) return;
      const seen = new Set(),
        nodes = (data.nodes || [])
          .filter((node) => {
            const title = String(node.name || node.label || "").trim();
            if (!title || seen.has(title)) return false;
            seen.add(title);
            return true;
          })
          .slice(0, 10);
      host.innerHTML =
        heading +
        (nodes.length
          ? "<ol>" +
            nodes
              .map((node, index) => {
                const title = node.name || node.label,
                  stats = node.engagement || node._interaction;
                const count = stats
                  ? ["likes", "comments", "shares"].reduce(
                      (sum, key) => sum + Math.max(0, Number(stats[key]) || 0),
                      0,
                    )
                  : null;
                return `<li><button type="button" data-trend-query="${escape(title)}"><span class="search-trend-rank${index < 3 ? " is-top" : ""}">${index + 1}</span><span class="search-trend-copy"><small></small><strong>${escape(title)}</strong><span>${count === null ? "\u67e5\u770b\u76f8\u5173\u77e5\u8bc6" : count + " \u6b21\u4e92\u52a8"}</span></span><i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true"></i></button></li>`;
              })
              .join("") +
            "</ol>"
          : '<p class="search-trends-state">\u6682\u65e0\u70ed\u95e8\u77e5\u8bc6</p>');
    } catch (error) {
      if (token === trendsVersion)
        host.innerHTML =
          heading +
          `<p class="search-trends-state" role="alert">${escape(error.message)}</p><button class="btn" type="button" data-trends-refresh>\u91cd\u8bd5</button>`;
    }
  }
  byId("appSearchTrends")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-trends-refresh]")) {
      void loadSearchTrends();
      return;
    }
    const trend = event.target.closest("[data-trend-query]");
    if (!trend) return;
    byId("appSearchQuery").value = trend.dataset.trendQuery;
    page = 1;
    void search();
    byId("appSearchQuery").focus();
  });
  window.loadApplicationSearch = function () {
    void loadSearchTrends();
    const params = new URLSearchParams(location.search);
    Object.entries(fields).forEach(([key, id]) => {
      const value = params.get(`search_${key}`) || searchDefault(key);
      if (
        key === "type" &&
        value &&
        !Array.from(byId(id).options).some((item) => item.value === value)
      )
        byId(id).append(new Option(value, value));
      byId(id).value = value;
    });
    byId("appSearchImage").checked = params.get("search_image") === "1";
    byId("appSearchAdvanced").open =
      window.matchMedia("(min-width: 681px)").matches || [
        "type",
        "property_id",
        "property_value",
        "exclude_q",
        "updated_from",
        "updated_to",
      ].some((key) => params.has(`search_${key}`)) ||
      byId("appSearchImage").checked ||
      (params.has("search_match_mode") &&
        params.get("search_match_mode") !== "fuzzy") ||
      (params.has("search_search_scope") &&
        params.get("search_search_scope") !== "all");
    const requested = Number(params.get("search_page") || 1);
    page = Number.isSafeInteger(requested) && requested > 0 ? requested : 1;
    populateTypes(params.get("search_type") || "").catch(() => {
      byId("appSearchTypeHint").textContent =
        "本体选项加载失败，可继续搜索或重新进入页面重试。";
    });
    search();
  };
  byId("btnApplicationSearch").addEventListener("click", () =>
    window.setViewMode("app_search"),
  );
  byId("appHomeSearch").addEventListener("click", () =>
    window.setViewMode("app_search"),
  );
  byId("appHomeSearchForm")?.addEventListener("submit", (event) => {
    event.preventDefault();
    homeQuery = byId("appHomeSearchQuery")?.value.trim() || "";
    homeNodes = homeVisibleNodes = [];
    homePage = 1; homeTotal = 0; homeFeedExhausted = false;
    void loadHomePage(1, homeSelectedCategory);
  });
  byId("appHomeSearchQuery")?.addEventListener("input", (event) => {
    if (!event.target.value && homeQuery) {
      homeQuery = "";
      homeNodes = homeVisibleNodes = [];
      homePage = 1; homeTotal = 0; homeFeedExhausted = false;
      void loadHomePage(1, homeSelectedCategory);
    }
  });
  byId("appHomeBrowse").addEventListener("click", () =>
    window.setViewMode("app_explore"),
  );
  // Application management is reached through the workspace navigation only.
  byId("appHomeMaintenance").hidden = true;
  byId("appSearchForm").addEventListener("submit", (event) => {
    event.preventDefault();
    page = 1;
    search();
  });
  byId("appSearchOrder").addEventListener("change", () => {
    page = 1;
    search();
  });
  byId("appSearchReset").addEventListener("click", () => {
    const query = byId("appSearchQuery").value;
    Object.entries(fields).forEach(([key, id]) => {
      byId(id).value = searchDefault(key);
    });
    byId("appSearchQuery").value = query;
    byId("appSearchImage").checked = false;
    page = 1;
    search();
  });
  byId("appSearchPrev").addEventListener("click", () => {
    if (page > 1) {
      page--;
      search();
    }
  });
  byId("appSearchNext").addEventListener("click", () => {
    if (page * pageSize < total) {
      page++;
      search();
    }
  });
  function revealCategoryChildren(event) {
    if (event.target.closest(".home-category-navigation"))
      clearTimeout(homeHoverTimer);
    const chip = event.target.closest("[data-home-category]");
    if (!chip) return;
    clearTimeout(homeHoverTimer);
    const id = chip.dataset.homeCategory || "";
    if (id === homeHoverCategory) return;
    homeHoverCategory = id;
    const nav = chip.closest(".home-category-navigation");
    if (!nav) return;
    const template = document.createElement("template");
    template.innerHTML = homeCategoryNavigation();
    const next = template.content.querySelector(".home-category-submenu");
    const focusedId = event.type === "focusin" ? id : null;
    nav.querySelector(".home-category-submenu")?.replaceWith(next);
    if (focusedId !== null && !chip.isConnected) {
      Array.from(nav.querySelectorAll("[data-home-category]"))
        .find((item) => item.dataset.homeCategory === focusedId)
        ?.focus({ preventScroll: true });
    }
  }
  byId("appHomeContent").addEventListener("mouseover", revealCategoryChildren);
  byId("appHomeContent").addEventListener("focusin", revealCategoryChildren);
  byId("appHomeContent").addEventListener("mouseout", (event) => {
    const nav = event.target.closest(".home-category-navigation");
    if (!nav || nav.contains(event.relatedTarget)) return;
    homeHoverTimer = setTimeout(() => {
      homeHoverCategory = "";
      const submenu = byId("appHomeContent").querySelector(
        ".home-category-submenu",
      );
      if (submenu) submenu.hidden = true;
    }, 180);
  });
  byId("appHomeContent").addEventListener("click", (event) => {
    const monthLink = event.target.closest("[data-news-month]");
    if (monthLink) {
      event.preventDefault();
      void loadNewsMonth(monthLink.dataset.newsMonth);
      return;
      document
        .getElementById(`news-month-${monthLink.dataset.newsMonth}`)
        ?.scrollIntoView({
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "instant"
            : "smooth",
          block: "start",
        });
      monthLink
        .closest("nav")
        .querySelectorAll("a")
        .forEach((link) => {
          if (link === monthLink) link.setAttribute("aria-current", "date");
          else link.removeAttribute("aria-current");
        });
      return;
    }
    const paging = event.target.closest("[data-home-page]");
    if (paging) {
      if (!homeBusy && !paging.disabled)
        void loadHomePage(Number(paging.dataset.homePage));
      return;
    }
    if (event.target.closest("[data-home-page-retry]")) {
      void loadHomePage(homeRetry.page, homeRetry.category);
      return;
    }
    const modal = byId("appHomeContent").querySelector(
      "[data-home-inspiration-modal]",
    );
    const tagButton = event.target.closest("[data-home-tag]");
    if (tagButton) {
      const url = new URL(location.href);
      url.searchParams.set("explore_tag", tagButton.dataset.homeTag);
      url.searchParams.delete("explore_category");
      url.searchParams.delete("explore_page");
      window.history.replaceState(window.history.state, "", url);
      window.setViewMode("app_explore");
      return;
    }
    const homeNodeButton = event.target.closest("[data-home-node-id]");
    if (homeNodeButton) {
      const node =
        homeNodes.find(
          (item) => (item.id || item._id) === homeNodeButton.dataset.homeNodeId,
        ) ||
        homeVisibleNodes.find(
          (item) => (item.id || item._id) === homeNodeButton.dataset.homeNodeId,
        );
      if (node) {
        openHomeNodeDetail(node);
      }
      return;
    }
    if (event.target.closest("[data-home-inspiration-open]")) {
      const node = pickHomeInspiration();
      homeDrawCount = 1;
      if (node && window.homeKnowledgeMediaViewer) {
        openPortraitViewer(node);
        return;
      }
      clearProfileCardSelection(modal);
      const shell = modal?.querySelector(".app-inspiration-draw-shell");
      if (shell) shell.innerHTML = inspirationDrawContent(node);
      modal?.showModal();
      void scoreInspiration(node);
      return;
    }
    if (event.target.closest("[data-home-inspiration-close]")) {
      clearProfileCardSelection(modal);
      modal?.close();
      return;
    }
    if (event.target.closest("[data-jev-profile-refresh]")) {
      void scoreInspiration(homeVisibleNodes[homeInspirationIndex], true);
      return;
    }
    if (event.target.closest("[data-jev-retry]")) {
      void scoreInspiration(homeVisibleNodes[homeInspirationIndex], true);
      return;
    }
    const profileCard = event.target.closest(
      ".app-profile-node:not(.is-loading):not(.app-incoming-portrait)",
    );
    if (profileCard) {
      toggleProfileCard(profileCard);
      return;
    }
    if (
      event.target.closest(".app-inspiration-modal-core.is-profile-swapped")
    ) {
      clearProfileCardSelection(modal, true);
      return;
    }
    if (
      modal?.querySelector("[data-jev-profile-layer].has-selection") &&
      event.target.closest("[data-home-inspiration-modal]")
    ) {
      clearProfileCardSelection(modal, true);
      return;
    }
    const inspire = event.target.closest("[data-home-inspire]");
    if (inspire && homeVisibleNodes.length) {
      pickHomeInspiration(true);
      homeDrawCount += 1;
      const shell = modal?.querySelector(".app-inspiration-draw-shell");
      if (shell)
        shell.innerHTML = inspirationDrawContent(
          homeVisibleNodes[homeInspirationIndex],
        );
      void scoreInspiration(homeVisibleNodes[homeInspirationIndex]);
      return;
    }
    const category = event.target.closest("[data-home-category]");
    if (category) {
      event.preventDefault();
      clearTimeout(homeHoverTimer);
      homeHoverCategory = "";
      const next = category.dataset.homeCategory || '';
      void loadHomePage(1, next === homeSelectedCategory ? '' : next);
      return;
    }
  });
  byId("appHomeContent").addEventListener("keydown", (event) => {
    const modal = byId("appHomeContent").querySelector(
      "[data-home-inspiration-modal]",
    );
    const card = event.target.closest?.(
      ".app-profile-node:not(.is-loading):not(.app-incoming-portrait)",
    );
    if (card && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      toggleProfileCard(card);
      return;
    }
    if (
      event.target.closest?.(
        ".app-inspiration-modal-core.is-profile-swapped",
      ) &&
      (event.key === "Enter" || event.key === " ")
    ) {
      event.preventDefault();
      clearProfileCardSelection(modal, true);
      return;
    }
    if (
      event.key === "Escape" &&
      modal?.querySelector("[data-jev-profile-layer].has-selection")
    ) {
      event.preventDefault();
      event.stopPropagation();
      clearProfileCardSelection(modal, true);
    }
  });
  byId("appSearchResults").addEventListener("click", (event) => {
    if (event.target.closest("[data-search-retry]")) search();
  });
  const refresh = () => {
    searchVersion++;
    if (window.kbViewMode === "app_home") window.loadApplicationHome();
    if (window.kbViewMode === "app_search") window.loadApplicationSearch();
  };
  const headerLogo = byId("headerProjectAvatar");
  if (headerLogo)
    new MutationObserver(syncHomeNavigation).observe(headerLogo, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["src", "style"],
    });
  window.syncHomeNavigation = syncHomeNavigation;
  syncHomeNavigation();
  window.addEventListener("kb-auth-change", refresh);
  window.addEventListener("kb-auth-change", syncHomeNavigation);
  syncHomeAuthActions();
  window.addEventListener("kb:knowledge-created", () => {
    if (window.kbViewMode === "app_home") window.loadApplicationHome();
    if (window.kbViewMode === "app_explore") window.loadKnowledgeExplore?.();
  });
  window.addEventListener("popstate", () => {
    if (window.kbViewMode === "app_search") window.loadApplicationSearch();
  });
  new MutationObserver(() => {
    byId("appHomeName").textContent =
      byId("headerProjectName").textContent.trim() || "应用首页";
    syncHomeNavigation();
  }).observe(byId("headerProjectName"), {
    childList: true,
    subtree: true,
    characterData: true,
  });
  refresh();
})();
