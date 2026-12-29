"""Forecast the next work at each site from its own past visits.

A visit is one order with logged work. Visits are followed by contract (project), or by site when there is none. Capital works
are left out, because they do not repeat. For each output a model is compared with simple rules on recent months it has never
seen. The model is used only when it is clearly better. Otherwise the best simple rule is used, and the result says so.
"""
from collections import Counter
from datetime import date, timedelta
import json
import math
import os

import numpy as np
import psycopg
from psycopg.rows import dict_row

TEST_DAYS = 180
LEAST_TRAINING, LEAST_TEST = 200, 50
NUMBERS = {"gap": "days", "hours": "hours", "mix": "litres of mix"}
LISTS = ("species", "techniques")
NOT_A_TECHNIQUE = {"support", "other"}
RULES = {
    "gap": {"average": "The average gap between past visits", "median": "The usual (median) gap between past visits",
            "last": "The same gap as last time", "contract": "The visit frequency in the contract"},
    "hours": {"average": "The average of past visits", "median": "The usual (median) of past visits", "last": "The same as the last visit"},
    "mix": {"average": "The average of past visits", "median": "The usual (median) of past visits", "last": "The same as the last visit"},
    "species": {"half": "Seen at half or more of past visits", "last": "Seen at the last visit"},
    "techniques": {"half": "Used at half or more of past visits", "last": "Used at the last visit"},
}


def read_visits(connection):
    """Visits in date order for each series. Orders of one contract that start on the same day are one visit."""
    rows = connection.cursor(row_factory=dict_row).execute("""
        SELECT w.site_id, coalesce(w.project_id,'') AS series, w.frequency_months::float8 AS months, min(g.worked_on) AS day,
               w.techniques AS asked, jsonb_agg(jsonb_build_array(g.worked_on, g.hours, g.activity)) AS logs,
               -- One tank often holds a herbicide, a dye and a surfactant, so the largest ingredient of the day is the tank.
               (SELECT coalesce(jsonb_agg(jsonb_build_array(used_on, litres)),'[]') FROM (
                    SELECT used_on, max(litres) AS litres FROM (
                        SELECT used_on, ingredient, sum(mix_l) AS litres FROM geo.chemical_use WHERE order_id = w.order_id GROUP BY 1,2) i
                    GROUP BY 1) d) AS tanks,
               ARRAY(SELECT species_code FROM geo.work_order_species WHERE order_id = w.order_id) AS species
        FROM geo.work_order w JOIN geo.work_log g ON g.order_id = w.order_id AND g.activity <> 'support'
        WHERE w.order_type <> 'capital_works' GROUP BY w.order_id ORDER BY day, w.order_id
    """).fetchall()
    series = {}
    for row in rows:
        days = {}
        for name, entries in (("logs", row.pop("logs")), ("tanks", row.pop("tanks"))):
            for day, amount, *activity in entries:
                part = days.setdefault(date.fromisoformat(day), {"hours": 0.0, "mix": 0.0, "techniques": set()})
                part["hours" if name == "logs" else "mix"] += float(amount)
                part["techniques"] |= set(activity)
        row |= {"asked": set(row["asked"]), "species": set(row["species"]), "days": sorted(days.items(), key=lambda pair: pair[0])}
        row |= totals(row)
        visits = series.setdefault((row["site_id"], row["series"]), [])
        if visits and visits[-1]["day"] == row["day"]:
            same = visits[-1]
            same["days"] = sorted(same["days"] + row["days"], key=lambda pair: pair[0])
            same["asked"] |= row["asked"]
            same["species"] |= row["species"]
            same |= totals(same)
        else:
            visits.append(row)
    return series


def totals(visit, before=None):
    """The work of one visit, or only the part of it recorded before a day."""
    parts = [part for day, part in visit["days"] if before is None or day < before]
    return {"hours": sum(part["hours"] for part in parts), "mix": sum(part["mix"] for part in parts),
            "techniques": visit["asked"].union(*(part["techniques"] for part in parts)) - NOT_A_TECHNIQUE}


def known_before(visits, day):
    """Work on one order can go on after the next visit starts. A forecast of that visit must not see it."""
    return [visit if visit["days"][-1][0] < day else visit | totals(visit, day) for visit in visits]


def season(month):
    return math.sin(month * math.pi / 6), math.cos(month * math.pi / 6)


def describe(history):
    """What is known on the day of the last visit: the simple rules, and the inputs of the models."""
    last = history[-1]
    gaps = [(b["day"] - a["day"]).days for a, b in zip(history, history[1:])]
    contract = last["months"] * 30.4 if last["months"] else None
    rules = {"gap": {"contract": contract}}
    if gaps:
        rules["gap"] |= {"average": np.mean(gaps), "median": np.median(gaps), "last": gaps[-1]}
    for name in ("hours", "mix"):
        values = [visit[name] for visit in history]
        rules[name] = {"average": np.mean(values), "median": np.median(values), "last": values[-1]}
    expected = rules["gap"].get("average") or contract or 80
    month = (last["day"] + timedelta(days=min(expected, 400))).month
    near = [visit for visit in history if abs((visit["day"].month - month + 6) % 12 - 6) <= 1]
    missing = float("nan")
    inputs = [rules["gap"].get(name) or missing for name in ("average", "median", "last", "contract")]
    for name in ("hours", "mix"):
        inputs += [*rules[name].values(), np.std([visit[name] for visit in history]), np.mean([v[name] for v in near]) if near else missing]
    inputs += [len(history), *season(last["day"].month), *season(month), len(last["techniques"]), len(last["species"])]
    labels = {}
    for name in LISTS:
        noted = [visit[name] for visit in history if visit[name]]
        counts = Counter(label for seen in noted for label in seen)
        close = [visit[name] for visit in near if visit[name]]
        labels[name] = {label: [count / len(noted), len(noted), label in noted[-1], np.mean([label in seen for seen in noted[-3:]]),
                                np.mean([label in seen for seen in close]) if close else missing, len(close), len(counts), len(noted[-1]), *season(month)]
                        for label, count in counts.items()}
    return {"rules": rules, "inputs": inputs, "labels": labels}


def examples(series, until):
    """Every past visit, with only what was recorded before it."""
    found = []
    for key, visits in series.items():
        for at in range(1, len(visits)):
            if visits[at]["day"] <= until:
                found.append(describe(known_before(visits[:at], visits[at]["day"]))
                             | {"key": key, "day": visits[at]["day"], "done": visits[at]["days"][-1][0], "gap": (visits[at]["day"] - visits[at - 1]["day"]).days,
                                                      **{name: visits[at][name] for name in ("hours", "mix", *LISTS)}})
    return found


def fit_number(rows, name):
    from sklearn.ensemble import HistGradientBoostingRegressor
    # Trained on the logarithm, so one very large visit does not decide the result.
    return HistGradientBoostingRegressor(loss="absolute_error", max_iter=250, learning_rate=0.04, max_leaf_nodes=12, min_samples_leaf=25,
                                         l2_regularization=5, random_state=0).fit([r["inputs"] for r in rows], [math.log1p(r[name]) for r in rows])


def fit_labels(rows, name):
    from sklearn.ensemble import HistGradientBoostingClassifier
    pairs = [(values, label, label in row[name]) for row in rows if row[name] for label, values in row["labels"][name].items()]
    total, seen = Counter(label for _, label, _ in pairs), Counter(label for _, label, hit in pairs if hit)
    common = {label: seen[label] / total[label] for label in total}
    if len({hit for _, _, hit in pairs}) < 2:
        return None
    model = HistGradientBoostingClassifier(max_iter=200, learning_rate=0.05, max_leaf_nodes=12, min_samples_leaf=40, l2_regularization=5,
                                           random_state=0).fit([[*values, common[label]] for values, label, _ in pairs], [hit for _, _, hit in pairs])
    return model, common


def chances(fitted, labels):
    """The chance of each species or technique seen before in this series."""
    if not labels:
        return {}
    model, common = fitted
    result = model.predict_proba([[*values, common.get(label, float("nan"))] for label, values in labels.items()])[:, 1]
    return dict(zip(labels, map(float, result)))


def rule_labels(rule, labels):
    return {label for label, values in labels.items() if (values[0] >= 0.5 if rule == "half" else values[2])}


def rule_number(rules, name, rule, usual):
    """A series with one visit has no past gap: use its contract, or else the usual gap of all series."""
    value = rules[name].get(rule)
    if value is None and name == "gap":
        value = rules["gap"].get("contract") or usual
    return float(value)


def number_parts(rows, name, guess):
    return np.array([[abs(row[name] - value), 1] for row, value in zip(rows, guess)], float)


def label_parts(rows, name, guess):
    # Error = the share of guesses and facts that do not agree (1 minus the F1 score).
    return np.array([[len(said ^ row[name]), len(said) + len(row[name])] for row, said in zip(rows, guess)], float)


def error(parts):
    return float(parts[:, 0].sum() / max(parts[:, 1].sum(), 1e-9))


def difference(rows, model, simple, draws=1000):
    """The model's error minus the simple rule's: the range that holds 95 of 100 redraws of the series."""
    keys = {key: number for number, key in enumerate(sorted({row["key"] for row in rows}))}
    sums = np.zeros((len(keys), 4))
    for row, a, b in zip(rows, model, simple):
        sums[keys[row["key"]]] += (*a, *b)
    picked = sums[np.random.default_rng(0).integers(0, len(keys), (draws, len(keys)))].sum(axis=1)
    low, high = np.quantile(picked[:, 0] / np.maximum(picked[:, 1], 1e-9) - picked[:, 2] / np.maximum(picked[:, 3], 1e-9), (0.025, 0.975))
    return float(low), float(high)


def judge(rows, name, test_from):
    """Choose on the six months before the test, then measure once on the test months."""
    check_from = test_from - timedelta(days=TEST_DAYS)
    is_list = name in LISTS
    rows = [row for row in rows if not is_list or row[name]]
    # A visit is learned from only when all its work was done before the period it is judged on.
    early = [r for r in rows if r["done"] < check_from]
    check = [r for r in rows if check_from <= r["day"] and r["done"] < test_from]
    test = [r for r in rows if r["day"] >= test_from]
    parts = label_parts if is_list else number_parts

    def simple(part, rule, known):
        if is_list:
            return parts(part, name, [rule_labels(rule, row["labels"][name]) for row in part])
        usual = float(np.median([r["gap"] for r in known])) if known else 80.0
        return parts(part, name, [rule_number(row["rules"], name, rule, usual) for row in part])

    rule = min(RULES[name], key=lambda rule: error(simple(check, rule, early))) if len(check) >= 20 else next(iter(RULES[name]))
    result = {"output": name, "method": "simple", "simple_rule": RULES[name][rule], "rule": rule, "threshold": None, "records": len(test),
              "simple_error": None, "model_error": None, "low": None, "high": None, "typical_error": None}
    if not test:
        return result
    known = [r for r in rows if r["done"] < test_from]
    rule_parts = simple(test, rule, known)
    result["simple_error"] = error(rule_parts)
    model_parts = None
    if len(early) >= LEAST_TRAINING and len(test) >= LEAST_TEST:
        if is_list:
            first, final = fit_labels(early, name), fit_labels(known, name)
            if first and final and check:
                tried = [chances(first, row["labels"][name]) for row in check]
                cut = lambda guesses, line: [{label for label, chance in guess.items() if chance >= line} for guess in guesses]
                line = min((round(step * 0.05, 2) for step in range(3, 15)), key=lambda line: error(parts(check, name, cut(tried, line))))
                result["threshold"] = line
                model_parts = parts(test, name, cut([chances(final, row["labels"][name]) for row in test], line))
        else:
            guess = np.expm1(fit_number(known, name).predict([row["inputs"] for row in test]))
            model_parts = parts(test, name, guess)
    if model_parts is not None:
        result["model_error"] = error(model_parts)
        result["low"], result["high"] = difference(test, model_parts, rule_parts)
        if result["high"] < 0:
            result["method"] = "model"
    if not is_list:
        used = model_parts if result["method"] == "model" else rule_parts
        result["typical_error"] = float(np.median(used[:, 0]))
    return result


def make(series, complete_until):
    """The accuracy of each output, and one forecast for each series."""
    test_from = complete_until - timedelta(days=TEST_DAYS)
    rows = examples(series, complete_until)
    verdicts = {name: judge(rows, name, test_from) for name in (*NUMBERS, *LISTS)}
    usual = float(np.median([row["gap"] for row in rows])) if rows else 80.0
    models = {name: (fit_labels if name in LISTS else fit_number)([r for r in rows if name not in LISTS or r[name]], name)
              for name, verdict in verdicts.items() if verdict["method"] == "model"}
    forecasts = []
    for (site_id, project), visits in series.items():
        now = describe(visits)
        result = {"site_id": site_id, "series": project, "visits": len(visits), "last_on": visits[-1]["day"]}
        for name in NUMBERS:
            value = float(np.expm1(models[name].predict([now["inputs"]])[0])) if name in models else rule_number(now["rules"], name, verdicts[name]["rule"], usual)
            result[name] = max(value, 0.0)
        for name in LISTS:
            labels = now["labels"][name]
            if name in models:
                chance = {label: value for label, value in chances(models[name], labels).items() if value >= verdicts[name]["threshold"]}
            else:
                chance = {label: labels[label][0] for label in rule_labels(verdicts[name]["rule"], labels)}
            result[name] = [{"code": label, "chance": round(value, 2)} for label, value in sorted(chance.items(), key=lambda pair: (-pair[1], pair[0]))]
        result["next_on"] = visits[-1]["day"] + timedelta(days=max(1, round(result["gap"])))
        forecasts.append(result)
    return verdicts, forecasts, test_from


def save(connection):
    """Replace the forecast in one step, so a reader never sees half of it."""
    series = read_visits(connection)
    if not series:
        with connection.transaction():
            connection.execute("DELETE FROM geo.forecast")
            connection.execute("DELETE FROM geo.forecast_accuracy")
        return {}, []
    complete = connection.execute("SELECT coalesce((SELECT complete_until FROM geo.instance), max(worked_on)) FROM geo.work_log").fetchone()[0]
    verdicts, forecasts, test_from = make(series, complete)
    with connection.transaction(), connection.cursor() as cur:
        cur.execute("DELETE FROM geo.forecast")
        cur.execute("DELETE FROM geo.forecast_accuracy")
        cur.executemany("""
            INSERT INTO geo.forecast_accuracy (output,unit,method,simple_rule,simple_error,model_error,difference_low,difference_high,
                                               typical_error,records,test_from,test_to)
            VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
        """, [(v["output"], NUMBERS.get(v["output"], "share wrong"), v["method"], v["simple_rule"], v["simple_error"], v["model_error"], v["low"],
               v["high"], v["typical_error"], v["records"], test_from, complete) for v in verdicts.values()])
        cur.executemany("""
            INSERT INTO geo.forecast (site_id,series,visits,last_on,next_on,hours,mix_l,species,techniques) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
        """, [(f["site_id"], f["series"], f["visits"], f["last_on"], f["next_on"], f["hours"], f["mix"], json.dumps(f["species"]),
               json.dumps(f["techniques"])) for f in forecasts])
    return verdicts, forecasts


if __name__ == "__main__":
    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as connection:
        verdicts, forecasts = save(connection)
    for name, v in verdicts.items():
        show = lambda value: "none" if value is None else f"{value:.2f}"
        print(f"{name}: uses {v['method']} | simple {show(v['simple_error'])} ({v['simple_rule']}) | model {show(v['model_error'])}"
              f" | difference {show(v['low'])} to {show(v['high'])} | typical {show(v['typical_error'])} | {v['records']} visits tested")
    print(len(forecasts), "forecasts saved")
