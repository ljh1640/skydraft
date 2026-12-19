#!/usr/bin/env python3
"""Train SkyDraft's live draft win-probability model.

Model: L2-regularised logistic regression.
  logit P(blue wins) = b0 + rating(blue team) - rating(red team)
                       + sum_{c picked by blue} w_c - sum_{c picked by red} w_c

Trained on the tier-1 2025-2026 Leaguepedia dataset (4,936 games / 1,959 series).
Outputs: src/data/model.json
"""
import json, os, datetime, hashlib
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'src', 'data')

LAMBDAS = [1, 2, 5, 10, 20, 40, 80, 160]


def load():
    games = json.load(open(os.path.join(DATA, 'games.json')))
    champs = json.load(open(os.path.join(DATA, 'champions.json')))
    teams = json.load(open(os.path.join(DATA, 'teams.json')))
    return games, champs, teams


def design(games, n_champs, n_teams):
    n = len(games)
    X = np.zeros((n, 1 + n_champs + n_teams))
    X[:, 0] = 1.0  # intercept (blue side)
    y = np.zeros(n)
    for r, g in enumerate(games):
        for c in g['x']:
            X[r, 1 + c] += 1.0
        for c in g['y']:
            X[r, 1 + c] -= 1.0
        X[r, 1 + n_champs + g['a']] += 1.0
        X[r, 1 + n_champs + g['b']] -= 1.0
        y[r] = 1.0 if g['w'] == 1 else 0.0
    return X, y


def sigmoid(z):
    return 1.0 / (1.0 + np.exp(-z))


def fit(X, y, lam):
    """Newton-Raphson (IRLS) for L2-regularised logistic regression (intercept unpenalised)."""
    d = X.shape[1]
    w = np.zeros(d)
    p0 = y.mean()
    w[0] = np.log(p0 / (1 - p0))
    pen = np.full(d, lam)
    pen[0] = 0.0
    for _ in range(60):
        p = sigmoid(X @ w)
        W = np.clip(p * (1 - p), 1e-9, None)
        grad = X.T @ (p - y) + pen * w
        H = (X.T * W) @ X + np.diag(pen + 1e-6)
        step = np.linalg.solve(H, grad)
        w -= step
        if np.max(np.abs(step)) < 1e-8:
            break
    return w


def metrics(y, p):
    p = np.clip(p, 1e-9, 1 - 1e-9)
    logloss = float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))
    brier = float(np.mean((p - y) ** 2))
    acc = float(np.mean((p >= 0.5) == (y == 1)))
    return {'logLoss': round(logloss, 4), 'brier': round(brier, 4), 'accuracy': round(acc, 4), 'n': int(len(y))}


def series_folds(games, k=5):
    folds = []
    for g in games:
        h = int(hashlib.md5(str(g['s']).encode()).hexdigest(), 16)
        folds.append(h % k)
    return np.array(folds)


def main():
    games, champs, teams = load()
    n_champs, n_teams = len(champs), len(teams)
    X, y = design(games, n_champs, n_teams)
    folds = series_folds(games)

    # ---- 1) grouped 5-fold CV to choose lambda
    cv = {}
    for lam in LAMBDAS:
        losses, accs = [], []
        for f in range(5):
            tr = folds != f
            te = folds == f
            w = fit(X[tr], y[tr], lam)
            p = sigmoid(X[te] @ w)
            m = metrics(y[te], p)
            losses.append(m['logLoss']); accs.append(m['accuracy'])
        cv[str(lam)] = {'logLoss': round(float(np.mean(losses)), 4), 'accuracy': round(float(np.mean(accs)), 4)}
        print('lambda', lam, cv[str(lam)])
    best_lam = min(LAMBDAS, key=lambda l: cv[str(l)]['logLoss'])
    print('best lambda', best_lam)

    # ---- 2) temporal hold-out (train <= 2026-06-30, test after)
    dates = np.array([g['d'] for g in games])
    cut = '2026-07-01'
    tr = dates < cut
    te = ~tr
    w_t = fit(X[tr], y[tr], best_lam)
    p_t = sigmoid(X[te] @ w_t)
    temporal = metrics(y[te], p_t)
    temporal['trainGames'] = int(tr.sum())
    temporal['testGames'] = int(te.sum())
    temporal['trainRange'] = [sorted(dates[tr].tolist())[0], sorted(dates[tr].tolist())[-1]]
    temporal['testRange'] = [sorted(dates[te].tolist())[0], sorted(dates[te].tolist())[-1]]
    base_rate = float(y[te].mean())
    base_ll = float(-np.mean(y[te] * np.log(base_rate) + (1 - y[te]) * np.log(1 - base_rate)))
    temporal['baselineLogLoss'] = round(base_ll, 4)
    temporal['baselineAccuracy'] = round(max(base_rate, 1 - base_rate), 4)
    print('temporal', temporal)

    # calibration bins on the temporal hold-out
    bins = np.linspace(0, 1, 6)
    calib = []
    for i in range(5):
        lo, hi = bins[i], bins[i + 1]
        mask = (p_t >= lo) & ((p_t < hi) if i < 4 else (p_t <= hi))
        if mask.sum() > 0:
            calib.append({'bin': f'{int(lo*100)}-{int(hi*100)}%', 'n': int(mask.sum()),
                          'predicted': round(float(p_t[mask].mean()), 3),
                          'actual': round(float(y[te][mask].mean()), 3)})

    # ---- 3) final model on all games
    w = fit(X, y, best_lam)
    p_all = sigmoid(X @ w)
    insample = metrics(y, p_all)
    print('in-sample', insample)
    print('intercept', w[0])

    cw = w[1:1 + n_champs]
    tw = w[1 + n_champs:]
    order = np.argsort(-cw)
    top = [{'champion': champs[i]['name'], 'weight': round(float(cw[i]), 4)} for i in order[:15]]
    bottom = [{'champion': champs[i]['name'], 'weight': round(float(cw[i]), 4)} for i in order[-15:][::-1]]
    t_order = np.argsort(-tw)

    model = {
        'name': 'SkyDraft draft win-probability model',
        'type': 'L2-regularised logistic regression: champion picks + team rating + blue-side intercept',
        'features': 'Champion: +1 if picked by blue, -1 if picked by red. Team: +1 for blue team, -1 for red team. Intercept = blue-side advantage.',
        'trainedOn': {'games': len(games), 'series': len({g['s'] for g in games}), 'dateRange': sorted(dates.tolist())[0:1] + sorted(dates.tolist())[-1:]},
        'lambda': best_lam,
        'intercept': round(float(w[0]), 5),
        'cv5GroupedBySeries': cv,
        'temporalHoldout': temporal,
        'calibration': calib,
        'inSample': insample,
        'topPicks': top,
        'bottomPicks': bottom,
        'trainedAt': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d'),
        'weights': [round(float(v), 5) for v in cw],
        'teamWeights': [round(float(v), 5) for v in tw],
        'topTeams': [{'team': teams[i], 'rating': round(float(tw[i]), 4)} for i in t_order[:10]],
    }
    json.dump(model, open(os.path.join(DATA, 'model.json'), 'w'), ensure_ascii=False, indent=1)
    print('saved model.json; top picks:', [(t['champion'], t['weight']) for t in top[:8]])
    print('top teams:', [(t['team'], t['rating']) for t in model['topTeams'][:8]])


if __name__ == '__main__':
    main()
