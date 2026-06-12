// Star warp scroll background (адаптация opencode / Lenis demo — без Lenis)

AppBackground.register("starsWarp", {
  bodyClass: "app-bg-managed app-bg-stars-warp",
  starCount: 80,
  stars: [],

  applyGradient(el) {
    if (!el) return;
    el.style.background =
      "radial-gradient(1200px 800px at 80% 10%, rgba(124, 58, 237, .25), transparent 60%)," +
      "radial-gradient(1000px 700px at 10% 90%, rgba(6, 182, 212, .22), transparent 55%)," +
      "#0b0f14";
    document.documentElement.style.setProperty("--app-bg-base", "#0b0f14");
  },

  mount(ctx) {
    this.applyGradient(ctx.gradientEl);
    this.stars = [];
    const container = ctx.starContainer;
    if (!container) return;
    container.innerHTML = "";

    for (let i = 0; i < this.starCount; i++) {
      const s = document.createElement("div");
      s.className = "star";
      const x = Math.random() * 100;
      const y = Math.random() * 100;
      const isStatic = Math.random() < 0.3;
      const speed = isStatic ? 0 : 0.2 + Math.random() * 0.6;
      const size = isStatic ? 1 + Math.random() : 1 + Math.random() * 2;
      s.style.left = x + "%";
      s.style.top = y + "%";
      s.style.width = size + "px";
      s.style.height = size + "px";
      s.style.setProperty("--duration", (2 + Math.random() * 4) + "s");
      s.style.animationDelay = (Math.random() * 5) + "s";
      container.appendChild(s);
      this.stars.push({ el: s, initialY: y, speed });
    }
  },

  unmount() {
    this.stars = [];
    const c = document.getElementById("star-container");
    if (c) c.innerHTML = "";
  },

  onScroll({ scroll, velocity }) {
    const stretch = Math.max(1, Math.min(1 + Math.abs(velocity) * 0.15, 4));
    this.stars.forEach((star) => {
      if (star.speed === 0) {
        star.el.style.transform = "scaleY(1)";
        return;
      }
      let pos = (star.initialY - scroll * star.speed * 0.05) % 100;
      if (pos < 0) pos += 100;
      star.el.style.top = pos + "%";
      star.el.style.transform = "scaleY(" + stretch + ")";
    });
  },
});
