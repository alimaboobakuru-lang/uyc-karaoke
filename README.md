# UYC Karaoke Challenge voting site

Each ID card on the attendee list can vote once, for up to 2 duets and 2 singles.

## Set up on Vercel
1. Push this folder to a **private** GitHub repository and import it in Vercel. Framework preset: **Other**.
2. In the Vercel project, open **Storage**, create a **Neon** Postgres database (Singapore region) and connect it to the project. This adds `DATABASE_URL`.
3. In **Settings > Environment Variables**, add `ADMIN_PASSWORD` for Production: at least 10 characters, not used anywhere else.
4. **Redeploy** so the new settings take effect. Tables and the line-up are created on the first visit.

## Event day
1. Open `/#admin` and sign in. Paste the attendee list under **Attendees**.
2. Do a test vote, then use **Reset > Delete all votes**.
3. Set the status to **Voting open** after the performances, then **Voting closed**, then **Final results**.

## Keep private
Never commit the attendee list or the admin password. Add attendees only through the admin page.
After the event, copy the results, then delete the database in Vercel to remove the ID card numbers.

## Good to know
- The ID card number is the only check on a voter, so someone who knows another attendee's number could vote as them.
  If that happens, remove that attendee in Admin (this deletes the vote), then add them again.
- The vote limit is `MAX` in both `lib/core.js` and `public/app.js`.
