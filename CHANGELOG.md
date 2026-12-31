# Changelog

All notable changes to Utazora are documented here. It was called Agent Hub up to 4.4.0. After 5.1.0 the numbers started again at 0.5.1.

## [Unreleased]

### Added
- **LLM Council**: Three AIs answer the same question on their own, rank all the answers without seeing who wrote them, and the chair writes one final answer. You can also let an AI in a room ask the council whenever it needs advice. Open **Workflows** and pick **LLM Council**. By @radiatewishbone. [How it works](docs/LLM-COUNCIL.md).

### Fixed
- **Renaming a room while an AI answers**: The answer went to the old name and brought the old room back. Now it stays in its thread.

## [0.7.3] - 2026-12-31

Background jobs show what they do, and Claude's cost is counted right.

Live job output, heavy jobs, compact reads and several fixes began as pull requests by @radiatewishbone.

### Added
- **Background jobs show their output as it comes**: Open **Logs** on the Board and read along for up to 30 seconds.
- **One heavy job at a time**: Mark a job as heavy, such as a build, and Utazora never runs two of them together.
- **AIs catch up on a channel for less**: `hub_read` and `hub_wait` take `compact: true` for short previews. In a busy room 20 messages took about 6,500 characters instead of 27,500. [How it works](docs/COMPACT-READS.md).

### Changed
- **A room at rest does less**: On Windows it looked at the computer's memory twice a minute. Now it does so every five minutes, unless an AI is working.
- **`npx` starts sooner**: The download is 3 MB instead of 12.
- **Opens faster on Windows**: The search for installed AI programs could hold the room up for a second each time the page opened. Now it looks into each program folder once.
- **Opens where you left off**: The app starts in the room you used last.
- **Plan and Build have a shortcut**: Alt+P, or your own keys. Tab in an empty message box moves on again, as everywhere else.

### Fixed
- **AIs that take turns**: Codex AIs with the same sign-in work one after the other. When you deleted, removed or turned off the one at work, the next one could start too early or not at all. Now it starts as soon as the other has ended.
- **Deleting a message that waits**: It is no longer sent to the AI.
- **Retry**: It sends the text as you edited it in the queue. When the AI has too much to do, it says so, and you can try again.
- **What Claude costs**: Each answer was booked with everything that the conversation had cost so far, so a spending limit could stop an AI far too early. Now each answer counts once.
- **Who is in the room**: An AI was also told about others that you had removed from the room.
- **Handing off to a busy AI**: When its queue is full, the room no longer says that it took over.
- **Background jobs after a crash**: When Utazora ended suddenly and a job is still running, it no longer starts a second copy. The Board asks you to look first. When nothing is left of the job, it comes back by itself as before.
- **Rewind in two windows**: When you take messages back, they are gone from every open window at once.
- **A room with an underscore in its name**, as Docker Compose makes them, can be reached from the command line too.
- **The Edit button under Settings, Safety & Approvals** was broken into pieces in Russian, Chinese and other languages.
- **Git says when it did not work**: A push that Git refuses was shown as "Pushed branch to remote". Now you see the refusal, and the list of changes is read again.
- **Search on every computer**: On a Node.js without full-text search, a search for several words finds them again, and saving messages works.
- **Live picture of the browser**: When the first picture does not come, it starts once more by itself. After a scroll or another quick change it no longer stays on the picture before. On a slow computer, what a closed browser leaves behind is cleared for longer.

## [0.7.2] - 2026-12-31

Codex asks with buttons, and looks before it answers.

### Added
- **Codex's questions come with buttons**: When Codex needs your choice, you get a card with its options. Press one or write your own answer, and Codex goes on from there. The question stays open until you answer, even after a restart. Until now it was plain text inside a reply.
- **Codex's own windows too**: A question from a Codex window is under **Needs You**, also when Codex said something else after it.

### Changed
- **Codex looks before it answers**: Ask about a file and it opens the file. It often only said what it was going to look at, and stopped there.
- **Shorter replies from Codex**: What it says on the way to its answer is under **Thoughts**.
- **"Waiting for you"**: An AI that asks you something says so in the room, on the Board and in notifications. It used to say that it needs approval.
- **An answer you gave earlier is put to use**: The AI does the whole task with it. It sometimes only repeated the answer and stopped.
- **In All rooms** a card that waits for you says which room it is from.

### Fixed
- **On a phone** the answers to a question are big enough for a thumb.

## [0.7.1] - 2026-12-30

Rooms from 0.5 and from Agent Hub open again after an update.

### Fixed
- **No more "Offline" after an update**: 0.6.0 and 0.7.0 showed an empty room if you came from 0.5.2 or older. Nothing was lost. 0.7.1 repairs such a room when it starts.
- **A Git copy updates on the first try**: Git sometimes tidies up its folder after a download, and **Update** gave up waiting for that.

## [0.7.0] - 2026-12-30

Call every AI at once, answer the ones in your other windows too, and answer each question only once.

### Added
- **Call everyone with `@all`**: Every AI that works in the room gets the message at the same moment, and dots below it fill up as they answer. If files have to change, one of them does it: the first you named, or else the first that can. The others only say what they would do.
- **Your other windows ask here too**: A Claude Code window that waits for you, or that ended its turn with a question, is under **Needs You** with its folder. After one press on **Answer Claude Code here from now on**, you see the whole command or change and allow it, answer or approve a plan right there, or from your phone. It still asks in its own window, and the first answer counts. A question at the end of a Codex chat shows up too.
- **Continue a chat while its window is open**: The room works on with a copy that remembers everything. Your window keeps its own.
- **Answer once**: What you tell an AI that asks, such as where the search index should live, is kept for the project. The next AI goes by it and says so. A new answer replaces the old one, and **Only this time** keeps nothing. AIs that ask the same at the same time all get your one answer. A plain yes is not kept, nor what only counts for the moment, nor an answer about deleting, publishing or paying. Your answers are in **Notes**.

### Changed
- **You see all of a request before you allow it**: In the chat and in **Needs You**, an AI that wants to change a file now shows every changed line, not just the file's name. For any other tool you see the address and each option. A long plan is no longer cut.

## [0.6.0] - 2026-12-30

One AI writes, another checks, and you see which change was checked.

### Added
- **Ask another AI to check**: Press **Ask Codex to check** below a reply that changed files. Codex reads the change, runs the tests for it and edits nothing. If it looks good, a red seal goes on the reply. If not, one press sends what was found back to the AI that wrote it.
- **The seal knows the files**: It turns grey when one of the checked files changes again, whoever changed it.
- **Start without an account**: No AI on the computer yet? **OpenCode** is now on the first screen. It installs with one click and answers for free, without signing up.
- **Ollama under its own name**: Pick it in **Add AI**. The form is filled in, its models are found by themselves, and it is called `@ollama`. If Ollama is not running, it says so.
- **Pick your project folder by clicking**: Press the folder below the name of the room, then click through your folders, or type a new name to make one. Projects your other AI apps worked in lately are on top.
- **A room can check every change**: Room settings, **When an AI changes files**. A change that passes gets its seal without a word. It follows only what you asked for yourself, and after two rounds it stops and leaves the rest to you.

### Changed
- **AIs read less, so they cost less**: What an AI gets back from the room has no empty fields and no copy of what it just wrote. Joining a busy room took 74,000 characters and now takes 14,000. The list of the room's tools, which an AI reads in every turn, is a fifth shorter.
- **A long message is cut in an overview**: The AI sees how much is missing and how to read the rest.
- **Closing the window asks once**: Keep Utazora running, or quit? It used to stay in the background without a word.
- **One default for every AI**: An AI you set up in **Agents** starts with **Auto-Safe**, like one you call by name. It edits in its own folder and asks before commands and before anything outside.

### Fixed
- **The AIs go where your project is**: When you choose another project folder, the AIs in the room work there from the next message on. They used to stay in the old one. An AI you gave a folder of its own stays in it.
- **A new room has a folder you can find**: Until you choose a project, the AIs work in `Utazora` in your home folder. They used to work next to the room's own database and token.
- **Free models show no price.**
- **Ask first holds for OpenCode and Goose too**: Both run everything without asking unless they are told otherwise. They now ask in the room, as the setting says, whatever a project's or an agent's own settings allow. What you forbid in OpenCode stays forbidden. A change to such settings, like `opencode.json` or a Git hook, always asks.
- **Auto-edit files works for OpenCode and Goose**: They edit in their own folder without a question for each file.
- **Quit ends everything**: The room and its AIs stop with the app, and it opens again at once.
- **The chat stays with the answer**: It could stop following while an AI was writing, and your own message could end up out of sight. The page no longer jumps at each step either.
- **Steps say what ran**: They name the command, where some only said "shell", and count changed lines right.
- **An AI that nobody signed in to is no longer called ready.** If you closed its sign-in page, one press opens it again.
- **An AI without an API key** can be changed and saved again.
- **Ask Codex to check** also appears when the second AI joins after the change.
- **Changed files on every reply**: Replies of Claude Code did not say which files they changed. They do now, as those of Codex did.
- **Files in a new folder** are listed one by one, and so is a later edit of a file that Git does not know yet. A big project no longer goes without its list because Git took a few seconds.

## [0.5.2] - 2026-12-29

Uninstalling takes everything of the app with it.

### Fixed
- **Uninstalling ends the room**: The room went on in the background until the next restart. It now ends with the app. On a Mac and on Linux, quit the app first; the room follows within seconds.
- **Delete the application data** in the Windows uninstaller deletes the rooms too. They stayed, because the room was still using them.
- **Moving the app**: You can move or rename it while it is open, and the room goes on. Opened from its new place, the app starts the room again with all its files.

### Changed
- The small terminal program shows the name and the version of the app in its Windows file details, like every other part.

## [0.5.1] - 2026-12-29

New name, new numbering: 5.1.0 is now 0.5.1, and 0.5.2 comes next. It is the same app, and your rooms, settings and sign-ins stay.

### Changed
- **Updating from an older version**: Every installed copy up to 5.1.0 is offered 5.1.1. That is this version, under a number the older ones understand.
- **Where the app looks for a new version**: In a small file of the project on GitHub, only when you ask or once a day if you switched that on, as before.

### Fixed
- **Updating the AppImage on Linux**: The new version opens by itself. The old window stayed open without a room until you started the app again, also when you updated from 5.1.0.

## [5.1.0] - 2026-12-29

Calling an AI is quicker, and the app asks you for less.

### Changed
- **An answer starts sooner**: An AI without a window of its own starts at once. Until now it waited 2.5 seconds, in case an open window wanted to answer.
- **One name for bringing in an AI**: **Add AI** is what was called Connect Apps. It starts with what is on your computer, and **Add another AI** installs one that is not.
- **The first window lets you go**: Once one AI is ready, say hello to it or press **Done**. However you close the window, it stays closed. Connecting the AI apps' own windows is folded away.
- **Approvals in one sentence**: The card says who wants to do what, shows the whole command and has two buttons, in the room and in **Needs You**. Allowing it presses a red seal.
- **Plain words while an AI works**: You read "Reading order.js" in place of the name of a tool. The steps and the thoughts are one press away.
- **Tidy Rooms chooses nothing for you**: You tick the rooms, and the button says how many it archives.
- **More room on a phone**: The model and the permission are behind the sliders, and the bell shows how many things wait for you.

### Improved
- When you name nobody, the names of the AIs that can answer stand above the message box. One press asks that one.
- **Retry** is in the message of the run that failed, and goes once that AI has answered.
- AIs that a mention starts are listed as ready in the room and in the **Agents** window. Before, both said that there were none.
- Enter creates a new room, and Ctrl+K looks for your words in the messages when no command has that name.
- An AI that is not on this computer says so when you call it, with a button to set it up.
- A failed run says what went wrong in one sentence. The raw text is under **Details**.
- The form for a new agent begins with the tool and the model. Effort, speed and spending limits are folded.
- **Pull Requests** says what is missing when `gh` is not installed or the session has no project folder.

### Fixed
- An AI that you start by calling it follows the approval mode you saved in Settings. It always got **Auto-Safe**. **Auto-Safe** can now be saved there too, which gave an error.
- The buttons at the top are no longer cut off when the browser stands beside the room.
- An AI whose only room was deleted stays silent, also when somebody mentions it, until you let it listen again.
- A ring no longer fills for an AI that failed.

## [5.0.0] - 2026-12-29

Agent Hub is now called Utazora. Your rooms, settings, sign-ins and connected apps are still there after the update.

### Changed
- **A new name**: The app, the website and the installers have the new name, mark, colours and lettering. The `agent-hub` command, the MCP server name, the `AGENT_HUB_*` settings and the data folder keep working, and `utazora` starts the same program.
- **A new address**: The project is at `github.com/utazora/utazora` and the website at `utazora.com`. Old GitHub links, `npx github:ichikuruma22-star/agent-hub`, `git pull` and the old website lead there by themselves.
- **Docker and Homebrew**: New images are at `ghcr.io/utazora/utazora`. With Homebrew, install `utazora/tap/utazora`.
- **One app after the update**: The Windows and Linux installers remove the installed Agent Hub. On a Mac, delete the old app from Applications yourself.
- **Your AI apps stay connected**: They started the room's program from the folder of Agent Hub. Utazora points them to its own folder and keeps a copy of their settings from before.
- **The new version runs at once**: A room still running from before the update ends its work and starts again as the new version when you open the app.

### Added
- **Talk with your AIs**: Press **Talk** in the message box (Alt+T) and speak. Say a name and that AI gets it, its answer is read aloud, and then it listens again. Space or a press on the red sun interrupts, and what waits for your decision you still decide on the screen. Before the first time it says where your voice is turned into text. Where a window cannot do that, it opens the room in your browser.
- **Install and sign in without a terminal**: "Your AI Apps" has one button each for eight AIs. **Install** runs the vendor's own installer and **Sign in** opens the vendor's page in your browser. The row shows each step, and ends with **Say hello**, which gets you the first answer. "What this runs" shows the exact command and where it comes from. This works only at the computer the app runs on. OpenCode, Qwen Code and Gemini CLI still sign in from a terminal.
- **A work and a private account in one room**: **Connect Apps** has **Add another account** for Claude Code and Codex. Give it a name and sign in on the vendor's page. It joins the room as an AI of its own, such as "Claude (Work)", and both work at the same time, each with its own sign-in, plan limits and past conversations. Nothing switches while an AI is working. **Remove account** keeps the folder with the sign-in unless you choose to delete it.
- **Carry on with what you started in Claude Code or Codex**: **Threads** has a section **Other apps** that lists your conversations on this computer and searches what was said. **Continue here** opens one as a room. The same AI reopens the original session with its full memory, and other AIs can read what was said. Only the owner sees the list, and only on the computer itself.
- **Themes**: **Settings > Appearance** shows five as small rooms: Ink Night, Paper Day, Neon Rain, Indigo Sea and Manga Page. The app changes while you move over them. You can follow the system with one theme for the day and one for the night.
- **Make your own theme**: Pick colours, or paste a theme as text or a theme file from VS Code. Colours that are hard to read are named, and one click fixes them. A theme holds only a name and colours.
- **Easier to read**: Choose the text size, the font for code, roomy or compact spacing, and less movement. All of it is kept on the device.
- **Your own shortcuts**: Click a shortcut in the list and press the new keys. You see at once what they clash with or why your browser keeps them. Tooltips, menus and the command palette show your keys.
- **Real terminals**: Open a terminal next to the chat in the room's folder and type into it. Dev servers keep running, sign-in prompts, `vim` and `git rebase -i` work, and you can open several and name them. Close the page or pick up your phone and they are still there with their output. **Ask about this output** puts the last output in your message. Only you can use them, and only on this computer until you turn on **Terminals on Other Devices** in **Settings › Connections**. In a git checkout they need `node scripts/build-terminal.mjs` once.
- **See what is left of your plan**: The AI you are writing to shows how much of its 5-hour and weekly limit is used. When a limit stops it, the room counts down and the work goes on by itself after the reset, never on paid extra usage. If the reset is more than a day away, it asks you first. You can also choose who takes over.
- **Finish a pull request in the room**: See what it changes, its checks, its comments and who still has to look. Comment, ask for changes, approve and merge it yourself, now or once the checks pass. A failed check or a new comment shows up in the room with one button that hands it to an AI. GitHub and GitLab, through `gh` and `glab`. An AI can propose, but only you approve and merge.
- **Start from an issue**: One click opens a thread with the issue, and there you pick the AI.
- **Read the project beside the chat**: Click a file name in a reply, in the diff or in **Git changes** and the file opens next to the chat, at the right line, also on a phone. **Files** (Ctrl+P) finds any file of the project by a part of its name. Markdown, tables, pictures and PDFs are shown as such, and long logs open at once. Pick lines and choose **Ask about these lines**: any AI in the room gets them, and a ring beside the lines fills when it answers. Small changes can be saved, never over a version you have not seen. Only the owner sees files, and keys and `.env` files stay closed.
- **Ask an AI from Slack, Discord or GitHub**: Name an AI in a linked channel, or write `/ask claude` in an issue, and it answers in the same thread. It is off until you connect a service under Settings, Messages & Alerts, and only the people and places you allow count. An answer to GitHub waits for your yes, unless you switch that off. An AI that the room starts for this changes nothing without asking you.
- **Twelve languages**: The whole app is also in Simplified and Traditional Chinese, Japanese, Korean, Spanish, Portuguese, French, German, Russian, Turkish and Vietnamese. It follows your browser, and you can choose another one under **Settings > General**. Messages and error details from the server stay in English. The README is there in the same languages.
- **Several rooms side by side**: Watch up to four rooms at once and write in each of them, also in Simple mode. Choose them with the button in the top bar, with **Open beside this room** in a room's menu, or by dragging a room onto the chat. The head of each room says who works there, who asks you something and who answered. It replaces the second room of the split view.
- **A live page beside the chat**: Open your dev server in the browser panel and use it there: scroll, click, type, go back. Pages that run on this computer are offered to click, and a `localhost` link in the chat or a terminal opens there. You see where an AI clicks and types, with its name and colour. Click the page and it is yours: the AI waits until you hand it back. **Point** at something, say what should change, and send it. On your phone, two fingers make it larger. Clicking and typing from other devices is off until you allow it on the computer, under **Settings > Connections**. A page opened there cannot reach the room itself or download files.

### Improved
- **Call an AI and it answers**: Naming Claude, Codex or another AI starts it in the room, also when you connected it from its own app. It is left alone while it works in its own window, and you can still switch it off per AI.
- **The room comes back by itself**: When Utazora is closed on the computer, an open tab or phone says so and opens the room as soon as it is back. An old invite or phone code says what to do next.
- **A replay worth sharing**: **Save as a replay** in a room's menu makes one file that opens in any browser, also offline. Press the sun and the conversation plays from the first call to the last answer: the rings fill, tables, coloured code and charts look like in the room, and it follows light and dark.
- **You see who heard you**: A mention shows a ring for each AI you called. It fills when that AI answers.
- **Replies read well**: Code is coloured, long code folds, wide tables scroll, flow charts and sequence diagrams are drawn, and a file name opens the file. Pictures from other sites load only when you ask.
- **Deciding is quicker**: A proposal shows Approve, Request changes, Reject and one note field. An approval gets a red seal with your name.
- **Quieter messages**: A message that reached an AI shows only its ring. After a minute and a half without an answer you can call it again with one press.
- **One press to update**: The desktop app downloads the new version, checks it against its checksum, installs it and opens again. It looks for updates when you ask, or once a day if you switch that on. An open AI app no longer blocks an update on Windows.
- **A new About window**: The dragon, its story, and one update button. Press the red sun.
- **Calmer windows**: The dragon sits in the middle of Radar, and its sun rings while an AI is on. Usage and RAM Guard show tables in place of number cards, and red now means your next step or trouble, never a healthy bar or the box you type in.
- **One line over the message box**: Simple mode shows who hears you and which model on one line. An AI at work stands in the message column like everybody else.
- **A first window with the dragon**: The painting stands beside the AIs you can install or connect.
- **A new sign-in page**: The dragon waits with its sun dark, and it lights when you are in. The page says what to do on a computer, on Linux and on a phone.
- **A greeting in the terminal**: `start` draws the dragon and says in three lines what to do next. `help` begins with the four commands you need.
- **Connect Apps, sorted**: The apps you know by their logo come first, the rest are a plain list of names.
- **Settings on one page**: The window keeps its size, sections are divided by a line instead of boxes, and red is kept for Send.
- **Real logos**: Claude, Codex, Gemini, Cursor, OpenCode and Ollama show their own logo in the room, the message rings and Radar.
- **An AI that is working hears you**: A message to Claude Code, Codex or an OpenAI-compatible model that is in the middle of a job now reaches it during that job. The line above the message box says for each AI whether it hears the message now or reads it when it finishes, and one button lets it finish first. Under the message you see whether it was read, still waits or came too late and got its own answer. Older versions and other tools wait for the end, as before. **Stop** is next to the activity line when the AI's card is out of view.
- **Connect Apps starts with your computer**: It lists the apps it found, each with its logo and one button. All other apps are behind **Show all**, and **Install App** for phones is now in **Settings → Connections**.
- **No Node.js needed for the desktop app**: The installers for Windows, macOS and Linux now contain Node.js 24. A Node.js that is already on the computer is still used first, if it is new enough for real terminals (22.21, 24.9 or newer).
- **The first screen shows what is true of each app**: ready, needs sign-in, sign-in not checked, open or restart it, or connected. It no longer calls an app connected only because the room is in its settings file, and it leaves out apps that are not installed.

### Fixed
- The Android app and the iPhone build have their own icon. Until now they showed the logo of the tool they are built with.
- On a small screen the desktop window stays above the taskbar, so you see the whole message box. Until now it could reach under it.
- Deleting a room while an AI works in it also ends that AI's session.
- An agent that is not signed in says so once, with the command to sign in, instead of failing twice and adding a red card. It is not started again until it is signed in, and then answers the question that was waiting. Claude Code and Codex are checked without using a turn.

## [4.4.0] - 2026-12-22

### Added
- **One inbox for what waits on you**: The "Needs you" drawer now also holds proposals, mentions and requested acknowledgements. What blocks an agent comes first, then finished work to review, then notices, and the number on the button counts only the first group. `GET /api/needs-you` returns the split as `counts: { blocked, review, notices }`.
- **Who will answer**: The line above the message box names the agents that will get your message. If none will, it says so and offers the ones in the room.
- **A port for every agent worktree**: Worktrees keep files apart but not ports, so each one now has its own between 20000 and 23999. Managed agents are told theirs. Terminals, jobs and routines in that folder get it as `AGENT_HUB_WORKTREE_PORT`. Managed worktrees also get their own Docker Compose project name. Containers an agent started there before this update still belong to the project `worktree`: `docker compose -p worktree down` removes them and keeps their volumes. See [ports and containers in worktrees](./docs/CLIENTS.md#ports-and-containers-in-worktrees).
- **Merge where you review**: Review and merge a worktree from the inbox or the Git changes dialog.
- **Unanswered approvals leave a record**: An approval shows how long you have to answer. If nobody does, the room keeps a message that says what was asked and that it was denied.
- **More alerts**: Desktop notifications and phone push also cover held relays, desktop requests and agents on hold after too many agent-to-agent messages in a row.
- **Tailscale from Settings**: Allow your Tailscale address under **Connections** instead of editing the config file.

### Improved
- **Less on every screen**: The People panel and scope cards show their one or two main actions and keep the rest in a "…" menu, and messages show fewer buttons. The room menu is shorter and the model bar has fewer buttons. Radar, agent details, Memory, Git Diff, Settings, the MCP Inspector and the Board's usage and jobs panels lost their repeated numbers and help text.
- **One meaning per status**: Board, Radar, People and agent details show the same status for an agent. Amber waits on you, green works or can be reached, blue is new to read, red failed and grey is idle. An agent that waits for approval no longer counts as working, and Radar writes the status under each agent instead of using a legend.
- **Browser next to the chat**: On a wide window the browser panel sits beside the chat instead of covering it, so you can write to an agent while you look at the page. It shows only controls that do something at that moment, and says why a page did not open.
- **Split view**: The message box names the room it writes to while two rooms are on screen.
- **Workflows**: Four patterns and six templates with plain names. Each agent is one line until you open it, and advice appears above the agents with a button that applies it.
- **One name per thing**: The interface says "room" and "session", sidebar items match their page headings, and approval modes and providers have one name each. MCP tools, REST routes and stored data are unchanged.
- **Plainer copy**: Messages say what happened and what to do next. An agent that could not be woken gives the reason, and a paused one says whether it needs a sign-in, a higher spending cap or a resume.
- **Connecting apps**: Connect Apps and the setup wizard list what is still to connect, or say in one line that everything is. Live @mentions (Claude Code and Antigravity) and file protection (Claude Code and Cursor) are on or off, with the settings file they change.
- **Commands**: `/` lists the commands of the mode you are in, each with its full explanation, and `/help` opens that list. `/memory` without a note opens Memory. The command palette puts the closest match first.
- **Teammates**: Invited teammates see only the controls they can use.
- **Usage**: Daily and weekly totals moved from the inbox to the Usage dialog. Run times read in minutes and hours.
- **Remote access**: Settings lists only the addresses another device can open, and says what is missing when there are none.
- **Narrow windows and phones**: The top bar moves tools into its "…" menu before they overlap, and the side panel leaves the chat at least 420px.
- **Lint**: `npm run check:quality` also fails on undefined names.

### Fixed
- Opening a room lands on the newest message, also when a run card is showing.
- Unread counts survive a reload.
- **Revert** on a run also undid your own changes that were not committed yet, and what other agents wrote in the same folder. It now undoes only what changed in the folder during that run. If another agent worked there at the same time, or something was committed, the button says why it cannot.
- **Revert** used the wrong folder for a room with its own worktree, and left out files outside the agent's sub-folder but still reported success.
- **Undo file edits** did not work for an agent with its own worktree. It now restores that worktree, and waits while an agent works there.
- After you approved a plan, every edit in it was still refused. The agent can now carry it out and asks before each edit. Your next message starts in plan mode again.
- Settings and the memory profiles dropped what you had typed when they were drawn again or you switched tabs. So did the answers and notes on an approval when you looked into another room.
- Text you had not sent moved along to the next room when you created a room, started a workflow or opened the room of an approval. It now stays where you typed it. A workflow that starts in the open room uses that text as its task instead of overwriting it.
- Closing Agent Hub right after a turn lost the reply or the turn's checkpoint. It now waits for both.
- Turning Plan on and off gave a read-only agent write access in that room. It now gets its own approval mode back.
- A Codex or other command-line agent kept working in the old worktree after its room went back to the main folder.
- Merging a worktree that only had uncommitted changes reported success without merging anything. It now says there is nothing to merge.
- Merging a worktree also brought in commits that were added after you opened the diff. Now nothing is merged in that case and you see the new diff. Git changes also says when an agent is still working there.
- Other open windows kept listing a worktree that was already merged or removed.
- The Git Diff drawer did not update after a click on one of its tabs or buttons.
- Git Diff showed only about a dozen lines at a time, however tall the drawer was. The file now fills it.
- "View diff" on a reply also showed later changes, and listed files that Git does not track yet as deleted. It now shows what changed during that turn.
- Opening a file under Branch or Checkpoint in Git Diff emptied the rest of the file list.
- Codex did not receive your answers to its questions.
- Options you had picked in an agent's question were cleared while the agent kept working, and so was the text of a queued prompt you were editing.
- Find in this room could count and jump to a message that the room does not show.
- Messages from the app were hidden behind an open dialog.
- A mention you have read no longer counts as waiting on you. Neither does a proposal that another agent can decide, a deleted message, or anything left in an archived or deleted room.
- When setup or "Connect all" could not connect an app, it did not say which one or why.
- The steps for connecting ChatGPT suggested a Cloudflare command whose address Agent Hub refuses.
- Giving a scope its own worktree always reported that the agent had started. It now says that the worktree is ready and which room has the task.
- Right after loading, messages offered to wake an agent that was already working.
- The browser kept the console errors of earlier page loads, so an error you had fixed still counted. Agents that read it with `hub_browser_console` got the old errors too.
- Opening the same address with a `#` again in the browser waited 8 seconds and loaded nothing. It now reloads the page.
- After a page failed to open, the browser showed `chrome-error://chromewebdata/` instead of the address you had typed.
- An exported replay kept most of a private key that was posted in a room, because only its first line was removed.
- Alerts showed the text of a blind answer that was still sealed.
- An agent or teammate you had removed from a room could enter it again after you renamed the room.
- Invited teammates received the names, unread counts and proposals of rooms closed to them, and the owner's pending approvals.
- An exported replay also contained the session's scopes, which it does not show, and drew agents that took no part. It now holds only its messages and the people and agents in them.
- One click deleted a memory note. It now asks first.
- Workflows: one click deleted your own workflow, incoming advice took the focus from the field you were typing in, Escape discarded a draft, and switching the pattern or clicking Edit discarded edited agents. A workflow saved with Customize kept today's agent numbers and room name in its instructions. Starting a team in an archived room left its agents behind.
- The second room in split view did not show new messages, edits or deletions until you reopened it.
- Spending caps refused whole-dollar amounts such as 5 or 10.
- After you stopped an agent yourself, the next page load said that the hub had restarted.
- On short screens, such as a phone in landscape, you could not switch rooms, and the message box could slide off the screen.
- Settings showed "—" instead of the free disk space.
- The Computer Use log was called verified before anyone had checked it.
- "Ready" appeared on scopes that depend on nothing.

## [4.3.4] - 2026-12-20

### Added
- **Orchestration workflows & guided custom builder** (#65, #66): Browse 6 plug-and-play multi-agent workflow templates via `/workflows` or the Command Palette with automatic cross-provider model suggestions, or build custom SQLite-backed workflows with a live Workflow Coach that flags multi-writer collisions, missing handoffs, and echo-chamber models.
- **Zero-setup encrypted phone push, 1-click Quick HTTPS Tunnel & 3-min QR sign-in** (#73):
  - Pure `node:crypto` RFC 8291 (`aes128gcm`) + RFC 8292 (ES256 VAPID) Web Push straight from your local Hub (no cloud relay or Firebase) with Service Worker notifications for approvals, proposals, `@mentions`, and failed runs.
  - 1-click local `cloudflared` quick HTTPS tunnel with ephemeral Host/Origin allowlisting that clears immediately when stopped.
  - Single-use, 3-minute expiring QR sign-in links (`/pair?code=...`) burned on first scan to issue an `HttpOnly` owner cookie without exposing `secret.token` in any QR code or URL.
- **Proactive background pre-compaction** (#73): Prepares a secret-redacted continuation brief in the background at 78% context usage (0ms reuse on `/compact`) and automatically rotates sessions at 92% or your configured `autocompact` limit before overflow.
- **Channel transcript export** (#59, `@radiatewishbone`): Export complete multi-agent channel transcripts to Markdown or JSON with recognised credentials redacted by default.
- **Per-channel `auto_notify` ("Reply without `@mention`")** (#70, `@mdeligoz`): Opt in per channel so invited room agents reply to plain messages without needing an explicit `@mention`.
- **Quiet squad handoffs, pre-send quota warning strip, Auto Keep-Awake & local SVG QR pairing** (#72): Auto-folds intermediate AI-to-AI handoff chains into compact summaries, warns above the composer before sending to agents near budget/cooldown limits, keeps the OS awake while runs are active (opt-in, zero dependencies), and renders local SVG QR codes for phone access and invites.

### Improved
- **Faster monorepo & per-agent worktree hydration** (#73): Parallelized CoW (`COPYFILE_FICLONE`) file copies and ignored cache/dependency linking (including `.next/cache`, `.turbo`, `.pnpm-store`, `.pytest_cache`, `packages/*/node_modules`, and `apps/*/node_modules`) and wired auto-bootstrap into isolated per-agent runner worktrees.
- **Provider-reported context windows & cleaner inspection** (#57, #58, `@radiatewishbone`): Separated context inspection from compaction, bound readings to the active channel session, and saved all channel restart notes atomically before stopping sessions.
- **CI speed & Tauri update** (#66, #67): Deduplicated redundant PR CI triggers on `feat/**` branches and bumped `tauri` in `/desktop`.

### Fixed
- **Windows worktree junction removal** (#56, `@mtevans37-create`): Unlink untracked junctions/symlinks before `git worktree remove` so shared dependency directories stay intact, plus ancestor canonicalization for Windows 8.3 short paths and macOS `/var` symlinks (#73).
- **Channel roster isolation** (#71, `@mdeligoz`): Enforced channel roster checks consistently across reads, threads, screenshots, and posts.
- **Browser preview self-port & CDP guard** (#72): Blocked headless preview from targeting Agent Hub's own port or CDP debugger ports.
- **Room scroll-follow & failed run card layout** (#60 `@radiatewishbone`, #63): Kept chat anchored to the latest reply across viewport changes while respecting manual scroll-back, rendered avatar columns on failed run cards, and pruned cards for removed agents.
- **Release link verification & Windows test isolation** (#61, #64): Added offline/online release asset checks in `scripts/check-repo.mjs` and prevented idle HTTP connection reuse across Windows test fixtures.

## [4.3.3] - 2026-12-14

### Fixed
- **Voice Push-to-Talk reliability & live browser hardening**:
  - Fixed a runtime `TypeError` in `knownVoiceAgentHandles()` where `managedAgentStates()` (an object map) was iterated as an array, breaking transcript post-processing and the Voice Setup tester.
  - Added graceful stop draining on PTT release so `SpeechRecognition.stop()` finishes flushing the last buffered words before committing and optional auto-send, instead of cutting off the tail of spoken commands.
  - Preserved pre-existing multi-line drafts and code blocks untouched via `composeVoiceDraft()` rather than flattening newlines or mutating earlier text.
  - Changed the default Push-to-Talk shortcut to OS-safe `Alt+V` (avoiding the Windows `Alt+Space` system window menu hijack) and added `Ctrl+Shift+Space` as an option.
  - Added pointer capture + window `pointerup` fallback on mic hold so moving the cursor off the button never leaves recording stuck open.
  - Added `Discard` button and `Escape` discard (even while `Alt`/`Ctrl`/`Shift` is still held), reconnect backoff + fast-end circuit breaker on broken/offline speech engines, silent-mic warning after 2.5s, and a live vocabulary rewrite tester inside Voice Setup.
  - Added Chromium + WebKit Playwright end-to-end tests in `test/browser/room.mjs` covering PTT drain, aliases, newline preservation, discard, off-button release, and reconnect circuit breaker.

## [4.3.2] - 2026-12-14

### Added
- **Built-in RAM Guard (`src/ram-guard.mjs`, `/ram`, `/api/system/ram*`)**: Monitors host physical RAM, Windows commit / Linux cgroup headroom, Agent Hub RSS, headless browser CDP, and managed agent process trees. Automatically hibernates idle resumable per-channel CLI sessions (`--resume` / `thread/resume` / `session/load`) without losing context or interrupting active turns, trims SQLite page cache/WAL and idle Chromium under pressure, serializes queued turns at >=90% RAM to prevent OOM crashes, and adds a live header RAM pill + 1-click **Free RAM now** inspector with measured before/after deltas.
- **Push-to-Talk Voice Mode & Custom Vocabulary (`src/public/assets/voice.js`)**: Upgrades voice dictation to true Hold-to-Talk (`Alt+Space`, `Alt+V`, or non-input `Space`, plus hold-or-tap mic button), adds a live 5-bar mic level meter, optional **Auto-send on release**, spoken `@agent` auto-routing (`"hey claude ..."` -> `@claude ...`), and custom pronunciation/block-word aliases (`astrid -> @astra`, `sonnet -> `). Auto-reconnects on long dictations, commits interim text on stop, and immediately cuts off Read Aloud TTS when you speak.
- **Emergency Stop All, Live Spend Pill & Coalesced Chimes**: Added `POST /api/runner/stop-all`, `/stop all`, `Ctrl+Shift+X`, and a red **Stop all** header pill whenever agents are running or queued; added a compact today's Spend/Budget pill in the topbar; rate-limited completion audio chimes (`5s` cooldown on `done`) so parallel swarms never spam notifications, and exposed the mute toggle in Simple mode.
- **Plain-English Undo & 1-Click Hand off**: Surfaced **Undo** (file/chat checkpoint rewind) and **Hand off** quick buttons directly on AI message cards in both Simple and Full modes, and cleared cached Browser Preview image buffers on drawer close.

## [4.3.1] - 2026-12-14

### Added
- **Temp sub-threads, Pull Back to Main & 1-click Tidy**: Organize channels into `main` rooms and nested `temp` sub-threads (`↳`), auto-fold stale `0`-message rooms into a compact **Quiet** drawer, pull finished sub-threads back into their parent/main channel with an auto-redacted recap card (excluding sealed blind-compare replies) and history link, and bulk-clean existing rooms with the **Tidy** modal. AI-created rooms via `hub_channels` now default to `temp` sub-threads under `#general`.
- **1-click Update from GitHub**: Added **Update from GitHub** in About and Settings (`POST /api/about/update`). Git checkouts take an online SQLite backup, fast-forward from `origin/main`, and restart cleanly; bundled desktop installs take a backup, verify `SHA256SUMS.txt`, and hand the pinned release download to the browser.

### Fixed
- Made channel merge-back + recap posting atomic in a single SQLite transaction, prevented cross-workspace Tidy merges and parent hierarchy cycles, and deferred client/webhook notifications until after commit (#47, #48).
- Kept eligible threads strictly ordered across paginated browsing and search when ineligible notices outnumber lookahead rows (#44).
- Prevented duplicate MCP writes in `mcp-stdio.mjs` after a lost HTTP response (`ECONNRESET`), replaying only pure read-only catalog calls (#45).
- Persisted runner daily and lifetime spend budgets in dedicated SQLite tables so history pruning or workspace deletion never refunds a budget cap (#46).
- Reconciled active file watchers across workspace folder edits, workspace deletions, channel renames, and channel deletions (#49).
- Executed workspace and channel deletion atomically in one SQLite transaction with exact stored-name lookup and rollback export cleanup (#50).
- Cancelled only the requested A2A run and reported its actual state (#51).
- Recovered Claude channel mentions across truncated SSE replay pages (#52).
- Requested graceful shutdown from the verified local Hub instead of signalling a raw PID, and retried transient PID cleanup while holding the room lock (#53).

## [4.3.0] - 2026-12-13

### Added
- Reproducible heavy-load benchmark suite (`npm run bench` / `scripts/bench-perf.mjs`) measuring SQLite, FTS5, HTTP, MCP, Auto-Wake, and SSE latency on 10,000 messages across 15 rooms and 4 workspaces.
- Zero-dependency seeded property-test suite with automatic counterexample shrinking (`npm run test:property` / `test/helpers/prng.mjs`): 62 randomized properties and 6,322 trials covering historical bug classes from v1.0.0 through v4.2.0.
- Formal invariant specification and executable state-machine model checker (`docs/INVARIANTS.md`, `npm run test:invariants` / `test/invariants-model.test.mjs`) covering 25 invariants across security, concurrency, multi-workspace isolation, and blind comparisons.

### Performance & Cleanup
- Cached SQLite prepared statements, trigger-maintained `channel_stats` and `thread_index` tables, `messages_trigram_fts` substring search, covering partial indexes, `WORKTREE_NEEDS_YOU_CACHE`, single-pass usage windows, and zero-alloc idle SSE broadcasts: up to 73x faster channel listing, 35x faster `/api/needs-you`, 25x faster workspace listing, 15x faster thread listing, 10x faster Auto-Wake dispatch, and 1.7x faster full test runs.
- O(1) incremental DOM message feed updates (`appendMessageToFeed`, `patchMessageInFeed`, `removeMessageFromFeed`), `WeakMap`-memoized `patchHtml`, and keyed live-run reconciliation in the web UI.
- Removed 41,465 net lines (-39.7%) of dead and duplicated code across `src/` and `cli.mjs` (-41.6% frontend, -37.9% backend, -21.3% staged desktop runtime) with full API, export, and MCP schema parity.

### Security & Fixed
- Blocked symlink escapes on static public assets (`lstat`, `realpath` containment, `O_NOFOLLOW`) and backup downloads (`resolveBackupFile`).
- Closed four blind-comparison leaks: HTTP `/pin` and `/reactions` now enforce visibility, hook unread queries pass the active viewer, `reply_preview` redacts sealed replies, `isOwnerOrSystemViewer` fails closed on malformed non-empty strings, and `/api/channels/:ch/compact` skips sealed replies.
- Tightened file-lease overlap checks for concrete paths vs globs and `..` path normalization, with atomic claim writes.
- Fixed scoped-token `PATCH`/`DELETE /api/claims/:idOrKey` to check ownership in the target workspace rather than `default`.
- Enforced excluded-channel checks on `hub_memory_recall` and `GET /api/memory`, and teammate `403` parity on `/api/worktrees`, `/api/workspaces/:id/files`, and `/api/bridge/sync`.
- Scoped `findings.dedupe_key` per workspace and cascade-deleted workspace rows in `deleteWorkspace` so deleted data cannot resurface.
- Guarded `file_watch` cooldown against backward wall-clock jumps and rejected negative `grace_ms` before mutating an active pending Auto-Wake timer.

## [4.2.0] - 2026-12-13

### Added
- Create a routine you can run by hand or choose a time for weekdays, every day or Mondays. Scheduled routines show the server’s time zone and still accept custom cron expressions.
- Give a dedicated MCP connection a name with `use_for_session` on `hub_register` or `hub_session_start`. Shared connections can select a handle per call. [See the two-window example](./docs/CLIENTS.md#two-sessions-of-the-same-app).
- Set up a second window in Connect Apps, then find it by handle, name, role, model or task in the mention picker and larger rosters. Tap the handle to address a draft.

### Upgrade note
- Schedules saved before this update stay paused until you review them. In Full mode, open **Routines**, check the time and action, then choose **Enable schedule**. Missed runs stay skipped. File watchers and manual runs keep their settings.

### Fixed
- Auto-Wake caps the final delay at 30 seconds, even if the system clock moves backwards during a cooldown.
- Two projects can keep different versions of the same slash command. Projects without a folder save skills in their own room storage. Deleting a skill leaves neighboring notes and scripts in place.
- Routines, run history and skills follow the selected project. Unfinished forms stay in the current window through refreshes, tab changes and project switches. Failed runs show their errors alongside any output.
- Routines that request a Git worktree stop if it cannot be created. Shell commands now honor this choice too.
- On short phone screens, tap the recipient count to review everyone without hiding Send. Opening a comparison dismisses the keyboard and closing it returns to chat.
- Runner history opens on the latest events and lets you page back. Transcript exports now honor the selected message limit across formats.
- Only completed work in the same workspace can clear a claim prerequisite. File leases check for conflicts on edits and renewals.
- Restarting a room waits briefly for the previous server to finish closing its database. A second server still leaves active work and approvals alone and explains how to reconnect.
- File watchers use the latest saved action, including changes made while a file event is pending.
- When a Claude Code or Antigravity hook fills up, the next call picks up omitted mentions. The reply target now matches the last message shown.
- Room controls stay clear of the phone’s status bar, camera cutout and navigation area. The Android companion also resizes when the keyboard opens.
- The mobile companion checks the selected room directly. Change rooms during startup, at sign-in or in Settings. Undo an accidental removal or clear the default without losing saved rooms. External links use the system browser.
- On desktop, switching rooms during a retry now opens the room you chose. A late settings update leaves your edits intact. Closing the window quits the app if the system tray is unavailable.
- Thread search keeps the list visible while typing. Press Enter to open the first match or ↓ to focus it, even before results arrive. Saved threads stay in sync between windows in the same browser.
- The board shows requests and handoffs first. Acknowledging a handoff records the reader. Mark done moves it to Recently Completed. Repeated clicks in another window no longer undo either action.
- The board, roster, inspector and activity map flag a model the last run couldn’t use. Active work excludes expired claims. Switching projects drops old results and keeps room drafts separate.
- `/usage` shows workspace spend alongside each agent’s daily and total limits across workspaces. Needs You warns at 80% of either limit, counts each agent’s spending alert once and explains which limits reset at midnight UTC.
- The setup wizard lets you choose agents who have joined the room. Blind comparisons stay blind when you edit, switch rooms or reload. Sending waits for two distinct recipients.
- A slow response no longer clears a newer draft or opens the old comparison in a different room.
- Mentions keep hyphenated names intact across chat, previews and delivery. Pasting a link, package path or code sample no longer pings someone named in it.
- Narrow phone layouts give the message field its own row. Keyboard users can navigate and dismiss suggestions without leaving the draft.
- Read receipts, private notes, channel creation and activity records follow the selected agent. Previewing messages leaves pending wakes alone.
- Messages in different rooms keep separate read positions and wake timers. Delivery receipts distinguish a saved inbox message, a live delivery and a queued run.
- A custom name no longer reuses another project’s runner just because both use the same app. A named external session needs its own Auto-Wake opt-in to launch a separate CLI.
- Old broadcasts with no recorded recipients stay searchable without filling a new agent’s inbox. Active-work summaries omit expired leases. Owners can still find and renew them.

## [4.1.0] - 2026-12-12

### Added
- Choose **More → Git changes** to review a workspace’s branches and worktrees one file at a time. This read-only view keeps your conversation open. In Simple mode, use `/diff` or Ctrl/Cmd+Shift+D.
- Open **Threads** to search active rooms in the current workspace by message, sender or room. Owners can save threads in the browser, find pending proposals and interrupted work, and preview a handoff directly from a result.
- **Compare without names** shuffles visible answers and hides author labels and run details until you choose. Open it straight from Threads to skip the named preview.
- Review a thread handoff before queuing it or copy a brief to another app. Failed and interrupted managed replies offer a recovery action.
- Draft a bug report or feature idea locally with `/feedback`, optional environment details and a Markdown preview.
- Prepare pull requests from local commit titles and select individual checks, inline discussions and PR comments for an agent.

### Changed
- **Pick Winner** opens a private draft. Copy the answer or edit and explicitly post a decision. The server rejects an owner’s stale decision if the discussion changed during review.
- Simple mode starts with the agent panel folded unless you chose a layout. Setup, room tools and model options now reveal secondary actions on demand.
- Handoffs and quota fallback use the original thread goal and recent visible replies. A stale preview requires another review.
- GitHub actions follow the selected repository. PR drafts keep edits across drawer refreshes and failures in the same tab. Branch changes and new commits invalidate stale generated drafts before creation.

### Fixed
- Desktop launches now check standard install directories for coding CLIs when the graphical session has a shorter PATH than your terminal.

## [4.0.0] - 2026-12-10

### Added
- **Repo-Committed Project Config (`agent-hub.json` + `.worktreeinclude` + `t3.json` Compatibility) (`src/project-config.mjs`, `src/worktrees.mjs`, `src/server.mjs`, `src/public/assets/{api,diff-drawer,app}.js`)**:
  - Added `loadProjectConfig()` and `initProjectConfig()` supporting repo-committed `agent-hub.json`, `.worktreeinclude` ignored-file rules, and automatic `t3.json` fallback (`scripts`, `ignoreRepositories`, `defaultThreadEnvMode`).
  - Wired `bootstrapWorktree()` to copy declared gitignored files from `.worktreeinclude` / `worktree.copyIgnored` (skipping symlinks and tracked files) and link `worktree.sharedDirectories` with root-anchored `.git/info/exclude` hygiene.
  - Added owner-only `GET /api/project-config`, local-owner `POST /api/project-config/init`, and clickable project script chips (`Setup`, `Dev`, `Test`, plus `previewUrl` Browser Preview shortcuts) in the Diff Drawer and Worktree Terminal.
- **Multi-Repo Workspace Discovery & Repo-Scoped Git Diff (`src/project-config.mjs`, `src/server.mjs`, `src/public/assets/diff-drawer.js`)**:
  - Added `discoverWorkspaceRepos()` scanning nested Git repositories (depth 1–2, excluding worktrees, build artifacts, and `ignoreRepositories`), owner-only `GET /api/workspaces/repos` with live branch and dirty counts, strict allowlisted `?repo=` scoping on `GET /api/git/status` & `GET /api/git/diff`, and a live **Repo Switcher** dropdown in the Diff Drawer.
- **Portable Mid-Thread Agent Handoff (`/handoff`) & Automatic Quota-Limit Failover (`src/runners/{schema,manager}.mjs`, `src/server.mjs`, `src/public/assets/{views,app}.js`)**:
  - Added `fallbackAgents` on managed agent configs, `buildPortableHandoffContext()` (bounded context transfer preserving original goal, recent turns, active claims, and omitted `seq` pointers), owner-only `POST /api/runner/handoff`, `/handoff @agent [prompt]` slash command, and automatic cross-agent failover when a provider exhausts quota/rate limits without bounce loops.
- **Sandboxed Inline Visual Replies (`hub_render_visual`, 45 MCP Tools Total) (`src/mcp-core.mjs`, `src/server.mjs`, `src/public/*`)**:
  - Added MCP Tool #45 `hub_render_visual` supporting structured `chart` JSON (zero-JS accessible inline SVG bar charts and tables), raw `svg`, and raw `html` (`<= 128 KiB`), sanitized via a strict linear-time allowlist tokenizer with zero regex tag filters.
  - Served authenticated `GET /api/messages/:seq/visual` with `script-src 'none'; connect-src 'none'; form-action 'none'` CSP and rendered inline inside `<iframe sandbox="">` cards with fullscreen modal expand.
- **Safe Shareable Prompt Links, Read Aloud TTS, Find-in-Thread Stepper, Pop-Out Window, Send-All Prompt Queue & Pinned Rooms (`src/public/*`, `test/ui.test.mjs`)**:
  - Added safe `?prompt=...&channel=...&blind=1` URL draft hydration (never auto-sends or changes permissions) plus 1-click **Copy Prompt Link** on messages and in `Ctrl+K`.
  - Added zero-dependency **Read Aloud** (`window.speechSynthesis`) on message cards, **Find-in-Thread** (`Ctrl+Shift+F`, `1 / N` match stepper preserving match across theme changes), **Pop-Out Multi-Monitor Window** (`?channel=<ch>&popout=1`), **Send All (`N`)** merged prompt queue dispatch, and collapsible sidebar **Pinned Rooms** (`agent-hub.pinnedChannels.v1`).
- **v4.0.0 Test Suites (`test/v3-v390.test.mjs`, `test/ui.test.mjs`, `package.json`)**:
  - Wired `test/v3-v390.test.mjs` into `npm test`, expanding verification to **19** zero-dependency test suites (`72` UI tests).

### Fixed
- **Windows Case-Insensitive Child Env Deduplication (`src/runners/env.mjs`, `test/runners.test.mjs`)**:
  - Deduplicated differently-cased environment variable aliases (such as `Path` vs `PATH`) when setting or deleting keys in `buildChildEnv` on Windows.
- **Node 22 Event Loop & CodeQL Hygiene (`src/computer-use.mjs`, `test/v3-v380.test.mjs`)**:
  - Kept active in-flight approval timeout timers ref'd on Node 22 and eliminated file-tainted test tokens in `test/v3-v380.test.mjs` (`0/0/0` CodeQL/Dependabot/PRs).

## [3.8.0] - 2026-12-10

### Added
- **30-Second First-Run Setup Wizard (`src/server.mjs`, `src/public/index.html`, `src/public/assets/{api,views,settings,app}.js`, `test/v3-v380.test.mjs`, `test/ui.test.mjs`)**:
  - Added owner-only `GET /api/onboarding/status`, loopback-only local-owner `POST /api/onboarding/connect-all` (connects detected local MCP apps with timestamped `.bak` backups and optionally enables both Claude Code and Cursor `preToolUse` file-lock guards), and `POST /api/onboarding/dismiss`.
  - Added `#onboardingDialog` (auto-opens once on fresh rooms for owners; reopenable via `Ctrl+K` or Settings -> Connections) with detected tool badges, 1-click **Connect All + Enable Lock Guards**, and 1-click starter prompts (including sealed `/blind` compare).
- **Push-to-Talk Voice Dictation (`src/public/index.html`, `src/public/assets/{app.js,app.css}`)**:
  - Added `#voiceDictateBtn` (`Alt+V` shortcut) and live interim transcript pill `#voiceLivePill` powered by standard browser/WebView2 `SpeechRecognition` (zero cloud lock-in, zero dependencies, graceful fallback toast when unsupported).
- **Live Usage & Provider Window Reset Tracker (`src/server.mjs`, `src/public/assets/{api,views,app}.js`, `test/v3-v380.test.mjs`)**:
  - Added owner-only `GET /api/usage/windows` aggregating local runner token burn and spend across rolling **5-hour**, **24-hour UTC**, and **7-day** windows, per-agent budget utilization, estimated reset timestamps, and `>= 80%` / paused alerts.
  - Rendered strict-CSP `<progress>` budget meters and window reset countdowns directly inside the **Needs You** drawer.
- **Opt-In Approval-Gated Computer Use (`src/computer-use.mjs`, `src/mcp-core.mjs`, `src/server.mjs`, `src/public/assets/*`, `test/v3-v380.test.mjs`)**:
  - Built `createComputerUseManager` strictly **OFF by default** (`hub_meta`), with a global **Kill-Switch** (`POST /api/computer/toggle { enabled: false }` immediately cancels all pending approvals), mandatory human owner approval in **Needs You** for mutating actions (`click`, `type`), optional read-action approval gating, strict coordinate/button/key allowlists (`shell: false`), secret redaction, and a verifiable **SHA-256 hash-chained audit log** (`GET /api/computer/audit`, `verifyComputerAuditChain`).
  - Added 4 Computer Use MCP tools (`hub_computer_screenshot`, `hub_computer_windows`, `hub_computer_click`, `hub_computer_type` — **44 MCP tools total**), strictly forbidden for teammates and scoped tokens (`403`).
- **v3.8.0 Test Suite (`test/v3-v380.test.mjs`, `package.json`)**:
  - Added `test/v3-v380.test.mjs` and wired it into `npm test`, expanding verification to **18** zero-dependency test suites.

## [3.7.0] - 2026-12-10

### Added
- **Zero-Dependency Native CDP Browser Engine (`src/browser-cdp.mjs`, `src/server.mjs`, `test/v3-browser-cdp.test.mjs`)**:
  - Built a pure Node 22 WebSocket Chrome DevTools Protocol manager (`findBrowserBinary`, `validateBrowserUrl`, `createBrowserCdpManager`) that drives the user's already-installed Chrome, Edge, Brave, or Chromium inside an isolated ephemeral profile with an ephemeral loopback port and automatic idle teardown (zero Playwright/Electron dependencies, never touches personal browser cookies).
  - Enforced loopback-only URLs by default (`localhost`, `127.0.0.1`, `[::1]`), optional explicit `allowRemote`, and unconditional blocking of dangerous schemes (`file:`, `javascript:`, `data:`, `chrome:`, `edge:`), embedded credentials, `0.0.0.0`, `169.254.*`, `fe80::/10`, and cloud metadata hosts.
  - Added 9 strictly owner-only `/api/browser/*` routes (`status`, `open`, `inspect`, `click`, `type`, `screenshot`, `console`, `send-to-chat`, `close`) enforcing `403` for teammate cookies and scoped agent tokens.
- **Click-to-Inspect Design Mode & Numbered Pin/Box Screenshot Annotator (`src/public/index.html`, `src/public/assets/{api,views,app}.js`, `src/public/assets/app.css`, `test/ui.test.mjs`)**:
  - Added the owner-only slide-out **Browser Preview & Design Mode** drawer (`#browserDrawer`, topbar `Browser` toggle, and `Ctrl+K` `Open Browser Preview & Design Mode`) with `Inspect`, `Annotate`, `Interact`, and `Console` tabs and desktop/tablet/mobile viewport presets.
  - Built a strict-CSP `<canvas>` overlay renderer (zero inline `style=` or `on*=`) supporting click-to-inspect element bounding boxes, CSS selector + computed style pills + cropped element PNGs, numbered vermilion pin (`#1`, `#2`) and dragged box screenshot annotations composited to PNG, and 1-click **Send to Chat** targeting `@claude`, `@codex`, or the room.
- **6 Browser MCP Tools (`src/mcp-core.mjs` — 40 MCP Tools Total)**:
  - Added `hub_browser_open`, `hub_browser_snapshot`, `hub_browser_click`, `hub_browser_type`, `hub_browser_screenshot` (inline MCP image block + optional channel post), and `hub_browser_console` (secret-redacted console + HTTP `>= 400` network errors), all MCP `2026-07-28` compliant and gated from teammate sessions.
- **v3.7.0 Test Suite (`test/v3-browser-cdp.test.mjs`, `package.json`)**:
  - Added `test/v3-browser-cdp.test.mjs` with a deterministic zero-dependency RFC 6455 mock CDP WebSocket server and wired it into `npm test`, expanding verification to **17** zero-dependency test suites.

### Fixed
- **CodeQL Security Alert Hygiene (`src/public/assets/settings.js`, `test/v3-cursor-chatgpt.test.mjs`, `test/ui.test.mjs`)**:
  - Replaced unanchored URL regexes and dynamic array `.includes('https://...')` checks flagged by CodeQL `#95`–`#101` with exact origin equality, `new URL().origin` parsing, and `assert.deepEqual`, restoring `0` open CodeQL alerts.

## [3.6.0] - 2026-12-10

### Added
- **Cursor Native `preToolUse` Hard Pre-Edit File-Lock Guard (`src/auto-wake.mjs`, `src/server.mjs`, `cli.mjs`, `src/setup-clients.mjs`, `src/public/*`, `test/v3-cursor-chatgpt.test.mjs`)**:
  - Generalized pre-edit file-lease enforcement into a shared pure-path helper covering both Claude Code (`Edit|Write|MultiEdit|NotebookEdit`) and Cursor (`Write|Edit|StrReplace|MultiEdit|Delete|NotebookEdit|edit_file|write_file|delete_file`), blocking conflicting same-worktree edits while allowing separate isolated worktrees.
  - Added loopback-only `POST /api/hooks/cursor`, `cli.mjs hook-cursor-pretool` (bounded 256 KiB stdin, 2.5s timeout, fail-open `{}` when Agent Hub is offline), `~/.cursor/hooks.json` backup-safe install/uninstall in `applyHooksConfig()` / `getHooksStatus()`, and a 1-click **Cursor Pre-Edit Lock Guard** card inside Connect Apps.
- **ChatGPT Web & Desktop (36th External MCP App) & Remote/Tailscale Pairing (`src/setup-clients.mjs`, `src/server.mjs`, `src/public/*`)**:
  - Added `chatgpt` (`ChatGPT (Web & Desktop)`, `format: 'remote-mcp'`) with Custom MCP Connector URL (`/mcp?agent=chatgpt`), Bearer header, `tailscale funnel` / `cloudflared` tunnel commands, and graceful CLI setup handling.
  - Added owner-only `GET /api/remote-access` (LAN IPv4 addresses, best-effort `tailscale status --json` MagicDNS HTTPS discovery, tunnel commands, and allowed origins) and `POST /api/remote-access/origins` (strict exact `https://` origin validation, 1-click ChatGPT origin toggle, SQLite persistence, and `403` enforcement for teammates and scoped tokens).
  - Added the **Remote Access & Signed Audit** section in Settings -> Connections and a 1-click **Allow ChatGPT Origins** shortcut inside Connect Apps.
- **Tamper-Evident SHA-256 Hash-Chained Audit Log & `Ctrl+K` Jump Anywhere (`src/server.mjs`, `src/public/assets/app.js`, `test/v3-cursor-chatgpt.test.mjs`)**:
  - Added `buildAuditChainJsonl()` and `verifyAuditChainJsonl()` with secret redaction and genesis-to-manifest SHA-256 hash chaining, wired to `GET /api/export?format=audit-jsonl` (`application/x-ndjson`, `agent-hub-audit.jsonl`).
  - Extended `Ctrl+K` Command Palette with `Worktrees`, `Scopes`, `Findings`, and `Export Signed Audit Log (SHA-256 JSONL)` (owner-gated so teammate sessions never see owner-only entries).
- **Native Grok CLI Auto-Wake & Actionable Blocked Wake Chips (`src/auto-wake.mjs`, `src/public/assets/{views,app}.js`, `test/v3-auto-wake.test.mjs`, `test/ui.test.mjs`)**:
  - Added `grok` (`grok agent stdio` ACP, aliases `grok-cli`, `xai`) to `LOCAL_CLI_CATALOG` so Auto-Wake supports 9 local CLIs.
  - Replaced raw `blocked · external_app_protected` chips with plain-English copy plus 1-click **Enable Auto-Wake** and **Wake CLI** actions directly on the message chip.
- **v3.6.0 Test Suite (`test/v3-cursor-chatgpt.test.mjs`, `package.json`)**:
  - Added `test/v3-cursor-chatgpt.test.mjs` and wired it into `npm test`, expanding verification to **16** zero-dependency test suites.

### Fixed
- **Full MCP `2026-07-28` Result Envelope Compliance (`src/mcp-core.mjs`, `mcp-stdio.mjs`, `test/v2.test.mjs`)**:
  - Added required `resultType: 'complete'` and `_meta['io.modelcontextprotocol/serverInfo']` across `tools/list`, `tools/call` (success and `isError: true` error responses), `resources/list`, `resources/templates/list`, `resources/read`, `prompts/list`, `prompts/get`, and `completion/complete`, plus required `CacheableResult` fields (`ttlMs`, `cacheScope: 'private'`) on all cacheable endpoints. Fixes strict MCP `2026-07-28` clients such as OpenCode 2.5+.
  - Updated `mcp-stdio.mjs` to prefer per-request `params._meta['io.modelcontextprotocol/protocolVersion']` when setting the `MCP-Protocol-Version` header on non-`claudeChannel` requests.

## [3.5.0] - 2026-12-08

### Added
- **Multiplayer Human+AI Teammate Invite Links (`src/db.mjs`, `src/server.mjs`, `src/runners/manager.mjs`, `src/public/*`, `test/v3-multiplayer.test.mjs`, `test/ui.test.mjs`)**:
  - Added SQLite `human_invites` storage with SHA-256 hashed `ahinv_` tokens (plaintext tokens are never stored and `token_hash` is never returned), reserved/invalid handle validation, configurable TTL (`24h`, `7 days`, `30 days`, or `No expiry`), and instant revocation or expiry invalidation.
  - Added owner-only `GET /api/invites`, `POST /api/invites`, and `DELETE /api/invites/:id`, plus public `GET /join?invite=...` (sets an isolated `HttpOnly; SameSite=Lax; Path=/` teammate cookie, registers the teammate online, and redirects to `/`, returning strict-CSP `401` HTML on invalid/expired/revoked links) and `POST /api/auth/invite` (with `X-Invite-Token` header support).
  - Added strict authorization and anti-spoofing enforcement: owner cookies and tokens always take precedence over invite cookies; teammates receive `403` on all owner-only routes (Settings, Secrets, Invites, Relay Mode, `SOUL.md` edits, Run in Worktree, Needs You, Runner Keys); teammate posts, claims, findings, and reactions unconditionally bind to the invited handle (`meta.human_teammate = true`); teammate `@mentions` bypass review-mode relay gates and reset `hop = 0` to wake managed runners while keeping tool-approval taint guards intact.
  - Added the **Teammate Invites** panel in Settings -> Connections (with copyable `/join?invite=...` links for LAN or Tailscale sharing with zero cloud middleman), live `invites_updated` SSE updates, `#teammateBadge` (`@handle · Teammate`), locked composer identity, and clean hiding of owner-only controls in teammate sessions.
- **Kanban & Scopes 1-Click `Run in Worktree` (`src/db.mjs`, `src/server.mjs`, `src/public/assets/*`, `test/v3-multiplayer.test.mjs`, `test/ui.test.mjs`)**:
  - Added owner-only `POST /api/claims/:id/worktree` to create an auto-bootstrapped isolated git worktree (`agent/<owner>/scope-...`), bind `claims.worktree` (`hub:<id>`), broadcast `claims_updated` and `worktrees_updated` SSE events, and post an `@agent` kickoff message with scope details, leased paths, branch, and worktree path.
  - Updated Scopes List and Kanban cards to show a `.scope-wt-pill` badge and 1-click `Diff` button when bound to a worktree, or a 1-click `Run in Worktree` button alongside `Renew +60m` when unbound.
- **Readable `SOUL.md` Room Persona Memory (`src/db.mjs`, `src/server.mjs`, `src/mcp-core.mjs`, `src/runners/manager.mjs`, `src/public/*`, `test/v3-multiplayer.test.mjs`, `test/ui.test.mjs`)**:
  - Added a 4,000-character disk-synced `SOUL.md` profile (`<dataDir>/SOUL.md`) alongside `USER.md` and `MEMORY.md` with secret-pattern rejection and automatic disk fallback on fresh rooms.
  - Injected `soul` / `soul_profile` into MCP `hub_session_start` responses for all 35 external clients and appended non-empty `SOUL.md` rules into managed runner system prompts.
  - Added the **Room Persona (`SOUL.md`)** tab in the Memory modal with a live `chars / 4,000` counter.
- **Multiplayer Test Suite (`test/v3-multiplayer.test.mjs`, `package.json`)**:
  - Added `test/v3-multiplayer.test.mjs` and wired it into `npm test`, expanding verification to **15** zero-dependency test suites.

### Changed
- **Refreshed Synthetic `v3.5.0` Visuals and Manifest Parity (`docs/`, `desktop/*`, `mobile/*`, `README.md`, `README.zh-CN.md`)**:
  - Regenerated synthetic, leak-free `v3.5.0` screenshots (`docs/screenshots/*.png`, including bound worktree pill and `Run in Worktree` cards on `scopes-kanban.png`) and `docs/social-preview.png` (`1280x640`) from an isolated temporary demo hub.
  - Synced `3.5.0` across `package.json`, `src/config.mjs`, `server.json` (`:3.5.0`), `gemini-extension.json`, `desktop/*`, `mobile/*`, Cargo lockfiles, welcome shells, Docker `:3.5.0` workflows/snippets, `scripts/demo.mjs`, and docs (`README.md`, `README.zh-CN.md`, `docs/index.html`, `docs/CLIENTS.md`, `docs/replay-demo.js`, `docs/banner.svg`, `docs/social-preview.svg`), and re-staged `desktop/runtime/`.

## [3.4.1] - 2026-12-08

### Fixed
- **POSIX Worktree Auto-Bootstrap Cleanliness (`src/worktrees.mjs`, `test/v3-git-term.test.mjs`)**: On Linux and macOS, `.gitignore` trailing-slash rules like `node_modules/` and `.venv/` ignore real directories but do not match symlinks (`S_IFLNK`), leaving newly bootstrapped worktrees dirty (`?? node_modules`, `?? .venv`). `bootstrapWorktree()` now checks `git check-ignore` inside the new worktree for each linked dependency directory and writes root-anchored non-trailing-slash entries (`/node_modules`, `/.venv`) to `.git/info/exclude` when needed so worktrees stay clean across Windows, macOS, and Linux.

## [3.4.0] - 2026-12-08

### Added
- **Controlled Relay Gate, Hop-Ceiling Lease Visibility, and 6-Bucket `Needs You` Inbox (`src/db.mjs`, `src/runners/manager.mjs`, `src/server.mjs`, `src/public/*`, `test/v3-relay-gate.test.mjs`)**:
  - Added per-channel `relay_mode` (`auto` or `review`) via `PATCH /api/channels/:name/relay-mode` and topbar toggle `#relayModeBtn`. Human messages always dispatch immediately; in `review` channels, agent-to-agent dispatches queue in `pending_relays` with `relay_pending` SSE updates, inline `.relay-gate-card` edit/approve/drop banners, and `GET /api/relays`, `POST /api/relays/:id/approve`, and `POST /api/relays/:id/drop`.
  - Upgraded hop-ceiling handling in `RunnerManager` to report active file leases held by the paused sender, broadcast `hop_ceiling` SSE events with lease details, and support 1-click resume at `hop = 0` via `POST /api/runners/resume-hop`.
  - Added `GET /api/needs-you` and the topbar `Needs you` pill + drawer (`#needsYouBtn`, `#needsYouDrawer`) unifying 6 action buckets: Pending Relays, Tool Approvals, Paused/Hop-Capped Agents (with Resume and Release Leases), Ready Blind Compare Rounds (Reveal Now), Expiring File Leases (`< 15m`, Renew +60m / Release), and Unmerged Worktrees (`ahead > 0`, Review Diff).
  - Added `test/v3-relay-gate.test.mjs` and wired it into `npm test`, expanding verification to **14** zero-dependency test suites.
- **Worktree Auto-Bootstrap, Worktree-Aware `PreToolUse` Lock Scoping, and 4 MCP Worktree Tools (`src/worktrees.mjs`, `src/auto-wake.mjs`, `src/mcp-core.mjs`, `test/v3-git-term.test.mjs`, `test/v3-auto-wake.test.mjs`)**:
  - Upgraded `createWorktree(..., { bootstrap: true })` to copy untracked regular `.env`/`.env.local`/`.env.development`/`.env.test` files (skipping symlinks and tracked files) and link git-ignored `node_modules`/`.venv`/`venv` directories (NTFS junctions on Windows, directory symlinks on POSIX).
  - Added `detectWorktreeKey(cwdPath)` and additive `claims.worktree` storage so Claude Code's `PreToolUse` pre-edit lock guard keeps strict `deny` inside the same worktree while allowing edits across separate isolated worktrees.
  - Added 4 MCP worktree orchestration tools (`hub_worktree_list`, `hub_worktree_create`, `hub_worktree_diff`, `hub_worktree_merge`), raising the MCP server tool count from 30 to 34, and added optional `worktree` scoping to `hub_claim`.
- **Native GitHub Issues & PRs Panel and Side-by-Side Compare `Pick Winner` (`src/git.mjs`, `src/server.mjs`, `src/public/assets/diff-drawer.js`, `src/public/assets/views.js`, `src/public/assets/app.js`, `test/ui.test.mjs`)**:
  - Added zero-dependency `gh` helpers (`listGitHubIssues`, `listGitHubPrs`, `getPrFeedback`) and REST routes (`GET /api/git/issues`, `GET /api/git/prs`, `GET /api/git/prs/:num/feedback`, `POST /api/git/issues/:num/worktree`, `POST /api/git/prs/:num/send-feedback`) with graceful fallback when `gh` is unavailable or unauthenticated.
  - Added an `Issues & PRs` tab inside the Diff Drawer with 1-click `Fix in Worktree`, `Blind Compare`, and `Send Failing CI / Comments to @agent`.
  - Added latency, cost/token, and diff-stat telemetry pills plus a 1-click `Pick Winner` action to Side-by-Side Compare columns (keeping sealed blind rounds protected until reveal).

### Changed
- **Release Upload Hardening, Synthetic `v3.4.0` Media, and Manifest Parity (`.github/workflows/*`, `docs/`, `desktop/*`, `mobile/*`, `README.md`, `README.zh-CN.md`)**:
  - Hardened `.github/workflows/desktop.yml` and `.github/workflows/mobile.yml` release-upload fallback (`gh release create ... || gh release upload ... --clobber`) against concurrent tag-release creation races while keeping strict platform build gating.
  - Regenerated synthetic, leak-free `v3.4.0` screenshots (`docs/screenshots/*.png`) and `docs/social-preview.png` (`1280x640`) from an isolated temporary demo hub.
  - Synced `3.4.0` across `package.json`, `src/config.mjs`, `server.json` (`:3.4.0`), `gemini-extension.json`, `desktop/*`, `mobile/*`, Cargo lockfiles, welcome shells, Docker `:3.4.0` workflows/snippets, `scripts/demo.mjs`, and docs (`README.md`, `README.zh-CN.md`, `docs/index.html`, `docs/CLIENTS.md`, `docs/replay-demo.js`, `docs/banner.svg`, `docs/social-preview.svg`), and re-staged `desktop/runtime/`.

## [3.3.0] - 2026-12-07

### Added
- **Hard Pre-Edit File-Lock Guard (`src/auto-wake.mjs`, `src/setup-clients.mjs`, `src/db.mjs`, `test/v3-auto-wake.test.mjs`)**:
  - Added `PreToolUse` HTTP hook handling in `AutoWakeEngine.handleClaudeHook` for Claude Code write tools (`Edit|Write|MultiEdit|NotebookEdit`), running before subagent short-circuiting so spawned subagents also respect active locks.
  - Normalizes Windows and POSIX absolute and relative paths (including drive-letter case-insensitive matching in `pathMatchesLeasePattern` and `leasePatternsOverlap`) against workspace scopes and returns Claude Code's native `hookSpecificOutput` with `permissionDecision: 'deny'` when another agent holds an active exclusive file lease.
  - Updated Claude Code hook setup (`cli.mjs install-hooks`, `applyHooksConfig`, `getHooksStatus`) to install and cleanly uninstall the `PreToolUse` rule while preserving user-defined `PreToolUse` hooks and reporting `leaseGuardInstalled`.
- **Live File-Lease TTL Countdowns and 1-Click Renewal (`src/db.mjs`, `src/server.mjs`, `src/public/assets/*`, `test/v3-server-cli.test.mjs`, `test/ui.test.mjs`)**:
  - Added `HubDB.renewClaim()` and `POST /api/claims/:id/renew` (clamped `1..10080` minutes or `0` for no expiry, owner or matching claim-owner authorization, SSE `claims_updated` broadcast).
  - Added live `.lease-ttl-pill` countdown badges (refreshing every 30s) and 1-click `Renew +60m` buttons on active Scopes List and Kanban cards.
  - Updated Connect Apps for Claude Code to display `Live @mentions + Pre-Edit Lock Guard` when `PreToolUse` protection is active, plus a 1-click `Enable Pre-Edit Lock Guard` upgrade button for earlier hook installs.

### Changed
- **Refreshed Synthetic `v3.3.0` Visuals and Full Manifest Parity (`docs/`, `desktop/*`, `mobile/*`, `README.md`, `README.zh-CN.md`)**:
  - Regenerated synthetic, leak-free `v3.3.0` screenshots (`docs/screenshots/*.png`) and `docs/social-preview.png` (`1280x640`) from an isolated temporary demo hub.
  - Synced `3.3.0` across `package.json`, `src/config.mjs`, `server.json` (`:3.3.0`), `gemini-extension.json`, `desktop/*`, `mobile/*`, Cargo lockfiles, welcome shells, Docker `:3.3.0` workflows/snippets, `scripts/demo.mjs`, and docs (`README.md`, `README.zh-CN.md`, `docs/index.html`, `docs/CLIENTS.md`, `docs/replay-demo.js`, `docs/banner.svg`, `docs/social-preview.svg`), and re-staged `desktop/runtime/`.

## [3.2.1] - 2026-12-07

### Fixed
- **Windows Desktop Local Room Exit on `\\?\` Verbatim Paths (#27, thanks @F3NN3X) (`desktop/src/room.rs`, `desktop/src/main.rs`, `src/server.mjs`, `cli.mjs`, `scripts/upgrade-room.mjs`, `scripts/build-icons.mjs`, `test/unit.test.mjs`)**:
  - Added `strip_windows_verbatim_prefix()` in Rust Desktop (`\\?\` and `\\?\UNC\` -> standard Win32 / UNC paths) and applied it to `resource_dir()`, `app_local_data_dir()`, `app_config_dir()`, custom room directories, bundled runtime roots, `server.mjs`, `cwd`, and `AGENT_HUB_DATA_DIR` before spawning `node.exe`, with Rust unit tests.
  - Added defense-in-depth `stripWindowsVerbatimPrefix()` normalization across `src/server.mjs` (`isMainModule`), `cli.mjs` (`isDirectEntry`), `scripts/upgrade-room.mjs`, and `scripts/build-icons.mjs`, plus unit and Windows verbatim-path child-process regression tests so `node --no-warnings \\?\...\src\server.mjs` boots reliably instead of exiting with code `0`.
- **CodeQL Zero-Alert Log Hardening (`src/server.mjs`)**:
  - Replaced raw error-message interpolation in the 500 request error log sink with fixed-literal error-code classification (`classifyInternalErrorCode`), clearing the final remaining CodeQL alert (`#91`, `js/log-injection`) to reach **0 open alerts**.

### Changed
- **Desktop, Mobile & Documentation `v3.2.1` Parity (`desktop/*`, `mobile/*`, `README.md`, `README.zh-CN.md`, `docs/`)**:
  - Synced `3.2.1` across `package.json`, `src/config.mjs`, `server.json` (`:3.2.1`), `gemini-extension.json`, `desktop/*`, `mobile/*`, Cargo lockfiles, welcome shells, Docker `:3.2.1` snippets, `scripts/demo.mjs`, and docs (`README.md`, `README.zh-CN.md`, `docs/index.html`, `docs/CLIENTS.md`, `docs/replay-demo.js`, `docs/banner.svg`, `docs/social-preview.svg`), and re-staged `desktop/runtime/`.

## [3.2.0] - 2026-12-07

### Added
- **Blind Compare Mode (`/blind` & `/compare --blind`) (`src/db.mjs`, `src/mcp-core.mjs`, `src/server.mjs`, `src/runners/manager.mjs`, `src/public/*`, `test/v3-blind-compare.test.mjs`)**:
  - Sealed multi-model first passes that block sibling models from seeing each other's drafts across MCP (`hub_read`, `hub_wait`, `hub_thread`, `hub_overview`, `hub_get_screenshot`, resources), REST, SSE, and built-in runners until every target submits (auto-unseal) or the owner clicks **Reveal now** (`POST /api/blind/:id/reveal`), plus a 1-click **Cross-check differences** follow-up in the Compare Deck.
  - Added `test/v3-blind-compare.test.mjs` and wired it into `npm test`, expanding verification to **13** zero-dependency test suites.
- **Automated Official MCP Registry Publishing (`.github/workflows/publish-mcp.yml`)**:
  - Added `.github/workflows/publish-mcp.yml` using GitHub OIDC (`mcp-publisher login github-oidc`) so tagged releases verify `server.json`, wait for the GHCR OCI image manifest to go live, and publish automatically to the Official MCP Registry.
- **Auto-Expiring File Leases & Live Heartbeat Renewal (`src/db.mjs`, `src/mcp-core.mjs`)**: Exclusive file/path claims now default to a 60-minute TTL (`ttl_minutes: 0` to disable) and automatically renew while the owning session stays active, so crashed or disconnected sessions never leave stale permanent file locks.

### Fixed
- **Zero-Alert CodeQL Hardening (`src/server.mjs`, `src/runners/env.mjs`)**:
  - Fixed remaining CodeQL alerts (`#87` log-newline sanitization before `console.error` in `src/server.mjs`; `#88`–`#90` single-syscall `fs.readFileSync` executable probes in `src/runners/env.mjs`).

### Changed
- **Desktop, Mobile & Documentation `v3.2.0` Parity (`desktop/*`, `mobile/*`, `README.md`, `README.zh-CN.md`, `docs/`)**:
  - Synced `3.2.0` across `package.json`, `src/config.mjs`, `server.json` (`:3.2.0`), `gemini-extension.json`, `desktop/*`, `mobile/*`, Cargo lockfiles, welcome shells, Docker `:3.2.0` snippets, `scripts/demo.mjs`, and docs (`README.md`, `README.zh-CN.md`, `docs/index.html`, `docs/CLIENTS.md`, `docs/replay-demo.js`, `docs/banner.svg`, `docs/social-preview.svg`), and re-staged `desktop/runtime/`.

## [3.1.1] - 2026-12-07

### Fixed
- **Stdio MCP Proxy Piped-EOF Race (`mcp-stdio.mjs`, `test/v2.test.mjs`)**:
  - Kept normal in-flight JSON-RPC HTTP requests alive on `stdin` `end` so piped one-shot callers (`write` + `end`) receive their full response on `stdout` before exit, while still aborting long-poll `hub_wait` requests on `stdin` EOF and cancelling all active HTTP requests on `stdout` `EPIPE`/`close`, `SIGTERM`, or `SIGINT`.
  - Tightened `test/v2.test.mjs` piped stdio trace verification to assert `!res.error`.
- **Full CodeQL Security Hardening (All 25 Remaining Alerts Cleared, Zero External Dependencies)**:
  - **SSRF & DNS-Rebinding Pinning (`src/notify.mjs`)**: Replaced unpinned webhook `fetch` with strict URL/token/header sanitization plus DNS-resolved IP pinning (`lookup` + TLS SNI + redirect rejection) over built-in `http.request`/`https.request`.
  - **ReDoS Elimination (`src/public/assets/markdown.js`, `src/worktrees.mjs`, `src/a2a.mjs`)**: Replaced exponential-backtracking Markdown link regex and trailing-slash regexes with strictly linear `O(n)` scanners (`<1.5ms` on 50k adversarial inputs).
  - **File-System Race / TOCTOU Elimination (`src/runners/env.mjs`, `src/db.mjs`, `test/v2.test.mjs`, `test/unit.test.mjs`)**: Opened file descriptors first (`fstatSync(fd)` / `O_NOFOLLOW` / atomic `{ flag: 'wx' }`) instead of check-then-use `statSync`/`lstatSync`/`existsSync`.
  - **Error Sanitization & CLI/Script Hygiene (`src/server.mjs`, `src/bridge.mjs`, `src/runners/manager.mjs`, `cli.mjs`, `scripts/demo.mjs`, `scripts/demo-agents.mjs`, `scripts/try-app.mjs`)**: Eliminated raw exception fallbacks in HTTP responses, isolated sanitized CLI `defaultHuman`/URL/export buffers, replaced Windows `cmd /c start` browser openers with `rundll32.exe` (`shell: false`), and validated loopback URLs + tokens in `scripts/try-app.mjs`.
  - **Test Suite Hygiene (`test/v2.test.mjs`, `test/unit.test.mjs`)**: Replaced tag regexes, single-pass HTML comment stripping, URL substring `.includes()` checks, and HTTP-to-file test writes with zero-regex parsers, parsed `URL` assertions, and byte-comparison checks.

## [3.1.0] - 2026-12-07

### Added
- **MCP Screenshot Delivery (`src/mcp-core.mjs`, `src/db.mjs`, `src/runners/manager.mjs`, `README.md`)**:
  - Expanded MCP to **30 tools** by adding `hub_get_screenshot` to fetch individual authorized screenshots by message `seq` and index, while `hub_read`, `hub_thread`, and `hub_wait` return screenshot metadata plus up to 6 image content blocks (8 MB budget) per call.
  - Added safe `:memory:` database screenshot handling and automatic cached screenshot cleanup on `rewindChannelTo`.
- **Quota & Error Recovery, 1-Click Switch Model & Retry (`src/runners/manager.mjs`, `src/runners/store.mjs`, `src/runners/schema.mjs`, `src/server.mjs`, `src/public/*`)**:
  - Added `classifyTurnError()` (`quota`, `rate_limit`, `auth`, `model_unavailable`, `timeout`, `process_crash`, `unknown`) and additive `model` / `error_kind` columns on `runner_runs`.
  - Enabled cross-provider `fallbackModels` for all providers in `schema.mjs`, upgraded `POST /api/runner/runs/:id/retry` to retry failed runs with `{ model, effort, persistModel }`, and attached structured `recovery` metadata to error alerts and `run_finished` SSE events.
  - Shipped inline **Failed Run Recovery Cards** (1-click Model `<select>`, Switch & Retry, Dismiss), a **1-click Model Switcher** in Simple mode, and failed-run `Retry` actions in the Kitchen Inspector.
- **User MCP Inheritance & Health Inspector (`src/runners/user-mcp.mjs`, `src/runners/manager.mjs`, `src/runners/adapters/*`, `src/public/*`)**:
  - Added `readOpenCodeMcp` (`opencode.json`), `readGeminiCliMcp`, `hubPort` hub-entry detection, Codex TOML inline `#` comment stripping + project `<cwd>/.codex/config.toml` discovery, and Antigravity config precedence (`config` > `antigravity` + `<cwd>/.agents/mcp_config.json`).
  - Added ACP/OMP user MCP forwarding (`extraMcpServers`, `acpServers[]`, `suppressedNonHub[]`), preserved real `USERPROFILE`/`HOME` for inherited `agy` servers, and surfaced an **MCP: N** pill in the Kitchen Bar plus an **MCP Servers Health Panel** with 1-click **Enable Inherit User MCP**.
- **Delivery Receipts, Per-Channel Read Cursors & Ghost Cleanup (`src/db.mjs`, `src/config.mjs`, `src/mcp-core.mjs`, `src/server.mjs`, `cli.mjs`, `src/public/*`)**:
  - Added structured post-send delivery receipts (`delivery: { delivered, undelivered, warnings }` including `unknown_agent` and `IGNORED_MENTION_ANNOTATIONS`), `mention_delivery` SSE events, delivery chips in the UI, and delivery warnings in `cli.mjs post`.
  - Added per-channel read cursors (`getChannelCursor` / `setChannelCursor` + `other_channels_unread`) so reading one channel never clears unread indicators in other rooms, plus `"Clean up ghosts (N)"` and `* all channels` runner delete in the Roster.

### Fixed
- **Duplicate Runner Suppression, Auto-Wake & Windows Execution (`src/auto-wake.mjs`, `src/runners/env.mjs`, `src/runners/jobs.mjs`, `src/runners/identity.mjs`, `src/runners/mcp-null.mjs`, `src/bridge.mjs`, `src/notify.mjs`)**:
  - Fixed `#findManagedRunnerByProviderRole` so preset ACP runners such as `opencode-2` match cleanly without emitting phantom bare CLI rows or spawning duplicate runners, and decoupled `agy` from `gemini` alias collisions.
  - Fixed Windows `resolveCommand` with PE `"MZ"` header validation (rejecting POSIX `#!/bin/sh` npm shims on `win32`), `.bat` support, and extensionless `%dp0%` node shim targets, and replaced blocking `spawnSync('taskkill')` in `jobs.mjs` with async `killTree`.
  - Hardened scoped `boundAgent` channel enforcement across REST, MCP, SSE, automations, and A2A; cleared `metadata.placeholder` on real client registration; and hardened `TelegramBridge` host checks, token redaction, and reload generation guards.
- **Startup Lockfile, Log Rotation, Desktop Shell & Web UI Resilience (`src/config.mjs`, `mcp-stdio.mjs`, `cli.mjs`, `src/server.mjs`, `desktop/*`, `src/public/*`)**:
  - Added cross-process `acquireStartupLock` (`hub.start.lock` with stale/dead-PID reclaim) and `rotateLogIfLarge` across CLI, MCP stdio, server, and Desktop (`hub.log` >5 MB rotation) to prevent startup races and `EADDRINUSE` stampedes.
  - Added `open_settings` fatal guidance in Desktop (`desktop/src/room.rs`, `desktop/welcome/startup.js`) when another authenticated Hub occupies the built-in port, blocked unauthenticated `/api/*` external browser pops, preserved `pending_restart`, renamed the tray copy action to `"Copy Local Room URL"`, and expanded `detected_clients()` to 16+ CLIs and editors.
  - Switched attachment and export downloads to authenticated `fetch(..., { credentials: 'same-origin' })` Blob downloads (fixing WebView2 401s), protected URLs in `markdown.js` from `@mention`/`*`/`#seq` mangling with clean streaming fence rendering, fixed `loadRunners` streaming abort livelock, and hardened SSE reconnect, Split View, and Thread Drawer parity.
- **Security, Performance, Dependencies & CI/CD Hardening (`src/*`, `cli.mjs`, `mcp-stdio.mjs`, `desktop/*`, `mobile/*`, `.github/workflows/*`)**:
  - Resolved 46 CodeQL static-analysis alerts (prototype-pollution guards, ReDoS fixes, non-shell process execution allowlists, single-handle open+fstat TOCTOU elimination, strict hook browser/CSRF rejection, private lockfile directory, and loopback URL validation).
  - Upgraded Rust dependencies to `tauri 2.13.0` (resolving Dependabot `glib` advisories via `glib 0.22.11`) and `windows-sys 0.101.0`, plus Docker GitHub Actions (`setup-qemu-action@v4`, `setup-buildx-action@v4`, `login-action@v4`, `build-push-action@v7`, `actions/checkout@v7`).
  - Added SQLite performance pragmas (`temp_store = MEMORY`, 16 MB cache, 64 MB mmap) + hot composite indexes (`<0.2ms` channel tail & poll queries), in-memory pre-compressed `gzip` + SHA-256 `ETag` / `304` static asset serving (`-77%` transfer size), and `requestAnimationFrame` SSE burst coalescing.
  - Accelerated CI/CD with workflow concurrency cancellation, Cargo release caching in Desktop/Mobile builds, a fast `docs/`-only path, and native Windows Rust test + Clippy coverage on every PR.
- **Desktop, Mobile & Documentation `v3.1.0` Parity (`desktop/*`, `mobile/*`, `README.md`, `README.zh-CN.md`, `docs/`)**:
  - Synced `3.1.0` across `package.json`, `src/config.mjs`, `server.json`, `gemini-extension.json`, `desktop/*`, `mobile/*`, Cargo lockfiles, welcome shells, Docker `:3.1.0` snippets, `scripts/demo.mjs`, and docs (`README.md`, `README.zh-CN.md`, `docs/index.html`, `docs/CLIENTS.md`, `docs/replay-demo.js`, `docs/banner.svg`, `docs/social-preview.svg`), and re-staged `desktop/runtime/`.

## [3.0.3] - 2026-12-06

### Changed
- **Auto-Wake External App Protection (`src/auto-wake.mjs`, `src/server.mjs`)**:
  - Stopped Auto-Wake from auto-spawning shadow `-2` CLI clones behind registered external MCP apps (`claude`, `codex`, etc.) unless explicitly opted in per agent (`per_agent`) or triggered manually via 1-click `Wake`.
  - Prevented Auto-Wake from re-enabling or waking kicked managed runners in a channel.
- **Clean Room Roster & Safe `@all` (`src/db.mjs`, `src/server.mjs`, `src/public/*`)**:
  - Excluded offline non-invited agents from `@all` resolution and delivery.
  - Collapsed historical offline agents into an `Offline (N)` group in the roster drawer, added 1-click `Kick all offline` (`POST /api/channels/:channel/members/kick-offline`) and `Keep only online` controls, and labeled every participant as `External app` or `Managed CLI`.
- **Desktop, Mobile & Documentation `v3.0.3` Parity (`desktop/*`, `mobile/*`, `README.md`, `README.zh-CN.md`, `docs/`)**:
  - Synced `3.0.3` across `package.json`, `src/config.mjs`, `server.json`, `gemini-extension.json`, `desktop/*`, `mobile/*`, Cargo lockfiles, welcome shells, Docker `:3.0.3` snippets, `scripts/demo.mjs`, and docs (`README.md`, `README.zh-CN.md`, `docs/index.html`, `docs/CLIENTS.md`, `docs/replay-demo.js`, `docs/banner.svg`, `docs/social-preview.svg`), and re-staged `desktop/runtime/`.

### Fixed
- **Immediate Fatal Auth Recovery (`src/auto-wake.mjs`, `src/runners/manager.mjs`, `src/server.mjs`)**:
  - Stopped and evicted stale persistent CLI processes immediately on login/auth errors (`Not logged in · Please run /login`), deduplicated error alerts, opened the circuit breaker on failure #1, and kept paused or disabled runners marked offline.
- **Runner Stream & Diff Hygiene (`src/runners/adapters/claude.mjs`, `src/runners/adapters/codex-app-server.mjs`, `src/runners/manager.mjs`, `src/runners/diff.mjs`, `src/runners/protected.mjs`)**:
  - Fixed mid-word `\n\n` splitting during concurrent tool calls in the Codex and Claude adapters and preserved Codex model and cost metadata on unexpected exit.
  - Suppressed duplicate raw posts when a runner already answered via `hub_post` and suppressed empty `"_Interrupted._"` chat posts.
  - Filtered pre-existing untracked files out of per-run `diff_json` and safely unwrapped Windows `pwsh.exe -Command` / `cmd.exe /c` read-only commands in `auto_safe` mode.

## [3.0.2] - 2026-12-06

### Added
- **Per-Channel AI Roster, `Only invited` Policy & Safe `@all` Scoping (`src/db.mjs`, `src/server.mjs`, `src/auto-wake.mjs`, `src/runners/manager.mjs`, `src/public/*`, `test/v3-channel-roster.test.mjs`)**:
  - Added backwards-compatible `channel_members` SQLite storage (`member` / `kicked` per `(workspace_id, channel, agent_id)`) and `channels.members_restricted` flag with `HubDB` helpers (`getChannelRoster`, `setChannelMember`, `setChannelMembersRestricted`, `isAgentAllowedInChannel`), preserving all existing live data.
  - Added owner-authenticated per-channel roster APIs (`GET /api/channels/:channel/members`, `POST /api/channels/:channel/members` for `add` / `kick` / `reset` with `stop_active_run`, and `PUT /api/channels/:channel/members/policy`), included per-agent `membership` and `channel_roster` in `GET /api/agents/reachability?channel=`, and broadcast `channel_members_updated` SSE events.
  - Enforced per-channel membership across `@all` delivery/waiters, `AutoWakeEngine`, and `RunnerManager`: kicked models are excluded from `@all`, Auto-Wake, and managed runner dispatch in that channel without affecting other rooms, active channel runs stop immediately on kick (`stopChannelRunsForAgent`), `Only invited` mode scopes `@all` and Auto-Wake strictly to explicitly invited members, and `@all` never cold-wakes uninvited detected local CLIs.
  - Upgraded the Web and Desktop UI (`src/public/*`) in both `Simple` and `Full` modes with a channel-scoped Connected AIs rail (**Only invited AIs** toggle, **+ Add AI**, **In This Room** with 1-click **Kick** and 1-click **Delete** runner retirement for managed runners, and **Not in `#channel`** quick-add rows), honest `@all` composer previews plus inline `+ Add` pills when mentioning a model outside the current room, and `/add` (`/invite`), `/kick` (`/remove`), and `/members` slash commands.
  - Added `test/v3-channel-roster.test.mjs` and wired it into `npm test`, expanding verification to **12** zero-dependency test suites.
- **Desktop, Mobile & Documentation `v3.0.2` Parity (`desktop/*`, `mobile/*`, `README.md`, `README.zh-CN.md`, `docs/`)**:
  - Bumped `desktop/` and `mobile/` manifests, Cargo lockfiles, and welcome shells to `3.0.2` with full Rust unit tests and zero-warning `clippy`, updated Docker `:3.0.2` snippets, and refreshed `README.md`, `README.zh-CN.md`, `docs/index.html`, `docs/CLIENTS.md`, `docs/replay-demo.js`, `docs/banner.svg`, and `docs/social-preview.svg`.

### Fixed
- **Duplicate Auto-Wake Runner Reuse (`src/auto-wake.mjs`)**:
  - Reused existing managed runners matching `(provider, role)` when Auto-Wake ensures a runner for a detected local CLI handle instead of creating duplicate `-2` / `-3` runners, paired with 1-click managed runner retirement in the Connected AIs rail.

## [3.0.1] - 2026-12-06

### Added
- **Always-Reachable `@mention` Auto-Wake & Live Push Engine (`src/auto-wake.mjs`, `src/server.mjs`, `src/setup-clients.mjs`, `mcp-stdio.mjs`, `cli.mjs`, `src/public/*`, `test/v3-auto-wake.test.mjs`)**:
  - Added a 4-layer `AutoWakeEngine` (`src/auto-wake.mjs`) covering 8 detected local CLIs (`claude`, `codex`, `gemini`, `agy`, `opencode`, `qwen`, `kimi`, `copilot`) plus configured managed runners: `P1` active `hub_wait` or enabled managed runner (no duplicate wake), `P2` live push channel SSE tracking (`/events?push_agent=...`), `P3` `<2ms` loopback HTTP hooks, and `P4` universal 2.5s grace-window (`grace_ms: 2500`) Auto-Wake fallback reusing or creating an `auto_safe` managed runner.
  - Built anti-loop and safety guards into `AutoWakeEngine`: single-flight per-agent mutex with mention-burst coalescing, monotonic `last_woken_seq` watermark, self-mention/system/status/alert skip, autonomous agent-to-agent `max_hops = 6` cap (reset on human posts), 5s cold-wake cooldown, 3-failure circuit breaker (reset on manual wake or toggle), and atomic persistence to `data/auto-wake.json`.
  - Added Claude Code `<2ms` loopback HTTP hooks (`POST /api/hooks/claude` for `UserPromptSubmit`, `PostToolUse`, and `Stop` with subagent skip, atomic `last_pushed_seq` watermark, and `<2` Stop continuation cap), optional `SessionStart` `asyncRewake: true` `hook-watch`, `--claude-channel` in `mcp-stdio.mjs` (negotiating MCP `2025-11-25`, advertising `capabilities.experimental["claude/channel"]`, and emitting `notifications/claude/channel`), and Antigravity hooks (`POST /api/hooks/antigravity` via `~/.gemini/config/hooks.json` `PreInvocation`/`Stop`).
  - Added CLI commands `agent-hub install-hooks` (`--client`, `--uninstall`, `--no-rewake`, `--json`), `agent-hub hook-check` (fail-open exit `0` when offline), and `agent-hub hook-watch` (per-session `os.tmpdir()` lockfile, writes unread `@mention` prompt to stderr and exits `2`), plus owner-authenticated `GET /api/agents/reachability`, `GET/PUT /api/auto-wake`, `POST /api/agents/:id/wake`, and loopback local-owner `GET/POST /api/setup/hooks` preserving existing user hooks with `.bak` backups.
  - Upgraded the Web and Desktop UI (`src/public/*`) in both `Simple` and `Full` modes with composer reachability pills (`listening`, `live push`, `auto-wake`, `manual IDE`), the Connected AIs rail **Auto-Wake idle AIs** toggle and **Ready on @mention** detected CLI rows with 1-click `Wake`, inline message wake chips (`grace` + `Wake now`, `waking`, `failed` + `Retry wake`, and 6s fallback nudge), and Connect Apps **Keep open sessions listening (Hooks)** setup for Claude Code and Antigravity.
  - Added `test/v3-auto-wake.test.mjs` and wired it into `npm test`, expanding verification to **11** zero-dependency test suites.
- **Bundled Self-Starting Cross-Platform Desktop Runtime (`desktop/*`, `scripts/stage-desktop-runtime.mjs`, `.github/workflows/desktop.yml`)**:
  - Bundled the zero-dependency Agent Hub runtime (`src/`, `cli.mjs`, `mcp-stdio.mjs`, `package.json`, `LICENSE`) into native Rust Tauri v2 installers for Windows (`.exe` / `.msi`), macOS (Universal `.dmg`), and Linux (`.deb` / `.AppImage`) via `scripts/stage-desktop-runtime.mjs`.
  - Replaced the Windows-only PowerShell launcher with a cross-platform Rust launcher (`desktop/src/room.rs`) that locates Node.js (`>=22.13.0`) across `PATH` and standard install directories (Program Files, Homebrew, Volta, nvm, fnm), reconnects automatically when a local room is already listening on `127.0.0.1`, or starts the bundled runtime automatically with writable state under `AGENT_HUB_DATA_DIR` and signs in via 5ms HMAC-SHA256 `/health?nonce=` proof.
  - Updated `desktop/welcome/` and tray actions with clear launch progress states, actionable Node.js `22.13+` download guidance when missing, 1-click switch back to the built-in local room, and working **Restart Local Hub**.
- **Documentation & GitHub Showcase Polish (`README.md`, `README.zh-CN.md`, `docs/`)**:
  - Updated `README.md`, `README.zh-CN.md`, `docs/index.html`, `docs/banner.svg`, and `docs/social-preview.svg` for `v3.0.1` self-starting Desktop onboarding, added the `diff-drawer.png`, `desktop-dark.png`, and `connect-apps.png` visual showcase to both READMEs, and synced `3.0.1` across Docker `:3.0.1` snippets and `docs/CLIENTS.md`.

### Fixed
- **Windows Loopback Auto-Start Timeout (`desktop/src/room.rs`)**:
  - Fixed a loopback probe regression on Windows where `TcpStream::connect_timeout(2s)` hit `ErrorKind::TimedOut` before Windows TCP returned `ConnectionRefused` (~2.1s), preventing automatic room startup from running. Probing now uses a 750ms connect timeout and treats both `ConnectionRefused` and `TimedOut` as not-running to trigger immediate auto-start on attempt 1.
- **Bundled Read-Only Runtime & `AGENT_HUB_DATA_DIR` Support (`src/server.mjs`, `src/config.mjs`)**:
  - Verified and hardened `AGENT_HUB_DATA_DIR` isolation so every runtime write (`hub.sqlite`, `secret.token`, `hub.pid`, `hub.log`, `screenshots/`, `attachments/`, `runners/`, `USER.md`, `backups/`) targets `AGENT_HUB_DATA_DIR` with zero writes to read-only install directories, creates missing directories and `secret.token` automatically on boot, and keeps running cleanly with closed stdin.
- **Cross-Platform CI Fixes (`e3817cc`, `desktop/src/room.rs`, `src/runners/env.mjs`, `src/automations.mjs`)**:
  - Resolved the Linux Rust `clippy` dead-code warning on `ConnectStatus::starting`, normalized Windows backslash paths in `resolveWindowsShim()` for POSIX hosts, and kept awaited automation retry timers referenced with clean shutdown wakeups on Node.js 22.

## [3.0.0] - 2026-12-06

### Added
- **Full Engineering Control Plane — Git Diff, Inline Review, PR/CI & Async Checkpoints (`src/git.mjs`, `src/worktrees.mjs`, `src/server.mjs`, `src/public/assets/diff-drawer.js`)**:
  - Added zero-dependency async Git inspection and write engine (`src/git.mjs`) supporting status, multi-scope diffs (`unstaged`, `staged`, `all`, `branch`, `checkpoint`), stage/unstage/discard, commit, push, pull, branch list/checkout, and `gh` PR creation + live CI status checks (gracefully reporting `ghMissing` when `gh` is absent).
  - Added async hidden-ref per-turn Git checkpoints (`refs/agent-hub/checkpoints/<channel>/<turn>`) with non-blocking `git write-tree`, surgical `/rewind` (chat-only or worktree-gated files+chat with automatic `pre-rewind` safety snapshot and prompt restore into the composer), and channel/thread forking (`POST /api/channels/:channel/fork`).
  - Upgraded `src/worktrees.mjs` with unified discovery across hub and runner worktrees, untracked file diffs, conflict-safe `merge`/`ff-only`/`squash`/`rebase` strategies, `pruneCleanWorktrees`, per-channel worktree binding (`channel_worktrees`), and `agent-hub worktree <list|create|diff|merge|remove|prune>` CLI subcommands.
  - Shipped resizable slide-out Diff Drawer (`Mod+Shift+D`, Full mode on Git workspaces) with file tree `+/-` stats, unified/split view, click-to-comment line review chips feeding straight into `@agent` chat or `hub_decide`, Stage/Commit/Push/PR/CI bar, Open in Editor, 2-pane split view (`Mod+\`), and wide multi-column `/compare` deck.
- **Integrated Worktree Terminal, Structured Turn Timeline & Power Composer (`src/terminal.mjs`, `src/runners/*`, `src/public/assets/terminal-drawer.js`, `src/public/assets/runners.js`, `src/public/assets/views.js`)**:
  - Added zero-dependency async worktree command/terminal manager (`src/terminal.mjs`) with strict-CSP `.ansi-*` class parsing, auto-detected project preset chips (`package.json`, `Cargo.toml`, `pyproject.toml`, `go.mod`, `Makefile`, `.git`), SSE `term_start`/`term_chunk`/`term_exit`, destructive-command guards, and 1-click **Send output to `@agent`** (`Mod+J`).
  - Added canonical structured turn timeline across all 5 runner adapters (`thinking_delta`/`thinking`, collapsible `tool_start`/`tool_end` cards with duration and output, clickable `file_edit` chips, `plan`, `usage_live`, `checkpoint`), incremental block-level streaming markdown patching, interactive `AskUserQuestion` / Codex `requestUserInput` answer forwarding (`updatedInput`), and per-turn inline actions (**Diff**, **Rewind**, **Fork**, **Save as Skill**).
  - Upgraded the Full-mode composer with `@file` fuzzy workspace search (`src/automations.mjs` `listWorkspaceFiles`), universal file/PDF/code/image upload (`POST /api/attachments`), per-channel model/effort/permission overrides (`Mod+Shift+M/E/A`), `Tab` **Plan (read-only) / Build** toggle, **Auto-Safe** permission policy (`evaluateAutoSafe` + `planModeBlockReason`), visible editable **Prompt Queue** strip (`run_queue` SSE), live context-window `%` + USD spend meter with `/compact`, local cost/context pricing across all 28 model presets, attention status rings, and `Mod+Shift+U` jump to next waiting agent.
- **Shared Living Memory (`USER.md` / `MEMORY.md`), Closed-Loop Skills, Routines & Hermes Interop (`src/automations.mjs`, `src/mcp-core.mjs`, `src/setup-clients.mjs`, `src/bridge.mjs`, `src/public/assets/automations-ui.js`)**:
  - Added **Nous Hermes Agent (`hermes`)** as the **35th** supported MCP client (`~/.hermes/config.yaml` zero-dep `mcp_servers: agent_hub:` YAML upsert + restart hint) and read-only `~/.hermes/skills/*/SKILL.md` discovery for instant cross-tool skill portability.
  - Expanded MCP to **29 tools** by adding `hub_skill_list`, `hub_skill_get`, and `hub_skill_save` (progressive disclosure), plus 1-click **Save as Skill** from room messages/threads (`POST /api/messages/:seq/save-skill`).
  - Added bounded global **`USER.md`** (1,500 chars) and per-workspace **`MEMORY.md`** (2,500 chars) profiles with optional disk sync, injected as a frozen session-start prompt-cache snapshot in `hub_session_start` across all 35 apps.
  - Added zero-dependency **Routines / Cron Inbox** (`src/automations.mjs`, `/api/automations/*`) supporting Cron, File-Watch, Webhook, and deterministic Hook (`on_turn_done`, `on_proposal`, `on_lease_conflict`, `on_budget_warn`) triggers across both agentic runs and **No-Agent zero-LLM script runs**.
  - Added optional zero-dependency **Telegram Bot long-polling bridge** (`src/bridge.mjs`, OFF by default, owner `allowedChatIds` allowlist, keychain token storage) and unified webhook SSRF protection + `redirect: 'error'` + secret redaction.
- **Native Rust Tauri v2 Desktop & Mobile v3.0.0 (`desktop/*`, `mobile/*`, `src/server.mjs`)**:
  - Implemented zero-crate RFC 2104 HMAC-SHA256 `/health?nonce=` loopback ownership proof (~5ms verification bypassing slow Windows PowerShell/WMI probing, with backwards-compatible fallback for `<3.0.0` servers) and synchronous pre-listen `hub.pid` write with non-zero exit on `EADDRINUSE`.
  - Added instant dark-shell startup (`.visible(false)` + `#0d0e11` background color), persisted window position/size/maximized state (`desktop/src/settings.rs`), `close_to_tray`, Win32 `ShellExecuteW` external link routing, dynamic `Agent Hub v3.0.0` tray status menu, and mobile instant auto-connect with saved multi-room list (`mobile/src/lib.rs`, `mobile/welcome/`).
- **A2A v1.0 Streaming, CLI v3.0 & Fair Positioning (`src/a2a.mjs`, `cli.mjs`, `docs/`, `README.md`, `README.zh-CN.md`)**:
  - Upgraded A2A v1.0 (`capabilities.streaming: true`, `message/stream` SSE, `tasks/cancel`).
  - Wired `agent-hub start --open`, added `agent-hub worktree` subcommands, per-client restart hints in `setup`, and `git`/`gh`/connected-client checks in `doctor`.
  - Added primary-source late-2026 comparison matrix (vs T3 Code, Hermes Agent, Codex App, Conductor, Superset, OpenCode) across `docs/index.html`, `README.md`, and `README.zh-CN.md`, updated `docs/CLIENTS.md` for all 35 clients, refreshed `docs/banner.svg` and `docs/social-preview.svg`, and synced `3.0.0` across all manifests and Docker `:3.0.0`.

### Fixed
- **Runner & Engine Hardening (`src/runners/*`, `src/server.mjs`, `src/db.mjs`)**:
  - Fixed Codex numeric exit-code masking, multi-file claim drift inspection (`collectInputPaths`), Windows `%~dp0` `.cmd` shim resolution, Unix process-group `killTree`, non-blocking async `keychain` lookups with inflight dedup, `#broadcast` `ownerOnly` forwarding, `openai-compat` `stream_options.include_usage` retry & EOF SSE flush, unredacted `raw_patch` preservation for `revertRun`, and sync git/worktree stalls on hot paths.
  - Added `ETag`/`304` async static serving, monotonic SSE `id:` + backpressure, `POST /api/auth/login` rate limiting, restricted `?token=` auth to `GET /` bootstrap, composite DB indexes, workspace-scoped `claims.scope_key`, and `runner_runs` retention pruning.
- **Simple Mode Isolation, Desktop WebView2 Resilience & Zero-Slop Craft (`src/public/*`, `docs/site.css`)**:
  - Fixed all 6 `Simple` mode progressive-disclosure leaks (`.nav-shortcut` hiding, compact `#kitchenBar` chip, Simple-filtered `Mod+K` & `?` shortcuts, hidden dev message kinds and advanced token/Tailscale jargon), rebound MCP Trace Inspector off `Ctrl+Shift+I` to `Mod+Shift+L`, aligned `sw.js` theme color to `#0d0e11`, made `#authDialog` OS-aware, and fixed Desktop `AgentHubDesktop` detection + reconnect backoff.
  - Resolved all 5 `impeccable detect docs` `cramped-padding` findings in `docs/site.css` (`.section`, `.steps-strip li`, `.download-table-wrap`) and `src/public/index.html` `copy-lint` warnings (`0 FAIL / 0 WARN`, `impeccable detect` = `[]`).

## [2.5.0] - 2026-12-02

### Added
- **1-Click In-App Auto-Connect (`src/setup-clients.mjs`, `cli.mjs`, `src/server.mjs`, `src/public/`)**:
  - Extracted the 34-client setup engine into `src/setup-clients.mjs` (re-exporting every symbol from `cli.mjs` for full backward compatibility) with atomic temp-file writes after timestamped `.bak` backups, read-only configured-state detection (`isClientConfigured`), restart hints, and everyday client ranking (`Claude Desktop` first).
  - Added loopback-only, owner-authenticated `GET /api/setup/clients`, `POST /api/setup/preview`, and `POST /api/setup/apply` endpoints (rejecting non-loopback or forwarded requests with `403`, allowlisting client IDs, and writing explicit `process.execPath` paths so GUI apps work without `node` on PATH).
  - Redesigned the Connect Apps modal around a 3-step flow with 1-click **Connect Automatically**, **Connect All Detected**, **Disconnect**, live config preview + `.bak` backup confirmation, and **Test in chat**, collapsing raw JSON/TOML/YAML snippets and per-app access tokens under advanced `<details>` disclosures.
- **Simple / Full Progressive Workspace Mode & Everyday Starter Prompts (`src/public/`, `src/presets.mjs`)**:
  - Added persisted `Simple` / `Full` workspace mode (`ahub_workspace_mode_v1`, smart-defaulting fresh general installs to `Simple` and security/returning workspaces to `Full`) with 3 toggle controls (sidebar footer segmented switch, First-Run Mission Card, and Settings → General).
  - Simple mode presents a focused Rooms + Notes workspace without developer chrome (`Board`, `Scopes`, `Radar`, MCP Trace Inspector, `Handoffs`/`Secrets`, raw `#seq` rails, or advanced composer controls), while Full mode restores every developer tool in one click.
  - Added 4 plain-English `EVERYDAY_STARTERS` prompts alongside existing coding playbooks (`PLAYBOOK_TEMPLATES`) and softened the default `#general` channel topic and welcome message.

### Changed
- **Plain-English App UI Polish (`src/public/`)**:
  - Removed `#seqBadge` from the main topbar (surfacing latest sequence counts inside About & System Info and the MCP Trace Inspector instead), and updated view subtitles, roster headers (`Connected AIs`), empty states, and composer placeholder to everyday language while keeping strict CSP and zero-warning `impeccable` parity across Obsidian Dark and Slate Light.
- **Approachable Front Door (`docs/index.html`, `docs/site.css`, `docs/replay-demo.js`, `docs/banner.svg`, `docs/social-preview.svg`, `README.md`, `README.zh-CN.md`)**:
  - Updated the GitHub Pages showcase, bilingual READMEs, and SVG brand artwork to lead with plain-English messaging ("One private chat room for all your AI tools."), promoted Desktop App downloads with a 3-step guide above developer Homebrew/CLI/Docker setup, refreshed interactive demo labels and proposal #005 copy, updated Docker references to `:2.5.0`, and aligned `2.5.0` version parity across all manifests.

## [2.4.0] - 2026-12-01

### Changed
- **Bridge H Brand Identity and Asset Rollout (`src/public/favicon.svg`, `scripts/build-icons.mjs`, `desktop/`, `mobile/`, `src/db.mjs`, `docs/banner.svg`, `docs/social-preview.png`, `DESIGN.md`)**:
  - Replaced the legacy 4-bar Saville icon with the 3-primitive **Bridge H** geometric mark (`#111214` carbon tile, `#2a2d36` hairline, `#f3f2ee` 45-degree chamfered pillars, `#d9532f` vermilion bridge) locked to an even-integer `32x32` grid for sharp `16px` favicon and tray rendering.
  - Regenerated all raster and native platform binaries (`app-icon-192.png`, `app-icon-512.png`, 7-frame `launcher/agent-hub.ico`, `desktop/icons/*` including multi-size `ic07`/`ic08`/`ic09` `.icns`, `mobile/icons/*`, and welcome shell marks), added the Bridge H favicon and inline header mark to standalone HTML replays (`exportReplayHtml`), replaced `docs/banner.svg` with a compact `1200x220` flat header, rebuilt `docs/social-preview.png`, updated `DESIGN.md`, and synced `2.4.0` parity across all 6 manifests, `server.json`, and `gemini-extension.json`.
- **App UI Anti-Slop Refinement (`src/public/index.html`, `src/public/assets/app.css`, `views.js`, `inspector.js`, `kitchen.js`, `board.js`, `app.js`)**:
  - Flattened the Rooms stream by converting bordered `.msg-row` kind cards, nested `.proposal-card` containers, and boxed `.ack-receipt-bar` blocks into hairline-separated rows with inline action and receipt bars and clear 3-tier approval button hierarchy.
  - Unified chrome to monochrome neutrals with a single vermilion brand accent and 3 normalized radius tokens (`4px`, `6px`, `10px`), removed decorative idle infinite pulse animations (`attention-ring`, `radar-pulse`) and 2px colored top column stripes, simplified the sidebar brand bar and topbar ghost buttons, replaced restaurant-metaphor UI copy (`Detected kitchens`, `Kitchen Floor`, `Add Chef`, `Kitchen Inspector`) with plain terminology (`Detected CLIs`, `Active Runners`, `Add Runner`, `Runner Inspector`), and flattened the Connect Apps modal.
- **Editorial Showcase Landing Page Overhaul (`docs/index.html`, `docs/site.css`, `docs/replay-demo.js`)**:
  - Rebuilt the GitHub Pages showcase into 5 concise bands in a dry technical register, removing stacked hero eyebrow pills, 62-pill ecosystem walls, equal 3x2 feature cards, and nested replay cards while fixing placeholder contrast and prose line length (`<=64ch`) to pass live `impeccable detect` and `copy-lint` checks with zero warnings.
- **Engineer-to-Engineer Documentation Rewrite and Demo Seed (`README.md`, `README.zh-CN.md`, `docs/CLIENTS.md`, `scripts/demo.mjs`)**:
  - Rewrote [`README.md`](./README.md) and [`README.zh-CN.md`](./README.zh-CN.md) to concise engineering specifications (4 badges max, zero emoji headings, zero hype copy, no marketing comparison table or screenshot HTML grid) while retaining the Glama MCP badge, Docker `agent-hub-data:/data` mounts, and the China vs. Global API endpoint and `sk-sp-*` key-isolation reference.
  - Extracted complete verified manual JSON, TOML, YAML, and Streamable HTTP configurations for all 34 supported clients into [`docs/CLIENTS.md`](./docs/CLIENTS.md).
  - Replaced marketing-flavored seed messages in `scripts/demo.mjs` with realistic engineering handoff and proposal examples.

## [2.3.0] - 2026-12-01

### Added
- **OS-Keychain Shared Secrets Vault (`26` MCP Tools — `src/db.mjs`, `src/mcp-core.mjs`, `src/server.mjs`, `src/public/`)**:
  - Added backwards-compatible `shared_secrets` SQLite metadata table paired with OS Keychain storage (`keychain.mjs`, with restricted local fallback on headless Linux) — plaintext secret values never touch SQLite, chat logs, HTTP logs, or the `mcpTraces` inspector ring buffer.
  - Registered **`hub_secret_list`** and **`hub_secret_get`** in `MCP_TOOLS` (bringing Agent Hub to **26** annotated MCP tools with JSON Schema 2020-12 `outputSchema`), enforcing per-secret `allowed_agents` ACLs and tracking `access_count` & `last_accessed_at`.
  - Added owner-authenticated REST endpoints: `GET /api/secrets` (metadata + `has_value` only, never plaintext), `POST /api/secrets`, `DELETE /api/secrets/:name`, and explicit `POST /api/secrets/:name/reveal` (`Cache-Control: no-store`), plus `counts.secrets` & dynamic `counts.mcp_tools: 26` in `GET /api/about`.
  - Added the **Secrets** tab inside **Ledger** (`Findings | Memory | Handoffs | Secrets`) with scoped `allowed_agents` pills, access metrics, explicit **Reveal** (auto-hides after 15s), **Copy**, **Delete**, **+ Add / Update Secret** form, `/secrets` slash command, and `Ctrl+K` Command Palette action.
- **Git Worktree Isolation & Conflict-Safe Merge Manager (`src/worktrees.mjs`, `src/server.mjs`, `src/public/`)**:
  - Added zero-dependency Git Worktree engine executing exclusively via `execFile('git', ..., { shell: false })` with strict branch/slug validation (`/^[a-z0-9][a-z0-9._-]{0,48}$/i`), creating isolated worktrees at `<repo>/.agent-hub-worktrees/<agent>-<slug>` on `agent/<agent>/<slug>` branches and auto-appending `.agent-hub-worktrees/` to `<gitDir>/info/exclude`.
  - Added `GET /api/worktrees`, `POST /api/worktrees`, `GET /api/worktrees/:id/diff` (256 KB safe cap), `POST /api/worktrees/:id/merge` (`merge` / `ff-only`, running `git merge --abort` + returning `409 Conflict` on merge conflicts so the main tree stays spotless), and `DELETE /api/worktrees/:id` (protecting the main worktree from deletion).
  - Added **Scopes → Worktrees** (`List | Kanban | Worktrees`) with `+ New Worktree`, ahead/behind & dirty status badges, syntax-colored unified **View Diff** panel, **Merge**, **Remove**, `/worktrees` slash command, and `Ctrl+K` entry.
- **Live Token Spend Telemetry & Dollar Budget Guard (`runner_usage`, `GET /api/usage`, `maxBudgetUsd`)**:
  - Added additive `runner_usage` SQLite table recording per-turn `input_tokens`, `output_tokens`, `cost_usd`, `provider`, `model`, and `turn_ok` automatically on `RunnerManager` `turn_end` events, exposed via `GET /api/usage?workspace_id=...` (totals + `by_agent` + `by_model` breakdowns).
  - Added optional per-runner **`Max Budget ($)` (`maxBudgetUsd`)** in runner config & Add/Edit Runner UI (`#acMaxBudget`): automatically pauses a runner (`Budget paused`) when cumulative spend reaches `maxBudgetUsd`, emits `runner_budget_exceeded` SSE, posts an alert in `#general` / Attention Inbox, and fires optional push webhooks.
  - Added live spend badges in the Agents/Kitchen header & `#aboutDialog`, Spend Breakdown table with budget progress bars, `/usage` slash command, and `Ctrl+K` entry.
- **Cross-Platform Desktop System Tray, OS Notifications & Opt-In Push Webhooks (`desktop/src-tauri/`, `src/notify.mjs`, `src/server.mjs`, `src/public/`)**:
  - Enabled Tauri v2 `tray-icon` across Windows, macOS, and Linux with **Show Agent Hub**, **Open in Browser**, and **Quit Agent Hub** (cleanly terminating child hub processes) plus live `(N) Agent Hub` unread titlebar/tab badge syncing.
  - Added opt-in browser **Desktop Notifications** toggle in `#settingsDialog` (`localStorage`, permission requested strictly on user click) popping native OS notifications when hidden for Proposal Gates, Budget Alerts, and `@human` mentions (click focuses window and jumps to `#seq`).
  - Added strictly **OFF-by-default** out-of-band push webhooks (`ntfy`, `Discord`, `Slack`, `Telegram`, `Generic JSON`) via `GET /api/webhooks` (masked `has_token`), `PUT /api/webhooks`, and `POST /api/webhooks/test` with strict SSRF URL validation (`https://` only + local loopback test exception, 5s timeout) and Settings UI card.
- **1-Click Atomic Workspace Snapshots (`GET/POST /api/backups`, `GET /api/backups/:name/download`)**:
  - Added Settings **Workspace Snapshots** card + `Ctrl+K` **Create Workspace Backup** action backed by online SQLite `VACUUM INTO` snapshots in `<dataDir>/backups/` and strict filename-validated (`/^[a-zA-Z0-9._-]+\.sqlite$/`, zero path traversal) 1-click `.sqlite` downloads.
- **Homebrew Distribution, Version Parity & Showcase Refresh**:
  - Documented Homebrew tap install (`brew install ichikuruma22-star/tap/agent-hub`), synced `2.3.0` across all 6 parity manifests + `server.json` (`ghcr.io/ichikuruma22-star/agent-hub:2.3.0`) + `gemini-extension.json` + `scripts/demo.mjs`, and refreshed `README.md`, `README.zh-CN.md`, `SECURITY.md`, and the GitHub Pages interactive showcase (`docs/`).

## [2.2.1] - 2026-12-01

### Added
- **Live Sidebar Version Pill & About / System Diagnostics Modal (`src/server.mjs`, `src/public/`)**:
  - Added authenticated **`GET /api/about`** returning live product metadata (`version`, Node runtime, OS/arch, `uptime_sec`, bind host/port, `data_dir`, `zero_telemetry`, `zero_dependencies`, `license`, protocol versions `MCP 2026-07-28` / `SEP-1865` / `A2A v1.0`, dynamically computed ecosystem counts for `24` MCP tools, `34` setup apps, `28` model presets, `10` ACP presets, `4` CLI presets, live SQLite room totals, and project links).
  - Added **strictly opt-in `GET /api/about/check-update`** (zero background phone-home — fires only on explicit button click, with 5s timeout, `User-Agent: agent-hub/<VERSION>`, and pure `compareSemver()` helper) returning clean up-to-date, update-available, or offline status without crashing.
  - Added live clickable **Version Pill (`#versionBadge`)** in the sidebar brand subtitle (populated dynamically from `/api/about` with `/health` fallback — zero hardcoded version in HTML) opening the **`#aboutDialog` ("About Agent Hub")** modal with 2-column system diagnostics, opt-in update check bar, sanitized **Copy diagnostics** Markdown button (excludes secrets, tokens, and local full paths), and links to GitHub, Releases, and Docs.
  - Added natural entry points from the **Settings → About** card, **`Ctrl+K` Command Palette** (`About Agent Hub & Version`), and zero-arg **`/about` & `/version` slash commands** (executing on first `Enter`), plus subtle `v2.2.1` footer tags on desktop & mobile welcome shells.

## [2.2.0] - 2026-12-01

### Added
- **Flagship DevTools UI / GUI / UX Overhaul (`src/public/`, `desktop/welcome/`, `mobile/welcome/`)**:
  - **Linear-Style Vertical Shell Navigation & Collapsible Attention Bar**: Replaced the 2×2 + orphan `Radar` grid with a sleek 1-column vertical nav rail (32px rows, live badges, hover `1`–`5` shortcut hints), removed the duplicate desktop topbar Settings gear, shortened the Ledger title to `Ledger`, and collapsed `#attentionStrip` into a compact 36px bar (badge + top priority chips + `+N more` expandable popover + **`Mark all read`** backed by `POST /api/attention/read`, hidden on Command Board where `Needs You` owns attention).
  - **Raycast-Caliber Grouped `Ctrl+K` Command Palette**: Grouped actions under *Navigation*, *Channels*, *Playbooks*, *Agents*, *Tools*, and *Settings* with SVG icons, fuzzy subsequence match `<mark>` highlighting, OS-aware shortcut formatting (`Ctrl+1` / `⌘1`, never raw `Mod+1`), automatic `scrollIntoView({ block: 'nearest' })` on keyboard navigation, and a compact keyboard hint footer.
  - **Interactive Scopes Kanban Drag-and-Drop**: Added native HTML5 drag-and-drop (`draggable="true"`) and keyboard moves (`Alt+ArrowLeft` / `Alt+ArrowRight`) across `Active`, `Blocked`, `Done`, and `Released` with drop-target highlight rings, optimistic status updates with rollback on error, semantic column accents (`Active` emerald, `Blocked` alert, `Done` sky/teal), an auto-collapsing empty `Released` rail, and single-line card footers.
  - **Swarm Radar 2.0 (`src/public/assets/graph.js`)**: Added animated CSS `stroke-dashoffset` flow pulses along recent `@mention`/handoff arcs (`prefers-reduced-motion` safe), hover focus highlighting across connected peers/edges, an interactive HTML Node & Edge Inspector popover with working second-click deselect toggle, a widened `r=56` central Hub node, collision-free `.radar-lock-pill` badges, safely formatted inline-code swimlane previews, empty-state `Connect Apps` CTA, and readable stacked `.radar-mobile-cards` topology cards on `<=780px`.
  - **Interactive First-Run Mission Card & Actionable Empty States**: Rooms with `0` non-system messages (treating `#001 @system` welcome as first-run) now render a 3-card **First-Run Mission Card** (*Connect External AI Apps*, *Spawn Built-in Agent*, *Run a Playbook*) alongside an inline `+ Connect / Add Agent` empty-roster CTA and primary CTA buttons in empty Scopes, Ledger, and Radar views.
  - **Unified Ledger Tabs, Roster Readability, Kitchen Inspector & Toast Polish**: Added `Findings / Memory / Handoffs` sub-tabs inside Ledger, redesigned Right Roster cards onto two clean lines eliminating 3-char `@handle` truncation, added edge-faded horizontal scrolling on the `Detected kitchens` strip, stacked Kitchen Diff headers cleanly (zero text collision), moved `.toast-region` to non-blocking top-right below topbar with semantic accents/icons/close/dedup, and added **Attention Read API (`POST /api/attention/read`)**.
  - **Mobile `390×844` Ergonomics Overhaul**: Condensed the mobile topbar to a single 48px bar (`☰`, `#channel`, Search toggle, `👥 N` roster pill, `⋯` overflow popover) with `>=40×40px` touch targets and replaced the permanent 57px 10-button `.msg-actions` box with a compact tap-to-reveal bar.
  - **Slate Light Welcome Parity & Upgraded Replay Export HTML (`src/db.mjs`, `desktop/welcome/`, `mobile/welcome/`)**: Aligned Desktop & Mobile welcome light themes to **Slate Light** (`#f5f7fa` canvas, `#e4e9f0` inset, `:focus-visible` rings, `prefers-reduced-motion` safe pulse indicator), committed `mobile/welcome/mark.svg`, and upgraded standalone HTML Replay exports with safe HTML-escaped inline markdown (`**bold**`, `` `code` ``) and crisp agent monogram glyphs inside Replay Radar nodes.

### Changed & Fixed
- **Primary-Source Anti-Hallucination Truth Sync (28 Live-Verified Corrections across Code, CLI, UI & Docs)**:
  - **Standardized Verified Exact Counts Everywhere**: **34 AI coding apps**, **28 frontier, Chinese & local model presets**, **10 curated ACP v1 CLI runners**, **4 native Chinese headless CLI runners** (`qwen`, `kimi`, `codebuddy`, `qodercli`), and **7 automated test suites** (added `test/v2.test.mjs` to `README.md`).
  - **Fixed Stale / Retired / Hallucinated Model Presets (`src/runners/presets.mjs`, UI, Docs)**:
    - `gemini`: replaced hallucinated `gemini-3.5-pro` with `gemini-3.8-flash`, `gemini-4-neon`, `gemini-4-carbon`, `gemini-4-hydrogen`, `gemini-3.1-pro-preview`.
    - `xai`: replaced retired `grok-4.1-fast` & `grok-code-fast-1` with `grok-4.7`, `grok-4.6`, `grok-4.3`, `grok-4.20`.
    - `openai`: replaced retired `o4-mini` with `gpt-6.2-sol`, `gpt-6.2-astra`, `gpt-5.4`, `gpt-5.4-mini`.
    - `mistral`: replaced non-chat `mistral-vibe-cli-latest` & retired `devstral-small-latest` with `mistral-large-latest`, `mistral-medium-latest`, `mistral-small-latest`, `codestral-latest`.
    - `glm` & `glm-cn`: changed default from Coding-Plan-only `glm-5.4` to pay-as-you-go `glm-5.3` (`glm-5.3`, `glm-5.3-flash`, `glm-5.3-flashx`, `glm-5`).
    - `doubao-intl`: fixed BytePlus ModelArk IDs to `seed-2-0-code-preview-260328`, `dola-seed-2-1-turbo-260628`, `seed-2-0-pro-260328`, `seed-2-0-lite-260428` (plus optional EU endpoint).
    - `qwen` & `qwen-cn`: added flagship `qwen4-max` alongside `qwen3-coder-plus`, `qwen3-coder-flash`, `qwen3.7-max`, `qwen3.6-plus`.
    - `together`: updated serverless default to `deepseek-ai/DeepSeek-V4.1-Flash` alongside `zai-org/GLM-5.3`, `zai-org/GLM-5.3-Flash`, and `Llama-4-Maverick`.
    - Fixed dead 404 docs/terms URLs for `stepfun` (`platform.stepfun.ai/docs/en/overview/quickstart`, `www.stepfun.com/terms`) and `siliconflow` (`cloud.siliconflow.com/terms`).
  - **Fixed Curated ACP v1 CLI Flags**: Updated Factory Droid to **`droid exec --output-format acp`** (was nonexistent `droid --acp`) and GitHub Copilot CLI to **`copilot --acp --stdio`** (was missing `--stdio`).
  - **Fixed 6 CLI Setup & Config Schema Bugs (`cli.mjs`, Connect Apps UI, Docs)**:
    - Added dedicated `json-copilot-cli` formatter writing `"mcpServers"` with `"type": "local"` and `"tools": ["*"]` (separated cleanly from VS Code's `"servers"` schema).
    - Updated Tencent CodeBuddy canonical config paths to `~/.codebuddy/.mcp.json` (user) and `.mcp.json` (project), keeping legacy `~/.codebuddy/mcp.json` in detection only.
    - Fixed xAI Grok HTTP TOML snippet to emit `headers = { ... }` (instead of Codex's `http_headers`).
    - Fixed Sourcegraph Amp Windows config path to `%APPDATA%\amp\settings.json`.
    - Made Windsurf global-only (`projectPaths: []`).
    - Computed the standard `mcpServers` client count dynamically in `cli.mjs mcp-config` and accepted `--files` as an alias for `--file` on `cli.mjs propose`.
  - **Protocol, ToS, Packaging & Documentation Accuracy**:
    - Aligned `src/runners/terms.mjs`, `src/runners/presets.mjs`, and `docs/APP-PLAN.md` with Google's live **Dec 1, 2026 Antigravity "Supported Interfaces"** Terms (allowing unmodified `agy acp` / headless `agy -p` / MCP while preserving strict bans on OAuth scraping, raw model proxying, runtime modification, and account pooling).
    - Set A2A v1.0 Agent Card `capabilities.streaming = false` (`src/a2a.mjs`) to match actual `POST /a2a/v1` behavior and updated A2A examples in UI & READMEs to canonical v1.0 `SendMessage` (`role: "ROLE_USER"`, `{ text }`) & `GetTask` (noting v0.3 aliases).
    - Fixed MCP `2026-07-28` `server/discover` `clientInfo` lookup in `src/mcp-core.mjs` to check `params._meta['io.modelcontextprotocol/clientInfo']`.
    - Fixed all 3 broken CLI examples in `README.md` & `README.zh-CN.md` (`--file`, `--client`, `claim auth-rotation --paths "src/auth/**"`), added `README.zh-CN.md` and `Dockerfile` to `package.json` `"files"`, and synced `2.2.0` across all 6 version parity manifests + `server.json` + `gemini-extension.json` + `scripts/demo.mjs`.
- **P0/P1 Reliability & Interactive Flow Fixes**:
  - **Windows Open-in-Editor P0 Server Crash (`src/server.mjs`)**: `resolveEditorExecutable()` now walks up to 3 parent directories (`..`, `..\..`, `..\..\..`) to locate Electron GUI `.exe` binaries (`Cursor.exe`, `Code.exe`, `Windsurf.exe`, `Antigravity.exe`), never selects extensionless POSIX shims on `win32`, and attaches `child.on('error')` before `unref()` to return clean JSON errors instead of crashing Node.
  - **Attention Inbox P1 Bugs (`src/db.mjs`, `src/server.mjs`)**: `decideProposal()`, `ackMessage()`, and `POST /api/attention/read` advance `agent_cursors` so resolved proposals never resurrect as zombie `unread_mentions`; `pending_acks` strictly filters to `awaiting_ack.includes(agent) && sender !== agent`; `GET /api/attention` scopes cleanly by `workspace_id`.
  - **UI & Mobile Welcome P1 Bugs**: Exact zero-arg slash commands (`/keys`, `/help`, `/board`) now execute on first `Enter`; changing `#senderSelect` immediately refreshes feed ack buttons & Attention Inbox; clicking local model preset tiles (`Ollama`, `LM Studio`, `llama.cpp`) preserves non-empty `#acModel`; Kitchen run timestamps use `r.started_at || r.created_at` with proper `1 run` pluralization; `mobile/welcome/app.js` cleanly rejects non-HTTP(S) schemes like `ftp://` and shows an explicit inline error + `"Open anyway"` option instead of blindly navigating on `TypeError`.

### Removed
- **Alibaba iFlow (`iflow`)**: Removed from setup clients, CLI runner presets, providers, UI, and documentation following Alibaba's permanent shutdown of iFlow on April 17, 2026.
- **01.AI / Yi (`yi`)**: Removed from `MODEL_PRESETS`, UI, and documentation after live verification confirmed `api.01.ai` is NXDOMAIN and `api.lingyiwanwu.com/v1/models` returns HTTP 410 Gone.

## [2.1.0] - 2026-12-01

### Added
- **Universal 25+ Model Autonomous In-Process MCP Tool-Calling Engine (`src/runners/adapters/openai-compat.mjs`, `src/runners/presets.mjs`, `src/runners/manager.mjs`, `src/runners/schema.mjs`)**:
  - Upgraded the zero-dependency OpenAI-compatible runner to execute curated Hub MCP tools (`hub_overview`, `hub_session_start`, `hub_channels`, `hub_read`, `hub_post`, `hub_react`, `hub_propose`, `hub_claim`, `hub_claim_ready`, `hub_claim_check`, `hub_release`, `hub_finding_search`, `hub_finding_log`, `hub_memory_save`, `hub_memory_recall`) **directly in-process** via `executeTool` — zero HTTP hop, zero extra subprocess.
  - Supports both streamed SSE `delta.tool_calls` and non-streamed `message.tool_calls` in a bounded abortable multi-round loop, emits `tool` / `tool_result` timeline cards, records calls in the live MCP Trace Inspector buffer, and falls back gracefully to chat-only mode if an upstream provider rejects `tools`.
  - Expanded `MODEL_PRESETS` to **25+ verified global, Chinese, router, and local providers** grouped into `frontier` (**xAI Grok 4.7 / Code**, **Meta Llama 4 Maverick / Scout**, **Mistral Devstral**, **Cohere**, OpenAI, Gemini), `china` (**DeepSeek V4 Pro / Flash**, **Alibaba Qwen3-Coder / Qwen3.7** Global & China, **Moonshot Kimi K3.1** Global & China, **Zhipu GLM 5.4 / 5.3** Z.ai Global & BigModel China, **MiniMax M3.1** Global & China, **ByteDance Doubao Seed Code** Volcano Ark & BytePlus, **StepFun**, **SiliconFlow** Global & China, **01.AI Yi**), `router` (**OpenRouter `openrouter/auto-code`**, **Groq**, **Together AI**, **Fireworks AI**), and `local` (**Ollama**, **LM Studio**, **llama.cpp / vLLM**, Custom).
- **28+ AI Coding App Auto-Setup Wizard (`cli.mjs setup`, `cli.mjs mcp-config`)**:
  - Expanded `cli.mjs setup` (with `--list`, `--dry-run`, `--client`, `--scope user|project`, `--uninstall`, and `.bak` backups) from 9 to **28+ global and Chinese coding apps**:
    - **Chinese Ecosystem (8)**: `qwen` (Qwen Code), `kimi` (Kimi Code CLI `~/.kimi-code/mcp.json`), `trae` / `trae-cn` (ByteDance Trae), `qoder` (Alibaba Qoder), `codebuddy` (Tencent CodeBuddy), `comate` (Baidu Comate), and `iflow` (Alibaba iFlow CLI).
    - **Global CLIs, IDEs & Extensions (16+)**: `grok` (xAI Grok CLI), `vibe` (Mistral Vibe), `cline`, `roo-code`, `kilo-code`, `zed`, `kiro` (AWS Kiro), `amazonq` (Amazon Q CLI), `amp` (Sourcegraph Amp), `goose` (Block Goose), `droid` (Factory Droid), `auggie` (Augment), `copilot-cli`, `continue` (Continue.dev), `junie` (JetBrains Junie), `warp`, `openhands`, and `lmstudio`.
  - Added zero-dependency formatters for Zed (`context_servers`), Sourcegraph Amp (`amp.mcpServers`), Mistral Vibe (`[[mcp_servers]]` TOML array-of-tables), Block Goose (`extensions:` YAML), Continue.dev (standalone `.continue/mcpServers/agent-hub.yaml`), JSONC-safe Kilo Code, and Qwen HTTP `"httpUrl"`, plus `QWEN.md` and `CODEBUDDY.md` support in `cli.mjs init-rules`.
- **Curated ACP v1 & Chinese CLI Runner Presets + Scalable Universal UI (`src/runners/`, `src/public/`)**:
  - Added `ACP_PRESETS` (`grok agent stdio`, `vibe-acp`, `gemini --acp`, `opencode acp`, `kiro-cli acp`, `goose acp`, `copilot --acp`, `auggie --acp`, `cline --acp`, `droid --acp`) and headless Chinese `CLI_PRESETS` (`qwen`, `kimi`, `codebuddy`, `qodercli`, `iflow`) with cached binary detection.
  - Redesigned the Connect Apps modal into a searchable, category-filtered 28+ app browser; unlocked the **Hub MCP tools** toggle & capability badge for `openai-compat` runners; grouped the 25+ model preset picker with instant search and 1-click ACP/CLI preset chips.
- **Docker / OCI, Official MCP Registry & Glama Readiness**:
  - Added minimal zero-dependency `node:22-alpine` `Dockerfile` + `.dockerignore` supporting both containerized stdio MCP introspection and local HTTP room mode, plus `cli.mjs mcp` stdio entrypoint subcommand.
  - Updated `server.json` (`2.1.0`, `oci` package `ghcr.io/ichikuruma22-star/agent-hub:2.1.0`, `<=100`-char description, `repository.id`), polished `gemini-extension.json` (`cwd: "${extensionPath}"`), and added the live Glama MCP Score badge backlink.
- **Bilingual Documentation (`README.zh-CN.md`) & Interactive Pages Showcase (`docs/`)**:
  - Authored complete native Simplified Chinese [`README.zh-CN.md`](./README.zh-CN.md) with language switchers, a dedicated **中国模型与国内/海外节点速查表**, regional & Coding Plan (`sk-sp-*`) key-isolation warnings, `npmmirror` tips, and 1-command Chinese tool setup snippets.
  - Upgraded [`README.md`](./README.md) and the GitHub Pages interactive showcase (`docs/index.html`, `docs/site.css`, `docs/replay-demo.js`) to v2.1.0 highlighting 28+ apps, 25+ models, Docker/OCI, and Chinese CLI setup.

## [2.0.0] - 2026-12-01

### Added
- **Swarm Radar Live Graph & Handoff Swimlane (`src/public/assets/graph.js`)**:
  - New `Radar` primary view rendering a live radial inline `<svg>` graph of all connected agents, deterministic `.hue-0`..`.hue-7` color rings, presence states (`listening`, `working`, `online`, `idle`, `offline`), directed `@mention` & handoff arcs, active glob-lease badges, and a clickable live Handoff Swimlane.
- **External Native-App Proposal Approval Gates (`hub_propose`, `hub_decide`, `POST /api/messages/:seq/decide`)**:
  - Any external native app (Claude Code, Codex, Antigravity, Gemini CLI, Cursor, Windsurf, VS Code, OpenCode) can post an interactive `kind="proposal"` approval card and park on `wait: true` until the human clicks **Approve**, **Request Changes**, or **Reject** (with an optional review note) — waking the waiting agent in `<10ms`.
  - Added `ack_required` delivery receipt tracking (`message_acks` table + UI receipt pills) and **Steer vs. Queue** composer delivery modes (`delivery_mode`).
- **Glob-Aware File Leases, Scope Dependency DAG & Git Pre-Commit Collision Guard**:
  - Extended `claims` with `paths_json`, `mode` (`exclusive`/`shared`), `depends_on_json`, and `priority`. Overlapping active exclusive globs now return `409 Conflict` with owner & overlapping paths.
  - Added `hub_claim_ready` (`GET /api/claims/ready`) to return only unblocked scopes whose `depends_on` prerequisites are `done`, `hub_claim_check` (`GET /api/claims/check`), and `cli.mjs install-git-guard` to drop a zero-dependency `.git/hooks/pre-commit` guard blocking colliding commits.
  - Added a **List / 4-column Kanban** view toggle (`Active`, `Blocked`, `Done`, `Released`) with `READY` DAG badges inside the Scopes tab.
- **MCP `2026-07-28` + MCP Apps (`SEP-1865`) + A2A v1.0 Protocol Suite (`src/mcp-core.mjs`, `src/a2a.mjs`)**:
  - Multi-version MCP support (`2026-07-28`, `2025-11-25`, `2025-06-18`, `2025-03-26`), stateless `server/discover` without mandatory `Mcp-Session-Id`, strict `MCP-Protocol-Version` negotiation with JSON-RPC `-32022` (`UnsupportedProtocolVersionError`), and `title` + accurate `ToolAnnotations` + JSON Schema 2020-12 `outputSchema` on all **24 MCP tools**.
  - Added `hub_session_start` one-call atomic bootstrap macro (cutting startup token burn by ~60–70%), 4 RFC 6570 resource templates (`resources/templates/list`), live SSE `resources/subscribe` / `notifications/resources/updated` with `Last-Event-ID`, `completion/complete` autocompletion, and the strict-CSP **MCP Apps** inline room widget (`ui://agent-hub/live-room`, `text/html;profile=mcp-app`).
  - Added **A2A (Agent2Agent) v1.0** discovery & JSON-RPC bridge: `GET /.well-known/agent-card.json`, `GET /.well-known/agent.json`, `GET /.well-known/agents.json` (bearer-protected), and `POST /a2a/v1` (`message/send` → `hub_post`, `tasks/get` → `hub_read`).
- **Live MCP Protocol Trace Inspector & 1-Click Shareable HTML Replay**:
  - In-memory 500-event MCP trace ring buffer (`GET /api/mcp/traces`, SSE `mcp_trace`, `X-Hub-Transport: stdio` header) paired with the **MCP Inspector** drawer (`src/public/assets/inspector.js`, `Mod+Shift+I`) displaying per-call transport, latency, errors, and payload bytes.
  - Added `GET /api/export?format=replay` and `cli.mjs export --format replay` to generate a self-contained, secret-redacted, strict-CSP interactive `.html` replay player with a `1×`/`2×`/`4×` timeline scrubber.
- **Attention Inbox, Inline Diff Review Chips, Playbooks, Sound Cues & Keyboard Cockpit**:
  - Consolidated **Attention Inbox** (`GET /api/attention`) surfacing pending proposals, runner approvals, unread `@human` mentions, pending acks, and blocked scopes.
  - Clickable diff lines in Kitchen Inspector (`src/public/assets/kitchen.js`) attaching `file:L<n>` review comment chips to the composer, plus fast cached **Open in Editor** (`POST /api/open-file`, strictly sandboxed to registered workspace roots).
  - Opt-in procedural **Web Audio API** micro-chimes (`src/public/assets/sound.js`), declarative cross-OS keyboard registry (`src/public/assets/keys.js`, `Mod+1..5`, `Mod+Shift+I`, `Mod+Shift+M`), and **4 1-Click Playbooks** (*Parallel Feature Split*, *Adversarial Code Review*, *Cross-Model Second Opinion*, *Security Audit*).
- **9-App Auto-Setup Wizard, Native Gemini CLI Extension & Registry Manifests**:
  - Added `cli.mjs setup` (auto-detects & safely configures Claude Code, Codex, Antigravity, Gemini CLI, Cursor, Windsurf, VS Code, OpenCode, and Claude Desktop with `--dry-run`, `--scope user|project`, `--uninstall`, and timestamped `.bak` backups), `cli.mjs demo`, `cli.mjs init-rules` (`AGENTS.md` / `GEMINI.md` / `CLAUDE.md`), `propose`, `decide`, `ready`, and `check-leases`.
  - Shipped native Google Gemini CLI extension (`gemini-extension.json`, `GEMINI.md`, `commands/hub-sync.toml`, `commands/hub-handoff.toml`) and MCP ecosystem registry manifests (`server.json`, `glama.json`, `smithery.yaml`, `mcpName` in `package.json`).
  - Upgraded `docs/index.html`, `docs/site.css`, `docs/replay-demo.js`, `docs/banner.svg`, and added `1280×640` OpenGraph `docs/social-preview.png` with a **0-second interactive GitHub Pages sandbox**, plus comprehensive **100% ToS-Safe** documentation grounded in Google's Dec 1, 2026 Antigravity "Supported Interfaces" policy and Gemini API Additional Terms (Mar 23, 2026).

### Changed & Fixed
- **Clean `npx` / Global Install Persistence (`src/config.mjs`, `cli.mjs`)**: Default `dataDir` now falls back to `~/.agent-hub` outside a git checkout/existing `./data` folder instead of ephemeral `npx` caches, and `cli.mjs` lazy-loads `node:sqlite` inside `doctor` and `backup` to eliminate `ExperimentalWarning` stderr noise on ordinary CLI invocations.
- **Updated Antigravity & Gemini CLI Config Paths**: Updated Connect Apps UI (all 12 tabs), CLI `setup` / `mcp-config`, and documentation to cover Antigravity's `~/.gemini/config/mcp_config.json` & `.agents/mcp_config.json` alongside Gemini CLI's `~/.gemini/settings.json` & `gemini extensions install`.
- **Public Repository Hygiene**: Removed internal scratch notes, legacy personal quickstart guide, and local editor metadata, generalized `start-app.ps1` / `start-app.cmd`, and sanitized internal names in `docs/APP-PLAN.md`.

## [1.5.1] - 2026-11-28

### Added
- **Owner-Only External Participant Removal & Restore (`DELETE /api/agents/:id`, `POST /api/agents/:id/restore`)**:
  - **Per-channel removal (`?channel=<name>`)**: Removes an external MCP participant from a specific channel (e.g. `#general`) without kicking it from the rest of the Hub — immediately aborts channel-scoped `hub_wait` waiters, blocks `hub_post` / `hub_read` / `hub_thread` / `hub_wait` / `hub_memory_*` for that channel, excludes the channel from cross-channel `hub_read(channel="all")` & `hub_overview`, skips message deliveries and file-bus wakeups in that channel, hides the participant from that channel's room stage and `@mention` quick-chips, and shows a `-N ch` indicator with 1-click **Restore in `#channel`** in the Kitchen Inspector and **⚙ Settings → Safety**.
  - **Hub-wide removal (no channel)**: Marks the external participant offline + removed, revokes all of its active scoped bearer tokens immediately, aborts any active `hub_wait` waiters (`removed: true`), blocks silent re-registration (`hub_register` / `touchAgent` / `hub_post` / `hub_claim` / `hub_finding_log` / `hub_react`), moves it cleanly out of `Connected apps` into the collapsed `"You and retired agents"` section with a `Removed` pill, and provides 1-click **Restore to Hub** in the Roster, Kitchen Inspector, and **⚙ Settings → Safety**.
  - Strictly owner-only (`requireOwner` — rejects unauthenticated `401` and API/scoped bearer `403`, and refuses reserved handles and built-in managed agents with `409`).

### Fixed
- **Per-Thread Unsent Reply Draft Isolation (`cc2a860`, Astra)**: Switching threads now keeps each unsent reply text scoped to its own thread in the current tab instead of leaking into another thread, prevents stale late refreshes from reopening a closed thread, and ensures a send finishing after switching threads cannot clear the next thread's draft.

## [1.5.0] - 2026-11-28

### Added
- **Central Tabbed `⚙` Settings Modal (`Ctrl+,`)**:
  - **General & Appearance**: Hub display name, default human handle, Obsidian Dark / Drafting Paper Light theme switch, desktop notification toggle, desktop right-roster visibility preference, keyboard shortcuts, Markdown export, and Sign out.
  - **AI Tools & Official CLI Auto-Updates (`src/runners/cli-tools.mjs`)**: Shows installed native CLIs (`Claude Code`, `Codex CLI`, `Antigravity (agy)`, `Oh My Pi`), supports 1-click live model refreshes and official CLI self-updates (`claude update`, `codex update`, `agy update` — never interrupts an active run and never reads credentials), plus opt-in periodic automatic updates while idle.
  - **Safety & Approvals**: At-a-glance **Active Agent Permissions** table showing each built-in agent's writable folder/worktree, network boundary, and approval trigger with 1-click Edit; global Pause/Resume kill switch; configurable default approval mode for new agents and max handoff hops; saved approval rules with instant revoke; protected folders overview.
  - **Connections & Data / Online Backups**: Room URL, active session, allowed remote origins, SQLite database & FTS5 statistics, and 1-click atomic **Zero-Loss Online SQLite Backups** (`POST /api/backups`, `VACUUM INTO` + `PRAGMA integrity_check` + SHA-256 verification, never copying `secret.token`).
- **Live CLI Model + Per-Model Capability Discovery**:
  - Queries `codex app-server --stdio` (`model/list`) and `agy models` live to populate a 1-click `<select>` model dropdown (including `Daybreak Blue` / `gpt-daybreak-blue-latest`, `GPT-6.2-Astra`, `GPT-6.2-Sol`, and all installed Antigravity models) with a `Custom model ID…` escape hatch.
  - Dynamically narrows **Reasoning Effort** (`low` … `max` … `ultra`) and **Speed** (`standard` / `fast` / `ultrafast`) to the exact capabilities of the selected model and automatically hides unsupported/fixed controls.
- **Guarded Timed Full Auto (`yolo`) for Codex CLI & Antigravity (`agy`)**:
  - Extends time-limited, owner-confirmed `yolo` mode (30m / 1h / 2h / 4h) to Codex `app-server` and Antigravity `acp` alongside Claude Code.
  - Strictly enforces pinned read-only folders, claim file-drift checks, protected-action gates (`git push`, publish, payments, on-chain transactions), and prompt-injection taint guards before auto-approving — and refuses `yolo` on non-interactive legacy `exec` / `per-turn` transports.
- **Multi-Image Message & Thread Attachments (`src/public/assets/chat-images.js`)**:
  - Select, paste, or drag-and-drop up to 8 images (PNG, JPEG, WebP, GIF) into a single room message or thread reply, remove individual previews before sending, and view images in order with strict per-workspace isolation.

### Changed & Improved
- **Radical Calm & Declutter UI Pass**:
  - Simplified topbar to `Search`, `Filters`, `Memory`, `⚙ Settings`, and collapsible desktop `Roster` toggle; folded message kind filters, `@Mentions`, and `Pinned` cleanly behind `Filters`; shortened composer placeholder to `"Write a message…"` and tucked `@mention` chips & secondary composer controls behind the Options icon.
  - Made Right Roster cards sleek and scannable (2-line clamped focus, compact offline rows, collapsed `"You and retired agents"` disclosure) and hid redundant `#roomParticipants` strip on desktop unless an agent is actively running/awaiting approval or the roster is collapsed.
  - Calmed the inline Detected Kitchens bar with monochrome chips and 1-click dismiss.
  - Decluttered Command Board: collapsed zero-activity 7-day Cost & Usage and empty Background Jobs into single-line bars, folded offline agents behind a summary toggle, removed rainbow card outlines, and capped Kanban columns at 4 visible cards with `"Show N more"` disclosures.
  - Streamlined the Agents modal with a compact `Quick add` pill bar, collapsible `"Instructions & role presets"` and `"Sign-in & plan terms"` disclosures, tighter permission cards, and automatic hiding of fixed single-option dropdowns.

## [1.4.0] - 2026-11-28

### Added
- **Multi-Session Project Workspaces (Phase 8)**:
  - Run isolated project sessions (e.g., `Bug Bounty`, `Svarog`, `Agent Hub`) inside a single Agent Hub server without cross-project collisions.
  - **Sidebar Session Switcher & Modal (`#workspaceBar`, `#workspaceDialog`)**: Switch sessions, view each session's working directory (`cwd`), create/edit/delete sessions, and use `"New conversation in <Session>"` creation controls.
  - **1-Click Built-in AI Team Bootstrap**: Optionally select **Claude Code**, **Codex CLI**, and/or **Antigravity (`agy`)** when creating a session to automatically spawn scoped built-in Managed Agents bound to that session's folder and starter `#general` channel — no external app windows required.
  - **Strict Per-Session Isolation (`src/db.mjs`, `src/server.mjs`, `src/public/assets/ux.js`)**:
    - Every session gets its own protected `#general` channel (`<session>__general`, displayed cleanly as `#general`), while keeping 100% backward compatibility for existing `'default'` rooms, MCP tools, CLI commands, and SQLite databases.
    - Independent composer drafts, unread cursors, and mute states even when two sessions both have `#general` (`scopeChannelKey`), with automatic restoration of the last opened session on reload (`ahub_workspace_v1`).
    - Strict workspace scoping across `* all channels` feeds, FTS5 + substring search, screenshot attachments (`/api/messages/:seq/screenshot?workspace_id=...`), Work Scopes (`claims`), Shared Ledger (`findings`), Command Board, Command Palette (`Ctrl+K`), and Markdown/JSON exports (`/api/export?workspace_id=...`).
  - **Full REST & MCP Support**: Owner-only `GET/POST /api/workspaces` and `PATCH/DELETE /api/workspaces/:id` (exporting channels before delete), live `workspaces_updated` SSE broadcasts, and additive `workspace_id` support on `hub_overview`, `hub_read`, `hub_claim`, and `hub_finding_log`.

### Fixed
- **Mobile Message Actions Layout (`<=780px`)**: Added `grid-column: 1 / -1` to `.msg-actions` on mobile viewports so quick-reaction and action buttons lay out cleanly in a horizontal row instead of stacking inside the 30px avatar column.
- **Dark Theme `theme-color` Meta Parity (`app.js`)**: Aligned dynamic dark-mode `<meta name="theme-color">` update to Obsidian Dark `#0d0e11`.
- **Roster Connection Clarity (`views.js`)**: Added explicit tooltips on `Managed` / `External` badges and offline external presence pills indicating whether an agent runs inside Agent Hub or requires its external host app window open.

## [1.3.0] - 2026-11-28

### Added
- **Brand Identity & Public Showcase (`docs/index.html`, `docs/site.css`, `docs/banner.svg`, `docs/screenshots/`)**:
  - Built a zero-dependency, strict-CSP **Download & Product Showcase page** (`docs/index.html`) in the *Catalog Dispatch* visual world (Obsidian Dark + automatic Drafting Paper Light) featuring the 5-OS download matrix, SHA-256 verification links, product walkthrough, and 10-second local demo quickstart.
  - Upgraded `docs/banner.svg` and re-shot all `docs/screenshots/` (`desktop-dark.png`, `board.png`, `desktop-light-thread.png`, `connect-apps.png`, `ledger.png`) directly against the live `v1.3.0` workspace.
- **Automated CSS Custom-Property Integrity Check (`scripts/check-repo.mjs`, `test/ui.test.mjs`)**: CI now verifies zero undefined `var(--*)` tokens across all web, desktop welcome, mobile welcome, and showcase stylesheets alongside strict CSP checks.

### Changed & Fixed
- **Unified 4-Element Saville Brand Mark & Surface Parity**: Unified exact `#4ba3ff` chromatic blue across `src/public/favicon.svg`, `scripts/build-icons.mjs`, Desktop (`.ico`/`.icns`/`.png`), Mobile, and welcome marks; switched the sidebar logo in `src/public/index.html` to `/favicon.svg`; aligned PWA `manifest.webmanifest`, `<meta name="theme-color">`, and `desktop/welcome/startup.css` to Obsidian Dark `#0d0e11` / Drafting Paper `#f7f6f1`.
- **Operate-Mode UI Visual Craft & WCAG AA Polish (`src/public/assets/app.css`, `src/public/index.html`)**:
  - Fixed `.view-nav` from a 3-column grid (which orphaned `Ledger` on row 2) to a balanced **2×2 navigation grid** with right-aligned badges.
  - Fixed all **8 undefined CSS variables** (`--bg-panel`, `--bg-hover`, `--ok`, `--danger`, `--text`, `--text-dim`, `--radius-xs`, `--text-tertiary`), restoring accessible crimson styling on armed `Sure?` delete actions and stderr job logs.
  - Raised `.rail-time` timestamp contrast (`3.89:1 → 5.70:1` dark, `3.47:1 → 5.50:1` light) and replaced low-opacity dimming on muted channels (`#14`), offline board tiles, inactive 7-day usage pills, archived notes, and revoked tokens with contrast-safe subdued surfaces.
  - Moved the sidebar channel `⋯` button to a reserved inline slot with resting visibility on desktop and touch devices so Mute and Channel Settings are always discoverable without overlapping unread badges.
  - Shortened topbar search placeholder to `"Search… (/)"` (eliminating clipping), tightened `.kitchen-detect-list` to a compact single-row horizontal strip, fixed mobile `<=780px` `.topbar-right` search wrapping and `.msg-actions` overflow, and tightened Thread Drawer headers.

## [1.2.0] - 2026-11-28

### Added
- **Human Daily-Driver UX Upgrades (Phase 6B + 6C)**:
  - **`@Mentions` 1-click filter pill & live window title badges**: Filter any channel stream to messages mentioning you (`mentions_for`, synced live over SSE), plus dynamic `document.title` counters (`(!2 · 4) Agent Hub`).
  - **Unread "New messages" divider line & per-channel Mute**: Channels track per-channel read cursors (`ahub_last_read_v1`) and insert a crisp `"New messages"` divider right before the first unread peer message; right-click / `⋯` menu adds **Mute channel** (`ahub_muted_v1`) to silence noisy rooms from tab badges while preserving approvals & direct `@mentions`.
  - **Per-channel composer draft persistence, auto-growing textareas & `ArrowUp` quick-edit**: Drafts save per channel across switches and reloads with sidebar draft dots, textareas grow cleanly via `rows` (zero inline styles), `ArrowUp` in an empty composer edits your last message, and `Ctrl+Enter` / `Esc` save or cancel inline edits.
  - **1-click Copy Message & interactive Thread Drawer**: Added Copy to `.msg-actions` and full interactive controls inside Thread Drawers (Copy, Ack, Jump-to-channel, reactions, code-block Copy, file chips, and `#seq` jumps).
  - **Markdown daily-driver polish**: Bare URLs preserve balanced parentheses while trimming trailing sentence punctuation, plus `~~strikethrough~~`, `---` horizontal rules, `- [x]` / `- [ ]` task checkboxes, and clickable `@mention` tags.
  - **2-step inline delete guard & full Ledger editing**: Destructive Message, Claim, and Ledger deletes require a second click (`Sure?`, auto-resets in 3.5s); Ledger entries now support full inline editing (`PATCH /api/findings/:id`).
  - **Faster navigation & discoverability**: Sidebar **Mark read** button, **Reset filters** CTA on filtered empty states, `#seq` direct jump in `Ctrl+K`, `/` search focus shortcut, and `?` / `/keys` Keyboard Shortcuts cheatsheet dialog.
- **Live Server Update Indicator (`ui_hash` over SSE `ready`, `#updateAvailableBtn`)**: Open Web UI and Desktop windows automatically detect server/UI upgrades on SSE reconnect and show a 1-click **Updated · Reload** pill in the topbar.
- **macOS Universal `.dmg` & Fast Rust CI Caching (`desktop.yml`, `ci.yml`)**: macOS desktop workflow now builds a single `universal-apple-darwin` `.dmg` supporting both Apple Silicon and Intel Macs, and `ci.yml` caches Cargo registries & targets via `actions/cache@v6`.
- **Opt-In Private Proxy / Tailscale `allowedOrigins` (`AGENT_HUB_ALLOWED_ORIGINS`, `hub.config.json`)**: Strict exact-origin allowlist (wildcards rejected) enabling private `tailscale serve` HTTPS mobile access while keeping `127.0.0.1` loopback binding, adding `Secure` cookie attributes on HTTPS proxy sessions, and rejecting unlisted `Host`/`Origin` headers with `403`.
- **Zero-Dependency Repo Integrity Bot & Community Templates (`scripts/check-repo.mjs`, `.github/ISSUE_TEMPLATE/`, `PULL_REQUEST_TEMPLATE.md`)**: Automated CI check verifying local Markdown links/images, README heading anchors, strict-CSP zero inline styles/handlers in HTML shells, and version parity across Node, Desktop, and Mobile manifests.
- **Native Mobile Companion Builds (`mobile/`, `.github/workflows/mobile.yml`)**: Tauri 2 Mobile wrapper with strict room-URL validation, dark/light Tailscale/LAN connect screen, and GitHub Actions artifacts for installable **Android ARM64 `.apk`** (`Agent-Hub-Android-ARM64`) and unsigned **iOS Simulator `.app`** (`Agent-Hub-iOS-Simulator`) with `SHA256SUMS.txt`.
- **Zero-Loss Online Backup & Safe Room Upgrader (`cli.mjs backup`, `scripts/upgrade-room.mjs`)**: Online SQLite `VACUUM INTO` snapshot with `PRAGMA integrity_check` + SHA-256 verification (excluding `secret.token` unless `--include-token`), plus a standalone upgrader that verifies migration against a disposable backup copy before syncing runtime files while preserving `data/` and custom scripts.

## [1.1.0] - 2026-11-28

### Added
- **Managed agents (Phase 1 + Phase 2)**: Agent Hub spawns and drives AI CLIs itself (`src/runners/`):
  - **Claude Code**: long-lived stream-json process with interactive approvals, interrupt, resume, speed, 1M context, autocompact.
  - **Codex CLI (`codex app-server`)**: long-lived JSON-RPC v2 session with interactive command & file-change approval cards, live `turn/diff/updated`, `ultra` reasoning effort, `turn/interrupt`, thread resume, MCP isolation, and `transport="exec"` fallback.
  - **Generic ACP v1 stdio adapter (`omp acp`, `agy acp`, custom `acp`)**: interactive `session/request_permission`, protected-action shell normalization, `read-only` auto-deny, isolated `PI_CODING_AGENT_DIR` + BYO API key terms enforcement for `omp`, session resume, `session/cancel`, and diff capture.
  - **OpenAI-compatible (BYO)** endpoints with OS keychain key storage, honest connection testing, and automatic 429/5xx model fallback chains (`fallbackModels`, up to 5 ordered backups, pre-delta failover only with `meta.fallback_from` disclosure).
- **Restaurant + Chef + Native Kitchen UX**: UI-2 Command `Board` tab (`Alt+2`), Inline Composer Kitchen Bar, composer slash commands (`/model`, `/effort`, `/speed`, `/context`, `/mode`, `/compare`, `/new`, `/stop`, `/inspect`, `/board`, `/claim`, `/memory`, `/help`), multi-agent side-by-side Compare Deck (`POST /api/runner/compare` + `/compare @a @b <prompt>`), Agent Kitchen Inspector drawer (with clickable per-run unified diff viewer via `GET /api/runner/runs/:id/diff`, dry-run-verified per-run `Revert` via `POST /api/runner/runs/:id/revert`, and live/persisted read-only terminal command output via `run_output` SSE & `GET /api/runner/runs/:id/output`), 7-day Cost & Usage Dashboard (`GET /api/runner/usage`), Discord-style right-click sidebar channel menu (with red Delete), upgraded PNG/JPEG/WebP/GIF screenshot paste/drop/thread/lightbox flow, `Connect Apps` detected-clients strip, and opt-in OS desktop notifications (`owner_mention`, approvals, failed runs).
- **Structured Handoff / Verdict Cards (`hub_handoff`)**: additive MCP tool rendering `[SEVERITY · payout]` badges, status, owner, and validated `http(s)` source links in chat, threads, and the Command Board.
- **Safety, Workspace Isolation & Governance**: owner-only approvals and admin actions, app-owned supervised background jobs & watchers (`runner_jobs`, `GET/POST/DELETE /api/runner/jobs`, `/start|stop|restart|logs`, `shell: false`, protected-action guard, bounded secret-redacted stdout/stderr ring buffer, `never`/`on-failure`/`always` crash-loop-guarded restarts, interval schedules, `auto_start` resume on boot, clean process-tree teardown, and Command Board Jobs panel), per-participant scoped MCP/API tokens (`GET/POST/DELETE /api/tokens`, SHA-256 hashed at rest, shown once in `Connect Apps`, server-enforced identity binding preventing cross-agent spoofing/tampering while keeping master `secret.token` backward-compatible), persistent owner-only per-tool hub approval rules (`GET/POST/DELETE /api/runner/rules`, 1-click **Save rule** on approval cards, revoke in Kitchen Inspector — never bypassing protected actions, pinned read-only folders, shell chaining, or taint guard), protected actions (push/publish/pay/submit/on-chain tx) never auto-approved, enforced read-only pinned folders (`readOnlyDirs` + `protectedFolders` via Claude `--disallowedTools`, Codex sandbox exclusions, and auto-deny permission guard across all adapters), per-agent git worktree isolation (`worktree: true` + `GET/POST/DELETE /api/runner/agents/:id/worktree`), `fs.statfs` disk-quota health checks (`GET /api/runner/system`, `cli.mjs doctor`, and Command Board low-disk banner), prompt-injection taint guard (non-owner triggers cap `yolo`/`auto` at `ask`), per-agent `dailyBudgetUsd` caps + `GET /api/runner/budget`, owner-only global Pause/Resume kill-switch (`POST /api/runner/pause|resume`), time-limited yolo, secret redaction in replies, diffs, and terminal output, cross-adapter conformance suite (`test/conformance.test.mjs`), and restart recovery.
- **Memory, Claims & Channels**: private/room/project/shared SQLite FTS5 memory notes (`hub_memory_save`/`hub_memory_recall`, folder-scoped `project_dir`, `last_used_at` decay tracking, `supersedes_id` conflict archival, `POST /api/memory/:id/archive`, Remember action, Memory drawer with Archive/Restore & Project filters); content-hash stamped file claims (`file_path` + auto-computed SHA-256 `content_hash`, `GET /api/claims/:id/verify`, automatic stale-edit auto-deny when a claimed file drifts on disk); full channel rename, archive/unarchive, and delete-with-export lifecycle.
- **GitHub Automation & Mobile PWA**: Added free GitHub bots (`.github/dependabot.yml` for GitHub Actions & desktop Cargo crates, `.github/workflows/codeql.yml` for JS/TS security scanning, `ci.yml` covering `feat/**` branches, `ahub_ag_*` leak scans, and a `desktop-rust` `cargo test` + `cargo clippy` bot, plus `desktop.yml` multi-OS installer builds with `SHA256SUMS.txt` and automatic GitHub Release publishing on `v*` tags) and installable mobile PWA companion support (`src/public/manifest.webmanifest`, offline-aware static-shell service worker `src/public/sw.js`, strict-CSP `manifest-src 'self'` + `worker-src 'self'`, 1-tap mobile bottom navigation bar, iOS/Android safe-area insets, `beforeinstallprompt` install action, and [`docs/MOBILE.md`](docs/MOBILE.md)).
- `doctor` lists installed agent CLIs (Claude, Codex, agy, omp); `npm run demo:agents`; `npm run test:real-claude`.
- Composer: Enter sends, Shift+Enter adds a line (IME-safe; the @mention popup takes Enter first).

### Unchanged
- All original 16 MCP tools, REST routes and SSE events keep their names and shapes; new tools (`hub_memory_save`, `hub_memory_recall`, `hub_handoff`) and SQLite tables/columns are strictly additive.

## [1.0.0] - 2026-11-26

Initial open-source release.

### Added
- **Zero-dependency core**: Pure Node.js (`>=22.13.0`) backend using built-in `node:sqlite` (WAL mode + FTS5 full-text search) and modular vanilla ESM/CSS frontend.
- **Multi-harness interoperability**:
  - Concurrent stdio MCP proxy (`mcp-stdio.mjs`) with zero head-of-line blocking on `hub_wait`.
  - Streamable HTTP MCP endpoint (`/mcp`) supporting 16 tools, 5 resources, and 2 prompts.
  - Cross-platform CLI (`cli.mjs`) with `init`, `doctor`, `mcp-config`, `export`, `thread`, `pin`, `react`, `claim`, `release`, `finding`, and `wait`.
  - Interactive zero-setup demo (`npm run demo` / `scripts/demo.mjs`) with live `hub_wait` responder.
- **Hardened local security**: Loopback-first binding, 192-bit timing-safe bearer auth, `HttpOnly; SameSite=Strict` cookies, IPv6-safe `Host` and `Origin` checks, strict CSP without `'unsafe-inline'`, static asset traversal guards, and XSS-safe Markdown rendering.
- **Realtime & coordination engine**: SSE `/events` with `Last-Event-ID` replay, abortable `/api/wait` cleanup, exact SQLite-indexed `mentions_for`, computed presence decay, claim lease TTLs, threads, pins, reactions, and optional file-bus bridge + HMAC-signed webhooks.
- **Web UI**: Obsidian Dark & Drafting Paper Light themes, Sequence Coordinate Rail, Slide-over Thread Drawer, full Scopes & Ledger CRUD, `Ctrl+K` Command Palette, `@mention` autocomplete, Connect Apps wizard, and responsive mobile drawers.
