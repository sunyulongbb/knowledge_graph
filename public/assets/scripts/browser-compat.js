(function () {
  // HTTP on a LAN can provide getRandomValues without the secure-context UUID API.
  const crypto = window.crypto;
  if (crypto?.getRandomValues && typeof crypto.randomUUID !== 'function') {
    crypto.randomUUID = () => {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      return Array.from(bytes, (byte, index) =>
        ([4, 6, 8, 10].includes(index) ? '-' : '') + byte.toString(16).padStart(2, '0')
      ).join('');
    };
  }

  window.copyKnowledgeLink = async url => {
    if (!url) throw new Error('未获取到分享链接');
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(url);
        return true;
      } catch {
        // A browser can expose the clipboard API but deny this write.
      }
    }
    window.prompt('请长按或选中链接复制', url);
    return false;
  };
})();
