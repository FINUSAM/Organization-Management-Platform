# Organization Management Platform

A simple web app for keeping an organization's member list and following up with members before a program or event.

It is built for phones first, with a larger layout on desktop, and runs on Cloudflare's free plan.

## Features

- **Areas and units** — one app for several areas, each with its own units, people and programs, and with leaders for each level. See [Access](#access).
- **People** — one register of members with unit, type, tier, phone and notes. Search, filter, sort and export it.
- **Groups** — name a group of people, such as a committee, and make a program for that group only. Someone can be in several groups.
- **Departments** — put a program under a department, such as Media or Education, and give the department a lead. The lead has every program of the department, in the area and in all its units.
- **Logins and access** — members sign in with their phone number and a password. Each login gets a role, such as area admin or unit manager. Saving one gives a message with the link, username and password, ready to send.
- **Programs** — create a program for the whole area, one unit or one group, and everyone it is for is added to it automatically. It can have a second name in Malayalam. A program goes from planned, to running, to ended.
- **Active cadres** — the app keeps a group of everyone who has attended a program at least once, for the area and for each unit. A program can be for one of them; nobody changes them by hand.
- **Repeating programs** — a program can repeat every day, week or month, twice a week or month, or every few months. Each time is a program of its own, and the next ones are planned by themselves. Mark one as not held, skip the next few, or stop the repeating.
- **Schedule** — list what you plan to do, with a date (or two possible dates) and a note for each. When the day has passed the app asks what happened: done, date changed or not done. The original date and the reason are kept.
- **Calendar** — a year view of past, current and planned programs. Plan one ahead on a day, or just in a month.
- **Terms** — start a term when new leaders take over, and end it when it is over. See [Terms and handover](#terms-and-handover).
- **Follow-up** — record what happened with one tap: messaged, called but no answer, will tell later, coming, reconfirmed, not coming, attended. The app works out each person's status from this history.
- **Call-backs** — when someone says "I'll tell you later", set a time. They show up under "Due now" when it arrives.
- **My calls** — everyone who logs in has a list of the people assigned to them, with Call and WhatsApp buttons.
- **Reasons for not coming** — when someone says no, choose why from a short list with one tap. Each area keeps its own list, and the reason shows beside the person and in the exports.
- **Responsibilities** — put people in charge of things in a program, such as convenor, food, delegation or media. Add more to the list at any time, and set aside the ones a program does not need.
- **Tasks** — list what has to be done for a program, such as launching its poster. Each task has someone responsible and a day to follow it up: a date, or some days before the program, which moves along with it. See what is late, due today or coming up across all programs, ask whoever is responsible on WhatsApp, and record "done" or "not yet" in one tap.
- **WhatsApp message** — write a program's message once, with words such as `{name}`, `{date}` and `{time}` that fill themselves in. Tapping WhatsApp for someone opens their chat with it typed. Those who said they are coming can get a separate reminder.
- **Agenda** — list what happens in a program, in order, with the time and who does it. Pick one or more people from the list, or type a guest's name.
- **Report and photos** — end a program when it is over, then submit its report and add photos.
- **Posters** — make a poster from one of 13 templates, for a program (every template is shown with its name, in English, Malayalam or both, and its date, time and guests already on it) or on its own. Change the words, colors, fonts, photos, background, background items, logos and size, then download or share it. Posters made in another app can be uploaded and kept with the rest, and so can links to posts on Instagram, Facebook and elsewhere, shown with a preview. See [Posters](#posters).
- **Works offline** — keep working without a connection; changes are sent when it is back. See [Working offline](#working-offline).
- **Overview** — live counts of members by unit, type, tier and status.
- **Test area** — an area with made-up people and programs, for trying things without touching the real ones.
- **Export** — download lists as a spreadsheet (.xlsx), or copy them as plain text to share in a chat.

## Working offline

The app keeps working without an internet connection.

- **Reading:** pages you have opened are saved on your device and shown again when there is no connection.
- **Changing:** follow-up entries, caller assignments, responsibilities, marking a task done or not yet, the agenda and a person's details can be changed offline. They wait on the device and are sent, in order, when the connection is back.
- **Needs a connection:** logging in, logins and passwords, adding or deleting people, creating, starting, ending or deleting programs, switching area, changing areas, units, groups or departments, adding or editing tasks, changing the schedule, terms and the handover, submitting a report, adding photos, saving posters and adding links. A report you are writing, or a change to a poster you had open, is kept on the device until it can be saved.

When two people change the same thing, these rules decide the result:

| What changed | Result |
|---|---|
| Follow-up entries | Both are kept. The status follows whichever happened last, by the time it was made, not the time it was sent. |
| A person's details, an agenda item | Merged field by field. If someone else changed the same field first, their value stays and you are told yours was not used. |
| Caller, responsibilities, agenda order, whether a task is done | The change that reaches the server last wins. |
| Something the server refuses (for example, the item was deleted) | Listed for you under "Could not be saved", never dropped silently. |

A change is never applied twice, even if it has to be sent again.

## Access

The app has three levels: the top level holds the **areas**, an area holds its **units**, and a unit holds its people. Every program belongs to an area or to one unit. The top level can also make a program for all areas.

| Role | People | Programs | Logins |
| --- | --- | --- | --- |
| Top admin | Everyone, in every area | All | Gives any role, adds areas |
| Area admin | Edit everyone in the area | Edit the area's and its units' | Gives any role in the area, adds units |
| Area manager | View everyone in the area | Edit the area's and its units' | No |
| Unit admin | Edit their unit | Edit their unit's | Gives roles in their unit |
| Unit manager | View their unit | Edit their unit's | No |
| Caller only | The people assigned to them | No | No |

- **A unit and its area:** a unit sees the area's programs in its schedule and calendar, and follows up its own people for them. It never sees another unit's people or programs.
- **Areas are kept apart:** people, programs, reports, posters, terms and the lists of responsibilities and of reasons for not coming belong to one area.
- **Switching area:** a top admin sees one area at a time, and switches with the bar at the top of each page.
- **Test area:** add one under Account > Areas. Deleting it removes everything in it and nothing else.

For someone who fits none of the roles, choose **Custom** and set each part:

| Part | Choices |
| --- | --- |
| People | No access, view, or edit |
| Programs | No access, view all, or edit all |
| Some programs | Without "edit all", tick the programs they can edit. They can see those even without "view all" |
| Posters | Anyone who can edit a program can make posters. For others, tick "Can make posters" |

Good to know:

- Everyone who logs in can follow up the people assigned to them, whatever else they can do.
- Someone responsible for a task sees it under My calls and can say how it stands, even if they cannot open the program.
- Only people who can log in and open a program can be chosen as its callers. "Caller only" logins can be chosen for the area's programs and for those of their own unit.
- Editing a program covers everything inside it: follow-up, callers, attendance, responsibilities, agenda, report and photos. The list of responsibilities belongs to the area, so a unit cannot change it.
- Someone who works on a program but has no access to People sees names and units there, and phone numbers only if they can edit a program. Other details stay hidden.
- Only someone who can give a person their login can change that person's phone number, or delete them.
- Whoever can create programs in a place can also make its groups. A unit has its own, and sees its own people in the area's.
- When someone moves to another unit, a role they had in the old one ends, and they leave its groups.
- A department belongs to an area, and the area's admins manage it. Its lead sees every program under it, whatever else their login allows, and changes them too if the department says so. Adding and deleting programs stays with whoever could before.
- Someone in a unit sees their own unit's programs first on the list and the schedule; the area's are a choice away, and the calendar shows them all.
- A change in access counts straight away, even if the person has the app open.

The rules live in `src/access.js`. The server checks every request; the screens only hide what it would refuse.

## Posters

- **Templates:** big title, rally, convention, guest line-up, speaker spotlight, Fajr gathering, camp, meet, study or book talk, screening, new leaders, clean, and wishes (with versions for condolences and days to remember).
- **Editing:** tap anything on the poster to change it, or drag it to move it. Changes save by themselves, and Undo takes them back.
- **Background:** the template's own, smoky, spotlight, light rays, soft colors, gradient, paper, dots, plain or a photo, with as much grain as you like. "Another mix" gives the smoky and soft ones a new look.
- **Background items:** a crowd (solid or in lines), flags, a mosque skyline, a study circle, hills and tents, flowers, birds, lanterns, a moon and stars, a microphone or a pattern. Use several, and set the strength, size, height and color of each. They follow the poster's colors and stay behind the words.
- **Stacked title:** makes every line of the title equally wide, as one solid block.
- **Pictures placed anywhere:** a second logo or any picture, over the title or behind the words.
- **Sizes:** Instagram post, story, square and A4 for print, as JPG or PNG. The layout adjusts to each size.
- **Photos:** a photo whose background is already removed (PNG) keeps its see-through parts.
- **Uploads:** a finished poster (JPG or PNG) can be added to a program as it is. It can be shared, replaced or deleted, but the words on it cannot be edited.
- **Links:** add the link of a public post on Instagram, Facebook, YouTube, X or any other site to a program. Its picture is shown with the posters, and tapping it opens the post itself. A site that gives no picture shows the post right there. Private posts cannot be previewed.
- **Logos:** added once, then available to everyone who makes posters.
- **Two people editing one poster:** whoever saves second gets their version saved as a copy, so neither is lost.

To add a template or a background item, add an entry to `TEMPLATES` or `ITEMS` in `public/poster-art.js`.

The fonts in `public/fonts/` are free to use and share under the SIL Open Font License. See `public/fonts/LICENSES.txt`.

## Terms and handover

An area's programs, reports and leaders are kept term by term. Top admins and area admins run the terms; everyone who can see programs can look at them. Open the current one from its card in the schedule or the calendar.

1. **Start a term** with a name and a start date. An expected end is optional.
2. **End the term** when it is over. The handover begins. Everyone keeps their role, so the old leaders can finish their work.
3. **Hand over.** Go through the programs that are not finished, submit the missing reports, and choose the next leaders. A summary can be shared as text.
4. **Start the next term.** The new leaders' roles begin and the old ones end. Unfinished programs move over.

Good to know:

- A term ended too early can be opened again until the next one starts.
- People whose role ends can still log in and follow up the people assigned to them. Top admins, and logins with custom access, stay as they are.
- Units follow the terms of their area.
- A finished term stays as it was: what was done, what was not, what was passed on and who led.

## Tech stack

| Part | Technology |
| --- | --- |
| API | [Cloudflare Workers](https://developers.cloudflare.com/workers/) |
| Database | [Cloudflare D1](https://developers.cloudflare.com/d1/) (SQLite) |
| Screens | Plain HTML, CSS and JavaScript. No framework and no build step |

## Getting started

You need [Node.js](https://nodejs.org) 20 or newer.

1. Install the dependencies.

   ```sh
   npm install
   ```

2. Create your local settings file, then open `.dev.vars` and set `SETUP_CODE` to any code you like.

   ```sh
   cp .dev.vars.example .dev.vars
   ```

3. Create the local database.

   ```sh
   npm run db:local
   ```

4. Add yourself as the first person, so you have someone to log in as.

   ```sh
   npx wrangler d1 execute cadres --local --command "INSERT INTO people (name, phone, unit, type) VALUES ('Your Name', '+919876543210', 'Main', 'Member')"
   ```

5. Start the app.

   ```sh
   npm run dev
   ```

6. Open http://localhost:8787. Enter your setup code and the phone number from step 4, and choose a password. You are now the top admin.

The setup code works only once, for the first admin. After that, admins add other logins from the People page. Areas and units are under Account.

Tiers are optional labels for grouping members. None are created by default; add your own to the `tiers` table.

## Deploying

You need a free [Cloudflare account](https://dash.cloudflare.com/sign-up).

1. Sign in.

   ```sh
   npx wrangler login
   ```

2. Create the database, then copy the `database_id` it prints into `wrangler.jsonc`.

   ```sh
   npx wrangler d1 create cadres
   ```

3. Create the tables.

   ```sh
   npx wrangler d1 migrations apply cadres --remote
   ```

4. Set the one-time setup code.

   ```sh
   npx wrangler secret put SETUP_CODE
   ```

5. Publish.

   ```sh
   npm run deploy
   ```

Then add the first person and create the admin login the same way as in "Getting started", using `--remote` instead of `--local`.

## Project structure

| Path | What it holds |
| --- | --- |
| `src/` | The API (`worker.js`), who may see and change what (`access.js`), links to posts (`links.js`), and the made-up people of a test area (`example.js`) |
| `public/` | The screens: one HTML page, one stylesheet, the app script, the offline queue (`offline.js`), a service worker (`sw.js`), and the poster maker (`posters.js`, `poster-art.js`, `qr.js`, `fonts/`) |
| `migrations/` | Database changes, applied in order |
| `test/` | API tests |
| `scripts/` | A helper for importing an existing member list |
| `wrangler.jsonc` | Cloudflare configuration |

## How follow-up works

Follow-up is stored as a history, not as a single field. Every attempt or answer is saved as an event, and a person's status is worked out from their events:

- Tapping Call or WhatsApp records the attempt by itself. An answer recorded afterwards is added on top.
- The latest answer wins.
- A call-back gives way to the next attempt made at or after its time.
- Removing an event steps the status back to what it was before.

The rule lives in `recompute` in `src/worker.js`.

## Tests

```sh
npm test
```

The tests start the real app on a temporary database and check the API from end to end.

For now they also need a private member list that is not part of this repository, so they run only on the maintainer's computer.

## Security and privacy

- Passwords are stored hashed, never as plain text.
- Repeated wrong passwords are blocked for a while.
- The server checks what each person may see and change on every request.
- Pages saved for offline use stay on the device. They are removed when you log out, or when your access changes.
- Opening a linked post loads it from its own site (Instagram, Facebook and so on), which can see that it was opened.
- Photos are shrunk on the device before they are sent, which also removes the location stored in them.
- Member data and secrets are never committed. Keep `.dev.vars` and the `data/` folder out of version control.

## Contributing

Issues and pull requests are welcome. Please never include real member data in an issue, a commit or a screenshot.
