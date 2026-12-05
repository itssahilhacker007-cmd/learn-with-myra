# Student voice integration (internal synthetic development)

The student backend exposes two exact launch-protected POST routes under
/api/education/v1/sessions/:sessionId/voice/. Both require an active owned session.
Recognition is unavailable in the normal runtime. Tests explicitly inject simulated providers.
Whisper has no runtime registration. Live recognition and multilingual accuracy await
a lower-load evaluation with the pinned CPU nightly and authorized audio.

## Mahesh — request and playback

Send transcriptions as audio/wav with exactly one X-MYRA-Input-Language header
(en, mr or mixed). Supply mono PCM16 at 16 kHz, at most 160000 samples and 384 KiB.
The preview returns requestedLanguage, optional detectedLanguage, outcome, optional transcript,
simulated and confirmationRequired. Silence requires retry or text entry. Display uncertain
text for correction, preserving numbers, negation, units and ordering. Always ask before
sending a message or submitting a typed answer with its original questionIssueId.

Send speech as JSON containing only turnId. A successful response contains complete
audio/wav with Content-Language en-US. Keep the original captions visible. Marathi and
mixed responses use text. Missing, expired or protected turns return CONTENT_UNAVAILABLE.
Busy, timeout or provider failure returns a safe error envelope. Use AbortController to
cancel a pending fetch. Stop the local playback source when interrupted. Already delivered
audio cannot be revoked. Stopping playback does not reverse committed learning operations.

## Sanika — operation lifecycle

Associate UI events with a unique operation identifier. Begin a new operation before
listening or requesting recognition. Ignore events from superseded operations. Listening,
confirmation, thinking, interruption and playback belong to the frontend. Backend
recognition and synthesis finish with a preview or complete buffered WAV. Set speaking
on actual playback start, return to idle on end, and interrupt on stop. No timing for
phonemes or visemes is supplied. Microphone remains denied.

## Runtime and evidence boundaries

The fixed Windows helper selects installed Microsoft Zira Desktop. The build copies its
script beside the student bundle. Input is plain text via stdin. Audio stays in bounded
memory (2 MiB); the helper creates no audio file. Cancellation discards the memory buffer. The service
withholds incomplete output and allows one provider at a time with a 20-second deadline.
Teaching commits may register 32 turns for up to 60 seconds. Replays do not renew them.
Ownership, expiry, active assessments and the durable protection epoch are checked again
after synthesis. No transcript/audio logging, external provider or voice database.

Future Whisper evaluation should measure cold start, process peak and whole-system free
RAM with one worker and an outbound restriction. Do not enable it until reviewed with
English, silence, number, negation and authorized Marathi/mixed fixtures. No runtime RAM
threshold is established; the earlier 550 MiB stop was specific to the evaluation.
## Windows speech helper environment

The backend gives the fixed PowerShell process an explicit environment and uses the
validated Windows directory as its working directory. Node 24.19.0 bundles libuv
1.52.1. Its [Windows environment builder](https://github.com/nodejs/node/blob/v24.19.0/deps/uv/src/win/process.c#L645-L764)
copies missing entries from an [11-name list](https://github.com/nodejs/node/blob/v24.19.0/deps/uv/src/win/process.c#L50-L62).

| Child names | Source and purpose |
|---|---|
| SystemRoot, WINDIR | One canonical Windows directory for the executable and OS libraries. Verify its directory identity against the Windows kernel SystemRoot alias. |
| SYSTEMDRIVE | Drive derived from that validated directory. |
| PATH | Only System32 beneath that directory. Supplies a system-only search path and suppresses libuv's inherited PATH. |
| USERPROFILE | Account profile obtained via Node os.userInfo(), independent of the parent variable. Zira selection failed with a substitute system profile. |
| HOMEDRIVE, HOMEPATH, LOGONSERVER, TEMP, USERDOMAIN, USERNAME | Explicit empty entries prevent libuv from filling them with parent data. The observed synthesis path needs none of their parent values. |

Root lookup ignores case and rejects conflicting names or invalid configuration.
Missing configuration yields the public speech-unavailable error. The child receives
no launch credentials, database settings, API keys or parent PowerShell module paths.
Node's coverage propagation is suppressed and permission-model launches fail closed.
This minimizes inherited data. Windows still grants the process its ordinary same-user
filesystem, registry and OS access.

On the development laptop, a controlled child reported exactly the expected names
and comparisons. The built backend generated a complete English WAV from a committed
turn. The direct helper regression also verified oversized output rejection and abort.
