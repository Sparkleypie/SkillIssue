// The rules of the Ego Wars. Pure functions: a list of points in, scores and titles out.

export const ACHIEVEMENTS = [
  { id: 'first-blood', name: 'First Blood', rule: 'Score your first point', goal: 1, value: (p) => p.score },
  { id: 'know-it-all', name: 'Certified Know-It-All', rule: 'Reach 10 points', goal: 10, value: (p) => p.score },
  { id: 'technical-supremacy', name: 'Technical Supremacy', rule: 'Win 5 times in a row', goal: 5, value: (p) => p.longestWinStreak },
  { id: 'trust-me', name: "Trust Me, I'm an Engineer", rule: 'Get 10 of your own claims approved', goal: 10, value: (p) => p.claimsApproved },
  { id: 'unreliable-source', name: 'Unreliable Source', rule: 'Lose 3 times in a row', goal: 3, value: (p) => p.longestLosingStreak },
  { id: 'ego-exe', name: 'Ego.exe Has Stopped Working', rule: 'Fall 5 points behind', goal: 5, value: (p) => p.biggestDeficit },
  { id: 'skill-issue', name: 'Skill Issue', rule: 'Lose 10 times', goal: 10, value: (p) => p.losses },
  { id: 'gaslighter', name: 'Professional Gaslighter', rule: 'Have 5 of your claims rejected', goal: 5, value: (p) => p.claimsRejected },
  { id: 'delusional-engineer', name: 'Delusional Engineer', rule: 'Have 3 claims rejected in a row', goal: 3, value: (p) => p.longestRejectedStreak },
  { id: 'hr-incident', name: 'HR Incident Pending', rule: 'Dispute 10 points', goal: 10, value: (p) => p.disputesFiled }
];

export const SALTY_STREAK = 3;

const newTally = () => ({
  score: 0, losses: 0,
  winStreak: 0, losingStreak: 0, longestWinStreak: 0, longestLosingStreak: 0,
  biggestLead: 0, biggestDeficit: 0,
  claimsApproved: 0, claimsRejected: 0, rejectedStreak: 0, longestRejectedStreak: 0,
  confessions: 0, disputesFiled: 0, disputesWon: 0
});

const monthOf = (iso) => {
  const date = new Date(iso);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

// Every claim is up to two events: a dispute being filed, and the final decision.
function toEvents(points) {
  const events = [];
  for (const point of points) {
    if (point.disputedAt) events.push({ at: point.disputedAt, order: 0, type: 'disputed', point });
    if (point.status === 'approved' || point.status === 'rejected') {
      events.push({ at: point.decidedAt, order: 1, type: point.status, point });
    }
  }
  return events.sort((a, b) =>
    a.at.localeCompare(b.at) || a.point.id - b.point.id || a.order - b.order);
}

function describeDefeat(point, streak) {
  if (point.disputedAt) return { pain: 4 + streak, verdict: 'Disputed it. Lost anyway.' };
  if (point.createdBy === point.loserId) return { pain: 2 + streak, verdict: 'Signed a full confession.' };
  if (streak >= SALTY_STREAK) return { pain: 1 + streak, verdict: `Defeat number ${streak} in a row.` };
  return { pain: streak, verdict: 'Approved their own defeat.' };
}

export function scoreSeason(points, playerIds) {
  const tallies = new Map(playerIds.filter(Boolean).map((id) => [id, newTally()]));
  const unlocked = new Map([...tallies.keys()].map((id) => [id, new Map()]));
  const months = new Map();
  const defeats = [];

  for (const { at, type, point } of toEvents(points)) {
    const winner = tallies.get(point.winnerId);
    const loser = tallies.get(point.loserId);
    if (!winner || !loser) continue;
    const selfClaim = point.createdBy === point.winnerId;

    if (type === 'disputed') {
      loser.disputesFiled++;
    } else if (type === 'rejected') {
      winner.claimsRejected++;
      winner.rejectedStreak++;
      winner.longestRejectedStreak = Math.max(winner.longestRejectedStreak, winner.rejectedStreak);
      if (point.disputedAt) loser.disputesWon++;
    } else {
      winner.score++;
      winner.winStreak++;
      winner.losingStreak = 0;
      loser.losses++;
      loser.losingStreak++;
      loser.winStreak = 0;
      winner.longestWinStreak = Math.max(winner.longestWinStreak, winner.winStreak);
      loser.longestLosingStreak = Math.max(loser.longestLosingStreak, loser.losingStreak);
      const gap = winner.score - loser.score;
      winner.biggestLead = Math.max(winner.biggestLead, gap);
      loser.biggestDeficit = Math.max(loser.biggestDeficit, gap);
      if (selfClaim) {
        winner.claimsApproved++;
        winner.rejectedStreak = 0;
      } else {
        loser.confessions++;
      }

      const month = monthOf(at);
      if (!months.has(month)) months.set(month, new Map());
      months.get(month).set(point.winnerId, (months.get(month).get(point.winnerId) ?? 0) + 1);

      defeats.push({ pointId: point.id, loserId: point.loserId, reason: point.reason, at, ...describeDefeat(point, loser.losingStreak) });
    }

    for (const [id, tally] of tallies) {
      for (const achievement of ACHIEVEMENTS) {
        if (!unlocked.get(id).has(achievement.id) && achievement.value(tally) >= achievement.goal) {
          unlocked.get(id).set(achievement.id, at);
        }
      }
    }
  }

  const players = new Map();
  for (const [id, tally] of tallies) {
    const decided = tally.score + tally.losses;
    players.set(id, {
      ...tally,
      winRate: decided ? Math.round((tally.score / decided) * 100) : null,
      salty: tally.losingStreak >= SALTY_STREAK,
      achievements: ACHIEVEMENTS.map((achievement) => ({
        id: achievement.id,
        progress: Math.min(achievement.value(tally), achievement.goal),
        unlockedAt: unlocked.get(id).get(achievement.id) ?? null
      }))
    });
  }

  return {
    players,
    months: [...months].sort(([a], [b]) => b.localeCompare(a)).map(([month, scores]) => ({
      month, scores: Object.fromEntries([...tallies.keys()].map((id) => [id, scores.get(id) ?? 0]))
    })),
    hallOfShame: defeats.sort((a, b) => b.pain - a.pain || b.at.localeCompare(a.at)).slice(0, 5)
  };
}

export function commentary([p1, p2]) {
  const line = (mine, theirs) => {
    if (mine === 0 && theirs === 0) return 'Awaiting first blood';
    if (mine === theirs) return 'Equally insufferable';
    return mine > theirs ? 'Superior intellect' : 'Skill issue detected';
  };
  const [a, b] = [p1?.score ?? 0, p2?.score ?? 0];
  let summary = 'Neither ego has been damaged. Yet.';
  if (!p1 || !p2) summary = 'Two egos required. Recruit an opponent.';
  else if (a !== b) {
    const gap = Math.abs(a - b);
    summary = `${a > b ? p1.displayName : p2.displayName} dominates by ${gap} ${gap === 1 ? 'point' : 'points'}.`;
  } else if (a > 0) summary = 'Dead even. Both egos remain intact.';
  return { lines: [line(a, b), line(b, a)], summary };
}
