// Runs before first paint so the page never flashes the wrong theme. With
// nothing saved, CSS follows the system setting.
(function () {
  try {
    var t = localStorage.getItem('textlift-theme');
    if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t;
  } catch (e) {
    /* storage blocked: follow the system */
  }
})();
