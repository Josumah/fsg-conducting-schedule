# FSG #1 & #2 Conducting Schedule

A responsive shared calendar for the Saturday field service conducting rotation.

## Schedule rules

- Rotation: **James → Les → Harlan → JP → Isaac**, anchored with **JP on Saturday, October 3, 2026**.
- The fourth Saturday of every month is **Kingdom Hall — No conducting**.
- Editors can override a fourth Saturday with an assignment or another no-conducting reason.
- A fourth-Saturday assignment consumes a normal turn and advances the rotation; restoring the default returns it to a paused Kingdom Hall date.
- Conducting happens on Saturdays only.
- **Convention, assembly and CO-visit Saturdays skip the person who was due.** There's no conducting that day, that person loses the turn, and the next person conducts the following Saturday. Example: James is due January 9 and it's a CO visit, so Les conducts January 16. Nobody is due on a fourth Saturday, so an event there skips nobody.
- Kingdom Hall and "Other" no-conducting Saturdays pause the rotation: whoever was due conducts the next Saturday instead. Editors can switch any event between "skip" and "pause".
- Assignment overrides change only the selected date. The underlying rotation continues unchanged.
- **Vacation mode:** while someone is away, their turn is skipped and everyone after them moves up one Saturday. Turns outside the away dates aren't affected. Harlan is marked away December 5–31, 2026 (built into `DEFAULT_AWAY` in `src/schedule.js`).
- Nobody can be switched onto a Saturday when they're away. Switch lists only offer trades where both brothers are available.
- Each edit is documented automatically, for example: `Les switched with Harlan on October 31, 2026.`

## Features

- Responsive month calendar (card grid on wide screens, agenda on phones)
- "I am" picker that highlights your dates and personalizes the next-assignment card
- Upcoming turns list, past-date dimming, and "⇄ was X" badges on switched dates
- One-tap switch requests by text or email, with a copyable message
- Calendar file (.ics) download for one person's upcoming dates
- Built-in "How switching works" guide
- Event Saturdays with a "⤼ … skipped" tag, plus a "📅 Event" request so anyone can report a convention, assembly or CO visit
- Vacation mode: a "Who's away" list, "🏖 away" badges on affected dates, an "I'll be away" request, and an editor form with a preview of the dates that change
- Editor switch flow that updates both dates at once, plus a dated rotation editor
- Dark mode, print-friendly layout, and installable home-screen icon
- Shared schedule exceptions backed by a Google Sheet
- Automatic, permanent change log with a Recent changes sidebar (left column on wide screens, below the schedule on phones), relative times, and a "via group code" tag
- Link previews: Open Graph tags and a preview image so texted links show a card
- Refreshes automatically when you return to an open tab, plus a skip-to-schedule link and a no-JavaScript notice
- Public read-only page and separate private editor link
- No framework or frontend build step

## How to switch with someone

**Anyone (no editor link needed)**

1. Choose your name in **I am** at the top. Your dates are highlighted and listed under **Your upcoming turns**.
2. Select **Request a switch**, pick your date and the date you want, then choose **Text** or **Email**. The message is prefilled; pick the recipient in your phone's Messages or mail app and send it.
3. Once an editor saves it, both dates show a **⇄ was …** badge and the change appears in **Recent changes**.

**Going to be away?**

Tap **🏖 I'll be away**, pick your first and last day, and send the message by text or email. Once an editor adds it, your turn in that window is skipped and the rotation moves up.

**Convention, assembly or CO visit coming up?**

Tap **Request a switch → 📅 Event**, pick the Saturday and the event, and send it. The message says who would be skipped and who conducts the next Saturday.

**Everyone (group code, same link)**

The brothers use the normal public link. A group code lets them mark dates themselves without full editor access:

1. Tap **🔑 Mark a date** and enter the group code from James. Your phone remembers it. You can also open `…/#group=CODE` once instead.
2. Choose your name in **I am**. Every change is logged with your name.
3. Tap a Saturday to mark it as a **CO Visit**, **Assembly** or **Convention**. Whoever was due is skipped. Tap it again and choose **Restore default** to undo.
4. Use **+ Add away time** in **Who's away** to add or remove away time.

The group code can't switch dates, assign someone, change the rotation, or change a date the editor already set. To stop marking on a phone, tap **Turn off marking on this device** in the help card.

**Editors (private `#edit=` link)**

1. Select one of the two dates on the calendar.
2. Choose **Switch with another date**, pick the other Saturday, and save. Both dates update together and one log entry is written.
3. To restore either date, select it and choose **Use default rotation**.
4. To mark someone away, select **+ Add away time** in **Who's away**, then pick the person and the first and last day. The preview lists every date that changes. Select **Remove** to undo it.
5. To tag a convention, assembly or CO visit, select the Saturday, choose **No conducting / special event** and pick the event. **Skip the person who was due** is on by default for these, and the preview shows every date that changes. Turn it off to pause the rotation instead.
6. To change the order going forward, use **Change rotation order**, choose the start Saturday and arrange the names. Earlier dates keep the old order.

## Run locally

Requirements: Python 3 for the local static server and Node.js 20 or newer for tests.

```bash
npm test
python3 -m http.server 8000
```

Open <http://127.0.0.1:8000>.

## Google Sheet and Apps Script setup

1. Create a new Google Sheet named `FSG Conducting Schedule`.
2. In the sheet, open **Extensions → Apps Script**.
3. Replace the editor contents with [`apps-script/Code.gs`](apps-script/Code.gs), then save.
4. Generate a long random editor token on your computer:

   ```bash
   openssl rand -hex 32
   ```

5. In Apps Script, open **Project Settings → Script Properties** and add:

   | Property | Value |
   |---|---|
   | `EDIT_TOKEN` | The generated random token |

6. Select **Deploy → New deployment → Web app**.
7. Set **Execute as** to **Me** and **Who has access** to **Anyone**, then deploy.
8. Copy the `/exec` web app URL into [`src/config.js`](src/config.js) as `SCHEDULE_API_URL`. The web app URL is public by design. Never put the editor token in that file.
9. Test the normal public URL and the private editor URL:

   ```text
   Public:  https://josumah.github.io/fsg-conducting-schedule/
   Editor:  https://josumah.github.io/fsg-conducting-schedule/#edit=YOUR_RANDOM_TOKEN
   ```

### Group code

1. In **Project Settings → Script Properties**, add `GROUP_TOKEN` with an easy-to-type code, such as three words and a number. It must be different from `EDIT_TOKEN`.
2. Tell the brothers the code. They tap **🔑 Mark a date** on the normal link and enter it once.
3. To revoke it, change or delete `GROUP_TOKEN`. No redeploy is needed for property changes. Phones that saved the old code lose access on their next change.

Apps Script enforces the limits: the group code may only save or remove convention, assembly and CO-visit Saturdays and away time. It can never overwrite an editor's switch or assignment. Its changes are logged with the action marked `(group link)` and the person's name.

The app removes the editor token from the address bar after loading and keeps it in session storage for that browser tab. Anyone who receives the private link can edit the shared schedule. If the link is exposed, replace the `EDIT_TOKEN` script property and redistribute the private link.

### Updating the Apps Script

After changing `apps-script/Code.gs`, paste it into the Apps Script editor, then open **Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy**. Editing the existing deployment keeps the same `/exec` URL, so `src/config.js` does not need to change. The site detects whether the script supports batched switches and rotation edits; with an older script, switches are saved as two separate edits, the rotation and away editors are disabled, and events can only pause the rotation.

## Data model and security

The Apps Script web app stores schedule exceptions in a `Schedule Overrides` tab (its `SkipPerson` column marks events that skip the person due; the column is added automatically to older sheets), dated rotation orders in a `Rotations` tab, away periods in an `Away` tab, and an append-only audit trail in a `Change Log` tab. The site shows the 20 most recent log entries. Public visitors read the effective schedule and recent changes through JSONP, avoiding Apps Script's cross-origin redirect limitations. Editor writes use a no-CORS post and are confirmed by re-reading both the override and its change-log entry before the UI reports success. Changes require the private editor token, and Apps Script validates:

- Saturday-only dates
- Known participant names
- Supported skip reasons
- Notes no longer than 160 characters

Only exceptions are stored. The base rotation is deterministic and remains available if the Google Sheet is temporarily unreachable.

## GitHub Pages deployment

The site deploys through GitHub Actions (`.github/workflows/pages.yml`):

1. In **Settings → Pages**, set **Source** to **GitHub Actions** (one time).
2. Every push to `main` runs `npm test`, copies the site into `_site`, replaces every `?v=` cache-busting value with the commit SHA, and deploys it. Pull requests run the tests only.

You don't need to bump `?v=` values by hand. The live URL is <https://josumah.github.io/fsg-conducting-schedule/>.
