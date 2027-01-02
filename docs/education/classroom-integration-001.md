# Classroom integration 001

This internal synthetic build combines backend 25722211adc52b401ddd93ffd6b4ffaa9594dcb5
and frontend ed694840906dbac88746b00cc616279b7dadd4c8.
Their merge is 95d0a4076182d1e2741ea4da3f82ab65b1ecad1f,
tree 6b4684461816bc3e5e5e5d94f31f9aa031d3f0a3.
The common ancestor is 8ac1c48f979cd70ad44ab16b4db0b38c118c6dbf.
No reference copy of MYRA-Classroom.html was located. Visual parity is unverified.

## Run the connected student app

Use the existing Node 24 and project dependencies on Windows. From the repository root in PowerShell run

```powershell
npm run build:student
& .\node_modules\.bin\electron.cmd tests/student-ui/launch-synthetic.cjs
```

The developer entry chooses a new temporary app-data directory before loading
the existing student Electron entry. The printed directory contains synthetic
records for that run and remains on disk after exit. Never use real learner
information. Keys are ephemeral. Each launch uses a fresh learner. The normal
student profile is not used. Use the installed local qwen3.5:4b provider for
generation. If unavailable, use the permitted lesson material.

Open Subjects, Synthetic Science, Fictional lamp and globe model, then Model
light and turning. Select the teaching language before Start learning and Open
classroom. Pick a goal. For prerequisite support choose turning and request help.
To change language choose another topic or language before starting a goal or
after finishing, then create a new session. The outer navigation is English.
Names and descriptions come from the catalog. Material fallback is labeled.
Legacy concept help, classroom questions and eligible English audio remain under
Concepts, hints and audio. Guided responses are text only. Use Activities for
the existing authorized synthetic lamp exercise.

## Instruction boundary

The client calls only the existing canonical GET and POST instruction paths,
with same-origin launch authorization. The board follows the server controls.
On return to an existing session it reads current state. It cancels pending
work on navigation and does not persist drafts, command identities or session
IDs. A fresh renderer cannot discover an old session without a session handle.
Only a lost transport offers one explicit exact retry in memory. Otherwise
recover via GET. A 422 classroom clarification, a 422 ungraded answer and a
temporary generation failure have distinct UI. A new answer after clarification
gets a new ID. Only the server determines grades, progress, assistance and mastery.
The current synthetic contract has no instructional media resources.

## Standalone visual previews

Run `npm run dev:student-preview` at http://127.0.0.1:5174/ for the developer-only
dashboard, draft bilingual lessons, study tools and ungraded Cosmic Adventure.
No launch capability or student database belongs in this preview. Quick Revision,
Exam Intelligence, Exam Preparation Planner and Practice and Question Mode
remain Coming Soon on the connected dashboard.

The map's local identifiers are listed below. Each row still needs reviewed
curriculum scope and exact activity, game, objective and protected definition
bindings. No row is authorized by the existing lamp exercise.

| Preview ID | Presentation | Required reviewed relationship |
| --- | --- | --- |
| sky | Night Sky Observatory | Observation targets and accepted sky patterns |
| light | Light Laboratory | Light and shadow configurations and outcomes |
| solar | Solar System Builder | Planet ordering and placement rules |
| planets | Planet Exploration | Planet properties and comparison prompts |
| moon | Moon Mission | Moon observations and accepted relationships |
| asteroids | Asteroid Explorer | Approved path and movement observations |
| satellite | Satellite Station | Satellite roles and matching rules |
| classification | Cosmic Classification | Category definitions and accepted members |
| preview | Final Challenge | Approved item set and completion rules |

For each, publish a reviewed subject/chapter/topic and objective mapping under
the exact curriculum version and digest, register the activityId/gameId renderer
pair, allowed answer variants, immutable scoring definition and rule version.
Use backend run ownership, exact answer bindings, idempotent completion and
progress authority. Do not translate local interaction counts into learning
evidence. Reviewed language variants, asset manifests, permissions and playback
targets remain pending. Existing curriculum and multimedia contributors' work
has not been modified or implicitly published. No 015E orchestration is included.
