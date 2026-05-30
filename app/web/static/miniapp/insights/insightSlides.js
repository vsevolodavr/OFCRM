(function initInsightSlides(global) {
  const cfg = () => global.InsightConfig || {};
  const fmt = (n) => (global.insightFmtAmount ? global.insightFmtAmount(n) : String(n));
  const spotlight = (p) => (global.buildSpotlightSlide ? global.buildSpotlightSlide(p) : p);

  function periodLabel(period) {
    const labels = (cfg().SECTIONS && cfg().SECTIONS.leaderboard && cfg().SECTIONS.leaderboard.periodLabels) || {};
    return labels[period] || "Сутки";
  }

  function rankAccent(rank) {
    if (rank === 1) return "#854d0e";
    if (rank === 2) return "#475569";
    if (rank === 3) return "#78350f";
    return cfg().SECTIONS.leaderboard.accent;
  }

  function rankBadge(rank) {
    const icons = cfg().SECTIONS.leaderboard.rankIcons || [];
    if (rank >= 1 && rank <= icons.length) return icons[rank - 1];
    return `#${rank}`;
  }

  function leaderboardAccent(rank) {
    return rankAccent(rank);
  }

  function leaderboardSlides(items, ctx, period, opts) {
    const sec = cfg().SECTIONS.leaderboard;
    const max = (opts && opts.unlimited) ? 9999 : (sec.maxSlides || 8);
    const pl = periodLabel(period);
    const periodPhrase = period === "day"
      ? ((cfg().SECTIONS.leaderboard.periodDescriptions || {}).day || "последние 24 часа")
      : pl;
    const showTeam = !!ctx.showTeamLabel;

    if (!items.length) {
      return [spotlight({
        id: "lb:empty",
        section: "leaderboard",
        variant: "leaderboard",
        headline: sec.placeholder.title,
        context: `${sec.placeholder.subtitle} (${periodPhrase})`,
        badge: sec.placeholder.icon,
        accent: sec.accent,
        action: { type: "none" },
      })];
    }

    return items.slice(0, max).map((x, index) => {
      const rank = index + 1;
      const shifts = Number(x.shifts_worked || 0);
      const perShift = Number(x.amount_per_shift || 0);
      const metrics = [fmt(x.amount || 0)];
      if (shifts > 0) {
        metrics.push(`${shifts} ${shifts === 1 ? "смена" : shifts < 5 ? "смены" : "смен"}`);
        if (perShift > 0) metrics.push(`${fmt(perShift)}/смена`);
      } else if (Number(x.kpi_count || 0) > 0 && rank === 1) {
        metrics.push(`${x.kpi_count} KPI`);
      }
      let context = period === "day" ? periodPhrase : `за ${pl}`;
      if (rank === 1 && Number(x.best_check || 0) > 0) {
        context += ` · лучший чек ${fmt(x.best_check)}`;
      } else if (rank > 1 && rank <= 3 && Number(x.gap_to_next_rank || 0) > 0) {
        context += ` · до #${rank - 1}: ${fmt(x.gap_to_next_rank)}`;
      } else if (rank > 3 && Number(x.gap_to_top3 || 0) > 0) {
        context += ` · до топ-3: ${fmt(x.gap_to_top3)}`;
      }
      return spotlight({
        id: `lb:${x.operator_id || rank}`,
        section: "leaderboard",
        variant: "leaderboard",
        badge: rankBadge(rank),
        who: x.name || "Оператор",
        teamLabel: showTeam ? (x.team_name || "") : "",
        headline: period === "day" ? `#${rank} · ${periodPhrase}` : `#${rank} за ${pl}`,
        metrics,
        context,
        accent: leaderboardAccent(rank),
        action: {
          type: "operatorStats",
          operatorId: x.operator_id,
          teamId: x.team_id,
          telegramId: x.telegram_id,
        },
        raw: x,
      });
    });
  }

  function formatAchievementSubtitle(item) {
    const t = String(item.event_type || "");
    const amt = Number(item.amount || 0);
    if (t.startsWith("best_check_")) return `${fmt(amt)} · лучший чек`;
    if (t === "big_sale_2000_plus") return `${fmt(amt)} · чек 2000+`;
    if (t === "big_sale_1500_plus") return `${fmt(amt)} · чек 1500+`;
    if (t === "big_sale_1000_plus") return `${fmt(amt)} · крупный чек`;
    if (t === "big_sale_700_plus") return `${fmt(amt)} · чек 700+`;
    if (t === "big_sale_500_plus") return `${fmt(amt)} · чек 500+`;
    if (t === "kpi_goal_hit") return "закрыл KPI";
    if (t === "kpi_day_3_plus") return `${item.kpi_count || 3} KPI за день`;
    if (t === "team_goal_hit") return "команда закрыла цель";
    if (t === "agency_goal_hit") return "вклад в цель агентства";
    return "достижение";
  }

  function formatRelativeTime(iso) {
    if (!iso) return "";
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t)) return "";
    const diff = Math.max(0, Date.now() - t);
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "только что";
    if (mins < 60) return `${mins} мин назад`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs} ч назад`;
    const days = Math.floor(hrs / 24);
    return `${days} дн назад`;
  }

  function bestCheckHeadline(item) {
    const kind = item.kind || item._bestCheckKind || "";
    const scope = item.scope || item._bestCheckScope || "team";
    if (kind === "alltime") return scope === "agency" ? "Зал славы агентства" : "Лучший чек всех времён";
    if (kind === "month") return scope === "agency" ? "Лучший чек месяца · агентство" : "Лучший чек месяца";
    if (kind === "prev_month") return scope === "agency" ? "Лучший чек прошлого месяца · агентство" : "Лучший чек прошлого месяца";
    return "Лучший чек";
  }

  function bestCheckVariant(item) {
    const kind = item.kind || item._bestCheckKind || "";
    const scope = item.scope || item._bestCheckScope || "team";
    if (kind === "alltime" && scope === "agency") return "hall-of-fame";
    if (kind === "alltime") return "hall-of-fame";
    if (kind === "month") return "best-month";
    if (kind === "prev_month") return "best-prev-month";
    return "achievement";
  }

  function bestCheckSlides(items, ctx, opts) {
    const types = cfg().BEST_CHECK_TYPES || {};
    const showTeam = !!ctx.showTeamLabel;
    return (items || []).map((x) => {
      const kind = x.kind || "month";
      const scope = x.scope || "team";
      const key = `${kind}_${scope}`;
      const meta = types[key] || types[kind] || { icon: "💎", accent: "#1e1b4b" };
      const variant = bestCheckVariant(x);
      return spotlight({
        id: `bc:${kind}:${scope}:${x.operator_id || x.income_entry_id || ""}`,
        section: "achievements",
        variant,
        badge: meta.icon,
        who: x.operator_name || "Оператор",
        teamLabel: showTeam && scope === "team" ? (x.team_name || "") : (scope === "agency" ? "Агентство" : ""),
        headline: bestCheckHeadline(x),
        metrics: [fmt(x.amount || 0)],
        context: x.occurred_at ? formatRelativeTime(x.occurred_at) : "",
        accent: meta.accent,
        action: {
          type: "achievement",
          operatorId: x.operator_id,
          teamId: x.team_id,
          incomeEntryId: x.income_entry_id,
        },
        raw: x,
        _sortPriority: meta.sortPriority != null ? meta.sortPriority : 0,
      });
    });
  }

  function achievementSlides(items, ctx, opts) {
    const sec = cfg().SECTIONS.achievements;
    const types = cfg().ACHIEVEMENT_BANNER_TYPES || {};
    const max = (opts && opts.unlimited) ? 9999 : (sec.maxSlides || 12);
    const showTeam = !!ctx.showTeamLabel;
    const filtered = (items || []).filter((x) => types[x.event_type]);

    const bestChecks = (opts && opts.bestChecks) || [];
    const synthetic = bestCheckSlides(bestChecks, ctx, opts);
    synthetic.sort((a, b) => (a._sortPriority || 0) - (b._sortPriority || 0));

    if (!filtered.length && !synthetic.length) {
      return [spotlight({
        id: "ach:empty",
        section: "achievements",
        variant: "achievement",
        headline: sec.placeholder.title,
        context: sec.placeholder.subtitle,
        badge: sec.placeholder.icon,
        accent: sec.accent,
        action: { type: "none" },
      })];
    }

    const eventSlides = filtered.map((x) => {
      const meta = types[x.event_type] || { icon: "✨", accent: sec.accent };
      const isTeamEvent = x.event_type === "team_goal_hit" || x.event_type === "agency_goal_hit";
      const who = isTeamEvent ? (x.team_name || "Команда") : (x.operator_name || "Оператор");
      const headline = formatAchievementSubtitle(x);
      const rel = formatRelativeTime(x.created_at);
      return spotlight({
        id: `ach:${x.id || x.event_type}`,
        section: "achievements",
        variant: "achievement",
        badge: meta.icon,
        who,
        teamLabel: showTeam && !isTeamEvent ? (x.team_name || "") : "",
        headline,
        metrics: Number(x.amount || 0) > 0 ? [fmt(x.amount)] : [],
        context: rel || "",
        accent: meta.accent,
        action: {
          type: "achievement",
          eventId: x.id,
          operatorId: x.operator_id,
          teamId: x.team_id,
          incomeEntryId: x.income_entry_id,
        },
        raw: x,
      });
    });

    const merged = [...synthetic, ...eventSlides].slice(0, max);
    return merged;
  }

  function riskSeverity(item) {
    const flags = item.flags || [];
    if (flags.some((f) => f.severity === "red")) return "red";
    if (flags.some((f) => f.severity === "orange")) return "orange";
    return "green";
  }

  function riskSlides(items, ctx, opts) {
    const sec = cfg().SECTIONS.risk;
    const max = (opts && opts.unlimited) ? 9999 : (sec.maxSlides || 8);
    const showTeam = !!ctx.showTeamLabel;
    const accents = sec.accents || {};

    const sorted = (items || []).slice().sort((a, b) => {
      const order = { red: 0, orange: 1, green: 2 };
      return (order[riskSeverity(a)] ?? 3) - (order[riskSeverity(b)] ?? 3);
    });

    if (!sorted.length) {
      return [spotlight({
        id: "risk:empty",
        section: "risk",
        variant: "risk",
        headline: sec.placeholder.title,
        context: sec.placeholder.subtitle,
        badge: sec.placeholder.icon,
        accent: sec.accent,
        action: { type: "none" },
      })];
    }

    return sorted.slice(0, max).map((x) => {
      const sev = riskSeverity(x);
      const flags = (x.flags || []).slice().sort((a, b) => {
        const order = { red: 0, orange: 1, green: 2 };
        return (order[a.severity] ?? 3) - (order[b.severity] ?? 3);
      });
      let headline = flags.map((f) => f.title).filter(Boolean).join(" · ") || "Нужно внимание";
      const metrics = [];
      if (flags.some((f) => f.type === "close_to_goal")) {
        headline = "Близко к цели";
        metrics.push(`${fmt(x.done_amount || 0)}/${fmt(x.target_amount || 0)}`);
        metrics.push(`осталось ${fmt(Math.max(0, (x.target_amount || 0) - (x.done_amount || 0)))}`);
      }
      return spotlight({
        id: `risk:${x.operator_id}`,
        section: "risk",
        variant: "risk",
        badge: sev === "green" ? "🎯" : "⚠",
        who: x.operator_name || "Оператор",
        teamLabel: showTeam ? (x.team_name || "") : "",
        headline,
        metrics,
        context: sev === "red" ? "высокий риск" : (sev === "orange" ? "требует внимания" : "под контролем"),
        accent: accents[sev] || sec.accent,
        action: {
          type: "operatorStats",
          operatorId: x.operator_id,
          teamId: x.team_id,
          telegramId: x.telegram_id,
        },
        raw: x,
      });
    });
  }

  function buildInsightSlides(data, ctx, period, opts) {
    const slideOpts = { ...(opts || {}), bestChecks: data.bestChecks || [] };
    return {
      leaderboard: leaderboardSlides(data.leaderboard || [], ctx, period, opts),
      achievements: achievementSlides(data.activity || [], ctx, slideOpts),
      risk: riskSlides(data.risk || [], ctx, opts),
    };
  }

  global.buildInsightSlides = buildInsightSlides;
  global.formatAchievementSlideText = formatAchievementSubtitle;
})(window);
