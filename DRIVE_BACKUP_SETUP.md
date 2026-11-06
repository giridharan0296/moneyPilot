# Google Drive backup: setup and test checklist

The app code for Drive backup is finished and its Drive calls are covered by tests. What cannot be checked
without your Google account and a phone is the Google Cloud setup and a real upload. Work through this once.

## Google Cloud (project that owns the client IDs in `app.json` → `extra.googleAuth`)
1. **APIs & Services → Library → Google Drive API → Enable.**
2. **Google Auth platform → Audience:** publishing status "Testing", and your Google account under **Test users**.
3. **Data Access:** add the scope `https://www.googleapis.com/auth/drive.appdata`.
4. **Clients:** an **Android** client with package `com.giridharan19.expensetracker` and the **SHA-1 of the key EAS used to sign the build**
   (`npx eas-cli credentials` → Android → the preview profile shows it), and a **Web** client (its ID is `webClientId`).
5. iPhone: fill `iosClientId` in `app.json` and add an iOS client. Until then the card says "not set up for this platform".

## On the phone (installed build, not Expo Go)
1. Settings → Advanced → **Connect Google Drive**. On Google's page keep the Drive permission ticked.
   If it fails, the message names what Google granted; send it to me.
2. **Back up now.** It should say "Backed up to Google Drive" and the card shows the time.
3. **Restore from Drive** should list that backup (date and size).
4. Turn **Automatic backup** on, set Daily, close the app, reopen it the next day: the card's "Last Drive backup" should move.
5. Optional: turn on **Protect backups with a passphrase**, back up again, then restore it and enter the passphrase.

## If something fails
- "Google did not give this app Drive access": step 3 above, then Disconnect and reconnect.
- "Google Drive API is not enabled": step 1.
- Developer error or code 10: the Android client's SHA-1 does not match this build (step 4).
