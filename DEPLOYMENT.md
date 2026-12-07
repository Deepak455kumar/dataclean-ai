# Deployment

The build produces a static `dist/` whose assets and worker bundle can be hosted on Vercel. See [Vite’s static deployment guide](https://vite.dev/guide/static-deploy).

## Local production check

```sh
npm ci
npm run build
npm run preview
```

Open the preview URL and use a synthetic dataset to check import, preview, apply, undo, and download. Playwright tests the production build through the Vite preview server.

## Publish to GitHub when ready

1. Review the project, screenshots, dependency lockfile, and license choice before publication. Publish the supplied synthetic samples only.
2. In the DataClean AI folder, run `git init -b main`. Stage only the intended source, configuration, documentation, and seven approved fixtures by explicit path. Review entries with `git diff --cached --name-only` and inspect the staged diff before committing. Then commit once you are satisfied.
3. Create an empty GitHub repository. Set `origin` with `git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-REPOSITORY.git` and push with `git push -u origin main`.

## Deploy with Vercel when ready

1. Import the GitHub repository in Vercel and choose the Vite preset. Set the root to the directory with `package.json` and use Node.js 24.x to match verification.
2. Confirm install from the npm lockfile, the `npm run build` command, and `dist` as the output directory. The app requires no environment variables.
3. Deploy and repeat the production smoke test. Verify the worker loads, the download completes, and the configured response headers are present. [Vercel build configuration](https://vercel.com/docs/builds/configure-a-build)

`vercel.json` configures the static build and security headers, including same-origin script and worker rules and a content security policy that blocks network connections from the app. Inline styles are enabled for chart and meter dimensions. The project has no Git metadata or hosted deployment from this development session.
