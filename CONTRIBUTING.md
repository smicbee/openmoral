# Contributing

Issues and pull requests are welcome.

1. `npm ci`, then `npm run build` and `npm run test:unit` must pass.
2. Run the app locally (`node server/index.js`) and, for UI/behaviour changes, the relevant end-to-end suites from [docs/TESTING.md](docs/TESTING.md) against a throw-away instance.
3. Keep changes focused; describe user-visible behaviour in the PR.
4. Never commit data directories, credentials or `.env` files.

By contributing you agree that your contribution is licensed under the MIT License.
