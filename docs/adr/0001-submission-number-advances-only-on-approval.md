# Submission numbers advance only on Approval, and are not ours to generate

A Submission's number is its place in the **building's** statutory sequence with the
authority — 1st Submission, 1st Amendment, 2nd Amendment, and so on — not a count of how
many times we have submitted. Two consequences follow, and both are easy to get wrong.

**The number advances only after an Approval.** If the 5th Amendment comes back
Disapproved or is Withdrawn, the next round is *another* 5th Amendment, distinguished as
"5th Amendment (2nd attempt)". Only an Approval earns the right to the next number. So a
Package can legitimately hold several Submissions with the same number, and the app must
not treat the number as unique or auto-increment it on conclusion.

**The starting number is inherited, not 1.** We are often engaged part-way through a job
that another firm began, so our very first Submission on a Package may already be, say,
the 2nd Amendment. The app must therefore let the user state the number freely and must
never assume the first Submission it sees is the 1st.

## Consequences

- The Submission's **name** carries both the number and the attempt, and remains the unique
  identifier within a Package. No separate attempt field or synthetic key is needed.
- Any validation that "the next submission must be the next number", or that seeds a new
  Package with "1st Submission", would be wrong. There is no derivable next number —
  the user supplies it.
- Counting Approvals is meaningful; counting Submissions is not a measure of progress,
  because repeated attempts inflate it.
