"""Generate fictional sites, work orders and work logs as JSON."""
import argparse
from collections import Counter
from datetime import date, timedelta
import json
import os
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
# Invented mixing rates, in millilitres per litre. Example only, not application advice.
INGREDIENTS = {"glyphosate": 5, "triclopyr": 3, "fluroxypyr": 4}
MARKER_DYE = 2
PAST_DAYS = 485
# The static demo has its own seed. Change it if the local review finds a location collision.
DEMO_SEED = 20270109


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


def generate_logs(sites, orders, tasks, polygons, habits, reference):
    """Daily logs for work that has started. An order in progress has logs for its first task only."""
    rng = random.Random(20261229)
    places = {site[0]: site for site in sites}
    planned, visits_so_far = {}, Counter()
    for order_id, _, task, ingredient in tasks:
        planned.setdefault(order_id, []).append((TASKS[task][1], ingredient))
    logs = []
    for order in orders:
        order_id, site_id, scheduled, status = order[0], order[1], order[4], order[5]
        if status not in ("in_progress", "completed"):
            continue
        habit = habits[site_id]
        # Effort drifts slowly at each site, up or down, so repeat visits can be compared.
        effort = habit["effort"] * habit["trend"] ** visits_so_far[site_id]
        cover = habit["cover"] * habit["trend"] ** (2 * visits_so_far[site_id])
        visits_so_far[site_id] += 1
        activities = planned[order_id] if status == "completed" else planned[order_id][:1]
        start = date.fromisoformat(scheduled) + timedelta(days=rng.randint(0, 10))
        x, y = places[site_id][3:5]
        for activity, ingredient in activities:
            # New plants are watered on several visits. Other work takes a day or two in a row.
            visits, gap = (rng.randint(2, 5), 7) if activity == "watering" else (rng.choices((1, 2, 3), (65, 25, 10))[0], 1)
            point = rng.choice(habit["areas"]) if "areas" in habit else point_near(rng, x, y, polygons[site_id])
            for visit in range(visits):
                worked = start + timedelta(days=visit * gap)
                if worked > reference:
                    break
                people = habit["people"]
                daily = min(7.5, max(1, round(2 * effort * rng.uniform(0.85, 1.15)) / 2))
                logs.append([order_id, worked.isoformat(), activity, people, people * daily,
                             rng.choice(NOTES[activity]), *point, ingredient, round(min(cover, 90))])
    logs.sort(key=lambda row: (row[1], row[0], row[2]))
    chemicals, species = [], []
    for number, row in enumerate(logs, 1):
        log_id, (order_id, worked, _, _, hours, _, _, _, ingredient, cover) = f"L{number:05}", row
        species.append([log_id, order_id, cover])
        if ingredient:
            mix = max(5, round(hours * rng.uniform(2, 6)))
            for name, rate in ((ingredient, INGREDIENTS[ingredient]), ("marker dye", MARKER_DYE)):
                chemicals.append([f"C{len(chemicals) + 1:05}", order_id, log_id, worked, name, mix, rate, "ml"])
    return [[f"L{number:05}", *row[:8]] for number, row in enumerate(logs, 1)], species, chemicals


def generate(public=PUBLIC, reference=None):
    """The sample follows the calendar: work before the reference date is done, and later work is planned."""
    reference = reference or date.today()
    demo = os.getenv("TENGU_MODE", "server") == "static"
    site_count, history = (150, 1095) if demo else (240, PAST_DAYS)
    rng = random.Random(DEMO_SEED if demo else 20251231)
    areas = random.Random(DEMO_SEED + 1)
    features = json.loads((public / "councils.geojson").read_text(encoding="utf-8"))["features"]
    councils = sorted(features, key=lambda feature: feature["properties"]["lga_code"])
    weights = [rng.randint(1, 12) ** 2 for _ in councils]
    allocations = councils + rng.choices(councils, weights, k=site_count - len(councils))
    rng.shuffle(allocations)
    codes = [row[0] for row in SPECIES]
    sites, polygons, habits = [], {}, {}
    for number, feature in enumerate(allocations, 1):
        site_id = f"S{number:04}"
        x, y = point_in_council(rng, feature["geometry"]["coordinates"])
        prefix = rng.choice(("Wattleglass", "Copperfern", "Paperwing", "Silverreed", "Moss Lantern"))
        asset = rng.choice(ASSETS)
        name = f"{prefix} {asset.replace('_', ' ').title()} {number:03}"
        sites.append([site_id, name, asset, x, y, f"Demo client {(number - 1) % 8 + 1:02}" if demo else CLIENT])
        polygons[site_id] = feature["geometry"]["coordinates"]
        # A weighted draw without repeats: a common task tends to get a higher key.
        ranked = sorted(TASKS, key=lambda task: rng.random() ** (1 / TASKS[task][0]), reverse=True)
        habits[site_id] = {
            "months": rng.choices((1, 2, 3, 6), (38, 32, 22, 8) if demo else (10, 30, 40, 20))[0],
            "species": rng.sample(codes, rng.choices((1, 2, 3), (45, 38, 17))[0]),
            "tasks": ranked[:rng.choices((1, 2, 3), (17, 48, 35) if demo else (37, 43, 20))[0]],
            "ingredient": rng.choice(tuple(INGREDIENTS)), "people": rng.choices((2, 3, 4, 5), (30, 30, 25, 15))[0],
            "effort": rng.uniform(3, 7), "trend": rng.uniform(0.86, 1.04), "cover": rng.uniform(15, 60),
        }
        if demo:
            # Repeat visits return to the same two work areas, so the published locations are few and can be reviewed.
            habits[site_id]["areas"] = [point_near(areas, x, y, polygons[site_id]) for _ in range(2)]

    descriptions = (
        "Inspect the marked patches beside the access track.",
        "Work around the revegetation plots and check the outer edge.",
        "Follow up regrowth along the lower bank.",
        "Check isolated patches near the western maintenance path.",
    )
    # Every site has a contract that repeats. Some sites also have reactive work, mostly in spring and summer.
    due = []
    for site in sites:
        gap = habits[site[0]]["months"] * 30
        offset = rng.randint(1, gap)
        while offset > -history:
            due.append((reference + timedelta(days=offset + rng.randint(-4, 4)), site[0], "planned_maintenance"))
            offset -= gap
    days = [reference - timedelta(days=offset) for offset in range(history)]
    season = (6, 4, 4, 3, 2, 1, 1, 2, 5, 8, 9, 8)
    reactive = max(0, 4000 - len(due)) if demo else 240
    for scheduled in rng.choices(days, [season[day.month - 1] for day in days], k=reactive):
        due.append((scheduled, rng.choice(sites)[0], "reactive"))
    orders, species, tasks = [], [], []
    for index, (scheduled, site_id, order_type) in enumerate(sorted(due), 1):
        order_id, habit = f"W{index:04}", habits[site_id]
        age = (reference - scheduled).days
        shares = (100, 0, 0, 0) if age < 0 else (3, 3, 90, 4) if age > 30 else (25, 44, 26, 5)
        status = rng.choices(STATUS, shares)[0]
        planned = order_type == "planned_maintenance"
        chosen = habit["tasks"] if planned else habit["tasks"][:1]
        orders.append([order_id, site_id, "Cristobal-Eco-Lab", order_type, scheduled.isoformat(), status, rng.choice(descriptions),
                       f"P{site_id[1:]}" if planned else None, (scheduled + timedelta(days=28)).isoformat(),
                       round(habit["people"] * habit["effort"] * len(chosen)), habit["months"] if planned else None])
        for code in sorted(habit["species"] if planned else habit["species"][:1]):
            species.append([order_id, code])
        for task_no, task in enumerate(chosen, 1):
            tasks.append([order_id, task_no, task, habit["ingredient"] if task in {"spray", "cut_and_paint"} else None])
    logs, log_species, chemicals = generate_logs(sites, orders, tasks, polygons, habits, reference)
    targets = {}
    for order_id, code in species:
        targets.setdefault(order_id, []).append(code)
    log_species = [[log_id, code, cover] for log_id, order_id, cover in log_species for code in targets[order_id]]
    return {"site": sites, "work_order": orders, "work_order_species": species, "work_order_task": tasks,
            "work_log": logs, "work_log_species": log_species, "chemical_use": chemicals}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="Write JSON to this file instead of standard output")
    args = parser.parse_args()
    output = json.dumps(generate(), indent=2)
    if args.output:
        args.output.write_text(output + "\n", encoding="utf-8")
    else:
        print(output)
