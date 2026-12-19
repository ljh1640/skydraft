/**
 * SkyDraft core — live draft win-probability inference from the trained model.
 *
 *   logit P(blue wins) = intercept + rating(blue) − rating(red)
 *                        + Σ w(c) for blue's picks − Σ w(c) for red's picks
 */

export function sigmoid(z) {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

export function teamRating(model, teamIdx) {
  if (!model || !model.teamWeights || teamIdx === null || teamIdx === undefined) return 0;
  return model.teamWeights[teamIdx] ?? 0;
}

/** Blue-side logit for the draft as it stands (remaining picks treated as neutral). */
export function draftLogit(model, { blueTeamIdx = null, redTeamIdx = null, bluePicks = [], redPicks = [] }) {
  let z = model.intercept;
  z += teamRating(model, blueTeamIdx) - teamRating(model, redTeamIdx);
  for (const c of bluePicks) z += model.weights[c] ?? 0;
  for (const c of redPicks) z -= model.weights[c] ?? 0;
  return z;
}

export function blueWinProbability(model, state) {
  return sigmoid(draftLogit(model, state));
}

/** Champion weight (logit points) from the model. */
export function championWeight(model, champion) {
  return model.weights[champion] ?? 0;
}

/**
 * What a candidate pick would do to the model's probability, in percentage points,
 * from the perspective of the picking team ('blue' or 'red').
 * Positive = better for the team that picks it.
 */
export function pickImpact(model, { blueTeamIdx, redTeamIdx, bluePicks, redPicks }, champion, side) {
  const before = blueWinProbability(model, { blueTeamIdx, redTeamIdx, bluePicks, redPicks });
  const after = blueWinProbability(
    model,
    side === 'blue'
      ? { blueTeamIdx, redTeamIdx, bluePicks: [...bluePicks, champion], redPicks }
      : { blueTeamIdx, redTeamIdx, bluePicks, redPicks: [...redPicks, champion] }
  );
  const blueDelta = (after - before) * 100;
  return side === 'blue' ? blueDelta : -blueDelta;
}
