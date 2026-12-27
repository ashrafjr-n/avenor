---
name: new-project
title: New project
description: Start a new project for the owner, from idea to a first working slice. Use when the owner says "new project" or describes something that does not exist yet.
---
# Starting a new project

1. **Understand.** Who is it for, what is the one thing it must do well, and what does the first usable version leave out? Ask at most three short questions, only those whose answer changes the build. Fill the rest with sensible defaults and say them.
2. **Challenge it.** In a few lines: the biggest risk, whether something existing already solves it, and the smallest version that proves it.
3. **Plan on one page.** Goal, what is in, what is out, stack with a one-line reason, main data, 3 to 6 stages where each ends in something the owner can try. Get the owner's yes before creating files.
4. **Stack.** Prefer what the owner already uses well: look at their other projects, or ask once. A simple page may need no framework. Check current versions.
5. **Create** `<short-english-name>` in the folder that holds the owner's projects. Never write into an existing folder that has content. Run `git init`. Write a `CLAUDE.md` under 100 lines with facts only: what it is, how to run it, structure, decisions.
6. **First slice.** One thin path that works from screen to data. No empty folders, no "for later" code.
7. **Hand over.** Open the result for the owner, and say what to try and what comes next.
