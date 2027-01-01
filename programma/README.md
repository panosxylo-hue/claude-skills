# Το πρόγραμμά μου

Ιδιωτικό site για το καθημερινό πρόγραμμα. Γράφεις, μιλάς ή φωτογραφίζεις ένα χαρτί και γίνεται λίστα με ραντεβού, τηλεφωνήματα, εργασίες και υπενθυμίσεις, που περνά και στο Google Calendar.

| | Ποιος | Τι το διαβάζει | Κόστος |
|---|---|---|---|
| Γράψε | και οι δύο | κανόνες μέσα στο site (`public/parser.js`) | καμία χρέωση |
| Φωνή | και οι δύο | Whisper στο Cloudflare και μετά οι ίδιοι κανόνες | μέσα στο δωρεάν ημερήσιο όριο, 60 ηχογραφήσεις τη μέρα |
| Κάμερα | μόνο ο διαχειριστής | Claude, με το κλειδί του | από τα credits του, έως 10 φωτογραφίες τη μέρα |
| Κουμπιά AI | μόνο ο διαχειριστής | Claude. ChatGPT και Gemini εμφανίζονται όταν μπει δικό τους κλειδί | από το κλειδί του καθενός, έως 30 τη μέρα |

Κάθε αλλαγή κρατιέται για πάντα στο ιστορικό. Η διαγραφή κρύβει την καταχώριση και επανέρχεται από το «Διαγραμμένα», κάτω από την «Εβδομάδα». Οι φωτογραφίες και οι ηχογραφήσεις δεν αποθηκεύονται, μόνο το κείμενό τους.

**Το αποθετήριο είναι δημόσιο.** Email, κλειδιά, αληθινά ονόματα και φωτογραφίες δεν μπαίνουν ποτέ εδώ. Όλα αυτά μένουν στα secrets του Cloudflare.

## Εγκατάσταση

Το site μένει κλειστό για όλους μέχρι να μπουν και τα τέσσερα πρώτα secrets.

### 1. Cloudflare
1. **Storage & databases > D1:** νέα βάση με όνομα `programma`. Το Database ID της μπαίνει στο `wrangler.jsonc`. Δεν είναι μυστικό.
2. `npm ci` και `npm run deploy` (φτιάχνει και τους πίνακες).
3. **Zero Trust:** όνομα ομάδας, πακέτο Free. Στα **Login methods** πρόσθεσε **One-time PIN**.
4. **Worker programma > Settings > Domains & Routes > workers.dev > Enable Cloudflare Access.** Στην πολιτική βάλε μόνο τα δύο email και διάρκεια εισόδου έναν μήνα. Κράτα το Audience (AUD).

### 2. Secrets
**Worker programma > Settings > Variables and Secrets**, τύπος Secret:

| Όνομα | Τιμή |
|---|---|
| `TEAM_DOMAIN` | `<όνομα ομάδας>.cloudflareaccess.com` |
| `ACCESS_AUD` | το Audience από το βήμα 1.4 |
| `OWNER_EMAIL` | το email του διαχειριστή |
| `MEMBER_EMAILS` | τα υπόλοιπα email, με κόμμα ανάμεσα |
| `ANTHROPIC_API_KEY` | κλειδί από το Claude Console που είναι συνδεδεμένο με τα credits |
| `GOOGLE_SERVICE_ACCOUNT` | ολόκληρο το αρχείο JSON από το βήμα 3 |
| `GOOGLE_CALENDAR_ID` | το Calendar ID από το βήμα 3 |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | προαιρετικά, για το κουμπί ChatGPT |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | προαιρετικά, για το κουμπί Gemini |

### 3. Google Calendar
1. **Google Cloud Console:** νέο project, ενεργοποίηση **Google Calendar API**, νέο **Service account**, και από τα **Keys** ένα κλειδί JSON.
2. **Google Calendar στον λογαριασμό που θα έχει το πρόγραμμα:** νέο ημερολόγιο «Μαμά». Στο **Share with specific people** πρόσθεσε το email του service account και το email της, και τα δύο με **Make changes to events**.
3. Στο **Integrate calendar** του ίδιου ημερολογίου βρίσκεται το Calendar ID.

Στο Calendar πάνε όσα έχουν ώρα. Ό,τι αλλάξει εκεί φαίνεται στο site μέσα σε 5 λεπτά, για τις επόμενες 60 μέρες.

### 4. iPhone
Στο Safari: **Κοινή χρήση > Προσθήκη στην οθόνη Αφετηρίας**, άνοιγμα από το εικονίδιο, και «Ναι» στις υπενθυμίσεις. Αν είναι ανοιχτές και οι ειδοποιήσεις του Google Calendar για το «Μαμά», θα χτυπούν και οι δύο.

## Δοκιμές στον υπολογιστή

```sh
npm ci
cp .dev.vars.example .dev.vars
npm run db:local
npm run dev      # http://localhost:8787, χωρίς φωνή
npm test
npm run check
```
