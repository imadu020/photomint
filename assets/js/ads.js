/* PhotoMint — ad loader. Adsterra wired 5 Dec 2026 (site 6255150).
   page-top = 728x90 banner · page-bottom = 300x250 banner + Native banner
   (below content) · editor-bottom = 300x250 banner directly below the
   editor (in-content, never over the canvas). Empty slots remove
   themselves — nothing shows. No popunder, no social bar.
   Smartlink: the site's real Adsterra direct link (same URL as the
   labelled "Sponsored" footer link). It opens once per session, in a
   new tab, on a genuine export/download click — the download itself
   always proceeds normally and is never blocked or delayed. */
window.ADS_CONFIG = {
  smartlink: "https://araplhn.org/4/ee3c2dfdbf4d556e25b08401f6a20919",
  slots: {
    "page-top": "<script>atOptions={'key':'9c16d3e4df021d0bd236d984f613dd96','format':'iframe','height':90,'width':728,'params':{}};</script><script data-cfasync=\"false\" src=\"https://bauval.org/22/9c16d3e4df021d0bd236d984f613dd96/invoke.js\"></script>",
    "editor-bottom": "<script>atOptions={'key':'9c16d3e4df021d0bd236d984f613dd96','format':'iframe','height':250,'width':300,'params':{}};</script><script data-cfasync=\"false\" src=\"https://bauval.org/22/9c16d3e4df021d0bd236d984f613dd96/invoke.js\"></script>",
    "page-bottom": "<script>atOptions={'key':'9c16d3e4df021d0bd236d984f613dd96','format':'iframe','height':250,'width':300,'params':{}};</script><script data-cfasync=\"false\" src=\"https://bauval.org/22/9c16d3e4df021d0bd236d984f613dd96/invoke.js\"></script><script async fetchpriority=\"high\" data-cfasync=\"false\" src=\"https://bauval.org/21/9c16d3e4df021d0bd236d984f613dd96/invoke.js\"></script><div id=\"container-9c16d3e4df021d0bd236d984f613dd96\"></div>"
  }
};
(function () {
  var cfg = window.ADS_CONFIG || { slots: {} };
  /* Download pattern: open the Smartlink once per session (new tab).
     Called from the export click handler — it never blocks, delays or
     alters the download itself. */
  var smartlinkShown = false;
  window.openSmartlinkOnce = function () {
    if (!cfg.smartlink || smartlinkShown) return;
    try {
      if (sessionStorage.getItem("pm-smartlink-shown")) { smartlinkShown = true; return; }
      sessionStorage.setItem("pm-smartlink-shown", "1");
    } catch (e) { /* storage unavailable: the in-memory flag still gates it */ }
    smartlinkShown = true;
    window.open(cfg.smartlink, "_blank", "noopener");
  };
  function fill(slot) {
    var code = cfg.slots[slot.getAttribute("data-slot")];
    if (!code) return false;
    var label = document.createElement("div");
    label.className = "ad-label";
    label.textContent = "Advertisement";
    slot.appendChild(label);
    var box = document.createElement("div");
    box.innerHTML = code;
    slot.appendChild(box);
    /* Adsterra codes are script tags — re-run them so they execute */
    box.querySelectorAll("script").forEach(function (old) {
      var s = document.createElement("script");
      for (var i = 0; i < old.attributes.length; i++) {
        s.setAttribute(old.attributes[i].name, old.attributes[i].value);
      }
      s.textContent = old.textContent;
      old.replaceWith(s);
    });
    slot.classList.add("filled");
    return true;
  }
  function run() {
    document.querySelectorAll(".ad-slot[data-slot]").forEach(function (slot) {
      if (!fill(slot)) {
        /* No code yet: remove the empty slot so no blank box ever shows */
        setTimeout(function () { slot.remove(); }, 4500);
      }
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run);
  } else { run(); }
})();
