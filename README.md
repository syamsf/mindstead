# Mindstead

A self-hosted mind map editor that works with `.xmind` files. It is made for one person, and uses XMind's files as its own format, so maps can move between the two apps.

Mindstead is an independent project. It is not made, supported or approved by XMind, whose name belongs to its owner.

It runs in one container on your own server, behind a password. The maps are ordinary `.xmind` files in a folder. [Run it on your server](#run-it-on-your-server) takes a few minutes.

![A map of a community garden in the editor, with branches in different colors, tasks with dates, and the panel for styles at the side](.github/images/map.png)

On a phone, the map as an outline, what is due in all maps, and what changed since an earlier version:

<p>
  <img src=".github/images/outline.png" width="32%" alt="The same map as an indented list on a phone">
  <img src=".github/images/due.png" width="32%" alt="Tasks from two maps under Late, Today and Next 7 days">
  <img src=".github/images/history.png" width="32%" alt="Topics that were added, changed and deleted since an earlier version, with a button to put one back">
</p>

What it does:

- A home page with folders and small pictures of the maps, and with new, upload, rename, move, duplicate, download and delete
- Search in the names of all maps and in their titles, labels and notes. A result opens the map at that topic
- A page with the open tasks of all maps by date, where they can be ticked off
- Reviewing a map to learn it: its topics are covered, and you uncover them one by one
- The open map as an outline: an indented list that can be typed in, which is the quickest way on a phone
- The history of each map: what was added, changed or deleted since, with single topics or the whole map to put back
- A trash for deleted maps and folders, from which they can be put back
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
- Seven layouts: balanced, logic chart to the right or left, org chart, tree, timeline and fishbone. Any branch can have one of its own
- Eight themes, which are written into the file, so that XMind shows them too: Classic, Paper, Slate (dark), Meadow, Harbor, Ember, Mono and Candy
- Viewing and editing on a phone, with an icon for its home screen
- AI agents such as Claude Code can read, make and change maps, if you give them a key
- Everything in a file is kept, including parts the app does not show

What it does not do:

- Titles with several colors or sizes in them are shown, but cannot be made here. Changing such a title makes it plain
- Rounded rectangle, rectangle, ellipse and underline shapes are drawn, and other shapes as rounded rectangles. Hand-drawn and tapered lines are drawn as plain ones. Audio notes appear as a small icon
- XMind's other layouts, such as matrix, brace or a vertical timeline, are drawn as the closest of the seven, with a notice. The file keeps its own until you choose another
- Fonts cannot be chosen, and relationships cannot be bent by hand
- Files made with XMind 8 or earlier, and password-protected files, cannot be opened
- There are no presentations, Gantt charts, exports to Word or PowerPoint, or shared editing

## Use it

| Key | What it does |
|---|---|
| Any letter | Replaces the title of the selected topic. Enter keeps it, Escape drops it, Shift+Enter adds a line |
| F2 or double-click | Edits the title |
| Tab | Adds a subtopic |
| Enter, Shift+Enter | Adds a topic after, or before |
| Ctrl+Enter | Adds a parent topic |
| Arrow keys | Select the next topic in that direction |
| Alt+Up, Alt+Down, Alt+Left, Alt+Right | Move the topic among its siblings, whichever way they are lined up |
| Delete or Backspace | Deletes |
| Ctrl+/ | Collapses or expands |
| Ctrl+Shift+B | Puts a boundary around the selected topics |
| Ctrl+] | Adds a summary of the selected topics |
| Ctrl+Shift+L | Joins two topics with a relationship. With one selected, click the other one next |
| Ctrl+C, Ctrl+X, Ctrl+V | Copy, cut and paste, also between maps and tabs. Indented text from other programs becomes topics |
| Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y | Undo and redo |
| Ctrl+A, Escape | Select everything, or nothing |
| Ctrl+F | Finds topics in the map. Enter and Shift+Enter go to the next one and the one before, Escape closes the field |

On a Mac, use Cmd instead of Ctrl.

With the mouse:

- Drag a topic onto another, or between two others. The dashed line shows what it will join. Drag it well away from the map to make it float.
- Drag over empty canvas to select several topics. Shift or Ctrl adds to the selection.
- Double-click empty canvas to add a floating topic.
- Click a checkbox on a topic to tick it.
- Move the map by scrolling, or by dragging with Space held or with the middle button. Zoom with Ctrl+scroll or a trackpad pinch.
- Click empty canvas for the layout, the theme and the background of the sheet. With a topic selected, the panel has the layout of its branch.

On a phone or tablet:

- One finger moves the map, two fingers zoom.
- Tap a topic to select it, and tap it again to edit its title. Tap a checkbox to tick it.
- Hold a topic for half a second to pick it up and move it.
- On a phone, the buttons for editing, adding and deleting are at the bottom. "Options" opens the panel, and the menu at the top right has undo, find, review, highlighting, history and export.
- For writing more than a topic or two, switch to "Outline" at the top.

In a window narrower than 1480 pixels, some of the buttons at the top are in the menu there.

### Outline

"Map" and "Outline" at the top switch between the two. The outline is the same map as a list, one line for each topic, and everything done in one shows in the other. Each device remembers which one was used last.

| Key | In the outline |
|---|---|
| Enter | Keeps the title, and starts the next topic on the same level |
| Tab, Shift+Tab | Moves the topic in, beneath the one before it, or out again |
| Backspace in an empty new topic | Removes it, and goes on at the end of the line above |
| Up, Down | Select the line above or below |
| Left, Right | Collapses or expands, or goes to the topic above or the first one beneath |

The other keys do what they do on the map. On a phone, "Out", "In", "Up", "Down" and "Done" are above the keyboard while you type.

- A new topic that stays empty goes away by itself.
- Boundaries and relationships are only on the map, and topics cannot be dragged in the outline.

### History

"History" is in an open map, and in the menu of each map on the home page. It lists the earlier versions, and each one shows what was added, changed or deleted since, next to the old map itself.

- "Put back" next to a deleted topic returns it, with what was beneath it, and leaves everything else as it is now.
- "Restore" makes the whole map what it was. What is there now is kept as a version first.
- "Open as a copy" makes a new map of the old version.
- In an open map, Ctrl+Z takes back the first two.

Before a save, the app keeps the map as it was, at most once an hour. Of those versions, these stay:

- the 10 newest, always
- the last one of each hour for a day, of each day for 30 days, and of each month for a year. If all versions of a map together are larger than 1 GB, the oldest of these go first

Hours, days and months are those of UTC. The map as it was before each of the last 20 changes by AI agents is kept too, and marked as such.

### Trash

"Trash" on the home page has the deleted maps and folders. "Put back" returns one to its old folder, together with its history. If its name is taken by now, it gets a number. "Delete for good", in the menu of each line, and "Empty trash" ask first. Nothing leaves the trash by itself.

### On the home screen of a phone

Opened from there, the app has the whole screen, without the bars of the browser.

- iPhone: in Safari, "Share", then "Add to Home Screen".
- Android: in Chrome's menu, "Add to Home screen". This needs `https`, see below. Without it, the icon only opens a tab in the browser.

You may have to sign in there once more. The app still needs a connection to your server to open maps.

### Search

The field on the home page and Ctrl+F in a map look in titles, labels and notes, on every sheet and in collapsed branches. Capitals and accents make no difference. Several words can be in any order, but have to be in the same topic. AI agents search in the same way.

### What's due

"Due" on the home page has every task that is not done, from all maps. The number next to it counts the tasks that are late or for today.

- A task is listed under its due date. One with only a start is there from that day on, under "Today".
- Which day it is depends on the device you look with.
- A tick is saved in the map at once. Until you leave the page, the line stays, and ticking it again gives the task back what it had.
- Nothing reminds you. You have to look at the page.

### Review

"Review" covers everything beneath the selected topic, or beneath the center if nothing is selected. Think of what a topic says, uncover it, and say whether you knew it. At the end you can repeat the ones you missed.

| Key | In a review |
|---|---|
| Space | Shows the topic |
| Enter | Knew it, and on to the next one |
| Backspace | Missed it, and on to the next one |
| Escape | Ends the review |

Click a covered topic to go on from there. A review changes nothing in the map, and its results are not kept.

## Run it on your server

Needs Docker with Compose, on a computer with an Intel, AMD or 64-bit ARM processor, such as a Raspberry Pi with a 64-bit system. The app comes as a finished image, so there is nothing to build.

1. Make a folder for the app with a folder for the maps in it, and get [`compose.yaml`](compose.yaml):

   ```sh
   mkdir -p mindstead/maps
   cd mindstead
   curl -fO https://raw.githubusercontent.com/syamsf/mindstead/master/compose.yaml
   ```

2. Write your password into a file called `.env` next to it. The quotes allow characters such as `$` and `#`:

   ```sh
   MINDMAP_PASSWORD='your password'
   ```

3. Start it:

   ```sh
   docker compose up -d
   ```

4. Open `http://your-server:3000`. Existing `.xmind` files can be uploaded there, or copied into `maps/`.

The container runs as user 1000, who has to own `maps/`. If `id -u` shows another number for you, set `MINDMAP_USER`. If the page does not open, `docker compose logs` says why.

| Setting in `.env` | Meaning |
|---|---|
| `MINDMAP_PASSWORD` | Required. Changing it signs out every device |
| `MINDMAP_PORT` | The port on the server, 3000 if not set |
| `MINDMAP_USER` | The user and group who own `maps/`, `1000:1000` if not set. `id -u` and `id -g` show yours |
| `MINDMAP_AGENT_KEY` | Lets AI agents connect, see below. Without it, none can |
| `MINDMAP_TIME_ZONE` | Needed with a key for agents, such as `Europe/Berlin` |

To update, run this in the same folder. Open tabs keep their changes meanwhile:

```sh
docker compose pull
docker compose up -d
```

GitHub builds the image from this code after every change, once the tests have passed. To build it yourself instead, run this in a copy of this project, and then `docker compose up -d` there:

```sh
docker build -t ghcr.io/syamsf/mindstead:latest .
```

### Connect an AI agent

Agents that can use MCP servers over http, such as Claude Code, can work with your maps.

1. Make a key:

   ```sh
   openssl rand -hex 24
   ```

2. Add it to `.env`, together with your time zone. Without the zone, the days of tasks could be off by one:

   ```sh
   MINDMAP_AGENT_KEY='the key'
   MINDMAP_TIME_ZONE='Europe/Berlin'
   ```

3. Run `docker compose up -d` again.
4. On the computer with Claude Code, run this once, with your server and your key:

   ```sh
   claude mcp add --scope user --transport http mindmap http://your-server:3000/mcp --header "Authorization: Bearer the key"
   ```

   Other agents need the same two things: the address, and the header `Authorization` with `Bearer`, a space and the key.

Then ask for something like "make a mind map of this project's plan" or "in my map Trip, mark what is done".

An agent with the key can list, search, read, make and change all your maps: topics, notes, labels, markers, tasks, links, branch colors, layouts and themes. It cannot delete or rename maps, make folders, or get at pictures and attached files. It can only see that they are there.

- Whatever an agent reads goes to the service that runs it. The app itself sends nothing anywhere.
- An open map shows an agent's changes within a few seconds, unless you are in the middle of something. Ctrl+Z takes them back.
- If you and an agent change a map in the same moment, the app asks, as it does for two devices.
- Before each change by an agent, the app keeps a copy of the map, see "History" above.
- The key is like a second password. With plain `http`, others on the same network can read it. To shut agents out, remove it from `.env` and run `docker compose up -d`.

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

To back up, copy the folder `maps/`, with the hidden folder in it. There is no database.

To get something back, use "Trash" on the home page and "History" in the map. If the app does not run, or a map cannot be opened any more, you can also take the files yourself. They are in the hidden folder `maps/.mindmap/`:

- `trash/<time>/`: deleted maps and folders, with their earlier versions in the hidden folder `.versions/` next to them. To bring one back, move it from there into `maps/`.
- `versions/<path of the map>/<time>.xmind`: the earlier versions of each map. To go back to one, copy it over the map in `maps/`.
- `versions/<path of the map>/agents/<time>.xmind`: the map before each of the last 20 changes by AI agents. They are apart, so that a busy agent does not push out the others.

The times are in UTC.

### Good to know

- It is made for and tried in Chrome. The same tests also pass in Firefox and in WebKit, which Safari is made of, except for a few that only Chrome can run: those for fingers, input methods and the calendar. Nobody has tried it in Safari itself yet.
- In Safari, press Tab to get from the month to the day of a date.
- Pictures can be at most as large as the browser allows. In Chrome that is 65,535 pixels on a side and 268 million in all. If a map is larger, the app says which size works.
- Text in a PDF can be selected and searched. A title with letters that the app's own font lacks, such as Chinese, Arabic or emoji, is in it as a sharp picture.
- An exported branch looks the same as in the whole map. Its styles are written into the file, so a new theme in XMind changes less of it.
- Other programs may change files in `maps/` at any time. An open map shows what they changed within a few seconds.
- Links to other places in `maps/` are ignored.
- A save sends only what changed, so a large attachment is sent once. A map can be at most 1 GB. Each of its earlier versions is a complete file. All of them together take at most 1 GB for each map, or 10 times its size if that is more, and up to 20 times its size on top if agents change it. Deleted maps take space until you empty the trash.
- After several wrong passwords, signing in has to wait a moment.
- Changes that were not sent yet stay in the browser where you made them. Clearing its data deletes them.

## Run it without Docker

Needs Node 24 or newer.

```sh
npm install
npm run build
MINDMAP_PASSWORD='your password' MINDMAP_MAPS=./maps npm start
```

`PORT` sets another port, and `MINDMAP_AGENT_KEY` lets agents connect. All of them can be in `.env` instead. The time zone is the one of the computer, unless `MINDMAP_TIME_ZONE` says otherwise.

To work on the app itself, run `npm run dev`. It keeps its maps in `dev-maps/`, and the password is `dev`.

## Check it

```sh
npm test            # unit and page tests; after `npm run build`
npm run test:e2e    # in a real browser; needs Google Chrome
npm run typecheck
npm run check:container    # builds the image and tries it; needs Docker
npm run check:browsers     # the browser tests in Firefox and WebKit; needs Docker, and downloads about 2 GB the first time
node scripts/make-icons.ts    # makes the app's icons again after a change to apps/editor/public/icon.svg; needs Google Chrome
node scripts/make-screenshots.ts    # makes the pictures in this file again, after `npm run build`; needs Google Chrome
npm run validate    # XMind's own validator; needs the `xmind` command and an XMind account
```

## Layout of the code

- `packages/core`: reads and writes files, and works out every position and color. No browser code.
- `apps/server`: keeps the maps in their folder and answers the web page.
- `apps/editor`: the web page.

## License

[MIT](LICENSE). The sample maps in `packages/core/test/fixtures` come from another project; see `ATTRIBUTION.md` there. Some icons are from Lucide; its license is in `packages/core/src/scene/lucide.ts`.
