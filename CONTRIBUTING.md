# Contributing

Thanks for your interest in `codex-wechat-channel`.

## Development

1. Install dependencies:

```bash
npm install
```

2. Build the project:

```bash
npm run check
```

3. Run the isolated smoke test:

```bash
npm run smoke:live
```

The smoke test uses temporary directories for workspace and data.
It does send two real requests through your current Codex CLI login.

## Guidelines

- Keep changes focused and easy to review
- Do not commit `.env`, login credentials, or local data directories
- Prefer improving reliability and operator clarity over adding flashy features
- Update `README.md` when behavior or setup changes

## Pull Requests

Please include:

- What changed
- Why it changed
- How you verified it
