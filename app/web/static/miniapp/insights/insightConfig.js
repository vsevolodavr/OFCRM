(function initInsightConfig(global) {
  const ACHIEVEMENT_BANNER_TYPES = {
    big_sale_500_plus: { icon: "🔥", accent: "#3b1f0f" },
    big_sale_700_plus: { icon: "🔥", accent: "#3b1f0f" },
    big_sale_1000_plus: { icon: "💎", accent: "#1e1b4b" },
    big_sale_1500_plus: { icon: "💎", accent: "#1e1b4b" },
    big_sale_2000_plus: { icon: "👑", accent: "#854d0e" },
    kpi_goal_hit: { icon: "🎯", accent: "#14532d" },
    kpi_day_3_plus: { icon: "⚡", accent: "#422006" },
    team_goal_hit: { icon: "🏁", accent: "#0c4a6e" },
    agency_goal_hit: { icon: "🌐", accent: "#312e81" },
    best_check_alltime_team: { icon: "👑", accent: "#854d0e" },
    best_check_alltime_agency: { icon: "👑", accent: "#854d0e" },
    best_check_month_team: { icon: "🏅", accent: "#1e3a8a" },
    best_check_month_agency: { icon: "🏅", accent: "#1e3a8a" },
    best_check_prev_month_team: { icon: "🥈", accent: "#334155" },
    best_check_prev_month_agency: { icon: "🥈", accent: "#334155" },
  };

  const BEST_CHECK_TYPES = {
    alltime_agency: { icon: "👑", accent: "#854d0e", sortPriority: 0 },
    alltime_team: { icon: "👑", accent: "#92400e", sortPriority: 1 },
    month_agency: { icon: "🏅", accent: "#1e3a8a", sortPriority: 2 },
    month_team: { icon: "🏅", accent: "#1d4ed8", sortPriority: 3 },
    prev_month_agency: { icon: "🥈", accent: "#334155", sortPriority: 4 },
    prev_month_team: { icon: "🥈", accent: "#475569", sortPriority: 5 },
  };

  const SECTIONS = {
    leaderboard: {
      id: "leaderboard",
      title: "Лидерборд",
      maxSlides: 8,
      accent: "#14532d",
      placeholder: {
        title: "Лидерборд",
        subtitle: "Пока нет продаж за период",
        icon: "🏆",
      },
      periodLabels: { day: "Сутки", week: "Неделя", month: "Месяц" },
      periodDescriptions: { day: "последние 24 часа", week: "текущая неделя", month: "текущий месяц" },
      openPeriodDayLabel: "Открыть сутки",
      rankIcons: ["🥇", "🥈", "🥉"],
      defaultIcon: "📈",
    },
    achievements: {
      id: "achievements",
      title: "Лента достижений",
      maxSlides: 12,
      accent: "#0c4a6e",
      placeholder: {
        title: "Лента достижений",
        subtitle: "Пока ничего не произошло",
        icon: "✨",
      },
    },
    risk: {
      id: "risk",
      title: "Risk zone",
      maxSlides: 8,
      accent: "#450a0a",
      placeholder: {
        title: "Risk zone",
        subtitle: "Все в норме — рисков не найдено",
        icon: "🛡",
      },
      accents: {
        red: "#450a0a",
        orange: "#431407",
        green: "#14532d",
      },
    },
  };

  function leaderboardPeriodLabel(period) {
    return SECTIONS.leaderboard.periodLabels[period] || period;
  }

  function openPeriodDayLabel() {
    return SECTIONS.leaderboard.openPeriodDayLabel || "Открыть сутки";
  }

  global.InsightConfig = {
    SECTIONS,
    ACHIEVEMENT_BANNER_TYPES,
    BEST_CHECK_TYPES,
    ACHIEVEMENTS_RIBBON_ENABLED: false,
    LEADERBOARD_BANNERS_ENABLED: false,
    RISK_BANNERS_ENABLED: false,
    AUTOPLAY_MS: 4000,
    CACHE_MS: 30000,
    leaderboardPeriodLabel,
    openPeriodDayLabel,
  };
})(window);
