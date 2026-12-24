# Mindmap

A self-hosted mind map editor for one person. It uses XMind's `.xmind` files as its own format, so maps can move between the two apps.

**Stage 5 of 6: everything a topic can hold.** It runs in one container on your own server, behind a password. The maps are ordinary `.xmind` files in a folder.

What works now:

- A home page with folders, search and small pictures of the maps, and with new, upload, rename, move, duplicate, download and delete
- Saving by itself. Without a connection the changes stay in the browser, also after closing the tab, and are sent later
- When a map was changed on two devices, the app asks. It never replaces the other version silently
- Adding, renaming, deleting, moving, copying and collapsing topics, with undo for everything
- Adding, renaming, reordering, duplicating and deleting sheets
- Floating topics
- As many branch colors as you like, and shapes, fills, borders, text sizes and lines for each topic
- Labels, XMind's markers, and tasks with a checkbox or with dates and progress
- Notes with bold, italic, underlined and struck text, lists and links. A note can be shown on the map
- Links to web pages and to other topics
- Images, attached files, and equations written in LaTeX
- Boundaries around topics, summaries of topics, and relationships between any two topics. Callouts from XMind are shown, and their text can be changed
- Highlighting topics by label, marker or task, and showing one branch alone. Neither changes the file
- Export as PNG in 1x, 2x or 3x, SVG, PDF, Markdown and `.xmind`: the whole map, selected topics, one file for each main branch, or all sheets. A PDF has a page for each instead. Nothing adds a watermark
- The file's colors and fonts. Rounded rectangle, rectangle, ellipse and underline shapes are drawn, and other shapes as rounded rectangles
- Balanced, clockwise and one-sided layouts
- Everything in a file is kept, including parts the app does not show

Not yet:

- Changing layouts and themes
- Titles with several colors or sizes in them are shown in one. Audio notes appear as a small icon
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
| Ctrl+Shift+B | Puts a boundary around the selected topics |
| Ctrl+] | Adds a summary of the selected topics |
| Ctrl+Shift+L | Joins two topics with a relationship. With one selected, click the other one next |
| Ctrl+C, Ctrl+X, Ctrl+V | Copy, cut and paste, also between maps and tabs. Indented text from other programs becomes topics |
| Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y | Undo and redo |
| Ctrl+A, Escape | Select everything, or nothing |

On a Mac, use Cmd instead of Ctrl.

With the mouse:

- Drag a topic onto another, or between two others. The dashed line shows what it will join. Drag it well away from the map to make it float.
- Drag over empty canvas to select several topics. Shift or Ctrl adds to the selection.
- Double-click empty canvas to add a floating topic.
- Click a checkbox on a topic to tick it.
- Move the map by scrolling, by dragging with Space held or with the middle button, or with a finger. Zoom with Ctrl+scroll or a trackpad pinch.

## Run it on your server

Needs Docker with Compose.

1. Copy this project to the server and go into its folder.
2. Write your password into a file called `.env`. The quotes allow characters such as `$` and `#`:

   ```sh
   MINDMAP_PASSWORD='your password'
   ```

3. Make the folder for the maps, and start:

   ```sh
   mkdir maps
   docker compose up -d --build
   ```

4. Open `http://your-server:3000`. Existing `.xmind` files can be uploaded there, or copied into `maps/`.

The container runs as user 1000, who has to own `maps/`. If `id -u` shows another number for you, change `user:` in `compose.yaml`. If the page does not open, `docker compose logs` says why.

| Setting in `.env` | Meaning |
|---|---|
| `MINDMAP_PASSWORD` | Required. Changing it signs out every device |
| `MINDMAP_PORT` | The port on the server, 3000 if not set |

To update, get the new version of this project and run `docker compose up -d --build` again. Open tabs keep their changes meanwhile.

### Use https outside your home

With plain `http`, others on the same network can read your password and your maps. Before you open the app to the internet, put it behind a proxy that adds `https`. The app needs a host name of its own, such as `maps.example.com`, and not a path such as `example.com/maps/`.

Caddy gets the certificate by itself:

```
maps.example.com {
	reverse_proxy localhost:3000
}
```

nginx, inside a `server` block that has your certificate:

```nginx
location / {
    proxy_pass http://localhost:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 1g;
}
```

### Backup, and getting things back

To back up, copy the folder `maps/`. There is no database.

The hidden folder `maps/.mindmap/` holds:

- `trash/<time>/`: deleted maps and folders, with their earlier versions in the hidden folder `.versions/` next to them. To bring one back, move it from there into `maps/`. The app never empties the trash.
- `versions/<path of the map>/<time>.xmind`: up to 10 earlier versions of each map, at most one an hour. To go back to one, copy it over the map in `maps/`.

The times are in UTC.

### Good to know

- Pictures can be at most as large as the browser allows. In Chrome that is 65,535 pixels on a side and 268 million in all. If a map is larger, the app says which size works.
- Text in a PDF can be selected and searched. A title with letters that the app's own font lacks, such as Chinese, Arabic or emoji, is in it as a sharp picture.
- An exported branch looks the same as in the whole map. Its styles are written into the file, so a new theme in XMind changes less of it.
- Other programs may change files in `maps/` at any time. An open map notices when you come back to its tab, or when it saves.
- Links to other places in `maps/` are ignored.
- A save sends only what changed, so a large attachment is sent once. A map can be at most 1 GB. Each of its earlier versions is a complete file, so a map with large attachments takes up to 11 times its size on the disk.
- After several wrong passwords, signing in has to wait a moment.
- Changes that were not sent yet stay in the browser where you made them. Clearing its data deletes them.

## Run it without Docker

Needs Node 24 or newer.

```sh
npm install
npm run build
MINDMAP_PASSWORD='your password' MINDMAP_MAPS=./maps npm start
```

`PORT` sets another port. All three can be in `.env` instead.

To work on the app itself, run `npm run dev`. It keeps its maps in `dev-maps/`, and the password is `dev`.

## Check it

```sh
npm test            # unit and page tests
npm run test:e2e    # in a real browser; needs Google Chrome
npm run typecheck
npm run check:container    # builds the image and tries it; needs Docker
npm run validate    # XMind's own validator; needs the `xmind` command and an XMind account
```

## Layout of the code

- `packages/core`: reads and writes files, and works out every position and color. No browser code.
- `apps/server`: keeps the maps in their folder and answers the web page.
- `apps/editor`: the web page.

The sample maps in `packages/core/test/fixtures` come from another project; see `ATTRIBUTION.md` there.
