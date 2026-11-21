# Captive-portal test (M2 spike)

Goal: find out whether scanning the Wi-Fi QR code opens the join page by itself on real phones, and whether
"report online after join" keeps phones on Wi-Fi. Keep the portal only if it works on both iOS and Android.

## Setup
1. Router: WAN unplugged. In the router's DHCP settings, set the DNS server to the Mac's LAN IP. Save, then
   forget and rejoin the network on each phone (or toggle Wi-Fi) so they pick up the new DNS.
2. Start the server (`npm run build && npm start`). On the host screen, under Settings, turn on
   "Captive portal", leave "Report online after join" off, save, and restart the server.
3. On the host screen, check the captive status reads DNS on and HTTP on. If either says failed, macOS
   refused the port (see the server log); note it below and stop.
4. Allow incoming connections if the macOS firewall asks.

## For each phone
| # | Step | What to record |
|---|---|---|
| 1 | Airplane mode on, Wi-Fi on, scan the Wi-Fi QR | Does a sign-in sheet open with the join page? |
| 2 | Join with a name | Does the page work inside the sheet (live player list on the TV updates)? |
| 3 | Lock the screen for 30 s, unlock | Is the sheet still there? Does it reconnect as the same player? |
| 4 | Close the sheet, open the Play QR in the browser | Does "Continue as <name>?" appear? |
| 5 | Repeat 1–3 with "Report online after join" on | Does the sheet show "Done"? Does the phone stay on Wi-Fi with airplane mode off? |

## Results
| Phone (model, OS) | 1 sheet opens | 2 works in sheet | 3 survives lock | 4 resume offer | 5 stays on Wi-Fi | Notes |
|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |

Decision (fill in after testing): keep the portal on by default / keep off by default / remove.
