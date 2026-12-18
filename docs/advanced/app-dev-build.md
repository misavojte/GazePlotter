# Build GazePlotter from source

GazePlotter is a Svelte app written in TypeScript and built with Vite. To run or build it, you need two programs:

- [Git](https://git-scm.com), to download the code.
- [Node.js](https://nodejs.org). Install the current LTS version. If you already have Node.js, `node --version` shows which one: 22.12 and newer work, and so does 20.19 or a newer 20. Version 21 does not.

If you only want the `gazeplotter` command, an [older Node.js](/docs/advanced/headless/) is enough.

The code is on [GitHub](https://github.com/misavojte/GazePlotter) under the [GPL-3.0](/docs/advanced/embedding/#license).

## Run the app on your computer

```bash
git clone https://github.com/misavojte/GazePlotter.git
cd GazePlotter
npm install
npm run dev
```

Open `http://localhost:5173/`. If that port is taken, Vite prints another one. The page reloads when you change the code.

To propose a change, click **Fork** on GitHub first and clone your own copy.

## Build the app

```bash
npm run build
npm run preview
```

`npm run build` writes the finished site into the folder `build`: static files that any web server can serve. `npm run preview` shows it on `http://localhost:4173/`.

## Build the component and the command

```bash
npm run package
```

This writes the [component library](/docs/advanced/embedding/) and the `gazeplotter` command into the folder `dist`. Run the command with `node dist/cli.js help`.

## Check a change

```bash
npm run check
npm run test
```

- `npm run check` finds type errors and errors in Svelte components.
- `npm run test` runs the tests, and runs them again each time you change a file. `npx vitest run` runs them once.

The documentation is in the same repository: see [Edit these docs](/docs/advanced/docs-dev-build/).
