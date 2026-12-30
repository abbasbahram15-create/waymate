# Axiaway: what it costs

Written on 5 December 2026 for the founder, and updated on 14 December 2026 now that the real server is built (sections 1, 3, 4 and 5). All money is in US dollars ($). 1 dollar = about 1,520 Iraqi dinars (IQD) at the official rate, and about 1,670 at the market rate.

How to read this document:
- **Monthly users** = people who open the app at least once in a month.
- **Pilot** = about 1,000 monthly users (1-2 cities). **Growth** = about 10,000. **Big** = about 100,000 (all of Iraq).
- A range like "$50-$135" goes from the cheapest likely setup to the most expensive likely setup.
- **Estimate** = our own calculation, not a price we saw on a website. Prices change, so check again before you pay.
- **Server** = a computer on the internet that stores the data (accounts, chats, bookings) and does the work behind the app.

## 1. The short answer

| One-time costs | Cost |
|---|---|
| Launch basics: store accounts, company, lawyer, domain, test phones | about $1,400-$6,400 |
| Finishing the app: putting the server online, login codes, notifications, admin panel, publishing | about $1,200-$5,100 with Claude + a part-time developer, or $1,500-$19,000 with a freelancer or an Iraqi agency |

| Monthly costs | Pilot (~1,000 users) | Growth (~10,000 users) | Big (~100,000 users) |
|---|---|---|---|
| Tech bills: server, maps, login codes, app stores | $50-$140 | $200-$950 | $1,750-$7,800 |
| People and marketing: developer, ads, support | $550-$2,550 | $2,700-$9,800 | $13,000-$56,000 |
| **Total per month** | **about $600-$2,700** | **about $2,900-$10,800** | **about $15,000-$64,000** |

- The tech bills are small because the map on the phone is free, we run our own route and search server, and login codes go by WhatsApp first. The app never handles money, so there are no payment fees, and Apple and Google take nothing from rides.
- People and marketing cost much more than the technology. Ads are your choice: spend less and you grow more slowly.
- The real server (the program behind the app) is written and tested, but not online yet: putting it online needs your accounts (section 5).
- In dinars: launch basics about 2.1-9.7 million IQD; the pilot about 0.9-4.1 million IQD a month.
- Example: launch with Claude + a part-time developer, then run the pilot for 6 months: about $6,200-$28,000 in total.

## 2. One-time costs to launch

| What | Cost | Why you need it |
|---|---|---|
| Apple developer account | $99 a year (about 150,500 IQD) | To publish on iPhone, let testers try it (TestFlight) and send iPhone notifications. |
| Google Play developer account | $25 once (about 38,000 IQD) | To publish on Android. Most phones in Iraq are Android. |
| D-U-N-S number | $0 | A free company ID number. Apple and Google ask companies for it. It can take up to about 30 days. Never pay a middleman to "speed it up". |
| Company registration (limited company, "LLC") | about $1,000-$3,000 | Kurdistan Region: government fees about $50, 2-4 weeks. Federal Iraq: fees about $330-$990, plus about $1,500 for a lawyer or agent. This includes the IQD 1,000,000 capital (about $660), which stays the company's money. |
| Lawyer: licences and terms review | about $300-$1,500 (estimate) | To answer the questions in section 7. Ask for a fixed price in writing. |
| Terms of service and privacy policy | $0-$300 | Apple, Google and the CMC rules require them. Start with a generator (Termly has a free basic policy) or an Arab freelancer ($10-$250), then the lawyer checks them. |
| Domain name (.com) | about $11 a year | For the website, the privacy page, email and the server address. |
| .iq domain (optional) | about 60,000 IQD a year ($36-$40) | A local name. Buy it from an Iraqi reseller: from abroad it costs $260-$330. |
| SMS sender name "Axiaway" | $0 (no fee listed) | Asiacell blocks unregistered sender names since 1 July 2026. Registration takes 5-10 working days. |
| Test phones | $0-$600 (estimate, not researched) | One cheap Android phone and one used iPhone, if you don't have them. |
| Mac computer | $0 | Not needed: Expo builds the iPhone app in the cloud. |
| Logo and store pictures (optional) | $0-$500 (estimate) | The app screens are already designed. |
| Check of Arabic and Kurdish texts (optional) | $0-$300 (estimate) | Our translations are drafts. Native speakers should read them. |
| **Total** | **about $1,400-$6,400** | Most of it is the company and the lawyer. |

- Pay with a bank debit or credit card in your own name that works for online payments in dollars. Google does not accept prepaid cards.
- Faster start without a company: open personal Apple and Google accounts now. Google then needs 12 testers who keep the app for 14 days in a row before you can publish (about 3 weeks in total). A company account skips this and shows the company name as the seller. A personal Google account can become a company account later.

## 3. Monthly running costs by size

| Service (what it does) | Pilot ~1,000 | Growth ~10,000 | Big ~100,000 |
|---|---|---|---|
| Database: Supabase Pro in Frankfurt, used as a plain Postgres database with map support (accounts, chat, bookings, reports, profile photos; driver documents in its private file storage) | $25-$30 | $30-$85 | $330-$600 |
| API server: our own server program on rented servers in Frankfurt, next to the database (estimate) | $0-$12 (on the route server at first) | $25-$60 (2 servers) | $110-$400 (4-8 servers) |
| Map on the phone: Google Maps, with live traffic colours | $0 | $0 | $0 |
| Routing: OSRM (free route software) on our own server | $7-$48 | $20-$100 (main + spare) | $20-$300 (2-3 servers) |
| Place search: Photon (free search software) on the same server | $0 extra | $0 extra | $0 extra |
| Google search backup (optional, with a spending limit) | $0 | $0-$390 | $0-$3,700 |
| Login codes: WhatsApp first, SMS as backup | $8-$22 | $115-$225 | $1,250-$2,250 |
| Notifications (messages that pop up on the phone) | $0 | $0 | $0 |
| Monitoring (warns us when something breaks) | $0 | $0-$29 | $26-$62 |
| Website and privacy page (Cloudflare Pages + domain) | ~$1 | ~$1 | ~$1 |
| App stores and builds (Apple $99 a year + Expo) | $8-$27 | $8-$62 | $27-$457 |
| Backup copy outside Supabase (Cloudflare R2) | $0 | $0 | $0 |
| **Tech bills total** | **~$50-$140** | **~$200-$950** | **~$1,750-$7,800** |
| Developer for fixes and updates | $150-$750 | $1,000-$2,100 | $3,000-$6,000 |
| Ads (Facebook, Instagram, TikTok) | $200-$1,200 | $800-$4,800 | $6,000-$36,000 |
| Social media, influencers, finding drivers | $200-$600 | $600-$2,300 | $2,000-$8,000 |
| Support and moderation staff | $0 (you) | $300-$600 | $1,500-$4,000 |
| Legal and compliance help | $0 | $0 | $500-$2,000 |
| **People and marketing total** | **~$550-$2,550** | **~$2,700-$9,800** | **~$13,000-$56,000** |

What we assumed:
- **Pilot:** 1-2 cities. About 300 people use the app on a normal day, and at most about 40 at the same moment (about 15-25 requests to our server a second). 30,000 drives and 60,000 searches a month. About 500 login codes a month; 20-35% of them go by SMS. Photos under 1 GB. A developer for 15-30 hours a month. 500-1,000 new installs a month at $0.40-$1.20 each.
- **Growth:** 4-6 cities. 300,000 drives and 600,000 searches a month. About 5,000 login codes. About 400 people online at the same moment, so about 150-220 requests to our server a second at busy times. One local full-time developer (about $1,300-$1,700) or 40-60 freelance hours. 2,000-4,000 new installs a month.
- **Big:** all of Iraq. 3 million drives and 6 million searches a month (50-100 requests a second at busy times). About 50,000 login codes. About 4,000 people online at the same moment, so about 1,500-2,200 requests to our server a second at busy times. 2-3 developers, 3-6 support staff, 15,000-30,000 new installs a month.
- The high "Google search backup" numbers mean 1 in 10 searches also asks Google. Without it, the tech bills are about $200-$560 (growth) and $1,750-$4,100 (big).
- **How the app talks to our server:** while it is open, the app asks for new messages and trip news every 4 seconds, for nearby people every 20 seconds, for reports every 30 seconds and for traffic every minute, and sends the user's position at most every 5 seconds while moving (once a minute standing still). In the background it asks nothing. This keeps no connection open, which suits Iraqi mobile networks. At the big size, asking less often when nothing happens would cut the server bill (section 4).
- Ads: test with $10-$50 a day first and measure the real cost per install before you spend more. TikTok needs at least $50 a day per campaign.
- Not included: VAT and taxes, an office, your own salary, CMC licence fees (not published yet). Server sizes are estimates: test with real users before choosing.

## 4. Recommended setup for Iraq (low cost)

| Part | Use this | Cost | Avoid |
|---|---|---|---|
| Map | Google Maps on the phone, with Google's free live-traffic layer (the only live traffic we could confirm for Iraq). Colour the map with a style file. | $0 | A Google "Map ID" (a cloud style setting): it makes every map opening paid, about $1,750 a month at 10,000 users. |
| Routes | OSRM on our own server, with the free OpenStreetMap data for Iraq (88 MB, updated daily). The cheapest server (Hetzner, about $7) has limited new customers since June 2026; a DigitalOcean 8 GB server is $48. | $7-$48 a month | Google for all routes and searches: about $1,300 a month at 1,000 users and $9,300 at 10,000. The free public OSRM server is not allowed for real apps. |
| Place search | Photon on the same server, with Arabic, Kurdish and English names. A "Search Google" button for places we can't find, with a monthly limit. | $0 + limited backup | The public Photon and Nominatim servers: they block heavy use. |
| Server and database | Our own server program (built, in the `backend` folder) on a rented server in Frankfurt, Germany, at first on the same server as the routes. The database: Supabase in Frankfurt too (there is no Middle East location), the Free plan while building and Pro ($25) at launch. The app only talks to our own address, like api.yourname.com, so a block of supabase.co (this happened in the UAE, Yemen and India) does not reach users, and we can move the database or the server without an app update. The server works with any Postgres database, so it can also move to an Iraqi data centre. Copy the data every week to Cloudflare R2. | $25-$42 a month | The Free plan for the public app (no backups, and it pauses after a week without use). Keeping the only copy of the data in a Gulf data centre (war damage hit Gulf data centres in 2026). |
| Login codes | Code by WhatsApp first: Meta charges $0.0079 a code (to at most 250 people a day until it has verified your business); OTPIQ charges about 25 IQD and works from day one. If it does not arrive in about 20 seconds: SMS through an Iraqi company (OTPIQ: 80-250 IQD under its own sender name, 110-250 IQD under our registered name "Axiaway"; BulkSMS Iraq: 150-365 IQD). Keep Infobip (about $0.24 an SMS) for emergencies. | $8-$22 a month | SMS only, through Twilio ($0.55 a code) or Firebase ($0.22): $1,000-$2,700 a month at 10,000 users. Telegram as the only way (it was blocked in 2023 and 2026). |
| Live updates | The app asks our server, only while it is open: new messages and trip news every 4 seconds, nearby people every 20 seconds, reports every 30 seconds, traffic every minute. No connections to keep open. | included above | Streaming everybody's position live: over $10,000 a month at 100,000 users. |
| Notifications, monitoring, website, builds | Expo push + Firebase Cloud Messaging; Sentry and UptimeRobot free plans; Cloudflare Pages; Expo's free build plan. | ~$1 a month | Buying a Mac: not needed. |

Protect the money: lock every Google key to the Axiaway app. Turn on only the Google services we use. Set daily limits and budget alerts. Send Google search requests through our server, so a stolen key cannot cost you money.

When the app grows:
- **Before 5,000 users:** get the CMC answer (its startup exemption covers up to 5,000 users).
- **About 8,000-10,000 users:** a bigger database (Small, then Medium), a second API server and a spare route server. Turn off Supabase's spending limit and use billing alerts instead, so the database is not held back when the app uses more than the plan includes. Add Sentry Team ($26 a month) when there is more than one developer, and Expo Starter ($19 a month) for faster builds.
- **About 50,000-100,000 users:** a Large database (XL if tests show it is needed), 4-8 API servers and 2-3 route and search servers. Make the app ask less often when nothing is happening, or switch live updates to an open connection: either cuts the server bill. Compare prices with a database at the same company as the API servers: traffic between them is then free, while Supabase charges for traffic above what the plan includes. Backups that can restore any minute of the last 7 days ($100 a month). A part-time server administrator for map updates. Ask the WhatsApp and SMS companies for volume prices.
- **Better routes with traffic:** use our own drivers' speeds and jam reports to update route times every few minutes. If needed, ask Google for a live-traffic arrival time only when a user taps for it ($10 per 1,000 after 5,000 free a month), with a monthly limit.
- **If Google will not open a billing account from Iraq:** even the free map needs one, and Iraq is reportedly not on Google's sign-up list. Use a company or a card in a supported country (for example the UAE, Jordan or Turkey), or a Google reseller. Or switch to the free MapLibre + OpenFreeMap map: it works offline but has no live traffic. Our web preview already uses it.

## 5. Finishing the app

The app works today with a demo server. The real server is now written and tested too (14 December 2026): accounts and sign-in codes with limits against abuse, driver profiles, trips, bookings, chat, live trips, reports, votes and reputation, with privacy rules so each person sees only what they may see. The app switches to it with one setting. To go live, this work is left:
1. **Put the server online (needs your accounts):** the database, the server, an api. address on your domain with HTTPS, daily backups, a clean-up every 10 minutes, and private storage for driver documents.
2. **Login codes:** connect the WhatsApp and SMS companies (Iraqi +964 numbers only). The limits against abuse are built; only the sending is missing, and any code company can be plugged in.
3. **Notifications:** reminders, new messages and booking answers when the app is closed. Not built yet: today the app only gets news while it is open.
4. **Route and search server:** OSRM and Photon with Iraq data in Arabic, Kurdish and English, updated every month.
5. **Admin panel:** a private web page for your team to check driver documents (licence, taxi permit, car registration), approve or reject drivers, answer complaints, and remove bad reports or users. The CMC rules ask for complaint handling and moderation.
6. **Offline care:** keep the last maps, routes and unsent messages during exam-day internet cuts.
7. **Publishing:** store pages in Arabic and English (the stores have no Kurdish, but the app itself is in Kurdish). Privacy forms. Account deletion in the app and on a web page. Test accounts with fixed codes for Apple's reviewers.
8. **Testing and security:** real phones on Asiacell, Zain and Korek, a load test of the server, and an independent security check.

| Who builds it | How | Cost (one time, estimate) | Good to know |
|---|---|---|---|
| Claude + a part-time developer | Claude writes most of the code, as now. A developer in Iraq at $10-$25 an hour (estimate), for 80-130 hours, sets up accounts and servers, tests on phones and publishes. A senior developer checks security (10-20 hours at $40-$60). Claude plan: $20-$200 a month. | about $1,200-$5,100 | Cheapest. Needs a few hours of your time every week. The code stays in the same style as now. |
| Freelancer in Iraq or Kurdistan | 150-300 hours at $10-$25 (estimate) | $1,500-$7,500 | Quality varies a lot: ask to see apps they published. |
| Freelancer elsewhere in the region (for example Egypt) | 150-300 hours at about $25-$40 | $4,000-$12,000 | |
| Iraqi agency | $25-$49 an hour, plus project management and testing | $5,000-$19,000 | A team and a contract, but slower to change things. |
| Premium agency | $100-$149 an hour | $15,000-$45,000 | Not needed now. |

- For comparison: a full ride app built from zero by an outside team costs $60,000-$120,000. Most of Axiaway is already built, so only the rest is priced here.
- Time: about 2-3 months (estimate). The company, the store accounts and the licence questions set the pace more than the code.
- Get 3 fixed-price offers and pay by milestones, or through escrow (a service that holds the money until the work is delivered). You own the Apple, Google, Expo, Supabase and Google Cloud accounts and the code; add developers as team members.

## 6. How the app could pay for itself later

Start free: free for riders and 0% commission for drivers. The price is agreed in chat and the app never touches money. This is a good selling point, because Baly takes 20% of every fare.

What other apps in Iraq charge drivers (for context only):

| App | What drivers pay |
|---|---|
| Baly | 20% of each fare (raised from 15%; drivers protested in 2026) |
| Careem (owned by Uber) | Not published for Iraq (15% in Egypt) |
| Road Captain | From 12%, no subscription (the app's own claim) |
| Hader Captain | 0%; drivers set their own prices |
| Captain Khatk (Baghdad) | "A small percentage". It matches daily commuters with drivers: the closest idea to Axiaway. |
| Lezzoo Taxi (Erbil) | Not published |

Ideas for later:
1. **Driver subscription:** a small monthly fee to post trips, for example after 3 free months. Example only: 300 drivers × 15,000 IQD (about $10) = about $3,000 a month, enough for the growth-stage tech bills.
2. **Featured drivers:** a driver pays to be shown first in a neighbourhood for a week, clearly marked "Featured".
3. **Business accounts:** companies, universities and hospitals pay monthly to organise rides for staff or students with verified drivers.
4. **Local ads on the map (like Waze):** shops, car washes and restaurants pay to show a pin or a card.

Be careful: Apple and Google may call a driver subscription or a featured listing a "digital feature". Then it must be sold through their own in-app payment, and they keep a share. Google does not yet let Iraq-based accounts sell inside apps. Rides themselves have no store fee. Business accounts and ads are sold to companies, not inside the app, so they are usually simpler. Check the store rules with the lawyer before you build any paid feature, and never take a cut of ride fares through the app.

## 7. Things we cannot price exactly yet

- **CMC licence** (Communications and Media Commission, the telecom regulator): its rules of 17 February 2025 call ride apps "on-demand service platforms". Fees are not published. Startups with up to 5,000 users can ask for an exemption. Every platform must name a liaison officer, moderate content, offer a complaint channel and protect data, and may have to keep data inside Iraq "where necessary". If so, the server costs above will change: our server can move to an Iraqi data centre (it works with any Postgres database), but we have not priced Iraqi hosting. It is unclear if these rules apply in the Kurdistan Region.
- **Transport permits:** we found no special licence for taxi-booking apps, from the federal government or the Kurdistan Regional Government (KRG). Get this in writing. Only licensed taxis may carry paying passengers: a private car can be fined up to IQD 100,000.
- **Ministry of Trade e-commerce licence** (Regulation No. 4 of 2025, valid 3 years): probably not needed when the app never handles money, but not confirmed.
- **Taxes and accounting:** not researched. In the Kurdistan Region a company must also appoint a legal adviser and an auditor and show an office lease.
- **"Police" and "checkpoint" reports:** sensitive in Iraq. In October 2026 the minister spoke about banning Waze, then said there is no ban. Apple's rules also limit checkpoint alerts. We may need softer words, such as "traffic control".
- **Google's map rules:** Google's terms limit building a Google-Maps-like navigation app on its map. A lawyer should check our setup. If it is not allowed, we can use the free MapLibre map (no live traffic). Or we pay for Google's own navigation kit (Navigation SDK): $25 per 1,000 trips after 1,000 free a month, which is thousands of dollars a month at 10,000 users.
- **Cards and Google billing:** some Iraqi cards stopped working for foreign online payments in 2026, and Google Cloud reportedly does not accept Iraq at sign-up. You may need a foreign or company card; the cost depends on the bank.
- **Exchange rate:** prices in dinars can change.

Questions for a local lawyer:
1. Do we need the CMC on-demand platform licence, or can we get the startup exemption? What are the fees? Who can be our liaison officer? Must the data stay in Iraq?
2. Do the CMC rules apply in the Kurdistan Region? Do we need KRG permission as well?
3. Where should we register the company? Must we register in every governorate where we work?
4. Do the Ministry of Trade e-commerce rules apply if we never touch money?
5. Do we need a permit from the Ministry of Transport, the Interior Ministry or the KRG?
6. Can users report "police" and "checkpoints"? Which words are safe?
7. Which taxes do we pay, and what does an accountant or auditor cost?
8. What is our responsibility if something goes wrong during a ride? What must the terms say?
9. Please review our terms and privacy policy in Arabic, Kurdish and English.
10. If we charge drivers later, how do we collect the money legally, and how is it taxed?

## 8. Sources

The date after each link is the date the page shows. "read" means the page shows no date, so we give the day we read it.

- **App stores and builds:** https://developer.apple.com/programs/enroll/ (read Dec 2026) · https://developer.apple.com/support/D-U-N-S/ (read Dec 2026) · https://developer.apple.com/testflight/ (read Dec 2026) · https://support.google.com/googleplay/android-developer/answer/6112435?hl=en (2026) · https://support.google.com/googleplay/android-developer/answer/14151465?hl=en (rule changed 11 Dec 2024) · https://support.google.com/googleplay/android-developer/answer/16260648?hl=en (read Dec 2026) · https://support.google.com/googleplay/android-developer/answer/9858738?hl=en (read Dec 2026) · https://expo.dev/pricing (Nov 2026) · https://docs.expo.dev/billing/usage-based-pricing/ (3 Nov 2026) · https://docs.expo.dev/submit/ios/ (read Dec 2026)
- **Server, database, hosting:** https://supabase.com/pricing · https://supabase.com/docs/guides/platform/cost-control · https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages · https://supabase.com/docs/guides/realtime/limits · https://supabase.com/docs/guides/platform/compute-and-disk · https://supabase.com/docs/guides/platform/manage-your-usage/custom-domains · https://supabase.com/docs/guides/platform/regions (all read 5 Dec 2026) · https://supabase.com/docs/guides/auth/auth-hooks/send-sms-hook (2026) · https://betterstack.com/community/guides/web-servers/hetzner-cloud-review/ (29 Oct 2026) · https://www.hetzner.com/cloud/regular-performance/ · https://www.hetzner.com/cloud/cost-optimized/ · https://www.digitalocean.com/pricing/droplets · https://sentry.io/pricing/ · https://uptimerobot.com/pricing/ · https://firebase.google.com/pricing · https://developers.cloudflare.com/pages/platform/limits/ · https://developers.cloudflare.com/r2/pricing/ · https://porkbun.com/products/domains (all read 5 Dec 2026) · https://esite-iq.com/en/domain-registration (2026) · https://www.101domain.com/iq.htm (Jul 2026)
- **Maps, routes, search:** https://developers.google.com/maps/billing-and-pricing/pricing · https://developers.google.com/maps/billing-and-pricing/sku-details/maps · https://developers.google.com/maps/billing-and-pricing/sku-details/routes · https://developers.google.com/maps/billing-and-pricing/sku-details/places · https://developers.google.com/maps/documentation/places/web-service/session-pricing · https://developers.google.com/maps/documentation/navigation/ios-sdk/coverage-nav-sdk · https://developers.google.com/maps/coverage (all read 5 Dec 2026) · https://download.geofabrik.de/asia/iraq/index.html (5 Dec 2026) · https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server (17 Dec 2020) · https://github.com/Project-OSRM/osrm-backend/wiki/Disk-and-Memory-Requirements (24 Nov 2021) · https://photon.komoot.io/ · https://operations.osmfoundation.org/policies/nominatim/ · https://openfreemap.org/ (all read 5 Dec 2026)
- **Login codes:** https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing (rate card of 1 Oct 2026) · https://partner-docs.gupshup.io/changelog/october-2026 (Oct 2026) · https://developers.facebook.com/docs/whatsapp/messaging-limits (read 5 Dec 2026) · https://otpiq.com/ (2026) · https://bulksmsiraq.com/ (2026) · https://www.infobip.com/sms/pricing (4 Dec 2026) · https://www.twilio.com/en-us/sms/pricing/iq (Nov 2026) · https://www.twilio.com/en-us/user-authentication-identity/pricing/verify (Oct 2026) · https://www.twilio.com/en-us/guidelines/iq/sms (2026) · https://www.budgetsms.net/sms-gateway-pricing/iq/iraq/ (2 Dec 2026) · https://cloud.google.com/identity-platform/pricing (read 5 Dec 2026)
- **People, company, legal:** https://www.truelancer.com/react-native-freelancers-in-iraq (2026) · https://appdevelopmentcompanies.co/local-agencies/iq/react-native/app-developers/iraq (5 Dec 2026) · https://superbcompanies.com/categories/react-native-development-companies-in-egypt/ (Jul 2026) · https://lemon.io/rate-calculator/react-native/ (Q3 2026) · https://www.playroll.com/employment-cost/iraq (2026) · https://techsy.io/en/blog/mobile-app-cost (2026) · https://brocoders.com/blog/top-ride-sharing-app-development-companies/ (1 Dec 2026) · https://claude.com/pricing (read 5 Dec 2026) · https://corpsec.io/jurisdiction/iraq/guides/cost (Sep 2026) · https://business.digital.gov.krd/en/guidelines/local-company (fees from 2017, read 2026) · https://small-projects.org/%D8%AA%D8%B3%D8%AC%D9%8A%D9%84-%D8%B4%D8%B1%D9%83%D8%A9-%D9%81%D9%8A-%D8%A7%D9%84%D8%B9%D8%B1%D8%A7%D9%82/ (14 Mar 2024) · https://lawzana.com/investment-business-structuring-lawyers/iraq (2026) · https://termly.io/pricing/ (Dec 2026) · https://mostaql.com/go/1256137 (2026) · https://cmc.iq/ar/wp-content/uploads/2025/03/Framework-regulations-for-digital-platforms-and-services-en.pdf (17 Feb 2025) · https://www.kurdistan24.net/en/story/926655 (18 Jul 2026) · https://www.legal500.com/intelligence/iraq/corporate-commercial-law/iraq%27s-new-e-commerce-regulation (11 Jul 2025) · https://naynawaalghad.tv/%D8%BA%D8%B1%D8%A7%D9%85%D8%A9-100-%D8%A3%D9%84%D9%81-%D8%AF%D9%8A%D9%86%D8%A7%D8%B1-%D8%A7%D9%84%D9%85%D8%B1%D9%88%D8%B1-%D9%85%D9%86%D8%B9-%D8%A7%D9%84%D9%85%D8%B1%D9%83%D8%A8%D8%A7%D8%AA-%D8%A7/%D8%A7%D9%84%D8%A7%D8%AE%D8%A8%D8%A7%D8%B1-%D8%A7%D9%84%D8%B9%D8%B1%D8%A7%D9%82%D9%8A%D8%A9/ (24 Sep 2025) · https://shafaq.com/en/Economy/Iraq-raises-official-dollar-rate-to-1-520-IQD (7 Oct 2026)
- **Marketing and competitors:** https://adindex.ru/publication/analitics/search/342586/img/mobile-app-trends-2026.pdf (Feb 2026) · https://ads.tiktok.com/help/article/budget?lang=en (Jul 2026) · https://iraq.shafaqna.com/AR/623987/ (8 Jun 2026) · https://www.careem.com/en-AE/iraq-rides/ (2026) · https://apps.apple.com/us/app/-/id6756763225 (2026) · https://apps.apple.com/app/id6494988364 (26 Apr 2025) · https://apps.apple.com/us/app/%D9%83%D8%A7%D8%A8%D8%AA%D9%86-%D8%AE%D8%B7%D9%83/id6755015238 (2026) · https://www.iraqinews.com/?p=216836 (6 Nov 2026)
- **API server (14 December 2026 update):** our own estimates from the server prices above (Supabase, DigitalOcean, Hetzner) and the app's request rates; no new price research.
- **Notes without one single link:** some Iraq facts come from our researchers' reading of news, store rules and developer forums in 2025-2026: problems with Iraqi cards abroad, Google Cloud's sign-up country list, Google's merchant country list, Apple's rule on checkpoint alerts, blocks of supabase.co in other countries, damage to Gulf data centres, exam-day internet cuts, the Waze ban debate, Telegram blocks and the share of Android phones.
