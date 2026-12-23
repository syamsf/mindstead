# Mindmap

A self-hosted mind map editor for one person. It uses XMind's `.xmind` files as its own format, so maps can move between the two apps.

**Stage 2 of 6: edit.** The page opens a `.xmind` file, lets you edit its maps, and saves a copy.

> Your work is only in the browser tab until you press **Save a copy**. Closing the tab loses it, though the browser asks first. Autosave comes with stage 3.

What works now:

- Adding, renaming, deleting, moving, copying and collapsing topics, with undo for everything
- Adding, renaming, reordering, duplicating and deleting sheets
- Floating topics
- The file's colors and fonts. Rounded rectangle, rectangle, ellipse and underline shapes are drawn, and other shapes as rounded rectangles
- Balanced, clockwise and one-sided layouts
- Saving a copy, which keeps everything in the file, including parts the app does not show

Not yet:

- Running on a server with a password and autosave (stage 3)
- Changing colors, shapes and layouts
- Notes, labels, markers, tasks, images and similar contents appear as small icons
- Other layouts, such as fishbone and timeline, are drawn as a balanced map
- Files made with XMind 8 or earlier, and password-protected files, cannot be opened

## Use it

| Key | What it does |
|---|---|
| Any letter | Replaces the title of the selected topic. Enter keeps it, Escape drops it, Shift+Enter adds a line |
| F2 or double-click | Edits the title |
| Tab | Adds a subtopic |
| Enter, Shift+Enter | Adds a topic after, or before |
| Ctrl+Enter | Adds a parent topic |
| Arrow keys | Select the next topic in that direction |
| Alt+Up, Alt+Down | Move the topic among its siblings |
| Delete or Backspace | Deletes |
| Ctrl+/ | Collapses or expands |
| Ctrl+C, Ctrl+X, Ctrl+V | Copy, cut and paste, also between maps and tabs. Indented text from other programs becomes topics |
| Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y | Undo and redo |
| Ctrl+A, Escape | Select everything, or nothing |

On a Mac, use Cmd instead of Ctrl.

With the mouse:

- Drag a topic onto another, or between two others. The dashed line shows what it will join. Drag it well away from the map to make it float.
- Drag over empty canvas to select several topics. Shift or Ctrl adds to the selection.
- Double-click empty canvas to add a floating topic.
- Move the map by scrolling, by dragging with Space held or with the middle button, or with a finger. Zoom with Ctrl+scroll or a trackpad pinch.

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
