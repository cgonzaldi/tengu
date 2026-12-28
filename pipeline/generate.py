"""Generate fictional sites and work orders as JSON."""
import argparse
from datetime import date, timedelta
import json
from pathlib import Path
import random

from pipeline.species import SPECIES

PUBLIC = Path(__file__).resolve().parents[1] / "data/public"
ASSETS = ("waterway", "wetland", "drain", "retarding_basin", "treatment_plant", "pump_station")
TASKS = ("spray", "cut_and_paint", "hand_removal", "slashing", "planting", "litter_removal")
STATUS = ("planned", "in_progress", "completed", "cancelled")
REFERENCE = date(2026, 5, 1)


def in_ring(x, y, ring):
    inside = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:]):
        if (ay > y) != (by > y) and x < ax + (bx - ax) * (y - ay) / (by - ay):
            inside = not inside
    return inside


def point_in_council(rng, polygons):
    # Sample across the largest component, which keeps island sites on substantial land.
    def area(ring):
        return abs(sum(ax * by - bx * ay for (ax, ay), (bx, by) in zip(ring, ring[1:])))

    exterior, *holes = max(polygons, key=lambda polygon: area(polygon[0]))
    xs, ys = zip(*exterior)
    west, east, south, north = min(xs), max(xs), min(ys), max(ys)
    for _ in range(10_000):
        x, y = round(rng.uniform(west, east), 5), round(rng.uniform(south, north), 5)
        if in_ring(x, y, exterior) and not any(in_ring(x, y, hole) for hole in holes):
            return x, y
    raise ValueError("Could not sample a point in the council")


def generate(public=PUBLIC):
    rng = random.Random(20251231)
    features = json.loads((public / "councils.geojson").read_text(encoding="utf-8"))["features"]
    councils = sorted(features, key=lambda feature: feature["properties"]["lga_code"])
    weights = [rng.randint(1, 12) ** 2 for _ in councils]
    allocations = councils + rng.choices(councils, weights, k=240 - len(councils))
    rng.shuffle(allocations)
    sites = []
    for number, feature in enumerate(allocations, 1):
        x, y = point_in_council(rng, feature["geometry"]["coordinates"])
        prefix = rng.choice(("Wattleglass", "Copperfern", "Paperwing", "Silverreed", "Moss Lantern"))
        asset = rng.choice(ASSETS)
        name = f"{prefix} {asset.replace('_', ' ').title()} {number:03}"
        sites.append([f"S{number:04}", name, asset, x, y])

    days = [date(2025, 1, 1) + timedelta(days=offset) for offset in range(730)]
    season = (6, 4, 4, 3, 2, 1, 1, 2, 5, 8, 9, 8)
    dates = sorted(rng.choices(days, [season[d.month - 1] for d in days], k=1200))
    descriptions = (
        "Inspect the marked patches beside the access track.",
        "Work around the revegetation plots and check the outer edge.",
        "Follow up regrowth along the lower bank.",
        "Check isolated patches near the western maintenance path.",
    )
    orders, species, tasks = [], [], []
    codes = [row[0] for row in SPECIES]
    for index, (site, scheduled) in enumerate(zip(sites + rng.choices(sites, k=960), dates), 1):
        order_id = f"W{index:04}"
        age = (REFERENCE - scheduled).days
        shares = (100, 0, 0, 0) if age < 0 else (6, 5, 84, 5) if age > 30 else (25, 44, 26, 5)
        status = rng.choices(STATUS, shares)[0]
        order_type = rng.choices(("planned_maintenance", "reactive"), (76, 24))[0]
        orders.append([order_id, site[0], "Cristobal-Eco-Lab", order_type, scheduled.isoformat(),
                       status, rng.choice(descriptions)])
        for code in sorted(rng.sample(codes, rng.choices((1, 2, 3), (55, 32, 13))[0])):
            species.append([order_id, code])
        for task_no, task in enumerate(rng.sample(TASKS, rng.choices((1, 2, 3), (37, 43, 20))[0]), 1):
            ingredient = "glyphosate" if task in {"spray", "cut_and_paint"} else None
            tasks.append([order_id, task_no, task, ingredient])
    return {"site": sites, "work_order": orders, "work_order_species": species, "work_order_task": tasks}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="Write JSON to this file instead of standard output")
    args = parser.parse_args()
    output = json.dumps(generate(), indent=2)
    if args.output:
        args.output.write_text(output + "\n", encoding="utf-8")
    else:
        print(output)
