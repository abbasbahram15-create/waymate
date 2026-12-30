# Translations

All Arabic and Kurdish (Sorani) texts are **drafts written by the development team and must be reviewed by native speakers before launch**.

- Arabic: clear Modern Standard Arabic with familiar Iraqi words (تكسي، سيطرة، خط). Short, friendly, no formal stiffness.
- Kurdish (Sorani, `ckb`): standard orthography with Kurdish letters only: ک (not ك), ی (not ي), ە for the vowel (not ه), plus ێ ۆ ڕ ڵ. Example: «گەشتی سبەینێ» not «گەشتی سبەينێ».
- Numbers: Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩) by default in ar/ckb, switchable in Settings → Numbers. Phone numbers, plates and clock times are kept left-to-right inside right-to-left sentences.
- Core glossary: docs/ARCHITECTURE.md §7. Add new recurring terms below.

## Added terms
| English | Arabic | Kurdish (Sorani) | Notes |
|---|---|---|---|
| AM / PM (clock) | ص / م | پ.ن / د.ن | F1a `common:time.am/pm`; "7:30 AM" → «٧:٣٠ ص» / «٧:٣٠ پ.ن» |
| m / km | م / كم | م / کم | F1a distance units |
| min / h | د / س | خولەک / کاتژمێر | F1a durations: «١ س ٥ د» / «١ کاتژمێر و ٥ خولەک» |
| IQD (suffix) | د.ع | دینار | F1a `f.currency()` |
| Months | Iraqi names: كانون الثاني، شباط، آذار … | کانوونی دووەم، شوبات، ئازار … | F1a `common:months` |
| Try again | حاول مجدداً | دووبارە هەوڵبدەرەوە | F1a retry button everywhere |
| list separator | «، » | «، » | F1a `f.join()`; English uses « · » (a dot next to Arabic-Indic digits looks like ٠) |
| Drive · Rides · Inbox · Profile (tabs) | القيادة · الرحلات · الرسائل · حسابي | لێخوڕین · گەشتەکان · نامەکان · پرۆفایل | F1b `common:tabs.*`; "Rides" uses رحلة/گەشت from the glossary |
| Settings | الإعدادات | ڕێکخستنەکان | F1b `common:screens.settings` |
| Safety centre · Trusted contacts | مركز الأمان · جهات الاتصال الموثوقة | ناوەندی سەلامەتی · پەیوەندییە متمانەپێکراوەکان | F1b `common:screens.safety*` |
| "Inbox, 3 unread" (screen reader) | «الرسائل، ٣ غير مقروءة» | «نامەکان، ٣ نەخوێندراوە» | F1b `common:tabs.unreadLabel` |
| Weekday in dates ("Thu 3 Dec") | short names: خميس ٣ كانون الأول | full names only: «پێنجشەممە ٣ کانوونی یەکەم» | F1 `common:weekdaysShort`; Sorani short forms such as «پێنج» are the number words ("five") and read as a number next to the day. Native reviewer: approve abbreviations before shortening them |
| "Axiaway is taking longer than usual to open." | يستغرق فتح {{app}} وقتاً أطول من المعتاد. | کردنەوەی {{app}} لە ئاسایی زیاتر دەخایەنێت. | F1 `common:launch.slow` (slow start-up screen; `{{app}}` is the app name) |
| "Report deleted. Action available: Undo" (screen reader) | «{{message}}. الإجراء المتاح: {{action}}» | «{{message}}. کرداری بەردەست: {{action}}» | F1 `common:a11y.toastAction`, spoken when a toast with an action appears; `{{action}}` is the button label as shown |
| Appearance (light/dark setting) | المظهر | ڕووخسار | F1 `common:screens.settingsAppearance`, `common:kit.appearance`; «ڕووکار» stays "interface" (`common:kit.title`). Native reviewer: confirm |
| Privacy | الخصوصية | تایبەتێتی | F1 `common:screens.settingsPrivacy`; «تایبەتمەندی» is often read as "feature, characteristic". Native reviewer: confirm |
| "Your rating, 4 stars" (screen reader, star picker) | «تقييمك، ٤ نجوم» | «هەڵسەنگاندنی تۆ، ٤ ئەستێرە» | F1 `common:a11y.yourRating` (the control's name) + `common:a11y.stars` (its value) |
| "That code isn't right. Check it and try again." | الرمز غير صحيح. تحقّق منه وحاول مجدداً. | ئەم کۆدە هەڵەیە. بیپشکنە و دووبارە هەوڵبدەرەوە. | F1 `errors:code_invalid`; names no channel (the demo shows the code on screen, real SMS is out of scope) |

## For a native speaker to confirm (2026-12-27)

These came up while reading every text with the new app name. The first six were changed that day; the last four are unchanged.

| Text | Language | Now | Question |
|---|---|---|---|
| `drive:map.nearby_*` | Arabic | «بقربك» | Shorter than «بالقرب منك», which was cut off on narrow phones. Does it sound natural in Iraq? |
| `drive:map.nearby_other` | Arabic | «{{n}} من المستخدمين بقربك» | Chosen because it is correct for every number. Does it read as a plain count? |
| `drive:map.nearbyNone` | Arabic | «لا مستخدمين بقربك» | Or the fuller «لا يوجد مستخدمون بقربك»? |
| `drive:map.nearby_*` | Kurdish | «لە نزیکت» | Shorter than «لە نزیکتەوە» so that it fits. Natural? |
| `drive:map.nearbyNone` | Kurdish | «بەکارهێنەر لە نزیکت نییە» | Or «کەس لە نزیکت نییە»? |
| `chat:safety.notice` | Kurdish | «هەرگیز داوای پارە یان زانیاری کارتی بانکی ناکات» | A misspelled verb was corrected. Is the ending right? |
| `drive:layers.nearby` | Kurdish | «بەکارهێنەرانی Axiaway لە نزیکەوە» | May read as "from close up". Better «بەکارهێنەرانی نزیکی Axiaway»? |
| Vibration (`profile:help.a1`, `settings:guidance.vibrate`) | Kurdish | «ڕایەڵە», but «لەرینەوە» in `common` | Which word is right? Use one everywhere. |
| `rides:price.long`, `rides:driver.setup.review.terms` | Kurdish | «نرخەکە … ڕێک دەکەویت» | Is «لەسەر» missing before the price (as in `common`: «لەسەر نرخ»)? |
| `profile:help.q1` | Arabic | «هل يتكلم Axiaway بالاتجاهات؟» | Better «هل يعطي Axiaway الاتجاهات بالصوت؟»? |
