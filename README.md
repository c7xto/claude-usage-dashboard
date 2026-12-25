<div align="center">

<img src="docs/banner.svg" alt="Claude Usage Dashboard, with stacks of falling books" width="100%">

### See what Claude Code does for you, in pictures you can count.

[![tests](https://github.com/c7xto/claude-usage-dashboard/actions/workflows/tests.yml/badge.svg)](https://github.com/c7xto/claude-usage-dashboard/actions/workflows/tests.yml)
![Python 3.9 or newer](https://img.shields.io/badge/Python-3.9%20or%20newer-2360b0)
![Nothing else to install](https://img.shields.io/badge/nothing%20else%20to%20install-159a80)
[![MIT licence](https://img.shields.io/badge/licence-MIT-e0452f)](LICENSE)

**[Start it](#start-it)** &nbsp;&nbsp; **[What you see](#what-you-see)** &nbsp;&nbsp; **[Privacy](#your-chats-stay-with-you)** &nbsp;&nbsp; **[Questions](#questions)**

</div>

<br>

<img src="docs/tour.webp" alt="A short tour: stacks of books for each day, coins, people, the list of chats, and the switch from light to dark" width="100%">

Claude Code keeps a record of every chat on your computer. This dashboard reads those records and shows you what the work was worth, where the money goes, and how to use less.

There are no hard words and no charts to study. One book is some money. More books, more money.

> The pictures on this page show **made-up chats**. Yours will show your own.

## Start it

**You need two things:** [Claude Code](https://code.claude.com), used at least once, and [Python](https://www.python.org/downloads/), which is free.

1. **Get the files.** Press the green **Code** button at the top of this page, then **Download ZIP**. Unzip it.
2. **Open it.**

   | Your computer | Do this |
   | :-- | :-- |
   | **Windows** | Double-click `start-windows.bat` |
   | **Mac** | Double-click `start-mac.command` |
   | **Linux** | Run `python3 start.py` in the folder |

3. **Look.** Your browser opens the page by itself. Keep the small black window open while you use it.

<details>
<summary><b>I like the command line</b></summary>

```bash
git clone https://github.com/c7xto/claude-usage-dashboard.git
cd claude-usage-dashboard
python start.py
```

On a Mac or Linux, write `python3` instead of `python`.

</details>

**Just want to look around?** This shows made-up chats and leaves yours alone:

```bash
python start.py --demo
```

### The first time

The first start reads all your old chats. That can take a few seconds or a few minutes, and there is something to watch while it works. After that it only reads what is new.

<img src="docs/reading.webp" alt="Pages fly into an open book, and books pile up as the reading goes on" width="100%">

## What you see

Seven pages. Each one starts with its answer in one sentence, and a picture you can count.

### Week: what is left, and what used it up

A glass that empties while Claude works, with about how much is left and when it fills up again.

<img src="docs/glass.webp" alt="Liquid pours into a glass and settles at 12%, next to what is left in dollars and steps" width="100%">

Under it:

- **Day by day.** One small glass for each day, so you see which day used the most.
- **When will it be empty?** At the speed of the last hour, the last day and the whole week. The page can warn you at 25%, 10% and 5%.
- **What used it up.** The chats that took the most of your week, of the last 24 hours, or of the last hour.
- **Working right now.** The chats that are busy at this moment, and which of them got too long.
- **Earlier weeks.** How much Claude did in the weeks before.

<img src="docs/week.webp" alt="Eight small glasses for the days of the week, when the week will be empty, and the chats that used it up" width="100%">

Claude does not write down how much of your plan is left. So you type the percentage it shows you once, and the glass follows your work from there.

### Work: how much Claude did

One book is a fixed amount of money, and the page tells you how much. The colour shows which Claude did the work. Choose today, 7 days, 30 days, all time, or your own days. **Click a pile to open that day.** You can also count steps, words or tokens instead of money.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/top-dark.webp">
  <img src="docs/top-light.webp" alt="A stack of books for each of the last 7 days" width="100%">
</picture>

Below the books: how many chats and steps, what one step costs, how long Claude worked, and whether that is more or less than before. Then your projects, and the Claudes who did the work.

### Money: where it goes

A hundred coins, sorted by what they paid for. Next to that, what the same work would cost with one Claude only, and today's prices.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/money-dark.webp">
  <img src="docs/money-light.webp" alt="100 coins in four colours, the same work with one Claude, and the prices" width="100%">
</picture>

### Save: tips from your own chats

Very long chats, long breaks and small jobs on a strong Claude all cost extra. Each tip names the chat, says what it could save, and tells you what to do. Type what you pay each month to see if your plan is worth it.

<img src="docs/save.webp" alt="Tips on a yellow panel, three kinds of waste counted in coins, and the chats where most could be saved" width="100%">

### Chats: the few that cost the most

How much of the money your biggest chats took. Find a chat by name, sort the list, or save it as a spreadsheet. Click any chat to see how it grew, what it cost, its most expensive steps, and what Claude did in it.

<table>
<tr>
<td width="69%"><img src="docs/chat.webp" alt="One chat: how long it got, and what the money went on"></td>
<td width="31%"><img src="docs/phone.webp" alt="The same dashboard in a narrow window, with the seven pages at the bottom"></td>
</tr>
</table>

### Habits: when you work with Claude

Your busiest hours, your last 12 months in one picture, what Claude did, and how many chats worked at the same time.

<img src="docs/habits.webp" alt="Squares for every hour of the week and for every day of the year" width="100%">

### Tokens: every one of them

How many tokens were read again, saved, written or new, for each day, chat, project or Claude. The words are explained at the bottom.

<img src="docs/tokens.webp" alt="Pages that show four kinds of tokens, and a table with the tokens of each day" width="100%">

### And also

| | |
| :-- | :-- |
| **Any currency** | Dollars, euros, rupees, dirhams and 150 more. The page remembers your choice |
| **Light and dark** | A switch at the top. The page remembers your choice |
| **Hide names** | Turns names into "Chat 1" and "Project 1", so you can share a screenshot |

## Is this my bill?

**No.** It shows what the work would cost at [Anthropic's public prices](https://platform.claude.com/docs/en/about-claude/pricing). If you have a monthly plan, you pay the plan price and nothing more.

What is left of your week is an estimate too. The real number is in [Claude's settings](https://claude.ai/settings/usage).

## Your chats stay with you

- The page opens only on **your computer**. Other computers and other websites cannot read it.
- It **sends nothing about you** to anyone. There are no accounts, no cookies and no tracking.
- With US dollars it never uses the internet. If you choose **another currency**, it asks a [free public list](https://github.com/fawazahmed0/exchange-api) for exchange rates, at most once a day. If that fails, it uses the rates that came with it.
- It **never changes** your Claude Code records. It only reads them.
- It keeps a small copy of the numbers, with chat names, project names and dates, in a folder called `.claude-usage-dashboard` in your home folder. Delete that folder and the copy is gone.

## How it works

```mermaid
flowchart LR
    A["Claude Code<br>keeps a record<br>of each chat"] --> B["The dashboard<br>reads what is new"]
    B --> C["Numbers saved<br>on your computer"]
    P["prices.json"] --> D
    C --> D["The page in<br>your browser"]
```

Claude forgets everything between steps, so it reads the whole chat again before each one. That is why a long chat costs much more than a short one, even if you ask for the same thing.

<details>
<summary><b>How the money is worked out</b></summary>

<br>

Each step in the records says how many tokens were read, saved to memory, read from memory, and written. Each kind has its own price in [`app/prices.json`](app/prices.json):

| What happened | Price |
| :-- | :-- |
| New text read | The normal reading price |
| Saved to memory for 5 minutes | 1.25 times the reading price |
| Saved to memory for 1 hour | 2 times the reading price |
| Read again from memory | The low re-reading price |
| Text written | The writing price |
| A web search | 1 cent |
| Fast mode | 2 times the price |
| US-only processing | 1.1 times the price |

Claude Code often writes the same step several times. The dashboard counts it once.

A model that is not in the price list counts as $0 and is shown as "price unknown".

</details>

<details>
<summary><b>How the glass is measured</b></summary>

<br>

If Claude says you used 88% of the week, and your records say that work was worth $88, then 1% is worth $1 and about $12 is left. Every step after that is taken off.

Claude only gives a round number, so the page also shows the lowest and highest it can be. A reading near 100% is more exact than one near 0%.

One percent is not worth the same every week, so a number from this week counts more than the older ones. "When will it be empty?" divides what is left by the money used in each hour.

It cannot see work on other computers or in normal Claude chats, which use the same plan. Anthropic does not say exactly how it counts, so type a new number now and then.

</details>

<details>
<summary><b>How the savings are worked out</b></summary>

<br>

| What | What counts |
| :-- | :-- |
| Very long chats | Reading again the part of a chat above 200,000 tokens (about 150,000 words) |
| Long breaks | Saving a chat again after more than an hour without a step |
| Small jobs | Chats of up to 15 steps that ran on Opus or Fable, compared with the price of the newest Sonnet |

These three never count the same money twice. The tips can overlap, because one change often helps in two ways.

They are estimates of the most you could save. Some of that work was useful, and a new chat also costs a little to start.

</details>

<details>
<summary><b>What is in the folder</b></summary>

<br>

| File | What it does |
| :-- | :-- |
| `start.py` | Starts everything |
| `app/engine.py` | Reads the records and does the sums |
| `app/glass.py` | Works out what is left of the week |
| `app/week.py` | Finds what used the week up, day by day and chat by chat |
| `app/prices.json` | The prices |
| `app/rates.py`, `app/rates.json` | The exchange rates |
| `app/server.py` | Shows the page to your browser |
| `app/demo.py` | Makes the made-up chats |
| `app/web/` | The page itself |
| `tests/` | Checks that the sums are right |

</details>

## Questions

<details>
<summary><b>It says Python is missing</b></summary>

<br>

Get it at [python.org/downloads](https://www.python.org/downloads/). On Windows, tick **Add python.exe to PATH** while installing. Then start the dashboard again.

</details>

<details>
<summary><b>My Mac will not open the file</b></summary>

<br>

Macs block files from the internet at first. Open **Terminal**, type `python3 ` with a space after it, drag `start.py` into the window, and press Enter.

</details>

<details>
<summary><b>It finds no chats</b></summary>

<br>

It reads chats from **Claude Code**: the terminal, the code editors and the Code tab of the desktop app. Normal chats on claude.ai are not saved on your computer, so it cannot see them.

If your records are somewhere else, name the folder:

```bash
python start.py --folder "path/to/projects"
```

</details>

<details>
<summary><b>Why does it only go back a few weeks?</b></summary>

<br>

Claude Code deletes old records after a while. The dashboard keeps the numbers it has already read, so start it now and then and your history will grow.

</details>

<details>
<summary><b>Another program uses the same address</b></summary>

<br>

Choose another number:

```bash
python start.py --port 9000
```

</details>

<details>
<summary><b>A price changed, or a new Claude came out</b></summary>

<br>

Open `app/prices.json` in any text editor, change the number or copy a line for the new model, and start the dashboard again. All your old numbers are worked out again with the new prices. If you do this, please send it here too, so everyone gets it.

</details>

<details>
<summary><b>Which exchange rate does it use?</b></summary>

<br>

Today's rate, for everything, also for work you did last month. The page shows the rate and its date under **What Claude costs**. Your bank may use a slightly different one.

</details>

<details>
<summary><b>How do I stop it or remove it?</b></summary>

<br>

To stop it, close the small black window. To remove it, delete the folder you unzipped and the `.claude-usage-dashboard` folder in your home folder.

</details>

## Help make it better

Found a mistake or a word that is hard to understand? [Tell me](https://github.com/c7xto/claude-usage-dashboard/issues). If you change the code, run the checks first:

```bash
python -m unittest discover -s tests
```

## Thanks

The pictures follow [Isotype](https://en.wikipedia.org/wiki/Isotype_(picture_language)), a way of drawing numbers from the 1920s. Its rule is simple: show a bigger number with more pictures, not with a bigger picture. The letters are [Figtree](https://github.com/erikdkennedy/figtree), under its own [open licence](app/web/figtree-LICENSE.txt). The exchange rates come from the free [exchange-api](https://github.com/fawazahmed0/exchange-api).

Free to use under the [MIT licence](LICENSE). Made by the community. Not made or approved by Anthropic.
