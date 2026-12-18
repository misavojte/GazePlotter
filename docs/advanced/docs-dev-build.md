# Edit these docs

The documentation of GazePlotter is a folder of Markdown files in the [source code](/docs/advanced/app-dev-build/) of the app. Each file in `docs` is one page of the site.

| File | What it holds |
| --- | --- |
| `docs/` | The pages. `docs/workspace/index.md` has the address `/docs/workspace/` |
| `src/routes/docs/sidebarConfig.ts` | The menu, and the title and description of each page for search engines and `llms.txt` |
| `src/routes/docs/[...slug]/+page.ts` | Redirects from old addresses |

MDsveX turns each page into a Svelte component, so a `{` or `<` in the text is read as code. Put such a character in backticks or in a code block.

## See a change

1. [Get the source code](/docs/advanced/app-dev-build/#run-the-app-on-your-computer) and run `npm run dev`.
2. Open `http://localhost:5173/docs/`.
3. Edit a file in `docs`. The page reloads by itself.

## Add a page

1. Make a `.md` file in the folder of its section in `docs`. Start it with one `#` heading.
2. Add the page to `SIDEBAR` in `src/routes/docs/sidebarConfig.ts`, with `name`, `href` (such as `/docs/metrics/durations`), `seoTitle` and `description`.

A page that is not in `SIDEBAR` has no title for search engines and is not in the menu.

## Links and moved pages

- Link to other pages with the full path and a slash at the end, such as `/docs/metrics/durations/`.
- Every heading has an anchor, made from its text in lower case with hyphens. If you change a heading, links to its anchor break.
- If you move a page, add its old address to `REDIRECTS` in `src/routes/docs/[...slug]/+page.ts`.

## Build the docs

The pages are built with the app. [`npm run build`](/docs/advanced/app-dev-build/#build-the-app) writes them as HTML into `build`, and `npm run preview` shows the result.
