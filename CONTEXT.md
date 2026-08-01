# Design Flow

Tracks an engineering design submission from internal draft, through the consultant, to
statutory approval by a Hong Kong authority — and produces the ISO 9001 audit documents
that accompany it.

## Language

### The work being tracked

**Project**:
A construction job with its own number, client and site — the outermost container.
_Avoid_: Job, site

**Package**:
A scope of works within a Project (Foundation, Pile Cap, ELS, Hoarding…). A container that
holds many Submissions over the life of the Project. A Package is never "completed" —
only a Submission reaches an outcome.
_Avoid_: Submission package (when used to mean a single round), scope

**Submission**:
One round of design documents taken through all three Stages for a Package, named for its
place in the statutory sequence — "1st Submission", "5th Amendment". The unit that carries
a statutory deadline and receives an authority Outcome.
_Avoid_: Amendment (that is only part of the name), issue

**Attempt**:
A repeat of the same Submission number after a non-approval, named in full —
"5th Amendment (2nd attempt)". The number advances only after Approval, so a Disapproval
or Withdrawal is followed by another attempt at the *same* number.

**Submission number**:
The Submission's place in the statutory sequence — 1st Submission, then 1st Amendment,
2nd Amendment, and so on. It belongs to the BUILDING's history with the authority, not to
this company's involvement: taking over a job part-way means the first Submission we make
may already be, say, the 2nd Amendment.

### Reaching an outcome

**Outcome**:
The authority's decision on a Submission: Approval, Disapproval, Withdraw, or
Withdraw and Resubmit.
_Avoid_: Result, verdict, status

**Approved**:
The authority granted approval. The only outcome that counts as the Submission being
successfully finished, and the only one that lets the next Submission take the next number.
_Avoid_: Completed, passed, accepted

**Concluded**:
The Submission has reached a terminal Outcome — Approved, Disapproval, or Withdraw — and
its statutory clock has stopped. A Concluded Submission is not necessarily Approved.
_Avoid_: Completed, closed, finished

**Withdraw and Resubmit**:
A Hong Kong Buildings Department operation: the Submission is pulled back and immediately
re-submitted. It does NOT conclude the Submission — the same Submission continues under a
fresh statutory clock, keeping its whole history.
_Avoid_: Resubmission (alone), restart

**Statutory deadline**:
The date the authority's review window expires, counted from the date the Submission
actually went to the authority. One month normally; two for a 1st Submission or a Major
Amendment. It stops when the Submission is Concluded.
_Avoid_: Due date, SLA date

### Documents

**Report**:
The written design submission (calculations, methodology). Always a separate document from
Drawings — the two are issued together but are never one file.

**Drawings**:
The drawing set. Always a separate document from the Report.

**Version**:
One uploaded revision of a Report or Drawings at a given Stage — `D0`, `SD1`, `R1`, `F1`.
Numbering never repeats or moves backwards, even after a deletion.
_Avoid_: Issue, revision

**Revision**:
The letter a single drawing sheet carries in its own title block — A, B, C. Belongs to the
drawing, not to the Submission, and is copied from the sheet rather than computed.
_Avoid_: Version

**Incoming design material**:
A document received from an outside party (client, consultant, main contractor, site team)
that caused a Submission to be made. The source of the "why" on the Design Change page.
_Avoid_: Input, attachment

### Registers and records

**Record**:
One immutable entry in a Submission's append-only stream — an upload, a comment, a reply,
a completion, an outcome. Never edited in place except to correct its own content; never
deleted without an Admin purge.
_Avoid_: Entry, log, event

**Register**:
A controlled ISO 9001 matrix document: one column per Issue or Decision, one row per
drawing or report, the Revision in each cell. There are two: the Outgoing Register and the
Approval Register.

**Issue** _(in a Register)_:
One dispatch event — a column in a Register, numbered per sheet (`F1`, `E1`, `R1`). It is
NOT a document Version, even though both can read "R1"; the two sequences are independent.
_Avoid_: Version, dispatch

**Approval Register**:
The Register of authority Outcomes for a Package: one column per Decision, holding that
decision's letter and — for an Approval — the drawings that were approved, at the Revision
approved. A Disapproval returns no drawings at all; there is no such thing as a
"disapproved drawing set", so that column carries the letter alone.
_Avoid_: Approval Record

**Decision** _(in the Approval Register)_:
One recorded authority Outcome — a column in the Approval Register, numbered `AR-01`,
`AR-02`. Deliberately unlike a Register Issue number so the two can never be confused.

### Stages

**Stage**:
One of three sequential phases a Submission passes through. A Stage opens only when the
previous one has recorded its completion date.

**Design Stage** _(Stage 1)_:
Internal. Incoming material is logged, a draft is produced, reviewed internally, and an
issue is prepared for the consultant.

**Submission Stage** _(Stage 2)_:
External, with the **consultant** — not the authority. Ends when the documents actually go
to the authority, which is what starts the statutory clock.
_Avoid_: Consultant stage, external stage

**Authority Review Stage** _(Stage 3)_:
Statutory. The authority reviews and returns an Outcome.
_Avoid_: Government stage, approval stage
