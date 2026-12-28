"""Generate fictional sites, work orders and work logs as JSON."""
import argparse
from datetime import date, timedelta
import json
from math import cos, pi, radians, sin
from pathlib import Path
import random

from pipeline.species import SPECIES

PUBLIC = Path(__file__).resolve().parents[1] / "data/public"
ASSETS = ("waterway", "wetland", "drain", "retarding_basin", "treatment_plant", "pump_station")
# Each task, how often it is chosen (rounded, illustrative) and the activity its work logs record.
TASKS = {
    "spray": (70, "chemical_spray"),
    "hand_removal": (35, "hand_weeding"),
    "slashing": (35, "brushcutting"),
    "cut_and_paint": (15, "cut_and_paint"),
    "planting": (10, "planting"),
    "litter_removal": (10, "litter_removal"),
    "watering": (10, "watering"),
}
# The invented client. Every sample site belongs to it.
CLIENT = "Cristobal-Eco-Lab"
NOTES = {
    "chemical_spray": ("Spot sprayed regrowth along the edge.", "Sprayed the marked patches. Check again in six weeks."),
    "hand_weeding": ("Pulled seedlings between the plantings.", "Hand weeded the wet ground where spraying does not suit."),
    "brushcutting": ("Cut long growth back from the track.", "Brushcut around the tree guards."),
    "cut_and_paint": ("Cut and painted woody stems on the upper bank.", "Treated the larger stems. Seedlings remain."),
    "planting": ("Planted tubestock and fitted guards.", "Filled gaps in the earlier planting."),
    "litter_removal": ("Cleared litter before the weed work.", "Removed litter caught along the edge."),
    "watering": ("Watered the new plants.", "Watered the plants and reset loose guards."),
}
STATUS = ("planned", "in_progress", "completed", "cancelled")
REFERENCE = date(2026, 5, 1)


def in_ring(x, y, ring):
    inside = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:]):
        if (ay > y) != (by > y) and x < ax + (bx - ax) * (y - ay) / (by - ay):
            inside = not inside
    return inside


def largest_polygon(polygons):
    # Sample across the largest component, which keeps island sites on substantial land.
    def area(ring):
        return abs(sum(ax * by - bx * ay for (ax, ay), (bx, by) in zip(ring, ring[1:])))

    return max(polygons, key=lambda polygon: area(polygon[0]))


def point_in_council(rng, polygons):
    exterior, *holes = largest_polygon(polygons)
    xs, ys = zip(*exterior)
    west, east, south, north = min(xs), max(xs), min(ys), max(ys)
    for _ in range(10_000):
        x, y = round(rng.uniform(west, east), 5), round(rng.uniform(south, north), 5)
        if in_ring(x, y, exterior) and not any(in_ring(x, y, hole) for hole in holes):
            return x, y
    raise ValueError("Could not sample a point in the council")


def point_near(rng, x, y, polygons):
    """A work area 0.5 to 3 kilometres from the site, in the same council."""
    exterior, *holes = largest_polygon(polygons)
    for _ in range(100):
        distance, angle = rng.uniform(500, 3000) / 111_320, rng.uniform(0, 2 * pi)
        east = round(x + distance * cos(angle) / cos(radians(y)), 5)
        north = round(y + distance * sin(angle), 5)
        if in_ring(east, north, exterior) and not any(in_ring(east, north, hole) for hole in holes):
            return east, north
    return x, y


def generate_logs(sites, orders, tasks, polygons):
    """Daily logs for work that has started. An order in progress has logs for its first task only."""
    rng = random.Random(20261229)
    places = {site[0]: site for site in sites}
    planned = {}
    for order_id, _, task, _ in tasks:
        planned.setdefault(order_id, []).append(TASKS[task][1])
    logs = []
    for order_id, site_id, _, _, scheduled, status, _ in orders:
        if status not in ("in_progress", "completed"):
            continue
        activities = planned[order_id] if status == "completed" else planned[order_id][:1]
        start = date.fromisoformat(scheduled) + timedelta(days=rng.randint(0, 10))
        x, y = places[site_id][3:5]
        for activity in activities:
            # New plants are watered on several visits. Other work takes a day or two in a row.
            visits, gap = (rng.randint(2, 5), 7) if activity == "watering" else (rng.choices((1, 2, 3), (65, 25, 10))[0], 1)
            point = point_near(rng, x, y, polygons[site_id])
            for visit in range(visits):
                worked = start + timedelta(days=visit * gap)
                if worked > REFERENCE:
                    break
                people = rng.choices((2, 3, 4, 5), (30, 30, 25, 15))[0]
                logs.append([order_id, worked.isoformat(), activity, people, people * rng.choice((2, 3, 4, 6, 7.5)),
                             rng.choice(NOTES[activity]), *point])
    logs.sort(key=lambda row: (row[1], row[0], row[2]))
    return [[f"L{number:05}", *row] for number, row in enumerate(logs, 1)]


def generate(public=PUBLIC):
    rng = random.Random(20251231)
    features = json.loads((public / "councils.geojson").read_text(encoding="utf-8"))["features"]
    councils = sorted(features, key=lambda feature: feature["properties"]["lga_code"])
    weights = [rng.randint(1, 12) ** 2 for _ in councils]
    allocations = councils + rng.choices(councils, weights, k=240 - len(councils))
    rng.shuffle(allocations)
    sites, polygons = [], {}
    for number, feature in enumerate(allocations, 1):
        x, y = point_in_council(rng, feature["geometry"]["coordinates"])
        prefix = rng.choice(("Wattleglass", "Copperfern", "Paperwing", "Silverreed", "Moss Lantern"))
        asset = rng.choice(ASSETS)
        name = f"{prefix} {asset.replace('_', ' ').title()} {number:03}"
        sites.append([f"S{number:04}", name, asset, x, y, CLIENT])
        polygons[f"S{number:04}"] = feature["geometry"]["coordinates"]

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
        # A weighted draw without repeats: a common task tends to get a higher key.
        ranked = sorted(TASKS, key=lambda task: rng.random() ** (1 / TASKS[task][0]), reverse=True)
        for task_no, task in enumerate(ranked[:rng.choices((1, 2, 3), (37, 43, 20))[0]], 1):
            ingredient = "glyphosate" if task in {"spray", "cut_and_paint"} else None
            tasks.append([order_id, task_no, task, ingredient])
    return {"site": sites, "work_order": orders, "work_order_species": species, "work_order_task": tasks,
            "work_log": generate_logs(sites, orders, tasks, polygons)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="Write JSON to this file instead of standard output")
    args = parser.parse_args()
    output = json.dumps(generate(), indent=2)
    if args.output:
        args.output.write_text(output + "\n", encoding="utf-8")
    else:
        print(output)
