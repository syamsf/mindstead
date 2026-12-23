# Mindmap

A self-hosted mind map editor for one person. It uses XMind's `.xmind` files as its own format, so maps can move between the two apps.

**Stage 1 of 6: read and draw.** The page opens a `.xmind` file, draws its sheets, and saves a copy.

What works now:

- Topics, floating topics and collapsed topics, with the file's colors, fonts and shapes
- Balanced, clockwise and one-sided layouts
- Pan by dragging or scrolling, zoom with Ctrl+scroll or a trackpad pinch
- Saving a copy, which keeps everything in the file, including parts the app does not show

Not yet:

- Editing (stage 2), and running on a server with a password and autosave (stage 3)
- Notes, labels, markers, tasks, images and similar contents appear as small icons
- Other layouts, such as fishbone and timeline, are drawn as a balanced map
- Files made with XMind 8 or earlier, and password-protected files, cannot be opened

## Run it

Needs Node 24 or newer.

```sh
npm install
npm run dev
```

## Check it

```sh
npm test            # unit and page tests
npm run test:e2e    # in a real browser; needs Google Chrome
npm run typecheck
npm run validate    # XMind's own validator; needs the `xmind` command and an XMind account
```

## Layout of the code

- `packages/core`: reads and writes files, and works out every position and color. No browser code.
- `apps/editor`: the web page.

The sample maps in `packages/core/test/fixtures` come from another project; see `ATTRIBUTION.md` there.
