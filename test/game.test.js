import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commentary, scoreSeason } from '../server/game.js';

const [A, B] = [1, 2];
let clock = 0;
const at = () => new Date(Date.UTC(2026, 0, 15) + clock++ * 60_000).toISOString();

function point(winnerId, status = 'approved', { confession = false, disputed = false } = {}) {
  const loserId = winnerId === A ? B : A;
  const disputedAt = disputed ? at() : null;
  return {
    id: clock, winnerId, loserId, createdBy: confession ? loserId : winnerId, reason: 'x', status,
    disputedAt, decidedAt: ['approved', 'rejected', 'withdrawn', 'expired'].includes(status) ? at() : null
  };
}
const times = (count, make) => Array.from({ length: count }, make);
const score = (points) => scoreSeason(points, [A, B]);
const unlocked = (result, id) => result.players.get(id).achievements.filter((a) => a.unlockedAt).map((a) => a.id).sort();

test('only approved points count', () => {
  const { players } = score([point(A), point(A, 'pending'), point(A, 'disputed', { disputed: true }), point(A, 'rejected'), point(A, 'withdrawn'), point(A, 'expired')]);
  assert.equal(players.get(A).score, 1);
  assert.equal(players.get(B).score, 0);
  assert.equal(players.get(A).winRate, 100);
});

test('an empty season has no win rate and no titles', () => {
  const result = score([]);
  assert.equal(result.players.get(A).winRate, null);
  assert.deepEqual(unlocked(result, A), []);
  assert.deepEqual(result.months, []);
});

test('three losses in a row turn on salty mode, a win turns it off but the title stays', () => {
  const losses = times(3, () => point(A));
  assert.equal(score(losses.slice(0, 2)).players.get(B).salty, false);
  const salty = score(losses);
  assert.equal(salty.players.get(B).salty, true);
  assert.ok(unlocked(salty, B).includes('unreliable-source'));
  const recovered = score([...losses, point(B)]);
  assert.equal(recovered.players.get(B).salty, false);
  assert.ok(unlocked(recovered, B).includes('unreliable-source'));
});

test('points are replayed in the order they were decided, not submitted', () => {
  const late = point(B);
  const points = [late, point(A), point(A)];
  late.decidedAt = at();
  assert.equal(score(points).players.get(B).winStreak, 1);
  assert.equal(score(points).players.get(A).longestWinStreak, 2);
});

test('ten approved claims unlock the winner titles and break the loser', () => {
  const result = score(times(10, () => point(A)));
  assert.deepEqual(unlocked(result, A), ['first-blood', 'know-it-all', 'technical-supremacy', 'trust-me']);
  assert.deepEqual(unlocked(result, B), ['ego-exe', 'skill-issue', 'unreliable-source']);
  assert.equal(result.players.get(B).biggestDeficit, 10);
});

test('confessions give points but are not approved claims', () => {
  const result = score(times(10, () => point(A, 'approved', { confession: true })));
  assert.ok(!unlocked(result, A).includes('trust-me'));
  assert.equal(result.players.get(B).confessions, 10);
});

test('rejected claims make a gaslighter and three in a row are delusional', () => {
  const two = [point(A, 'rejected'), point(A, 'rejected')];
  const interrupted = score([...two, point(A), point(A, 'rejected')]);
  assert.ok(!unlocked(interrupted, A).includes('delusional-engineer'));
  const result = score([...two, ...times(3, () => point(A, 'rejected'))]);
  assert.ok(unlocked(result, A).includes('gaslighter'));
  assert.ok(unlocked(result, A).includes('delusional-engineer'));
});

test('disputes count when filed and are won when the claim is dropped', () => {
  const points = [...times(9, () => point(A, 'rejected', { disputed: true })), point(A, 'disputed', { disputed: true })];
  const { players } = score(points);
  assert.equal(players.get(B).disputesFiled, 10);
  assert.equal(players.get(B).disputesWon, 9);
  assert.ok(unlocked(score(points), B).includes('hr-incident'));
});

test('the hall of shame ranks a lost dispute above a confession above a normal defeat', () => {
  const { hallOfShame } = score([point(A), point(B), point(A, 'approved', { confession: true }), point(B), point(A, 'approved', { disputed: true })]);
  assert.deepEqual(hallOfShame.slice(0, 2).map((d) => d.verdict), ['Disputed it. Lost anyway.', 'Signed a full confession.']);
  assert.equal(score(times(9, () => point(A))).hallOfShame.length, 5);
});

test('months are listed newest first with a score per player', () => {
  const january = point(A);
  const march = { ...point(B), decidedAt: '2026-03-15T12:00:00.000Z' };
  assert.deepEqual(score([january, march]).months, [
    { month: '2026-03', scores: { [A]: 0, [B]: 1 } },
    { month: '2026-01', scores: { [A]: 1, [B]: 0 } }
  ]);
});

test('commentary follows the prototype', () => {
  const group = (...scores) => scores.map((score, index) => ({ displayName: ['Alice', 'Bob', 'Carol', 'Dave'][index], score }));
  const pair = group;
  assert.deepEqual(commentary(pair(0, 0)), { lines: ['Awaiting first blood', 'Awaiting first blood'], summary: 'Neither ego has been damaged. Yet.' });
  assert.deepEqual(commentary(pair(1, 0)), { lines: ['Superior intellect', 'Skill issue detected'], summary: 'Alice dominates by 1 point.' });
  assert.equal(commentary(pair(2, 5)).summary, 'Bob dominates by 3 points.');
  assert.equal(commentary(pair(2, 2)).summary, 'Dead even. Both egos remain intact.');
  assert.equal(commentary(group(0)).summary, 'Two egos required. Recruit an opponent.');

  assert.equal(commentary(group(0, 0, 0)).summary, 'No ego has been damaged. Yet.');
  assert.deepEqual(commentary(group(2, 5, 3)), {
    lines: ['Skill issue detected', 'Superior intellect', 'Skill issue detected'], summary: 'Bob dominates by 2 points.'
  });
  assert.deepEqual(commentary(group(4, 4, 4, 1)), {
    lines: ['Equally insufferable', 'Equally insufferable', 'Equally insufferable', 'Skill issue detected'],
    summary: 'Alice, Bob and Carol share the throne. For now.'
  });
});

test('with more players, points count per opponent and leads are measured against the best of the rest', () => {
  const C = 3;
  const versus = (winnerId, loserId) => ({ ...point(A), winnerId, loserId, createdBy: winnerId });
  const { players } = scoreSeason([...times(6, () => versus(A, B)), versus(C, A), versus(C, B)], [A, B, C]);
  assert.deepEqual(players.get(A).beaten, { [B]: 6 });
  assert.deepEqual(players.get(C).beaten, { [A]: 1, [B]: 1 });
  assert.equal(players.get(A).biggestLead, 6);
  assert.equal(players.get(C).biggestLead, 0);
  assert.equal(players.get(B).longestLosingStreak, 7);
  assert.equal(players.get(B).biggestDeficit, 6);
  assert.equal(players.get(C).biggestDeficit, 0, 'not having played yet is not falling behind');
});

test('a rejection without a word is only a dispute once somebody fights it', () => {
  const bare = (more = {}) => ({ ...point(A, 'rejected', { disputed: true }), dispute: '', answers: [], juryAt: null, ...more });
  const { players } = score([bare(), bare({ answers: [{}] }), bare({ juryAt: at() })]);
  assert.equal(players.get(A).claimsRejected, 3);
  assert.equal(players.get(B).disputesFiled, 2);
  assert.equal(players.get(B).disputesWon, 2);
});

test('staying silent is remembered', () => {
  assert.equal(score([{ ...point(A), byClock: true }]).hallOfShame[0].verdict, 'Never answered. Lost by default.');
  const ignored = { ...point(A), byJury: true };
  const { players, hallOfShame } = score([ignored]);
  assert.equal(hallOfShame[0].verdict, 'Stayed silent. Lost anyway.');
  assert.equal(players.get(B).disputesFiled, 0);
});

test('second opinions are counted, and being overruled by one hurts the most', () => {
  const gaveIn = [point(A, 'approved', { disputed: true }), point(B)];
  const overruled = { ...point(A, 'approved', { disputed: true }), byJury: true, votes: [{ userId: 3 }, { userId: 4 }] };
  const { players, hallOfShame } = scoreSeason([...gaveIn, overruled], [A, B, 3]);
  assert.equal(players.get(3).verdictsGiven, 1);
  assert.equal(hallOfShame[0].verdict, 'Overruled by a second opinion.');
});
