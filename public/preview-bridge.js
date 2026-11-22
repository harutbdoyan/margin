// Only sample records are shared with the same-origin redesigned shell.
// No account, AI, or remote persistence is simulated in this preview.
(() => {
  window.lsUniName = () => "University courses";
  try {
    if (window.parent !== window && window.parent.location.origin === location.origin) {
      window.studyPreviewLibrary = window.parent.studyPreviewLibrary || [];
    }
  } catch {
    window.studyPreviewLibrary = [];
  }
})();
