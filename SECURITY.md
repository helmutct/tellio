# Security and privacy

## What Tellio stores, and where

There is no Tellio account and no Tellio server. The app talks to two places
only: your IPTV provider and, if you add a key, TMDB.

Your list (server, username and password) and your TMDB key stay in the app's
private storage on each device. They are never written to logs, error messages
or page URLs. Android backup is turned off for the app, so they do not go to
the cloud either. Stream addresses, which contain your password, are built only
at the moment of playing.

## The phone remote

The page you open on your phone is served by the TV itself, only on your home
network and only while the app is open.

- The QR code carries a random 256-bit key after the `#` of the address, the
  part that browsers never send over the network.
- Everything between phone and TV is encrypted and authenticated with that key
  (XChaCha20-Poly1305). Repeated, altered or oversized messages are refused.
- Each code works once, for 10 minutes, for one phone; on first use the TV
  switches to a key for that phone alone. Paired phones are listed in Settings,
  where you can remove them.
- Replacing a list that already exists needs a confirmation on the TV.

**The limit:** the page itself arrives over plain `http` on your LAN. Someone
who only listens to your Wi-Fi reads nothing, but someone who already controls
your network could tamper with the page before it reaches your phone. Without a
server or a certificate, a web page cannot rule that out.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting
([Security → Report a vulnerability](../../security/advisories/new)) instead
of a public issue. Never include a real list link or password in a report.
