# AVENOR: a Claude Code agent team with a project manager

**Many minds. One direction.**

![AVENOR, a Claude Code agent team: a project manager, five specialists and a reviewer](docs/cover.png)

AVENOR is an open source [Claude Code](https://code.claude.com/docs) plugin that gives you a software team of seven AI agents, led by a project manager. You talk to the manager, who questions weak ideas, plans the work, hands it to the right specialist (frontend, backend, database, security or deploy) and answers for the result. After a significant change, a reviewer who did not write the code tries to break it, as a QA engineer would.

It is for developers who want one multi-agent team they can talk to, not a folder of subagents to choose from. It also runs as a small app on your own computer.

[العربية](README.ar.md)

![An AVENOR session: the manager fixes a data leak, and the reviewer checks it](docs/office.png)

*A real session. Asked to close a leak, the manager proved it with a failing test and fixed it. The reviewer then found an older sign-in bug nobody had asked about.*

## The team

| Member | Works on | Model |
|---|---|---|
| **Manager** | Project manager: plans, decides, hands out work, checks results, refuses weak ideas | Opus |
| **Frontend** | Pages, components, motion, right to left layouts | Sonnet |
| **Backend** | Logic, APIs, engines, integrations | Sonnet |
| **Database** | PostgreSQL and Supabase, schema, migrations, slow queries, data safety | Sonnet |
| **Cyber Security** | Login, permissions, hardening | Sonnet |
| **Deploy** | Hosting, CI/CD, speed, SEO | Sonnet |
| **Reviewer** | Code review and QA: tries to break the work, never edits it | Opus |

Opus decides and reviews, Sonnet builds. The manager may move one hard task to Opus, or a tiny one to Haiku.

## Two ways to use it

| | Plugin | Office app |
|---|---|---|
| Where | Inside Claude Code | In your browser, on your computer |
| You need | Claude Code, signed in your usual way (subscription or API) | An Anthropic API key, Node 22.9 or newer |
| You get | The team and its skills | The same team, plus sessions, history, settings and token use per member |

The app takes an API key only, because [Anthropic does not allow](https://code.claude.com/docs/en/agent-sdk/overview) other apps to use a Claude subscription login.

### Plugin

Inside Claude Code:

```
/plugin marketplace add ashrafjr-n/avenor
/plugin install avenor@ashrafjr-n
```

Then start a session with the manager:

```bash
claude --agent avenor:manager
```

In a normal session you can also call one member: `ask avenor:reviewer to check my last change`. The plugin adds about 1,600 tokens to every session, so turn it off in `/plugin` when you do not need it.

### Office app

```bash
git clone https://github.com/ashrafjr-n/avenor.git
cd avenor/app
npm install
cp .env.example .env
```

Put your key in `app/.env`, then:

```bash
npm start
```

It opens in your browser and lists the projects that sit beside the `avenor` folder. To use another folder, set `OFFICE_PROJECTS` in `app/.env`. Tested on macOS. Linux should work but is not tested, and Windows is not supported.

![Settings: model, thinking and skills for each member](docs/settings.png)

## Getting good work out of it

- **Say what you want, not how.** "People can open each other's notes. Fix it with a test, then have the reviewer check it."
- **Let the manager argue.** An objection comes with the reason and another way. You still decide.
- **Teach it your taste.** Fill in [`skills/owner-style/SKILL.md`](skills/owner-style/SKILL.md) with a few sites you like. The frontend member uses it whenever you do not describe a look.
- **Go direct for long back and forth.** In the app, pick a member on the right. The others get short notes on what happened.
- **Mind the cost.** Opening a new member costs roughly 15 to 27 thousand tokens before it does anything, so small fixes stay with the manager.

Two pages the agents built from one Arabic sentence each, with no look described. They had the author's own filled-in style file.

| Manager, coffee roastery | Frontend, carpentry workshop |
|---|---|
| ![Coffee roastery page](docs/coffee.jpg) | ![Carpentry workshop page](docs/carpentry.jpg) |

## Safety

- The members ask before `git push`, deploying, `rm -rf` and production database commands. This is an instruction they follow, not a lock: your Claude Code permission settings are the lock.
- The app listens on `127.0.0.1` only and opens with a private link. Your sessions stay in `data/`, which git ignores. What the agents read is sent to Anthropic, as with any Claude tool.

## Make it yours

`agents/` holds the members, `skills/` their skills, `skills/team-rules` the rules they share, `app/` the office. In the app you can change models, skills and instructions from Settings. Run the tests with `npm test` inside `app/`.

## Questions

**How do I get a project manager agent in Claude Code?**
Install the plugin with the two commands above, then run `claude --agent avenor:manager`. That session is the manager, and it calls the other members when the work needs them.

**Can the manager reject my plan?**
Yes. It says what is wrong, why, and what it would do instead. If the plan is costly to undo, such as one that risks data, money or security, it stops and waits for you. The final decision is always yours.

**Who checks the work?**
The manager checks what each member hands back. The reviewer then reads and tests significant changes, and has no editing tools, so it reports problems and does not quietly fix them.

**How is this different from a collection of subagents?**
Collections give you many separate agents, and you choose which one to call. AVENOR is seven members with one shared set of rules. You talk to the manager, who chooses the member, checks the result and sends weak work back.

**Can I use it with a Claude Pro or Max subscription?**
Yes, with the plugin, inside Claude Code. The app needs an API key.

**Is it cheaper than working with one agent?**
Not for small fixes, because every member has to read before it can work. It tries to keep the cost down: Sonnet builds, Opus only decides and reviews, and one member works at a time unless two are clearly needed.

**When should I use something else?**
For one-line fixes, plain Claude Code is enough. For dozens of agents working in parallel, or for models other than Claude, pick another tool.

**How does it compare with Shura and Dev-Suite?**
They solve different problems. This is from their own pages in December 2026, not from a benchmark.

| | Best when |
|---|---|
| **AVENOR** | You want one small team on a project, with a manager who argues and a separate reviewer |
| [Shura](https://github.com/mm0rsy/shura) | One goal spans several repositories, and each needs its own team |
| [Dev-Suite](https://github.com/claude-dev-suite/claude-dev-suite) | You want a large library of agents and skills set up for your stack, or you also use Cursor, Copilot or Codex |

**Does it work in Arabic?**
Yes. The members answer in the language you write in, and the frontend member knows right to left layouts. The app's buttons are in English.

**Is it related to other projects called Avenor?**
No. This one is the Claude agent team by [ashrafjr-n](https://github.com/ashrafjr-n).

## Licence

[MIT](LICENSE) for this project's own work. The skills copied from others keep their authors' licences, listed with sources and changes in [`skills/SOURCES.md`](skills/SOURCES.md). Icons are from [Lucide](https://lucide.dev/license) (ISC).

An independent project, not made or endorsed by Anthropic.
