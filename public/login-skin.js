// Use the skin you chose in the app (saved in this browser) before the page paints.
(() => {
  let s = null; try { s = JSON.parse(localStorage.getItem("tbr.skin")); } catch (e) {}
  if (s === "aegean") s = "sage";
  if (s && s !== "auto") document.documentElement.setAttribute("data-skin", s);
})();
