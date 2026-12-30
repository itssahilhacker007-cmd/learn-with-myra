# P5A local model readiness

The student process creates one ReadyTeachingModel only when MYRA_STUDENT_RUN and
MYRA_STUDENT_SYNTHETIC_API are enabled. An embedded synthetic server opts in by
passing a fresh localModel. Injecting a teacher takes precedence. Static servers,
module imports and ordinary tests start no preparation.

After the listener binds, idle moves to checking and warming. A bounded /api/ps
snapshot is advisory. The existing loopback provider checks /api/tags for the exact
qwen3.5:4b tag and validates the /api/chat response model. Even a resident runner
must return a valid synthetic structured response before ready. The proof uses
at most 32 output tokens, no learner context, no lease and no database writes.
No polling, keep-alive override or global Ollama configuration change is used.

A request reserves busy before inspecting residency (2 s maximum). Eviction
starts a separate preparation. Where /api/ps is unsupported, proof expires
after four idle minutes. A restart or eviction between status and generation
can still fail the request. The existing 30 s instructional and 120 s provider
deadlines remain in force. Failed generation cannot substitute an uncertainty
template for a committed instructional step. Reviewed navigation remains usable.

An interrupted generation enters draining. After five seconds a single synthetic
probe can prove capacity again. Failed preparations are demand-retried with
exponential backoff capped at 60 seconds. A request that triggers preparation
does not wait for it. Retry generation with a fresh command ID after readiness.
HTTP abort does not prove server-side cancellation. No cross-process scheduler
or durable readiness flag is provided. Shutdown aborts outstanding work and
clears scheduled recovery. Stopped is terminal.

## Local synthetic observation

After npm run build:student, opt in from PowerShell with
`$env:MYRA_P5A_LIVE='1'; node --import tsx tests/instruction/readiness.live.ts`.
The probe runs the TypeScript server with the built dashboard and an isolated
temporary database. It does not unload models or restart Ollama. Check the
initial residency reading before interpreting cold timing.

| Observation | Elapsed |
| --- | ---: |
| Previously measured cold structured inference | 45.959 s |
| Server construction through listening, initially nonresident | 138 ms |
| Dashboard HTML / authenticated progress from startup, both HTTP 200 | 166 / 177 ms |
| Preparation from listening (25 ms observation interval) | 13.998 s |
| First generated turning explanation | 2.938 s |
| Subsequent light explanation, English / Marathi / mixed | 3.039 / 3.921 / 5.861 s |
| Cancel scenario from request start through renewed readiness | 6.375 s |
| Next generated answer | 2.406 s |
| Shutdown | 8 ms |

The cancelled request was interrupted around 200 ms and the revision stayed
unchanged. English repeat on sparse turning evidence returned 422 for
clarification. Light repeat and another example returned approved material
in 23 and 35 ms. Simplification returned guided steps in 36 ms.
One GPU sample showed 2125 of 4096 MiB used and 91% utilization system-wide.
Free system RAM was 2021 MiB at first readiness and 1457 MiB after recovery.
These are single observations, not a controlled speedup, attribution to one
process, or a readiness guarantee. No previous listener timing was available.

Outage, restart, eviction and provider timeout are simulated in readiness.test.ts.
Live verification covers backend HTTP delivery only. Language quality still
requires qualified review. C16 remains partial. Internal synthetic use only.
