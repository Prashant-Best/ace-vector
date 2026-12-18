/** Logistic regression: small, fast, explainable. Used by the trainer script and by the app. */

export interface LinearModel { weights: number[]; bias: number; mean: number[]; std: number[] }

export const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function fit(X: number[][], y: number[], { epochs = 1500, learningRate = 0.3, l2 = 0.001 } = {}): LinearModel {
  const d = X[0].length;
  const mean = Array.from({ length: d }, (_, j) => X.reduce((a, x) => a + x[j], 0) / X.length);
  const std = Array.from({ length: d }, (_, j) => Math.sqrt(X.reduce((a, x) => a + (x[j] - mean[j]) ** 2, 0) / X.length) || 1);
  const Z = X.map((x) => x.map((v, j) => (v - mean[j]) / std[j]));
  const w = new Array(d).fill(0);
  let b = 0;
  for (let e = 0; e < epochs; e++) {
    const gw = new Array(d).fill(0);
    let gb = 0;
    for (let i = 0; i < Z.length; i++) {
      let z = b;
      for (let j = 0; j < d; j++) z += w[j] * Z[i][j];
      const err = sigmoid(z) - y[i];
      for (let j = 0; j < d; j++) gw[j] += err * Z[i][j];
      gb += err;
    }
    for (let j = 0; j < d; j++) w[j] -= learningRate * (gw[j] / Z.length + l2 * w[j]);
    b -= (learningRate * gb) / Z.length;
  }
  return { weights: w, bias: b, mean, std };
}

export const predict = (m: LinearModel, x: number[]) => sigmoid(m.bias + x.reduce((a, v, j) => a + m.weights[j] * ((v - m.mean[j]) / (m.std[j] || 1)), 0));

export function metrics(scores: number[], y: number[], threshold: number) {
  let tp = 0, fp = 0, tn = 0, fn = 0;
  scores.forEach((s, i) => {
    const p = s >= threshold ? 1 : 0;
    if (p && y[i]) tp++;
    else if (p) fp++;
    else if (y[i]) fn++;
    else tn++;
  });
  const pos = scores.filter((_, i) => y[i]);
  const neg = scores.filter((_, i) => !y[i]);
  let wins = 0;
  for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return { accuracy: (tp + tn) / (y.length || 1), precision: tp / (tp + fp || 1), recall: tp / (tp + fn || 1), auc: wins / (pos.length * neg.length || 1) };
}

export function bestThreshold(scores: number[], y: number[]) {
  let best = { t: 0, acc: -1 };
  for (const t of [...new Set(scores)].sort((a, b) => a - b)) {
    const acc = metrics(scores, y, t).accuracy;
    if (acc > best.acc) best = { t, acc };
  }
  return best.t;
}
