# Release Checklist

Use this before the first GitHub push or any tagged release.

## Required

- [ ] Replace `<your-github-username>` in `package.json`
- [ ] Review `README.md` once from a new user's perspective
- [ ] Confirm `.env` is not tracked
- [ ] Confirm no credential files are inside the repository
- [ ] Run `npm run check`
- [ ] Run `npm run smoke:live`

## Recommended

- [ ] Add a repository description on GitHub
- [ ] Add a topic list such as `wechat`, `codex`, `openai`, `nodejs`
- [ ] Add one or two screenshots or a terminal demo GIF later
- [ ] Create the first GitHub release after the repository is public

## Notes

- `smoke:live` is isolated from OpenClaw data directories
- `smoke:live` does use the current Codex CLI login for two real requests
