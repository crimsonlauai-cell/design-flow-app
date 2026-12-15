# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the
label strings this repo's issue tracker actually uses.

| Canonical role    | Label in our tracker | Meaning                                          |
| ----------------- | -------------------- | ------------------------------------------------ |
| `needs-triage`    | `needs-triage`       | Not yet evaluated                                |
| `needs-info`      | `needs-info`         | Waiting on the reporter for more information     |
| `ready-for-agent` | `ready-for-agent`    | Fully specified — an AFK agent can implement it  |
| `ready-for-human` | `ready-for-human`    | Needs a person: a judgement call or real-world verification |
| `wontfix`         | `wontfix`            | Will not be actioned                             |

When a skill mentions a role ("apply the AFK-ready triage label"), use the right-hand column.

## What sends an issue to `ready-for-human` here

Three kinds of work in this project cannot be finished by an agent alone, and an issue that
depends on any of them is `ready-for-human` no matter how well specified it is:

- **Anything on the 用家體驗場 test server.** Deploying the site or API, running SQL in
  phpMyAdmin, and anything over SSH needs the user's own password and their go-ahead for
  each step (docs/TESTENV.md).
- **Anything that needs IT.** New ports or paths, PM2 conflicts, and the UAT/PROD handover
  on the 15th/28th update days.
- **Print output.** A4 pagination can only be judged in Chrome's print preview by a person
  looking at it.

## Status: not yet connected

The repo has no GitHub remote yet — see `docs/agents/issue-tracker.md`. Until it does, every
`gh issue edit --add-label` will fail, and that is expected rather than a misconfiguration.
None of these labels exist on a remote yet; create them with `gh label create <name>` after
the first push.
