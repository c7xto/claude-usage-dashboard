"""Made-up chats, so anyone can try the page (and take screenshots) without real data."""
import random
from datetime import datetime, timedelta

CHATS = [
    ("Build the bakery website", "bakery-site"), ("Fix the checkout button", "bakery-site"),
    ("Photo gallery with zoom", "bakery-site"), ("Write the opening-day newsletter", "bakery-site"),
    ("Recipe app: shopping list", "recipe-app"), ("Recipe app: dark mode", "recipe-app"),
    ("Import grandma's recipes from photos", "recipe-app"), ("Speed up the recipe search", "recipe-app"),
    ("Plan the garden for spring", "garden-planner"), ("Watering reminders", "garden-planner"),
    ("Draw the garden map", "garden-planner"), ("Holiday budget spreadsheet", "family-budget"),
    ("Sort 2,000 bank lines into groups", "family-budget"), ("Explain my electricity bill", "family-budget"),
    ("Learn Spanish: daily quiz", "spanish-quiz"), ("Quiz sounds and animations", "spanish-quiz"),
    ("Weather station on a small computer", "weather-station"), ("Chart a year of rain", "weather-station"),
    ("Space game: first level", "space-game"), ("Space game: enemy ships", "space-game"),
    ("Space game: high scores", "space-game"), ("Find the bug that eats memory", "space-game"),
    ("Rename 800 holiday photos", "photo-tools"), ("Make a slideshow with music", "photo-tools"),
    ("Tidy up my notes", "notes"), ("Summarise the book club book", "notes"),
    ("Prepare the science fair poster", "science-fair"), ("Volcano simulation", "science-fair"),
    ("Football team line-up tool", "team-sheet"), ("Season results table", "team-sheet"),
]
TOOLS = [("Bash", 30), ("Read", 26), ("Edit", 20), ("Grep", 9), ("Write", 6), ("Glob", 5), ("WebSearch", 3),
         ("Agent", 2), ("mcp__browser__screenshot", 4), ("mcp__browser__click", 3)]
MODELS = ["claude-opus-5-6"] * 9 + ["claude-sonnet-5-6"] * 6 + ["claude-fable-5-2"] * 2 + ["claude-haiku-5-5"] * 2


def fill(store, now=None, days=300, seed=7):
    rnd, now = random.Random(seed), now or datetime.now()
    steps, tools, titles, n = [], [], [], 0
    for age in range(days, -1, -1):
        day = (now - timedelta(days=age)).replace(minute=0, second=0, microsecond=0)
        busy = (0.35 if day.weekday() > 4 else 1) * (1.15 - age / days) * rnd.uniform(0.3, 1.5)
        for _ in range(round(busy * 7)):
            title, project = rnd.choice(CHATS)
            n += 1
            chat, size = f"demo-{n}", rnd.randint(34000, 62000)
            model = rnd.choice(MODELS)
            at = day.replace(hour=min(23, max(6, int(rnd.gauss(14, 3.6)))), minute=rnd.randint(0, 59))
            titles.append((chat, title, 3))
            for i in range(int(rnd.lognormvariate(3.35, 0.85)) + 3):
                helper = rnd.random() < 0.16
                pause = 5400 if rnd.random() < 0.012 else rnd.randint(8, 150)
                at += timedelta(seconds=pause)
                if at > now:
                    break
                fresh = size if i == 0 or pause > 3600 else rnd.randint(400, 7500)
                size += 0 if fresh == size else fresh
                if size > 260_000:  # a long chat gets shortened, as Claude Code does
                    size = fresh = 40_000
                key = f"{chat}-{i}"
                steps.append((key, chat, at.timestamp(), "claude-haiku-5-5" if helper else model, project, int(helper),
                              rnd.randint(2, 40), int(rnd.lognormvariate(6.1, 0.9)), size - fresh, 0, fresh,
                              int(rnd.random() < 0.01), 0, 0))
                if rnd.random() < 0.8:
                    tools.append((key, key, rnd.choices(*zip(*TOOLS))[0]))
    # Three chats that are working right now.
    for i, (title, project) in enumerate(CHATS[2:5]):
        chat, size, count = f"demo-now-{i}", 30_000, 90 - 25 * i
        titles.append((chat, title, 3))
        for j in range(count):
            fresh = rnd.randint(800, 5200)
            size += fresh
            at = now.timestamp() - (count - j) * 30 - i * 45
            steps.append((f"{chat}-{j}", chat, at, MODELS[i * 9], project, int(j % 6 == 5), 5,
                          int(rnd.lognormvariate(6.1, 0.9)), size - fresh, 0, fresh, 0, 0, 0))
            tools.append((f"{chat}-{j}", f"{chat}-{j}", rnd.choices(*zip(*TOOLS))[0]))
    store.add(steps, tools, titles)
    store.progress["at"] = now.timestamp()
