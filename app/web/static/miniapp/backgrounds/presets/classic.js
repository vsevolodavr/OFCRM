// Classic OF Panel gradient (как было в app.css до backdrop)

AppBackground.register("classic", {
  bodyClass: "app-bg-managed app-bg-classic",

  applyGradient(el) {
    if (!el) return;
    el.style.background =
      "radial-gradient(circle at top right, rgba(79,140,255,.16), transparent 28%)," +
      "radial-gradient(circle at top left, rgba(74,222,128,.08), transparent 22%)," +
      "linear-gradient(180deg, #09111f, #0e1930)";
    document.documentElement.style.setProperty("--app-bg-base", "#09111f");
  },

  mount(ctx) {
    this.applyGradient(ctx.gradientEl);
    if (ctx.starContainer) ctx.starContainer.innerHTML = "";
  },

  unmount() {},
  // No onScroll: a static gradient needs no animation loop.
});
