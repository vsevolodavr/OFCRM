(function initInsightSlideBuilder(global) {
  function initials(name) {
    return String(name || "?").trim().slice(0, 2).toUpperCase();
  }

  function buildSpotlightSlide(p) {
    const who = p.who != null ? p.who : (p.title || "");
    const headline = p.headline != null ? p.headline : (p.title || "");
    const context = p.context != null ? p.context : (p.subtitle || "");
    const metrics = Array.isArray(p.metrics) ? p.metrics.filter(Boolean) : [];
    return {
      id: p.id,
      section: p.section,
      variant: p.variant || p.section || "achievement",
      accent: p.accent || "#14532d",
      icon: p.icon || "•",
      badge: p.badge != null ? p.badge : (p.icon || "•"),
      who,
      whoInitials: p.whoInitials || initials(who),
      teamLabel: p.teamLabel || "",
      headline,
      metrics,
      context,
      title: who,
      subtitle: [headline, metrics.join(" · "), context].filter(Boolean).join(" · "),
      action: p.action || { type: "none" },
      raw: p.raw,
    };
  }

  global.buildSpotlightSlide = buildSpotlightSlide;
  global.insightSlideInitials = initials;
})(window);
