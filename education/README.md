# Educational text prototype

`POST /api/education/chat` accepts a JSON body with `message`, optional `history`, and optional `model`. The default model is `qwen3.5:4b`; `qwen3.5:9b` must be selected explicitly. History is limited to six text messages, and one inference can run at a time. The server returns `explanation`, `model`, `latencyMs`, token counts, and `tokensPerSecond` when Ollama provides timing data.

Example request with synthetic content:

```json
{"message":"Explain 1/2 + 1/4 in one sentence.","model":"qwen3.5:4b"}
```

The provider calls only `http://127.0.0.1:11434/api/tags` and `/api/chat`. It sends `stream: false`, `think: false`, and a 256-token output limit. It never calls the general model router, Gemini session, companion memory, autonomy, or tool executor. The educational route passes no tools and rejects unexpected request fields. Its provider interface permits a later, separately approved provider without changing the route contract.

This is a local backend prototype, not a student-facing product. The teacher instruction is a placeholder; model explanations are unverified. The existing MYRAA server still exposes companion endpoints on the same loopback listener, so a future student interface needs access separation before release. This task does not add authentication, curriculum data, student records, or cloud inference.
