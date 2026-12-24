# Brad Powell: site and resume

`README · 2026-12-24`

A personal site, plus a local LaTeX editor for a resume. The resume can also feed the website, which is off by default.

## Edit the resume

```bash
npm run setup     # once: downloads the LaTeX engine into .tools/
npm run app       # once: installs Resume Studio in ~/Applications
```

Then open **Resume Studio** from Spotlight, Launchpad or the Dock. Quitting it stops everything. If you move this project folder, run `npm run app` again. To use a browser instead, run `npm run studio`.

Needs Node 20 or newer and macOS, plus Apple's command line tools for the app. There are no packages to install.

| To do this | Do this |
| --- | --- |
| Edit | Type LaTeX on the left. The PDF on the right updates as you type. Cmd+S saves. |
| Bring in a resume | **Upload**, drag and drop, or paste. Photos (including iPhone HEIC), PDF, Word and text all work. Pick several photos at once for a multi-page resume. |
| Tailor a version for one job | **Save as new**, then edit the copy. |
| Fit one page | Change the first line to `\documentclass[compact]{bradresume}`. |
| Go back | **Earlier versions**. Every save keeps the one before it. |
| Print or submit | **Download PDF** or **Open to print**. |
| Update the website | **Update website**, check it with **View website**, then commit and push. |

Upload uses the Claude Code login already on the computer, so the file is sent to Claude to be read. Always check the result against the original.

## What stays private

`resumes/` is not in git, so it is not backed up by GitHub. Back that folder up yourself.

- `\private{...}` prints on the full resume and is removed before the public PDF, the website and `content/resume.public.tex` are made.
- `\public{...}` is the reverse: it appears only in the public versions.
- The build stops if private text, a phone number or a clearance would end up in the public files.

**The resume is currently off the website.** With `"showResume": false` in `content/site.json`, the build never reads any resume, and **Update website** refuses to publish one. Setting it to `true` puts the public version on the site and in git.

The **Full / Public** switch in the editor shows each version.

## Edit the website

| File | Holds |
| --- | --- |
| `content/projects.json` | Projects. `access` is `private`, `public`, `fork`, or `resume` for no repository. |
| `content/site.json` | Name, links, intro text and skills. `showResume` puts the resume on the site. When it is on, an optional `terms` pattern links a skill to employers whose resume text matches. |
| `site/` | Page, styles and interactions |
| `template/bradresume.cls` | Resume design. Size settings are near the top. |
| `docs/` | The built site. Generated, so don't edit it by hand. |

`npm run build` rebuilds `docs/`. `npm run preview` shows it at http://localhost:8000. `npm test` runs the tests.

## Publish

GitHub Pages serves `docs/` from the `main` branch: repository **Settings > Pages > Deploy from a branch > main > /docs**. On a free GitHub plan the repository must be public.

---

`brad.powell.ai@gmail.com`
