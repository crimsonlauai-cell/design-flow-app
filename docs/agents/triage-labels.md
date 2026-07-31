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

- **Anything that writes to the live Google Drive or Sheet.** The backend is the user's real
  production data — there is no test tenant. An agent may read it, never seed it.
- **Apps Script deployment.** A scope change needs a NEW deployment, not an update, and only
  the account owner can do that.
- **Print output.** A4 pagination can only be judged in Chrome's print preview by a person
  looking at it.

## Status: not yet connected

The repo has no GitHub remote yet — see `docs/agents/issue-tracker.md`. Until it does, every
`gh issue edit --add-label` will fail, and that is expected rather than a misconfiguration.
None of these labels exist on a remote yet; create them with `gh label create <name>` after
the first push.
