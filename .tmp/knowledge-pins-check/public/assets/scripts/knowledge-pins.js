// @bun
// public/assets/scripts/knowledge-pins.js
(function() {
  let items = [], database = "", sequence = 0;
  function render() {
    document.querySelectorAll(".knowledge-pinned-strip").forEach((node) => node.remove());
    const feed = document.querySelector("#applicationHomePanel .is-for-you-feed");
    if (!feed || !items.length || database !== (window.getCurrentDbParam?.() || "default"))
      return;
    const section = document.createElement("section");
    section.className = "knowledge-pinned-strip";
    section.setAttribute("aria-label", "\u7F6E\u9876\u77E5\u8BC6");
    const row = document.createElement("div");
    row.className = "knowledge-pinned-track";
    items.forEach((item) => {
      const button = document.createElement("button");
      button.type = "button";
      const name = item.name || item.label || "\u672A\u547D\u540D\u77E5\u8BC6";
      button.title = name;
      const circle = document.createElement("span");
      circle.className = "knowledge-pinned-cover";
      circle.textContent = Array.from(name).slice(0, 2).join("");
      let images = item.images;
      try {
        if (typeof images === "string")
          images = JSON.parse(images);
      } catch {}
      const cover = item.cover || (Array.isArray(images) ? images[0] : "") || item.image;
      if (typeof cover === "string" && cover) {
        try {
          const url = new URL(cover, location.origin);
          if (["http:", "https:"].includes(url.protocol)) {
            const img = document.createElement("img");
            img.src = url.href;
            img.alt = "";
            img.loading = "lazy";
            img.onerror = () => img.remove();
            circle.append(img);
          }
        } catch {}
      }
      const title = document.createElement("strong");
      title.textContent = name;
      button.append(circle, title);
      button.onclick = () => window.setViewMode("knowledge_detail", { targetNodeId: item.id || item._id });
      row.append(button);
    });
    const next = document.createElement("button");
    next.className = "knowledge-pinned-next";
    next.type = "button";
    next.setAttribute("aria-label", "\u67E5\u770B\u66F4\u591A\u7F6E\u9876\u77E5\u8BC6");
    next.textContent = "\u203A";
    next.onclick = () => row.scrollBy({ left: row.clientWidth * 0.75, behavior: "smooth" });
    section.append(row, next);
    feed.prepend(section);
  }
  async function load() {
    const token = ++sequence;
    database = window.getCurrentDbParam?.() || "default";
    const db = database;
    items = [];
    try {
      const response = await fetch("/api/kb/knowledge-pins?db=" + encodeURIComponent(db));
      if (!response.ok)
        return;
      const data = await response.json();
      if (token !== sequence)
        return;
      items = data.items || [];
      render();
    } catch {}
  }
  let timer;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (document.querySelector("#applicationHomePanel .is-for-you-feed") && !document.querySelector(".knowledge-pinned-strip")) {
        if (database !== (window.getCurrentDbParam?.() || "default"))
          load();
        else
          render();
      }
    }, 100);
  }).observe(document.getElementById("appHomeContent"), { childList: true, subtree: true });
  window.addEventListener("kb:knowledge-pins-updated", load);
  window.addEventListener("kb-auth-change", load);
  load();
})();
